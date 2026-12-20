import json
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
MAKS_RIWAYAT_AI = 4        # jumlah pesan riwayat terakhir yang dikirim ke Gemini

KOLOM_WAJIB = ["product_id", "batch_id", "product_name", "category",
               "unit_price", "initial_stock", "quantity_sold", "current_stock"]
KOLOM_ANGKA = ["unit_price", "initial_stock", "quantity_sold", "current_stock"]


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

        df = self._tabel.copy()
        if "_kedaluwarsa" in df.columns:
            sisa = (df["_kedaluwarsa"] - pd.Timestamp(hari_ini or date.today())).dt.days
            if "days_until_expiry" in df.columns:
                sisa = sisa.fillna(pd.to_numeric(df["days_until_expiry"], errors="coerce"))
        else:
            sisa = pd.to_numeric(df["days_until_expiry"], errors="coerce")
        df["sisa_hari"] = sisa
        df = df.dropna(subset=["sisa_hari"]).copy()
        df["sisa_hari"] = df["sisa_hari"].astype(int)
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
    "stok", "stock", "restock", "batch", "gudang", "inventaris", "inventory",
    "persediaan", "kedaluwarsa", "kadaluwarsa", "kadaluarsa", "kedaluarsa",
    "expired", "expire", "exp", "terlaris", "paling laku", "paling laris",
    "best seller", "bestseller", "lambat terjual", "kurang laku", "tidak laku",
    "belum laku", "slow moving", "bundling", "cuci gudang", "royal petcare",
    "petcare", "petshop", "pet shop", "prioritas penjualan", "tahan restock",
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
KATA_REKOMENDASI = [
    "rekomendasi", "saran", "tindakan", "sebaiknya", "harus diapakan",
    "apa yang harus", "perlu dilakukan", "diskon", "promo", "prioritas",
    "didahulukan", "dijual duluan", "dijual lebih dulu", "segera dijual",
    "bundling", "cuci gudang", "strategi", "fokus jual", "cocok dijual",
    "layak dijual", "bagusnya dijual", "enaknya dijual", "potongan harga",
    "obral", "habiskan",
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
KATA_STOK = ["stok", "stock", "sisa", "tersedia", "jumlah", "harga"]
KATA_UMUM_TOKO = [
    "kondisi", "ringkasan", "rangkuman", "laporan", "performa", "evaluasi",
    "jualan", "penjualan", "perhatian", "aman", "overview", "summary",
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
    "nggak", "belum", "top", "fokus", "perhatian", "sebesar", "sekitar",
}
STOPWORD = set(KATA_UMUM)
for _daftar in (KATA_TRANSAKSI, KATA_MEDIS, KATA_REKOMENDASI, KATA_KEDALUWARSA,
                KATA_TERLARIS, KATA_LAMBAT, KATA_STOK, KATA_UMUM_TOKO):
    for _frasa in _daftar:
        STOPWORD.update(re.findall(r"[a-z0-9]+", _frasa))

PESAN_LUAR_KONTEKS = (
    "Maaf, pertanyaan tersebut di luar konteks usaha Royal PetCare. "
    "Saya hanya dapat membantu informasi persediaan, seperti stok produk, "
    "tanggal kedaluwarsa, produk terlaris atau lambat terjual, serta rekomendasi promo dan diskon."
)
PESAN_BANTUAN = (
    "Maaf, saya hanya dapat membantu pertanyaan seputar persediaan dan stok Royal PetCare. "
    "Untuk pertanyaan tersebut, saya belum bisa membantu. Kamu bisa menanyakan, misalnya:\n"
    "- \"Berapa stok Unicat kaleng?\"\n"
    "- \"Produk apa yang mendekati kedaluwarsa minggu ini?\"\n"
    "- \"Berikan 3 produk yang cocok didiskon 30% minggu ini\"\n"
    "- \"Produk terlaris dan yang paling lambat terjual\"\n"
    "- \"Gimana kondisi stok toko saat ini?\""
)
PESAN_SAPAAN = (
    "Halo! Saya asisten persediaan Royal PetCare. Kamu bisa tanya soal stok, "
    "produk mendekati kedaluwarsa, produk terlaris, stok lambat terjual, atau "
    "minta rekomendasi promo dan diskon."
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


def deteksi_intent(t):
    """Menebak jenis pertanyaan dari kata kunci batas kata. Hasilnya None kalau tidak dikenali."""
    if _ada(t, KATA_TRANSAKSI):
        return "transaksi"

    ada_inv_kuat = _ada(t, KATA_INVENTARIS_KUAT)
    if _ada(t, KATA_MEDIS) and not ada_inv_kuat and not _ada(t, KATA_STOK + KATA_KEDALUWARSA):
        return "medis"

    if _ada(t, KATA_LUAR_KONTEKS) and not ada_inv_kuat:
        return "luar_konteks"

    if _ada(t, KATA_REKOMENDASI):
        return "rekomendasi"
    if _ada(t, KATA_KEDALUWARSA):
        return "kedaluwarsa"
    if _ada(t, KATA_TERLARIS):
        return "terlaris"
    if _ada(t, KATA_LAMBAT):
        return "lambat"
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
    m = re.search(r"(?:diskon|potongan|promo)\s*(?:sebesar|sekitar|sampai|hingga)?\s*(\d+)\s*%?", t)
    if not m and ("diskon" in t or "promo" in t or "potongan" in t):
        m = re.search(r"(\d+)\s*(?:%|persen)", t)
    return int(m.group(1)) if m else None


def saring_produk(df, t):
    """Menyaring tabel berdasarkan kategori dan nama produk yang disebut di pertanyaan."""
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
    cocok = [w for w in kata if nama.str.contains(w, regex=False).any()]
    tak_dikenal = [w for w in kata if w not in cocok]
    if cocok:
        skor = sum(nama.str.contains(w, regex=False).astype(int) for w in cocok)
        hasil = hasil[skor == skor.max()]

    return hasil, {"ada_filter": bool(kategori_cocok or cocok), "tak_dikenal": tak_dikenal}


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
    return {
        "total_batches": int(len(df)),
        "total_products": int(df["product_id"].nunique()),
        "total_stock": int(df["current_stock"].sum()),
        "stock_value": int((df["current_stock"] * df["unit_price"]).sum()),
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


def _baris_produk(agg):
    return [{
        "product_id": str(r.product_id),
        "product_name": str(r.product_name),
        "category": str(r.category),
        "total_sold": int(r.total_sold),
        "current_stock": int(r.current_stock),
        "sold_percent": float(r.sold_percent),
    } for r in agg.itertuples()]


def _hasil(intent, baris, ringkasan, kosong=False, catatan=None):
    return {"intent": intent, "baris": baris, "ringkasan": ringkasan,
            "kosong": kosong, "catatan": catatan}


def _hitung_stok(df, t):
    sub, info = saring_produk(df, t)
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


def _hitung_umum(df, t):
    """Snapshot ringkas toko untuk menjawab pertanyaan umum secara luwes."""
    sub, info = saring_produk(df, t)
    aktif = sub[sub["current_stock"] > 0]
    segera_exp = aktif[(aktif["sisa_hari"] >= 0) & (aktif["sisa_hari"] <= HARI_DEFAULT)].sort_values("sisa_hari")
    agg = _per_produk(sub)
    terlaris = agg.sort_values(["total_sold", "product_name"], ascending=[False, True]).head(3)
    lambat = agg[agg["current_stock"] > 0].sort_values(
        ["sold_percent", "current_stock"], ascending=[True, False]).head(3)

    ringkasan = _ringkasan(sub)
    ringkasan["already_expired_batches_with_stock"] = int((aktif["sisa_hari"] < 0).sum())
    ringkasan["near_expiry_30d_batches"] = int(len(segera_exp))
    ringkasan["top_selling"] = _baris_produk(terlaris)
    ringkasan["slow_moving"] = _baris_produk(lambat)

    catatan = None
    if info["ada_filter"]:
        catatan = "Data disaring sesuai kategori/produk yang disebut di pertanyaan."
    return _hasil("umum", _baris_batch(segera_exp.head(5)), ringkasan, catatan=catatan)


def hitung(intent, df, t):
    if intent == "stok":
        return _hitung_stok(df, t)
    if intent == "kedaluwarsa":
        return _hitung_kedaluwarsa(df, t)
    if intent == "terlaris":
        return _hitung_terlaris(df, t)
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
            return "Tidak ada produk dengan stok yang masih bisa diberi rekomendasi tindakan."
        pembuka = hasil["catatan"] or f"Berikut {len(baris)} produk yang direkomendasikan untuk diprioritaskan:"
        teks = [pembuka]
        for b in baris:
            kepala = (f"- {b['product_name']} (batch {b['batch_id']}, "
                      f"{_teks_hari(b['days_until_expiry'])}, stok {b['current_stock']})")
            if "tindakan" in b:
                tindakan = b["tindakan_label"] + (f" {b['diskon_persen']}%" if b.get("diskon_persen") else "")
                teks.append(f"{kepala}: {tindakan}. {b.get('alasan', '')}".strip())
            else:
                teks.append(kepala + ": perlu diprioritaskan penjualannya.")
        return "\n".join(teks)

    if intent == "umum":
        return (
            f"Saat ini tersedia {r['total_stock']} unit dari {r['total_products']} produk "
            f"({r['total_batches']} batch) dengan nilai stok {rupiah(r['stock_value'])}. "
            f"Ada {r['near_expiry_30d_batches']} batch mendekati kedaluwarsa dalam 30 hari "
            f"dan {r['already_expired_batches_with_stock']} batch yang sudah kedaluwarsa."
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
Kamu menerima pertanyaan karyawan, riwayat chat singkat (jika ada), serta "data", "ringkasan", dan "catatan" yang sudah dihitung sistem.

Aturan:
1. Jawab langsung dan luwes sesuai maksud pertanyaan pengguna (misalnya rekomendasi jual minggu ini, promo, target diskon, jumlah produk yang diminta, atau ringkasan kondisi toko).
2. Gunakan HANYA fakta, nama produk, dan angka yang ada di "data", "ringkasan", "catatan", atau "pertanyaan". Jangan mengarang angka, produk, persentase diskon baru, atau menghitung ulang.
3. Jika pengguna meminta kriteria spesifik (seperti diskon 30% atau masa kedaluwarsa 7 hari) dan "catatan" menyatakan tidak ada yang persis cocok, sampaikan dengan jujur lalu jelaskan opsi terdekat dari "data".
4. Bahasa Indonesia yang natural, ramah, dan ringkas seperti rekan kerja (tidak kaku). Gunakan poin "-" jika menampilkan beberapa produk, lengkap dengan alasan singkat (sisa hari, stok, dan tindakan/diskon jika tersedia).
5. Jawab HANYA pertanyaan seputar persediaan dan operasional stok Royal PetCare. Tolak dengan sopan pertanyaan di luar konteks usaha (seperti cuaca, politik, hiburan, kuliner/resep masakan, tugas sekolah, pemrograman, investasi, atau hal pribadi), saran medis/diagnosis/resep/pengobatan hewan, serta pemesanan/pembayaran/pengiriman.
6. Jawab hanya dengan JSON valid tanpa teks lain: {"jawaban": "..."}"""


def _angka(teks):
    return {re.sub(r"\D", "", a) for a in re.findall(r"\d[\d.,]*", teks)} - {""}


def jawaban_aman(jawaban, sumber):
    """Menolak jawaban AI yang memuat angka (selain 0 sampai 10) yang tidak ada di data."""
    diizinkan = _angka(sumber)
    for a in _angka(jawaban):
        if a in diizinkan:
            continue
        if len(a) <= 2 and int(a) <= 10:
            continue
        return False
    return True


def _ringkas_riwayat(riwayat):
    hasil = []
    for r in (riwayat or [])[-MAKS_RIWAYAT_AI:]:
        if isinstance(r, dict) and r.get("role") in ("user", "assistant") and isinstance(r.get("content"), str):
            hasil.append({"role": r["role"], "content": r["content"][:250]})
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
    jawaban = jawaban.strip()[:1500]
    if not jawaban_aman(jawaban, isi):
        raise LayananAIError("JAWABAN_AI_DITOLAK",
                             "Jawaban AI memuat angka yang tidak ada di data.", 502)
    return jawaban


def _susun(pesan, hasil, riwayat=None):
    jawaban = jawaban_standar(hasil)
    # Ringkasan stok umum / pencarian kosong dijawab langsung tanpa memanggil Gemini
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
    ada_waktu = _ada_batas_waktu(t)
    batas_hari = ambil_batas_hari(t) if ada_waktu else HARI_MENDESAK

    awal = sub["initial_stock"].where(sub["initial_stock"] > 0)
    sub = sub.assign(_persen=(sub["quantity_sold"] / awal).fillna(0))

    # Urutkan dari yang paling mendesak (sisa hari pendek & penjualan lambat)
    urut_mendesak = sub[sub["sisa_hari"] <= batas_hari].sort_values(["sisa_hari", "_persen"])
    sisa_pool = sub[sub["sisa_hari"] > batas_hari].sort_values(["sisa_hari", "_persen"])
    urut = pd.concat([urut_mendesak, sisa_pool], ignore_index=True)

    # Kalau user tanya "produk" (bukan "batch"), ambil 1 batch paling mendesak per produk
    if "batch" not in t:
        urut = urut.drop_duplicates(subset=["product_id"], keep="first")

    # Ambil kandidat lebih banyak saat ada filter target diskon agar peluang cocok tinggi
    batas_kandidat = max(jumlah * 3, 15) if target_diskon is not None else jumlah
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
    if ada_waktu and len(urut_mendesak) < jumlah:
        catatan_list.append(
            f"Hanya ada {len(urut_mendesak)} batch yang kedaluwarsa dalam {batas_hari} hari; "
            "sisanya dilengkapi dari produk lain yang paling mendesak atau lambat terjual."
        )

    if target_diskon is not None and berhasil_rek:
        cocok = [b for b in baris if b.get("diskon_persen") == target_diskon]
        if cocok:
            baris = cocok[:jumlah]
            catatan_list.append(f"Menampilkan produk yang direkomendasikan diskon tepat {target_diskon}%.")
        else:
            ada_diskon = [b for b in baris if b.get("diskon_persen")]
            if ada_diskon:
                baris = sorted(
                    ada_diskon, key=lambda b: (abs(b["diskon_persen"] - target_diskon), b["days_until_expiry"])
                )[:jumlah]
                catatan_list.append(
                    f"Tidak ada produk yang direkomendasikan tepat diskon {target_diskon}%. "
                    "Data berisi produk dengan rekomendasi diskon terdekat."
                )
            else:
                baris = baris[:jumlah]
                catatan_list.append(
                    f"Tidak ada produk yang cocok diberi diskon {target_diskon}% saat ini. "
                    "Data berisi produk yang paling perlu diprioritaskan."
                )
    else:
        baris = baris[:jumlah]

    ringkasan = {
        "requested_count": int(jumlah),
        "shown": int(len(baris)),
        "target_discount_percent": target_diskon,
        "window_days": int(batas_hari) if ada_waktu else None,
        "total_candidates_checked": int(len(pilih)),
    }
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