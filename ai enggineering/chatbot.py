import difflib
import json
import math
import os
import re
from datetime import date

import pandas as pd

from rekomendasi import LayananAIError, panggil_gemini

FOLDER = os.path.dirname(os.path.abspath(__file__))
if os.environ.get("CHATBOT_DATA"):
    DATA_DEFAULT = os.environ["CHATBOT_DATA"]
elif os.environ.get("VERCEL"):
    DATA_DEFAULT = "/tmp/data_sintesis_stok_petshop.csv"
else:
    DATA_DEFAULT = os.path.join(FOLDER, "datasets", "data_sintesis_stok_petshop.csv")

BATAS_PESAN = 500          # panjang maksimal pesan (karakter)
BATAS_BARIS = 10           # jumlah baris maksimal yang ditampilkan
JUMLAH_TOP = 5             # jumlah default untuk terlaris dan lambat terjual
JUMLAH_REKOMENDASI = 5     # jumlah default rekomendasi tindakan
HARI_DEFAULT = 30          # batas "mendekati kedaluwarsa" kalau tidak disebut
HARI_MENDESAK = 90         # batch dengan sisa hari di bawah ini diutamakan untuk rekomendasi
BATAS_STOK_MENIPIS = 30    # produk dengan total stok aktif <= 30 dianggap stok menipis
MAKS_RIWAYAT_AI = 4        # jumlah pesan riwayat terakhir yang dikirim ke Gemini

KOLOM_WAJIB = ["product_id", "batch_id", "product_name", "category",
               "unit_price", "initial_stock", "quantity_sold", "current_stock"]
KOLOM_ANGKA = ["unit_price", "initial_stock", "quantity_sold", "current_stock"]
KATEGORI_LANGSUNG_DISKON = {"vitamin & suplemen", "perawatan"}


class DataChatbotError(Exception):
    """Dipakai kalau data stok untuk chatbot tidak ada atau tidak bisa dibaca."""

    def __init__(self, kode, pesan, status_http):
        super().__init__(pesan)
        self.kode = kode
        self.pesan = pesan
        self.status_http = status_http


# data stok

class DataStok:
    """Membaca CSV stok. File dibaca ulang otomatis kalau isinya berubah."""

    def __init__(self, path):
        self.path = path
        self._tabel = None
        self._waktu = None

    def _baca(self):
        try:
            df = pd.read_csv(self.path)
        except Exception:
            raise DataChatbotError("DATA_STOK_RUSAK", "File data stok tidak bisa dibaca.", 500)

        kurang = [k for k in KOLOM_WAJIB if k not in df.columns]
        if kurang:
            raise DataChatbotError("KOLOM_DATA_KURANG",
                                   "Kolom data stok kurang: " + ", ".join(kurang), 500)
        if "expiry_date" not in df.columns and "days_until_expiry" not in df.columns:
            raise DataChatbotError("KOLOM_DATA_KURANG",
                                   "Data stok butuh kolom expiry_date atau days_until_expiry.", 500)

        for k in KOLOM_ANGKA:
            df[k] = pd.to_numeric(df[k], errors="coerce")
        df = df.dropna(subset=KOLOM_ANGKA).copy()
        for k in ["product_id", "batch_id", "product_name", "category"]:
            df[k] = df[k].astype(str)
        if "expiry_date" in df.columns:
            df["_kedaluwarsa"] = pd.to_datetime(df["expiry_date"], errors="coerce")
        if "entry_date" in df.columns:
            df["_masuk"] = pd.to_datetime(df["entry_date"], errors="coerce")
        return df

    def tabel(self, hari_ini=None):
        """Tabel stok lengkap dengan kolom sisa_hari yang dihitung dari tanggal hari ini."""
        if not os.path.exists(self.path):
            raise DataChatbotError(
                "DATA_STOK_TIDAK_ADA",
                "Data stok untuk chatbot belum tersedia di server AI. Letakkan file CSV stok di "
                "datasets/data_sintesis_stok_petshop.csv atau atur CHATBOT_DATA.", 503)

        waktu = os.path.getmtime(self.path)
        if self._tabel is None or waktu != self._waktu:
            self._tabel = self._baca()
            self._waktu = waktu

        acuan = pd.Timestamp(hari_ini or date.today())
        df = self._tabel.copy()
        if "_kedaluwarsa" in df.columns:
            sisa = (df["_kedaluwarsa"] - acuan).dt.days
            if "days_until_expiry" in df.columns:
                sisa = sisa.fillna(pd.to_numeric(df["days_until_expiry"], errors="coerce"))
        else:
            sisa = pd.to_numeric(df["days_until_expiry"], errors="coerce")
        df["sisa_hari"] = sisa
        df = df.dropna(subset=["sisa_hari"]).copy()
        df["sisa_hari"] = df["sisa_hari"].astype(int)

        if "_masuk" in df.columns:
            akhir_jual = df["_kedaluwarsa"].where(
                df["_kedaluwarsa"].notna() & (df["_kedaluwarsa"] < acuan), acuan
            ) if "_kedaluwarsa" in df.columns else acuan
            hari_jual = (akhir_jual - df["_masuk"]).dt.days
            df["hari_jual"] = hari_jual.fillna(30).clip(lower=1).astype(int)
        else:
            df["hari_jual"] = 30
        return df


# memahami pertanyaan

KATA_TRANSAKSI = [
    "bayar", "pembayaran", "checkout", "pesankan", "memesan", "mau pesan",
    "ingin pesan", "orderkan", "lacak", "resi", "pengiriman", "belikan",
    "transfer", "ongkir", "kurir", "cod", "refund", "retur pembelian",
]
KATA_MEDIS = [
    "penyakit", "diagnosis", "diagnosa", "mendiagnosis", "gejala", "dosis",
    "obat", "obatnya", "mengobati", "pengobatan", "sakit apa", "sakit",
    "dokter hewan", "resep obat", "resep dokter", "vaksin", "demam",
    "muntah", "diare", "infeksi", "luka", "racun", "keracunan", "batuk",
]
KATA_INVENTARIS_KUAT = [
    "stok", "stock", "restock", "direstock", "batch", "gudang", "inventaris", "inventory",
    "persediaan", "kedaluwarsa", "kadaluwarsa", "kadaluarsa", "kedaluarsa",
    "expired", "expire", "exp", "terlaris", "paling laku", "paling laris",
    "best seller", "bestseller", "lambat terjual", "kurang laku", "tidak laku",
    "belum laku", "slow moving", "bundling", "dibundling", "diskon", "didiskon",
    "cuci gudang", "royal petcare", "petcare", "petshop", "pet shop",
    "prioritas penjualan", "tahan restock", "dijual dulu", "jual dulu",
]
KATA_LUAR_KONTEKS = [
    # cuaca, geografi, bencana
    "cuaca", "hujan", "mendung", "suhu udara", "iklim", "prakiraan",
    "gempa", "banjir", "tsunami", "ibu kota", "ibukota", "benua", "negara",
    "gunung", "laut", "sungai", "populasi", "penduduk",
    # hiburan, olahraga, wisata
    "film", "bioskop", "drakor", "drama", "anime", "manga", "komik", "novel",
    "serial", "netflix", "youtube", "lagu", "musik", "penyanyi", "konser",
    "game", "gaming", "sepak bola", "sepakbola", "timnas", "liga",
    "pertandingan", "skor bola", "piala dunia", "wisata", "liburan", "piknik",
    "explore", "itinerary", "hotel", "penginapan", "tiket pesawat", "pesawat",
    "kereta", "bandara", "restoran", "kafe", "cafe", "nongkrong", "tempat makan",
    "destinasi", "catur",
    # kuliner & resep masakan
    "rendang", "nasi goreng", "bakso", "soto", "mie", "sate", "martabak",
    "seblak", "goreng", "masak", "masakan", "memasak", "kuliner", "bumbu",
    "resep", "makan siang", "makan malam", "sarapan", "katering", "kue",
    "kopi", "teh",
    # keuangan umum, berita, politik, hukum
    "emas", "antam", "saham", "reksadana", "reksa dana", "bitcoin", "kripto",
    "crypto", "forex", "kurs", "dolar", "dollar", "inflasi",
    "presiden", "wakil presiden", "menteri", "gubernur", "bupati", "walikota",
    "dpr", "pemilu", "pilkada", "pilpres", "politik", "partai", "undang-undang",
    "hukum", "pengadilan", "pajak pribadi", "kpr", "pinjol", "kredit motor",
    "kredit mobil", "berita hari ini", "gosip", "seleb", "artis",
    # pendidikan, sains, pemrograman, kreativitas
    "coding", "koding", "programming", "pemrograman", "python", "javascript",
    "java", "html", "css", "php", "golang", "react", "sql", "algoritma",
    "website", "aplikasi android", "kalkulus", "integral", "turunan",
    "matematika", "fisika", "kimia", "biologi", "sejarah", "geografi",
    "tugas sekolah", "pr sekolah", "ujian", "skripsi", "makalah", "esai",
    "jurnal ilmiah", "terjemahkan", "translate", "bahasa inggris",
    "bahasa jepang", "puisi", "cerpen", "pantun", "dongeng", "cerita fiksi",
    "lelucon", "joke", "humor", "tebak-tebakan", "quotes", "surat cinta",
    "pacar", "jodoh", "zodiak", "ramalan", "shio", "mimpi", "kado",
    "ulang tahun", "nikah", "pernikahan",
    # barang/jasa di luar petshop
    "iphone", "samsung", "xiaomi", "laptop", "komputer", "hp", "smartphone",
    "motor", "mobil", "bensin", "pertamax", "pertalite", "solar", "oli",
    "rumah", "tanah", "properti", "kontrakan", "kos", "apartemen",
    "baju", "celana", "sepatu", "hijab", "skincare", "kosmetik", "parfum",
    "jam tangan",
    # pertanyaan umum / personal non-usaha
    "jam berapa", "tanggal berapa", "siapa penemu", "siapa yang membuat",
    "pencipta", "umur kamu", "umur", "kamu siapa", "nama kamu", "lagi ngapain",
    "udah makan", "sudah makan", "cuti", "gaji karyawan", "lowongan kerja",
    "loker", "lamaran kerja", "horoskop",
]
KATA_ESTIMASI_HABIS = [
    "diprediksi habis", "prediksi habis", "perkiraan habis", "estimasi habis",
    "kapan habis", "kapan stok habis", "habis dalam", "habis berapa",
    "berapa hari habis", "berapa lama habis", "cukup berapa hari",
    "cukup untuk berapa", "tahan berapa hari", "bertahan berapa",
    "akan habis", "bakal habis", "kira-kira habis", "cepat habis",
]
POLA_ESTIMASI_HABIS = re.compile(
    r"\b("
    r"(?:dalam\s+)?berapa\s+(?:hari|minggu|bulan|lama)\b.*\bhabis(?:nya)?\b"
    r"|kapan\b.*\bhabis(?:nya)?\b"
    r"|\b(?:diprediksi|prediksi|perkiraan|estimasi|kira-kira)\b.*\bhabis(?:nya)?\b"
    r"|\bhabis(?:nya)?\b.*\b(?:berapa\s+(?:hari|minggu|bulan|lama)|kapan)\b"
    r")"
)
KATA_REKOMENDASI = [
    "rekomendasi", "rekomendasikan", "direkomendasikan", "saran", "sarankan",
    "disarankan", "tindakan", "sebaiknya", "harus diapakan",
    "apa yang harus", "perlu dilakukan",
    "diskon", "didiskon", "mendiskon", "diskonan", "diskonnya",
    "promo", "dipromo", "promosi", "promosikan", "dipromosikan",
    "prioritas", "prioritaskan", "diprioritaskan",
    "didahulukan", "dahulukan", "dijual dulu", "jual dulu", "jual duluan",
    "dijual duluan", "dijual lebih dulu", "segera dijual", "harus dijual",
    "perlu dijual", "utamakan jual", "keluarkan dulu", "habiskan dulu",
    "bundling", "dibundling", "membundling", "bundlingan", "paket bundling",
    "dipaketkan", "beli 1 gratis 1", "buy 1 get 1", "bogo",
    "restock", "direstock", "tambah stok", "tahan restock",
    "cuci gudang", "strategi", "fokus jual", "cocok dijual",
    "layak dijual", "bagusnya dijual", "enaknya dijual", "potongan harga",
    "obral", "diobral", "habiskan",
]
KATA_KEDALUWARSA = [
    "kedaluwarsa", "kadaluwarsa", "kadaluarsa", "kedaluarsa",
    "expired", "expire", "hampir basi", "masa simpan", "exp",
]
KATA_TERLARIS = [
    "terlaris", "paling laku", "paling laris", "best seller", "bestseller",
    "paling banyak terjual", "banyak terjual", "laris", "favorit",
]
KATA_LAMBAT = [
    "lambat", "slow", "kurang laku", "tidak laku", "belum laku",
    "paling sedikit terjual", "mandek", "menumpuk", "seret", "sepi",
]
KATA_KONDISI_TOKO = [
    "kondisi", "keadaan", "situasi", "gambaran", "ringkasan", "rangkuman",
    "laporan", "performa", "evaluasi", "overview", "summary",
    "kesehatan stok", "kabar stok", "secara keseluruhan",
]
KATA_STOK = ["stok", "stock", "sisa", "tersedia", "jumlah", "harga", "menipis"]
KATA_UMUM_TOKO = KATA_KONDISI_TOKO + [
    "jualan", "penjualan", "perhatian", "aman",
    "toko", "gudang", "persediaan", "inventaris", "inventory",
]

KATA_UMUM = {
    "produk", "barang", "yang", "apa", "saja", "ada", "berapa", "di", "ke", "dan", "atau",
    "untuk", "ini", "itu", "tolong", "dong", "ya", "sekarang", "masih", "hari", "minggu",
    "bulan", "lagi", "dalam", "dengan", "dari", "pada", "item", "batch", "tersedia", "jumlah",
    "total", "lihat", "tampilkan", "daftar", "sebutkan", "kasih", "tahu", "mau", "bisa",
    "kalau", "bagaimana", "gimana", "kapan", "mana", "paling", "banyak", "sedikit", "semua",
    "sudah", "akan", "harus", "kah", "nya", "saya", "kami", "kita", "mohon", "info",
    "informasi", "tentang", "soal", "cek", "cari", "carikan", "ingin", "punya", "toko",
    "gudang", "kamu", "anda", "lebih", "sangat", "mendekati", "hampir", "segera", "saat",
    "berikan", "beri", "pilih", "pilihkan", "opsi", "pilihan", "jual", "dijual", "cocok",
    "bagus", "enak", "enaknya", "bagusnya", "persen", "butuh", "perlu", "bikin", "buat",
    "coba", "kira", "menurut", "menurutmu", "nih", "sih", "aja", "gak", "tidak",
    "nggak", "belum", "top", "fokus", "perhatian", "sebesar", "sekitar", "dulu", "duluan",
    "habis", "diprediksi", "prediksi", "perkiraan", "estimasi", "lama", "bertahan", "tahan",
    "cukup", "cepat", "paket", "gratis", "beli",
}
STOPWORD = set(KATA_UMUM)
for _daftar in (KATA_TRANSAKSI, KATA_MEDIS, KATA_ESTIMASI_HABIS, KATA_REKOMENDASI,
                KATA_KEDALUWARSA, KATA_TERLARIS, KATA_LAMBAT, KATA_STOK, KATA_UMUM_TOKO):
    for _frasa in _daftar:
        STOPWORD.update(re.findall(r"[a-z0-9]+", _frasa))

PESAN_LUAR_KONTEKS = (
    "Maaf, pertanyaan tersebut di luar konteks usaha Royal PetCare. "
    "Saya hanya dapat membantu informasi persediaan, seperti stok produk, "
    "tanggal kedaluwarsa, produk terlaris atau lambat terjual, estimasi stok habis, "
    "serta rekomendasi promo, bundling, dan diskon."
)
PESAN_BANTUAN = (
    "Maaf, saya hanya dapat membantu pertanyaan seputar persediaan dan stok Royal PetCare. "
    "Untuk pertanyaan tersebut, saya belum bisa membantu. Kamu bisa menanyakan, misalnya:\n"
    "- \"Berapa stok Unicat kaleng?\"\n"
    "- \"Produk apa yang mendekati kedaluwarsa minggu ini?\"\n"
    "- \"Berikan 3 produk yang cocok didiskon 30% minggu ini\"\n"
    "- \"Barang apa yang cocok dibundling?\"\n"
    "- \"Produk terlaris dan yang paling lambat terjual\"\n"
    "- \"Gimana kondisi stok toko saat ini?\""
)
PESAN_SAPAAN = (
    "Halo! Saya asisten persediaan Royal PetCare. Kamu bisa tanya soal stok, "
    "estimasi kapan stok habis, produk mendekati kedaluwarsa, produk terlaris dan lambat terjual, "
    "atau minta rekomendasi prioritas jual, bundling, dan diskon."
)
PESAN_MEDIS = (
    "Maaf, saya tidak bisa mendiagnosis penyakit atau memberi saran pengobatan hewan. "
    "Silakan konsultasi langsung dengan dokter hewan. Saya bisa membantu informasi "
    "stok, kedaluwarsa, penjualan, dan rekomendasi tindakan untuk produk."
)
PESAN_TRANSAKSI = (
    "Maaf, chatbot ini hanya memberi informasi persediaan. Pemesanan, pembayaran, "
    "dan pelacakan pengiriman tidak tersedia di sini."
)


def _bersih(teks):
    return re.sub(r"\s+", " ", teks.lower()).strip()


def _ada(t, daftar):
    return any(re.search(r"(?<!\w)" + re.escape(k) + r"(?!\w)", t) for k in daftar)


def _kata(teks):
    return re.findall(r"[a-z0-9]+", teks.lower())


def _kata_biasa(w):
    """True kalau kata itu (atau kata dasarnya, misalnya 'tersisa' -> 'sisa') bukan nama produk."""
    if w in STOPWORD:
        return True
    for awalan in ("ter", "di", "me", "mem", "men", "meng", "ber", "se", "per", "pe"):
        if w.startswith(awalan) and w[len(awalan):] in STOPWORD:
            return True
    for akhiran in ("nya", "kan", "an"):
        if w.endswith(akhiran) and w[:-len(akhiran)] in STOPWORD:
            return True
    return False


def _tanya_estimasi_habis(t):
    return _ada(t, KATA_ESTIMASI_HABIS) or POLA_ESTIMASI_HABIS.search(t) is not None


def deteksi_intent(t):
    """Menebak jenis pertanyaan dari kata kunci batas kata. Hasilnya None kalau tidak dikenali."""
    if _ada(t, KATA_TRANSAKSI):
        return "transaksi"

    ada_inv_kuat = _ada(t, KATA_INVENTARIS_KUAT)
    if _ada(t, KATA_MEDIS) and not ada_inv_kuat and not _ada(t, KATA_STOK + KATA_KEDALUWARSA):
        return "medis"

    if _ada(t, KATA_LUAR_KONTEKS) and not ada_inv_kuat:
        return "luar_konteks"

    if _tanya_estimasi_habis(t):
        return "estimasi_habis"
    if _ada(t, KATA_REKOMENDASI):
        return "rekomendasi"
    if _ada(t, KATA_KEDALUWARSA):
        return "kedaluwarsa"

    ada_laris = _ada(t, KATA_TERLARIS)
    ada_lambat = _ada(t, KATA_LAMBAT)
    if ada_laris and ada_lambat:
        return "terlaris_dan_lambat"
    if ada_laris:
        return "terlaris"
    if ada_lambat:
        return "lambat"

    # Pertanyaan kondisi/ringkasan toko ("gimana kondisi stok toko saat ini?") masuk ke overview umum
    if _ada(t, KATA_KONDISI_TOKO):
        return "umum"
    if _ada(t, KATA_STOK):
        return "stok"
    if _ada(t, KATA_UMUM_TOKO):
        return "umum"
    return None


def _sapaan(t):
    return len(t) <= 40 and re.match(
        r"^(halo|hai|hi|hello|selamat (pagi|siang|sore|malam)|terima kasih|makasih|thanks|"
        r"assalamualaikum)\b", t) is not None


def _adalah_lanjutan(t):
    """True kalau pesan pendek berbentuk lanjutan percakapan, misalnya 'yang snack saja?'."""
    return len(t) <= 60 and re.match(
        r"^(yang|kalau|kalo|khusus|hanya|cuma|selain|terus|dan|sama|untuk|di|dari|tadi)\b",
        t,
    ) is not None


def _ada_batas_waktu(t):
    return re.search(
        r"\d+\s*(hari|minggu|bulan)|hari ini|besok|minggu ini|seminggu|bulan ini|sebulan",
        t,
    ) is not None


def ambil_batas_hari(t):
    """Batas hari untuk 'mendekati kedaluwarsa' atau horizon promo, dibaca dari pertanyaan."""
    m = re.search(r"(\d+)\s*(hari|minggu|bulan)", t)
    if m:
        kali = {"hari": 1, "minggu": 7, "bulan": 30}[m.group(2)]
        return max(0, min(int(m.group(1)) * kali, 365))
    if "hari ini" in t:
        return 0
    if "besok" in t:
        return 1
    if "minggu ini" in t or "seminggu" in t:
        return 7
    if "bulan ini" in t or "sebulan" in t:
        return 30
    return HARI_DEFAULT


def ambil_jumlah(t, default=JUMLAH_TOP):
    """Mengambil jumlah item yang diminta (mis. '3 produk', 'top 3', 'berikan 3')."""
    pola_list = [
        r"\b(\d+)\s*(?:produk|barang|teratas|item|batch|opsi|pilihan|rekomendasi|merk|merek)\b",
        r"\btop\s*(\d+)\b",
        r"\b(?:berikan|beri|kasih|sebutkan|tampilkan|pilih(?:kan)?|rekomendasikan)\s+(\d+)\b(?!\s*(?:%|persen|hari|minggu|bulan|rb|ribu|jt|juta))",
    ]
    for pola in pola_list:
        m = re.search(pola, t)
        if m:
            return max(1, min(int(m.group(1)), BATAS_BARIS))
    return default


def ambil_target_diskon(t):
    """Mengambil angka persen diskon bila disebut (mis. 'diskon 30%' -> 30)."""
    m = re.search(r"(?:didiskon|mendiskon|diskon|potongan|promo)\s*(?:sebesar|sekitar|sampai|hingga)?\s*(\d+)\s*%?", t)
    if not m and any(k in t for k in ("diskon", "promo", "potongan")):
        m = re.search(r"(\d+)\s*(?:%|persen)", t)
    return int(m.group(1)) if m else None


def ambil_target_tindakan(t):
    """Mendeteksi jenis tindakan spesifik yang ditanyakan pengguna (jika ada)."""
    if any(k in t for k in ("bundling", "dibundling", "membundling", "paket bundling", "dipaketkan")):
        return "bundling"
    if any(k in t for k in ("beli 1 gratis 1", "buy 1 get 1", "bogo")):
        return "beli_1_gratis_1"
    if any(k in t for k in ("promosi digital", "whatsapp", "instagram", "tiktok", "grab", "sosmed")):
        return "promosi_digital"
    if "tahan restock" in t or "jangan restock" in t:
        return "tahan_restock"
    if any(k in t for k in ("direstock", "restock", "tambah stok")):
        return "restock"
    if ambil_target_diskon(t) is not None or any(
        k in t for k in ("diskon", "didiskon", "mendiskon", "potongan harga", "obral", "diobral")
    ):
        return "diskon"
    return None


def _koreksi_kata_produk(w, kosakata):
    """Mencari kata nama produk yang mirip bila pengguna salah ketik (mis. 'caleng' -> 'kaleng')."""
    if len(w) < 4 or any(c.isdigit() for c in w):
        return None
    terbaik, skor_terbaik = None, 0.0
    for target in kosakata:
        if len(target) < 4 or abs(len(w) - len(target)) > 2:
            continue
        skor = difflib.SequenceMatcher(None, w, target).ratio()
        if skor > skor_terbaik:
            skor_terbaik = skor
            terbaik = target
    return terbaik if skor_terbaik >= 0.80 else None


def saring_produk(df, t):
    """Menyaring tabel berdasarkan kategori dan nama produk (termasuk toleransi salah ketik ringan)."""
    tokens = _kata(t)
    himpunan = set(tokens)

    skor_kategori = {}
    for kat in df["category"].unique():
        skor = sum(1 for w in _kata(kat) if len(w) >= 4 and w in himpunan)
        if skor:
            skor_kategori[kat] = skor
    kategori_cocok = []
    dipakai = set()
    if skor_kategori:
        tertinggi = max(skor_kategori.values())
        kategori_cocok = [k for k, v in skor_kategori.items() if v == tertinggi]
        for k in kategori_cocok:
            dipakai.update(_kata(k))

    hasil = df[df["category"].isin(kategori_cocok)] if kategori_cocok else df

    kata = [w for w in tokens
            if len(w) >= 3 and not w.isdigit() and not _kata_biasa(w) and w not in dipakai]
    nama = hasil["product_name"].str.lower()

    kosakata_produk = {
        tok for nm in hasil["product_name"].str.lower().unique() for tok in _kata(nm) if len(tok) >= 4
    }

    peta_kata = {}
    tak_dikenal = []
    for w in kata:
        if nama.str.contains(w, regex=False).any():
            peta_kata[w] = w
        else:
            koreksi = _koreksi_kata_produk(w, kosakata_produk)
            if koreksi and nama.str.contains(koreksi, regex=False).any():
                peta_kata[w] = koreksi
            else:
                tak_dikenal.append(w)

    if peta_kata:
        kata_cari = list(dict.fromkeys(peta_kata.values()))
        skor = sum(nama.str.contains(w, regex=False).astype(int) for w in kata_cari)
        hasil = hasil[skor == skor.max()]

    return hasil, {"ada_filter": bool(kategori_cocok or peta_kata), "tak_dikenal": tak_dikenal}


# menghitung jawaban

def rupiah(n):
    return "Rp" + f"{int(n):,}".replace(",", ".")


def _baris_batch(df):
    return [{
        "product_id": str(r.product_id),
        "batch_id": str(r.batch_id),
        "product_name": str(r.product_name),
        "category": str(r.category),
        "unit_price": int(r.unit_price),
        "current_stock": int(r.current_stock),
        "quantity_sold": int(r.quantity_sold),
        "days_until_expiry": int(r.sisa_hari),
    } for r in df.itertuples()]


def _ringkasan(df):
    nilai = int((df["current_stock"] * df["unit_price"]).sum()) if len(df) else 0
    return {
        "total_batches": int(len(df)),
        "total_products": int(df["product_id"].nunique()) if len(df) else 0,
        "total_stock": int(df["current_stock"].sum()) if len(df) else 0,
        "stock_value": nilai,
        "stock_value_rupiah": rupiah(nilai),
    }


def _per_produk(df):
    agg = df.groupby("product_id").agg(
        product_name=("product_name", "first"),
        category=("category", "first"),
        total_sold=("quantity_sold", "sum"),
        total_initial=("initial_stock", "sum"),
        current_stock=("current_stock", "sum"),
    ).reset_index()
    awal = agg["total_initial"].where(agg["total_initial"] > 0)
    agg["sold_percent"] = (agg["total_sold"] / awal * 100).fillna(0).round(1)
    return agg


def _baris_produk(agg, kelompok=None):
    hasil = []
    for r in agg.itertuples():
        item = {
            "product_id": str(r.product_id),
            "product_name": str(r.product_name),
            "category": str(r.category),
            "total_sold": int(r.total_sold),
            "current_stock": int(r.current_stock),
            "sold_percent": float(r.sold_percent),
        }
        if kelompok:
            item["kelompok"] = kelompok
        hasil.append(item)
    return hasil


def _hasil(intent, baris, ringkasan, kosong=False, catatan=None):
    return {"intent": intent, "baris": baris, "ringkasan": ringkasan,
            "kosong": kosong, "catatan": catatan}


def _hitung_stok(df, t):
    # Pertanyaan khusus stok menipis (tanpa produk spesifik)
    sub, info = saring_produk(df, t)
    if "menipis" in t and not info["ada_filter"]:
        aktif = df[(df["sisa_hari"] >= 0) & (df["current_stock"] > 0)]
        agg = _per_produk(aktif) if not aktif.empty else _per_produk(df.head(0))
        menipis = agg[(agg["current_stock"] > 0) & (agg["current_stock"] <= BATAS_STOK_MENIPIS)].sort_values(
            ["current_stock", "total_sold"], ascending=[True, False]
        )
        n = ambil_jumlah(t, default=BATAS_BARIS)
        baris = _baris_produk(menipis.head(n))
        return _hasil(
            "stok_menipis",
            baris,
            {"threshold_units": BATAS_STOK_MENIPIS, "total_low_stock_products": int(len(menipis)), "shown": len(baris)},
            kosong=menipis.empty,
            catatan=f"Daftar produk dengan total stok aktif tersisa <= {BATAS_STOK_MENIPIS} unit.",
        )

    if not info["ada_filter"]:
        if info["tak_dikenal"]:
            return _hasil("stok", [], _ringkasan(df), kosong=True,
                          catatan="Tidak ada produk atau kategori yang cocok dengan: "
                                  + ", ".join(info["tak_dikenal"]) + ". Kategori yang ada: "
                                  + ", ".join(sorted(df["category"].unique())) + ".")
        return _hasil("stok", [], _ringkasan(df))
    sub = sub.sort_values(["product_name", "sisa_hari"])
    ringkasan = _ringkasan(sub)
    ringkasan["shown"] = int(min(len(sub), BATAS_BARIS))
    return _hasil("stok", _baris_batch(sub.head(BATAS_BARIS)), ringkasan)


def _hitung_estimasi_habis(df, t):
    """Menghitung perkiraan berapa hari stok produk akan habis berdasarkan laju penjualan harian."""
    sub, info = saring_produk(df, t)
    if not info["ada_filter"] and info["tak_dikenal"]:
        return _hasil(
            "estimasi_habis", [], _ringkasan(df), kosong=True,
            catatan="Tidak ada produk atau kategori yang cocok dengan: " + ", ".join(info["tak_dikenal"]) + ".",
        )

    sumber_df = sub if info["ada_filter"] else df
    baris_estimasi = []

    for pid, grp in sumber_df.groupby("product_id"):
        nama_produk = str(grp["product_name"].iloc[0])
        kategori = str(grp["category"].iloc[0])
        aktif = grp[(grp["sisa_hari"] >= 0) & (grp["current_stock"] > 0)]
        stok_aktif = int(aktif["current_stock"].sum())
        stok_kedaluwarsa = int(grp[grp["sisa_hari"] < 0]["current_stock"].sum())
        total_terjual = int(grp["quantity_sold"].sum())
        hari_aktif = int(grp["hari_jual"].max()) if len(grp) else 30
        hari_aktif = max(1, hari_aktif)
        laju_harian = round(total_terjual / hari_aktif, 2)
        sisa_exp_terdekat = int(aktif["sisa_hari"].min()) if not aktif.empty else None

        if stok_aktif <= 0:
            hari_habis = 0
            status_habis = "stok_aktif_kosong"
        elif laju_harian <= 0:
            hari_habis = None
            status_habis = "belum_ada_penjualan"
        else:
            hari_habis = int(math.ceil(stok_aktif / laju_harian))
            status_habis = "terprediksi"

        berisiko_exp = bool(
            hari_habis is not None and sisa_exp_terdekat is not None and sisa_exp_terdekat < hari_habis
        )

        baris_estimasi.append({
            "product_id": str(pid),
            "product_name": nama_produk,
            "category": kategori,
            "active_stock": stok_aktif,
            "active_batches": int(len(aktif)),
            "expired_stock": stok_kedaluwarsa,
            "total_sold": total_terjual,
            "active_days_observed": hari_aktif,
            "daily_sales_rate": laju_harian,
            "estimated_days_until_depleted": hari_habis,
            "nearest_expiry_days": sisa_exp_terdekat,
            "expiry_before_depleted": berisiko_exp,
            "status": status_habis,
        })

    if not info["ada_filter"]:
        # Tanpa produk spesifik: urutkan produk aktif yang paling cepat habis
        kandidat = [
            b for b in baris_estimasi
            if b["active_stock"] > 0 and b["estimated_days_until_depleted"] is not None
        ]
        kandidat.sort(key=lambda b: (b["estimated_days_until_depleted"], b["active_stock"]))
        n = ambil_jumlah(t, default=JUMLAH_TOP)
        baris_tampil = kandidat[:n]
        catatan = "Menampilkan produk dengan stok aktif yang diperkirakan paling cepat habis berdasarkan rata-rata penjualan harian."
    else:
        baris_estimasi.sort(
            key=lambda b: (
                b["estimated_days_until_depleted"] is None,
                b["estimated_days_until_depleted"] if b["estimated_days_until_depleted"] is not None else 999999,
            )
        )
        baris_tampil = baris_estimasi[:BATAS_BARIS]
        catatan = (
            "Estimasi hari habis dihitung dari stok aktif (belum kedaluwarsa) dibagi rata-rata penjualan harian "
            "(total unit terjual dibagi durasi hari sejak batch masuk)."
        )

    ringkasan = {
        "filtered_by_product": bool(info["ada_filter"]),
        "shown": len(baris_tampil),
    }
    return _hasil("estimasi_habis", baris_tampil, ringkasan, kosong=not baris_tampil, catatan=catatan)


def _hitung_kedaluwarsa(df, t):
    sub, _ = saring_produk(df, t)
    sub = sub[sub["current_stock"] > 0]
    kata_lewat = r"(kedaluwarsa|kadaluwarsa|kadaluarsa|kedaluarsa|expired|lewat|exp)"
    ada_jangka = re.search(r"\d+\s*(hari|minggu|bulan)|hari ini|besok|minggu ini|bulan ini|"
                           r"seminggu|sebulan|dalam|mendekati|hampir|akan", t) is not None
    sudah_lewat = (re.search(r"\b(sudah|telah)\s+" + kata_lewat, t) is not None
                   or (re.search(r"\byang\s+" + kata_lewat, t) is not None and not ada_jangka))
    if sudah_lewat:
        pilih = sub[sub["sisa_hari"] < 0].sort_values("sisa_hari")
        batas = None
    else:
        batas = ambil_batas_hari(t)
        pilih = sub[(sub["sisa_hari"] >= 0) & (sub["sisa_hari"] <= batas)].sort_values("sisa_hari")
    n = ambil_jumlah(t, default=BATAS_BARIS)
    ringkasan = _ringkasan(pilih)
    ringkasan["window_days"] = batas
    ringkasan["only_expired"] = bool(sudah_lewat)
    ringkasan["already_expired_batches_with_stock"] = int((sub["sisa_hari"] < 0).sum())
    ringkasan["shown"] = int(min(len(pilih), n))
    return _hasil("kedaluwarsa", _baris_batch(pilih.head(n)), ringkasan,
                  kosong=pilih.empty)


def _hitung_terlaris(df, t):
    sub, _ = saring_produk(df, t)
    if sub.empty:
        return _hasil("terlaris", [], _ringkasan(sub), kosong=True)
    n = ambil_jumlah(t)
    agg = _per_produk(sub).sort_values(["total_sold", "product_name"], ascending=[False, True]).head(n)
    return _hasil("terlaris", _baris_produk(agg), {"ranking_by": "total_sold", "shown": int(len(agg))})


def _hitung_lambat(df, t):
    sub, _ = saring_produk(df, t)
    agg = _per_produk(sub) if not sub.empty else sub
    if len(agg):
        agg = agg[agg["current_stock"] > 0]
    if len(agg) == 0:
        return _hasil("lambat", [], {"ranking_by": "sold_percent"}, kosong=True)
    n = ambil_jumlah(t)
    agg = agg.sort_values(["sold_percent", "current_stock"], ascending=[True, False]).head(n)
    return _hasil("lambat", _baris_produk(agg), {"ranking_by": "sold_percent", "shown": int(len(agg))})


def _hitung_terlaris_dan_lambat(df, t):
    """Mengambil daftar produk terlaris sekaligus produk paling lambat terjual."""
    sub, _ = saring_produk(df, t)
    if sub.empty:
        return _hasil("terlaris_dan_lambat", [], _ringkasan(sub), kosong=True)
    n = ambil_jumlah(t, default=JUMLAH_TOP)
    agg = _per_produk(sub)
    terlaris = agg.sort_values(["total_sold", "product_name"], ascending=[False, True]).head(n)
    lambat = agg[agg["current_stock"] > 0].sort_values(
        ["sold_percent", "current_stock"], ascending=[True, False]
    ).head(n)

    daftar_laris = _baris_produk(terlaris, kelompok="terlaris")
    daftar_lambat = _baris_produk(lambat, kelompok="lambat_terjual")
    ringkasan = {
        "top_selling_count": len(daftar_laris),
        "slow_moving_count": len(daftar_lambat),
        "top_selling": daftar_laris,
        "slow_moving": daftar_lambat,
    }
    catatan = (
        "Data memuat dua kelompok terpisah: 'top_selling' (produk terlaris berdasarkan unit terjual) "
        "dan 'slow_moving' (produk paling lambat terjual berdasarkan persentase terjual terendah yang stoknya masih ada). "
        "Wajib sebutkan kedua kelompok tersebut."
    )
    return _hasil("terlaris_dan_lambat", daftar_laris + daftar_lambat, ringkasan, catatan=catatan)


def _hitung_umum(df, t):
    """Snapshot menyeluruh kondisi stok toko agar mudah dipahami pemilik/karyawan."""
    sub, info = saring_produk(df, t)
    aktif_belum_exp = sub[(sub["sisa_hari"] >= 0) & (sub["current_stock"] > 0)]
    sudah_exp = sub[(sub["sisa_hari"] < 0) & (sub["current_stock"] > 0)]
    kritis_7 = aktif_belum_exp[aktif_belum_exp["sisa_hari"] <= 7].sort_values("sisa_hari")
    segera_exp_30 = aktif_belum_exp[aktif_belum_exp["sisa_hari"] <= HARI_DEFAULT].sort_values("sisa_hari")

    agg_semua = _per_produk(sub) if not sub.empty else _per_produk(df.head(0))
    agg_aktif = _per_produk(aktif_belum_exp) if not aktif_belum_exp.empty else _per_produk(df.head(0))
    menipis = agg_aktif[(agg_aktif["current_stock"] > 0) & (agg_aktif["current_stock"] <= BATAS_STOK_MENIPIS)].sort_values("current_stock")
    stok_kosong = int((agg_semua["current_stock"] <= 0).sum()) if len(agg_semua) else 0

    terlaris = agg_semua.sort_values(["total_sold", "product_name"], ascending=[False, True]).head(3)
    lambat = agg_aktif[agg_aktif["current_stock"] > 0].sort_values(
        ["sold_percent", "current_stock"], ascending=[True, False]
    ).head(3)

    nilai_aktif = int((aktif_belum_exp["current_stock"] * aktif_belum_exp["unit_price"]).sum())
    nilai_exp = int((sudah_exp["current_stock"] * sudah_exp["unit_price"]).sum())

    ringkasan = _ringkasan(sub)
    ringkasan.update({
        "active_non_expired_stock": int(aktif_belum_exp["current_stock"].sum()),
        "active_non_expired_batches": int(len(aktif_belum_exp)),
        "active_stock_value": nilai_aktif,
        "active_stock_value_rupiah": rupiah(nilai_aktif),
        "already_expired_batches_with_stock": int(len(sudah_exp)),
        "already_expired_stock_units": int(sudah_exp["current_stock"].sum()),
        "already_expired_value_rupiah": rupiah(nilai_exp),
        "critical_7d_batches": int(len(kritis_7)),
        "critical_7d_units": int(kritis_7["current_stock"].sum()),
        "near_expiry_30d_batches": int(len(segera_exp_30)),
        "near_expiry_30d_units": int(segera_exp_30["current_stock"].sum()),
        "low_stock_products_count": int(len(menipis)),
        "low_stock_products": _baris_produk(menipis.head(5)),
        "out_of_stock_products_count": stok_kosong,
        "top_selling": _baris_produk(terlaris),
        "slow_moving": _baris_produk(lambat),
    })

    catatan = (
        "Jelaskan kondisi stok toko dengan bahasa sehari-hari yang rapi dan mudah dipahami: "
        "1) stok aktif yang layak jual vs yang sudah kedaluwarsa, "
        "2) hal yang perlu segera ditindaklanjuti minggu/bulan ini (batch kritis <= 7 hari, mendekati kedaluwarsa <= 30 hari, dan produk stok menipis), "
        "serta 3) sorotan singkat produk terlaris & lambat terjual."
    )
    if info["ada_filter"]:
        catatan = "Data disaring sesuai kategori/produk yang disebut di pertanyaan. " + catatan
    return _hasil("umum", _baris_batch(segera_exp_30.head(5)), ringkasan, catatan=catatan)


def hitung(intent, df, t):
    if intent == "stok":
        return _hitung_stok(df, t)
    if intent == "estimasi_habis":
        return _hitung_estimasi_habis(df, t)
    if intent == "kedaluwarsa":
        return _hitung_kedaluwarsa(df, t)
    if intent == "terlaris":
        return _hitung_terlaris(df, t)
    if intent == "terlaris_dan_lambat":
        return _hitung_terlaris_dan_lambat(df, t)
    if intent == "umum":
        return _hitung_umum(df, t)
    return _hitung_lambat(df, t)


# jawaban dari aturan (fallback kalau AI tidak tersedia)

def _teks_hari(h):
    if h < 0:
        return f"sudah kedaluwarsa {abs(h)} hari lalu"
    if h == 0:
        return "kedaluwarsa hari ini"
    return f"sisa {h} hari"


def _teks_batch(b):
    return (f"- {b['product_name']} (batch {b['batch_id']}): stok {b['current_stock']}, "
            f"terjual {b['quantity_sold']}, {_teks_hari(b['days_until_expiry'])}")


def jawaban_standar(hasil):
    intent, baris, r = hasil["intent"], hasil["baris"], hasil["ringkasan"]

    if intent == "rekomendasi":
        if hasil["kosong"] or not baris:
            return "Tidak ada produk dengan stok aktif yang cocok untuk rekomendasi tersebut saat ini."
        pembuka = hasil["catatan"] or f"Berikut {len(baris)} produk yang perlu diprioritaskan penjualannya:"
        teks = [pembuka]
        for b in baris:
            kepala = (f"- {b['product_name']} (batch {b['batch_id']}, "
                      f"{_teks_hari(b['days_until_expiry'])}, stok {b['current_stock']} unit)")
            if "tindakan" in b:
                tindakan = b["tindakan_label"] + (f" {b['diskon_persen']}%" if b.get("diskon_persen") else "")
                teks.append(f"{kepala}: {tindakan}. {b.get('alasan', '')}".strip())
            else:
                teks.append(kepala + ": perlu segera diprioritaskan penjualannya.")
        return "\n".join(teks)

    if intent == "estimasi_habis":
        if hasil["kosong"] or not baris:
            return hasil["catatan"] or "Data penjualan belum cukup untuk memperkirakan kapan stok habis."
        teks = []
        for b in baris:
            if b["status"] == "stok_aktif_kosong":
                teks.append(
                    f"- {b['product_name']}: saat ini tidak memiliki stok aktif yang layak jual "
                    f"(total terjual {b['total_sold']} unit)."
                )
            elif b["status"] == "belum_ada_penjualan":
                teks.append(
                    f"- {b['product_name']}: stok aktif {b['active_stock']} unit ({b['active_batches']} batch), "
                    "namun belum ada catatan penjualan sehingga waktu habis belum bisa diprediksi."
                )
            else:
                baris_teks = (
                    f"- {b['product_name']}: diprediksi habis dalam sekitar {b['estimated_days_until_depleted']} hari "
                    f"(stok aktif {b['active_stock']} unit dari {b['active_batches']} batch, rata-rata terjual "
                    f"{b['daily_sales_rate']} unit/hari dari {b['total_sold']} unit dalam {b['active_days_observed']} hari)."
                )
                if b["expiry_before_depleted"] and b["nearest_expiry_days"] is not None:
                    baris_teks += (
                        f" Perhatian: ada batch yang kedaluwarsa lebih cepat ({b['nearest_expiry_days']} hari lagi)."
                    )
                teks.append(baris_teks)
        if len(teks) == 1:
            return teks[0][2:]
        return "Perkiraan waktu stok habis berdasarkan laju penjualan harian:\n" + "\n".join(teks)

    if intent == "umum":
        teks = [
            "Berikut gambaran kondisi stok Royal PetCare saat ini:",
            f"- Stok layak jual: {r['active_non_expired_stock']} unit ({r['active_non_expired_batches']} batch aktif) senilai {r['active_stock_value_rupiah']}.",
            f"- Total keseluruhan tercatat: {r['total_stock']} unit dari {r['total_products']} produk ({r['total_batches']} batch, nilai {r['stock_value_rupiah']}).",
        ]
        if r.get("critical_7d_batches"):
            teks.append(
                f"- Mendesak minggu ini (<= 7 hari): {r['critical_7d_batches']} batch ({r['critical_7d_units']} unit) perlu segera dipromo/didiskon."
            )
        if r.get("near_expiry_30d_batches"):
            teks.append(
                f"- Mendekati kedaluwarsa (<= 30 hari): {r['near_expiry_30d_batches']} batch ({r['near_expiry_30d_units']} unit)."
            )
        if r.get("already_expired_batches_with_stock"):
            teks.append(
                f"- Sudah kedaluwarsa tapi masih tercatat berstok: {r['already_expired_batches_with_stock']} batch "
                f"({r['already_expired_stock_units']} unit, senilai {r['already_expired_value_rupiah']}) — sebaiknya ditarik dari penjualan."
            )
        if r.get("low_stock_products_count"):
            teks.append(
                f"- Stok menipis (<= {BATAS_STOK_MENIPIS} unit): ada {r['low_stock_products_count']} produk yang perlu dipantau untuk restock."
            )
        if r.get("top_selling"):
            top_nama = ", ".join(f"{p['product_name']} ({p['total_sold']} terjual)" for p in r["top_selling"][:2])
            teks.append(f"- Produk paling laris: {top_nama}.")
        return "\n".join(teks)

    if intent == "stok_menipis":
        if hasil["kosong"]:
            return f"Saat ini tidak ada produk aktif dengan stok menipis (<= {BATAS_STOK_MENIPIS} unit)."
        return "\n".join(
            [f"Ada {r['total_low_stock_products']} produk dengan stok aktif menipis (<= {BATAS_STOK_MENIPIS} unit):"]
            + [f"- {b['product_name']} ({b['category']}): sisa {b['current_stock']} unit, terjual {b['total_sold']} unit" for b in baris]
        )

    if intent == "stok":
        if hasil["kosong"]:
            return (hasil["catatan"] + " Gambaran umum: " if hasil["catatan"] else "") + (
                f"total {r['total_stock']} unit dari {r['total_batches']} batch "
                f"(nilai stok {rupiah(r['stock_value'])}).")
        if not baris:
            return (f"Total stok saat ini {r['total_stock']} unit dari {r['total_products']} produk "
                    f"dan {r['total_batches']} batch, dengan nilai stok {rupiah(r['stock_value'])}.")
        kepala = (f"Ditemukan {r['total_batches']} batch dengan total stok {r['total_stock']} unit "
                  f"(nilai {rupiah(r['stock_value'])}).")
        sisa = r["total_batches"] - r["shown"]
        return "\n".join([kepala] + [_teks_batch(b) for b in baris]
                         + ([f"...dan {sisa} batch lainnya."] if sisa > 0 else []))

    if intent == "kedaluwarsa":
        lewat = r["already_expired_batches_with_stock"]
        if r["only_expired"]:
            if hasil["kosong"]:
                return "Tidak ada batch yang sudah kedaluwarsa dan masih memiliki stok."
            kepala = (f"Ada {r['total_batches']} batch yang sudah kedaluwarsa tetapi stoknya masih "
                      f"{r['total_stock']} unit (nilai {rupiah(r['stock_value'])}). Segera tarik dari penjualan.")
        else:
            if hasil["kosong"]:
                teks = f"Tidak ada batch yang kedaluwarsa dalam {r['window_days']} hari ke depan."
                if lewat:
                    teks += f" Catatan: ada {lewat} batch yang sudah kedaluwarsa dan masih memiliki stok."
                return teks
            kepala = (f"Ada {r['total_batches']} batch yang kedaluwarsa dalam {r['window_days']} hari "
                      f"dengan total stok {r['total_stock']} unit (nilai {rupiah(r['stock_value'])}).")
        sisa = r["total_batches"] - r["shown"]
        baris_teks = [_teks_batch(b) for b in baris]
        penutup = [f"...dan {sisa} batch lainnya."] if sisa > 0 else []
        if lewat and not r["only_expired"]:
            penutup.append(f"Catatan: ada {lewat} batch lain yang sudah kedaluwarsa dan masih memiliki stok.")
        return "\n".join([kepala] + baris_teks + penutup)

    if intent == "terlaris_dan_lambat":
        if hasil["kosong"]:
            return "Data penjualan produk tidak ditemukan."
        teks = [f"{len(r['top_selling'])} produk terlaris berdasarkan unit terjual:"]
        for b in r["top_selling"]:
            teks.append(
                f"- {b['product_name']} ({b['category']}): terjual {b['total_sold']} unit ({b['sold_percent']}%), sisa stok {b['current_stock']} unit"
            )
        teks.append(f"\n{len(r['slow_moving'])} produk paling lambat terjual (stok masih tersedia):")
        for b in r["slow_moving"]:
            teks.append(
                f"- {b['product_name']} ({b['category']}): baru terjual {b['sold_percent']}% ({b['total_sold']} unit), sisa stok {b['current_stock']} unit"
            )
        return "\n".join(teks)

    if intent == "terlaris":
        if hasil["kosong"]:
            return "Data penjualan produk tidak ditemukan."
        return "\n".join([f"{len(baris)} produk terlaris berdasarkan jumlah terjual:"] + [
            f"{i}. {b['product_name']} ({b['category']}): terjual {b['total_sold']}, stok {b['current_stock']}"
            for i, b in enumerate(baris, 1)])

    if hasil["kosong"]:
        return "Tidak ada produk yang masih memiliki stok untuk dinilai lambat terjual."
    return "\n".join([f"{len(baris)} produk paling lambat terjual (persentase terjual terendah, stok masih ada):"] + [
        f"{i}. {b['product_name']} ({b['category']}): terjual {b['sold_percent']}%, stok {b['current_stock']}"
        for i, b in enumerate(baris, 1)])


# jawaban dari Gemini

PETUNJUK_CHAT = """Kamu adalah asisten persediaan Royal PetCare, pet shop di Banda Aceh.
Kamu menerima pertanyaan karyawan/pemilik toko, riwayat chat singkat (jika ada), serta "data", "ringkasan", dan "catatan" yang sudah dihitung sistem.

Aturan:
1. Jawab langsung, jelas, dan mudah dipahami sesuai maksud pertanyaan pengguna:
   - Jika ditanya "stok mana yang perlu dijual dulu", sebutkan produk/batch yang paling mendesak (sisa hari kedaluwarsa pendek & stok masih banyak) beserta tindakan yang disarankan.
   - Jika ditanya tindakan spesifik (misal diskon 30%, bundling, beli 1 gratis 1, atau restock), fokus pada produk yang cocok beserta alasannya (untuk bundling, kamu juga boleh menyebut contoh pasangan produk laris dari "pasangan_terlaris" jika tersedia di ringkasan).
   - Jika ditanya produk terlaris SEKALIGUS lambat terjual ("jenis_pertanyaan": "terlaris_dan_lambat"), WAJIB tampilkan kedua bagian secara terpisah: daftar produk terlaris dari "top_selling" DAN daftar produk paling lambat terjual dari "slow_moving".
   - Jika ditanya estimasi kapan stok habis ("jenis_pertanyaan": "estimasi_habis"), sebutkan perkiraan hari habis ("estimated_days_until_depleted"), stok aktif saat ini, dan rata-rata penjualan hariannya ("daily_sales_rate"). Jika ada batch yang kedaluwarsa lebih dulu ("expiry_before_depleted": true), beri peringatan singkat.
   - Jika ditanya kondisi stok toko ("jenis_pertanyaan": "umum"), rangkum dengan bahasa sehari-hari yang ramah dan terstruktur: stok aktif layak jual, stok yang perlu segera diperhatikan (kritis <= 7 hari, mendekati kedaluwarsa <= 30 hari, sudah kedaluwarsa, atau stok menipis), serta sorotan singkat penjualan.
2. Gunakan HANYA fakta, nama produk, dan angka yang sudah tertulis di "data", "ringkasan", "catatan", atau "pertanyaan". Jangan mengarang angka baru, jangan menyingkat angka jutaan sendiri, dan jangan menghitung ulang.
3. Jika kriteria spesifik pengguna (seperti diskon tepat 30%) tidak semuanya persis cocok menurut "catatan", sampaikan jujur lalu tampilkan opsi terdekat yang ada di "data".
4. Gunakan Bahasa Indonesia yang natural, hangat, dan ringkas seperti rekan kerja. Gunakan poin "-" untuk daftar agar nyaman dibaca di layar chat.
5. Tolak dengan sopan pertanyaan di luar konteks persediaan Royal PetCare, diagnosis/obat medis hewan, serta pemesanan/pembayaran.
6. Jawab hanya dengan JSON valid tanpa teks lain: {"jawaban": "..."}"""


def _angka_jawaban(teks):
    return {re.sub(r"\D", "", a) for a in re.findall(r"\d[\d.,]*", teks)} - {""}


def _angka_sumber(teks):
    angka = _angka_jawaban(teks)
    # Izinkan bentuk bilangan bulat dari desimal 1-2 digit (mis. 29.0 -> "29", 37.1 -> "37")
    for m in re.finditer(r"(\d+)[.,](\d{1,2})(?!\d)", teks):
        angka.add(m.group(1))
        try:
            angka.add(str(round(float(f"{m.group(1)}.{m.group(2)}"))))
        except ValueError:
            pass
    return angka


def jawaban_aman(jawaban, sumber):
    """Menolak jawaban AI yang memuat angka (selain 0 sampai 10) yang tidak ada di data."""
    diizinkan = _angka_sumber(sumber)
    for a in _angka_jawaban(jawaban):
        if a in diizinkan:
            continue
        if len(a) <= 2 and int(a) <= 10:
            continue
        return False
    return True


def _ringkas_riwayat(riwayat):
    hasil = []
    for r in (riwayat or [])[-MAKS_RIWAYAT_AI:]:
        if isinstance(r, dict) and r.get("role") in ("user", "assistant", "bot") and isinstance(r.get("content"), str):
            peran = "assistant" if r["role"] == "bot" else r["role"]
            hasil.append({"role": peran, "content": r["content"][:250]})
    return hasil


def susun_dengan_ai(pesan, hasil, riwayat=None):
    muatan = {
        "pertanyaan": pesan[:BATAS_PESAN],
        "jenis_pertanyaan": hasil["intent"],
        "riwayat_singkat": _ringkas_riwayat(riwayat),
        "ringkasan": hasil["ringkasan"],
        "catatan": hasil["catatan"],
        "data": hasil["baris"],
    }
    isi = json.dumps(muatan, ensure_ascii=False)
    teks = (panggil_gemini(PETUNJUK_CHAT, "Data untuk menjawab:\n" + isi) or "").strip()
    if teks.startswith("```"):
        teks = teks.strip("`").strip()
        if teks.lower().startswith("json"):
            teks = teks[4:]
    try:
        jawaban = json.loads(teks).get("jawaban")
    except (ValueError, AttributeError):
        jawaban = None
    if not isinstance(jawaban, str) or not jawaban.strip():
        raise LayananAIError("JAWABAN_AI_TIDAK_VALID", "Jawaban dari AI tidak bisa dibaca.", 502)
    jawaban = jawaban.strip()[:1800]
    if not jawaban_aman(jawaban, isi):
        raise LayananAIError("JAWABAN_AI_DITOLAK",
                             "Jawaban AI memuat angka yang tidak ada di data.", 502)
    return jawaban


def _susun(pesan, hasil, riwayat=None):
    jawaban = jawaban_standar(hasil)
    # Ringkasan total stok singkat / pencarian kosong dijawab langsung tanpa memanggil Gemini
    if hasil["intent"] in ("stok", "kedaluwarsa") and (hasil["kosong"] or not hasil["baris"]):
        return jawaban, "rule", None
    if hasil["kosong"] and not hasil["ringkasan"]:
        return jawaban, "rule", None
    try:
        return susun_dengan_ai(pesan, hasil, riwayat=riwayat), "ai", None
    except LayananAIError as e:
        return jawaban, "rule", (f"AI sedang tidak tersedia ({e.kode}). "
                                 "Jawaban disusun langsung dari data tanpa AI.")


# rekomendasi tindakan

def _urutkan_kandidat_rekomendasi(sub, target_tindakan, batas_hari):
    """Mengurutkan kandidat batch sesuai jenis tindakan yang ditanyakan pengguna."""
    awal = sub["initial_stock"].where(sub["initial_stock"] > 0)
    sub = sub.assign(
        _persen=(sub["quantity_sold"] / awal).fillna(0),
        _kat_diskon=sub["category"].str.strip().str.lower().isin(KATEGORI_LANGSUNG_DISKON),
    )

    if target_tindakan == "bundling":
        # Bundling paling cocok untuk kategori non-vitamin/perawatan dengan sisa waktu menengah (8-120 hari) & stok banyak
        cocok_bundling = sub[(~sub["_kat_diskon"]) & (sub["sisa_hari"] > 7) & (sub["sisa_hari"] <= 120)].sort_values(
            ["_persen", "current_stock", "sisa_hari"], ascending=[True, False, True]
        )
        cadangan_lain = sub.drop(cocok_bundling.index).sort_values(
            ["_kat_diskon", "sisa_hari", "_persen"], ascending=[True, True, True]
        )
        return pd.concat([cocok_bundling, cadangan_lain], ignore_index=True)

    if target_tindakan == "restock":
        # Restock cocok untuk produk laris dengan stok menipis & kedaluwarsa masih panjang
        kandidat_restock = sub[sub["sisa_hari"] > 30].sort_values(
            ["current_stock", "_persen"], ascending=[True, False]
        )
        cadangan = sub.drop(kandidat_restock.index).sort_values(["current_stock", "sisa_hari"])
        return pd.concat([kandidat_restock, cadangan], ignore_index=True)

    if target_tindakan == "tahan_restock":
        return sub.sort_values(["_persen", "current_stock", "sisa_hari"], ascending=[True, False, False])

    if target_tindakan == "beli_1_gratis_1":
        murah_banyak = sub[(~sub["_kat_diskon"]) & (sub["sisa_hari"] <= 45)].sort_values(
            ["unit_price", "current_stock", "sisa_hari"], ascending=[True, False, True]
        )
        cadangan = sub.drop(murah_banyak.index).sort_values(["sisa_hari", "_persen"])
        return pd.concat([murah_banyak, cadangan], ignore_index=True)

    # Default / diskon / stok mana yang dijual dulu: utamakan sisa hari pendek & penjualan lambat
    urut_mendesak = sub[sub["sisa_hari"] <= batas_hari].sort_values(["sisa_hari", "_persen"])
    sisa_pool = sub[sub["sisa_hari"] > batas_hari].sort_values(["sisa_hari", "_persen"])
    return pd.concat([urut_mendesak, sisa_pool], ignore_index=True)


def _jawab_rekomendasi(pesan, t, df, rekomendasi_fn, riwayat=None):
    sub, info = saring_produk(df, t)
    sub = sub[(sub["sisa_hari"] >= 0) & (sub["current_stock"] > 0)]
    if sub.empty:
        return {
            "reply": "Tidak ada produk dengan stok aktif yang bisa diberi rekomendasi tindakan saat ini.",
            "intent": "rekomendasi", "source": "rule", "data": [], "summary": None, "warning": None,
        }

    jumlah = ambil_jumlah(t, default=JUMLAH_REKOMENDASI)
    target_diskon = ambil_target_diskon(t)
    target_tindakan = ambil_target_tindakan(t)
    ada_waktu = _ada_batas_waktu(t)
    batas_hari = ambil_batas_hari(t) if ada_waktu else HARI_MENDESAK

    urut = _urutkan_kandidat_rekomendasi(sub, target_tindakan, batas_hari)

    # Kalau user tanya "produk"/"barang" (bukan "batch"), ambil 1 batch paling relevan per produk
    if "batch" not in t:
        urut = urut.drop_duplicates(subset=["product_id"], keep="first")

    # Ambil kandidat lebih luas (maks 25 = 1 panggilan Gemini) bila ada filter tindakan/diskon spesifik
    perlu_pool_luas = target_diskon is not None or target_tindakan is not None
    batas_kandidat = min(25, max(jumlah * 4, 18)) if perlu_pool_luas else jumlah
    pilih = urut.head(batas_kandidat)
    baris = _baris_batch(pilih)

    peringatan_rek = None
    berhasil_rek = False
    if rekomendasi_fn is None:
        peringatan_rek = "Model klasifikasi belum dimuat, jadi rekomendasi dihitung dari data stok dan sisa hari."
    else:
        items = [
            {k: b[k] for k in ("product_id", "batch_id", "category", "unit_price",
                               "current_stock", "quantity_sold", "days_until_expiry")}
            | {"initial_stock": int(p)}
            for b, p in zip(baris, pilih["initial_stock"])
        ]
        try:
            hasil_rek = rekomendasi_fn(items)
            peta = {(h["product_id"], h["batch_id"]): h for h in hasil_rek}
            for b in baris:
                h = peta.get((b["product_id"], b["batch_id"]))
                if h:
                    berhasil_rek = True
                    b.update({k: h[k] for k in (
                        "priority_label", "priority_source", "probability",
                        "tindakan", "tindakan_label", "diskon_persen", "alasan",
                    )})
        except LayananAIError as e:
            peringatan_rek = f"Rekomendasi tindakan tidak tersedia ({e.kode})."
        except Exception:
            peringatan_rek = "Rekomendasi tindakan gagal diproses."

    catatan_list = []
    if info["ada_filter"]:
        catatan_list.append("Sudah disaring sesuai produk/kategori yang disebut pengguna.")

    mendesak_dalam_batas = int((sub["sisa_hari"] <= batas_hari).sum())
    if ada_waktu and target_tindakan in (None, "diskon") and mendesak_dalam_batas < jumlah:
        catatan_list.append(
            f"Ada {mendesak_dalam_batas} batch yang kedaluwarsa dalam {batas_hari} hari; "
            "sisanya dilengkapi dari stok lain yang paling mendesak."
        )

    if berhasil_rek and target_diskon is not None:
        ada_diskon = [b for b in baris if b.get("diskon_persen")]
        tepat = [b for b in ada_diskon if b.get("diskon_persen") == target_diskon]
        if len(tepat) >= jumlah:
            baris = tepat[:jumlah]
            catatan_list.append(f"Menampilkan {len(baris)} produk yang direkomendasikan diskon tepat {target_diskon}%.")
        elif ada_diskon:
            urut_diskon = sorted(
                ada_diskon,
                key=lambda b: (0 if b["diskon_persen"] == target_diskon else 1,
                               abs(b["diskon_persen"] - target_diskon),
                               b["days_until_expiry"]),
            )
            baris = urut_diskon[:jumlah]
            if tepat:
                catatan_list.append(
                    f"Ada {len(tepat)} produk dengan rekomendasi diskon tepat {target_diskon}%, "
                    f"dan dilengkapi opsi diskon paling mendekati {target_diskon}% agar genap {len(baris)} produk."
                )
            else:
                catatan_list.append(
                    f"Belum ada produk yang persis direkomendasikan diskon {target_diskon}%; "
                    "menampilkan produk yang paling cocok didiskon dengan persentase terdekat."
                )
        else:
            baris = baris[:jumlah]
            catatan_list.append(
                f"Belum ada produk yang direkomendasikan diskon {target_diskon}% saat ini; "
                "menampilkan produk yang paling perlu diprioritaskan penjualannya."
            )
    elif berhasil_rek and target_tindakan is not None:
        cocok_aksi = [b for b in baris if b.get("tindakan") == target_tindakan]
        if len(cocok_aksi) >= jumlah:
            baris = cocok_aksi[:jumlah]
            catatan_list.append(f"Menampilkan produk yang direkomendasikan untuk tindakan '{target_tindakan}'.")
        elif cocok_aksi:
            sisa_kandidat = [b for b in baris if b.get("tindakan") != target_tindakan]
            if target_tindakan == "bundling":
                sisa_kandidat.sort(key=lambda b: (b.get("priority_label") != "prioritas", b["days_until_expiry"] <= 7))
            baris = (cocok_aksi + sisa_kandidat)[:jumlah]
            catatan_list.append(
                f"Menampilkan {len(cocok_aksi)} produk dengan rekomendasi utama '{target_tindakan}', "
                "dilengkapi kandidat terdekat lainnya."
            )
        else:
            if target_tindakan == "bundling":
                kandidat_bundling = [
                    b for b in baris
                    if b["category"].strip().lower() not in KATEGORI_LANGSUNG_DISKON and b["days_until_expiry"] > 7
                ]
                baris = (kandidat_bundling or baris)[:jumlah]
                catatan_list.append(
                    "Model memberi tindakan alternatif pada kandidat ini, namun produk-produk berikut paling "
                    "potensial dipertimbangkan untuk paket bundling karena masa simpannya masih cukup (> 7 hari) dan stoknya masih banyak."
                )
            else:
                baris = baris[:jumlah]
                catatan_list.append(
                    f"Saat ini belum ada batch dengan tindakan persis '{target_tindakan}'; "
                    "menampilkan kandidat terdekat beserta tindakan yang disarankan."
                )
    else:
        # Pertanyaan umum seperti "Stok mana yang perlu dijual dulu?" -> utamakan yang berstatus prioritas
        if berhasil_rek:
            baris = sorted(
                baris,
                key=lambda b: (b.get("priority_label") != "prioritas", b["days_until_expiry"], -b["current_stock"]),
            )
        baris = baris[:jumlah]

    ringkasan = {
        "requested_count": int(jumlah),
        "shown": int(len(baris)),
        "target_action": target_tindakan,
        "target_discount_percent": target_diskon,
        "window_days": int(batas_hari) if ada_waktu else None,
        "total_candidates_checked": int(len(pilih)),
    }
    if target_tindakan == "bundling":
        agg_laris = _per_produk(df).sort_values(["total_sold", "product_name"], ascending=[False, True]).head(3)
        ringkasan["pasangan_terlaris"] = [
            {"product_name": str(r.product_name), "category": str(r.category), "total_sold": int(r.total_sold)}
            for r in agg_laris.itertuples()
        ]

    catatan = " ".join(catatan_list) if catatan_list else None
    hasil = _hasil("rekomendasi", baris, ringkasan, kosong=not baris, catatan=catatan)

    jawaban, sumber, peringatan_ai = _susun(pesan, hasil, riwayat=riwayat)
    peringatan = " ".join(p for p in (peringatan_rek, peringatan_ai) if p) or None
    if sumber == "rule" and berhasil_rek:
        sumber = "ai"

    return {
        "reply": jawaban,
        "intent": "rekomendasi",
        "source": sumber,
        "data": baris,
        "summary": ringkasan,
        "warning": peringatan,
    }


# fungsi utama

def _tetap(intent, teks):
    return {"reply": teks, "intent": intent, "source": "rule", "data": [],
            "summary": None, "warning": None}


def _pesan_user_terakhir(riwayat):
    for r in reversed(riwayat or []):
        if isinstance(r, dict) and r.get("role") == "user" and isinstance(r.get("content"), str):
            return r["content"][:BATAS_PESAN]
    return ""


def buat_jawaban(pesan, riwayat, data_stok, rekomendasi_fn=None, hari_ini=None):
    """Jawaban chatbot untuk satu pesan. Hasilnya dict siap dikirim sebagai JSON."""
    t = _bersih(pesan)
    intent = deteksi_intent(t)

    if intent is None and _sapaan(t):
        return _tetap("sapaan", PESAN_SAPAAN)

    df = None
    if intent is None:
        lanjutan = _adalah_lanjutan(t)
        if lanjutan:
            sebelumnya = _pesan_user_terakhir(riwayat)
            if sebelumnya and deteksi_intent(_bersih(sebelumnya)) not in (
                None, "luar_konteks", "medis", "transaksi"
            ):
                gabungan = _bersih(sebelumnya + " " + pesan)
                intent_gabungan = deteksi_intent(gabungan)
                if intent_gabungan not in (None, "luar_konteks", "medis", "transaksi"):
                    intent = intent_gabungan
                    t = gabungan

        if intent is None and not lanjutan:
            df = data_stok.tabel(hari_ini)
            _, info_produk = saring_produk(df, t)
            if info_produk["ada_filter"]:
                intent = "stok"

    if intent is None:
        return _tetap("tidak_dipahami", PESAN_BANTUAN)
    if intent == "luar_konteks":
        return _tetap("luar_konteks", PESAN_LUAR_KONTEKS)
    if intent == "transaksi":
        return _tetap("transaksi", PESAN_TRANSAKSI)
    if intent == "medis":
        return _tetap("medis", PESAN_MEDIS)

    if df is None:
        df = data_stok.tabel(hari_ini)

    if intent == "rekomendasi":
        return _jawab_rekomendasi(pesan, t, df, rekomendasi_fn, riwayat=riwayat)

    hasil = hitung(intent, df, t)
    jawaban, sumber, peringatan = _susun(pesan, hasil, riwayat=riwayat)
    return {
        "reply": jawaban,
        "intent": intent,
        "source": sumber,
        "data": hasil["baris"],
        "summary": hasil["ringkasan"],
        "warning": peringatan,
    }
