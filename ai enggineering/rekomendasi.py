"""
Logika rekomendasi tindakan untuk produk yang sudah diklasifikasi.

app.py hanya mengurus API. Semua urusan "AI berpikir" ada di file ini:
1. Tentukan tindakan apa saja yang boleh untuk tiap produk (aturan bisnis).
2. Tanya Gemini untuk memilih tindakan dan menulis alasannya.
3. Periksa jawaban Gemini. Kalau melanggar aturan, diganti dengan tindakan aman.
"""
import json
import os

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# Nama model bisa diganti lewat GEMINI_MODEL di file .env
MODEL_DEFAULT = "gemini-3.5-flash"
UKURAN_KELOMPOK = 25   # jumlah produk dalam satu kali panggilan Gemini
DISKON_MAKS = 50       # batas diskon dari Royal PetCare (persen)

# Aturan kedaluwarsa: batch yang tinggal sedikit hari tetapi stoknya masih banyak
# selalu dianggap prioritas, apa pun kata model.
HARI_PRIORITAS = 7         # sisa hari paling banyak
RASIO_STOK_BANYAK = 0.3    # stok sekarang minimal 30% dari stok awal dianggap masih banyak

NAMA_TINDAKAN = {
    "diskon": "Beri diskon",
    "beli_1_gratis_1": "Beli 1 gratis 1",
    "bundling": "Jual dalam paket bundling",
    "tampil_paling_atas": "Tampilkan di posisi paling atas",
    "promosi_digital": "Promosikan lewat WhatsApp, Instagram, TikTok, atau Grab",
    "tarik_dari_penjualan": "Tarik dari penjualan",
    "pertahankan": "Pertahankan, tidak perlu tindakan",
    "tahan_restock": "Tahan restock",
    "restock": "Tambah stok (restock)",
}

TINDAKAN_PRIORITAS = ["diskon", "beli_1_gratis_1", "bundling", "tampil_paling_atas", "promosi_digital"]
TINDAKAN_BIASA = ["pertahankan", "tahan_restock", "restock"]

# Kategori ini langsung diberi diskon sejak jauh hari kalau diperkirakan kurang laku
KATEGORI_LANGSUNG_DISKON = {"vitamin & suplemen", "perawatan"}

PETUNJUK = """Kamu adalah asisten pengelola stok untuk Royal PetCare, pet shop di Banda Aceh yang menjual makanan, snack, susu, vitamin, dan produk perawatan hewan.
Setiap produk sudah diklasifikasi oleh model: perlu dijual lebih dulu (prioritas) atau tidak. Tugasmu memilih satu tindakan yang paling tepat untuk setiap produk.

Arti tindakan:
- diskon: potong harga.
- beli_1_gratis_1: beli satu dapat satu, cocok untuk kemasan kecil dengan stok banyak.
- bundling: dijual satu paket dengan produk lain yang laris.
- tampil_paling_atas: ditaruh di rak depan atau urutan teratas di website.
- promosi_digital: diumumkan lewat WhatsApp, Instagram, TikTok, atau Grab.
- pertahankan: tidak perlu tindakan.
- tahan_restock: jangan tambah stok dulu.
- restock: tambah stok karena produk laris dan stok menipis.

Cara menimbang (lakukan untuk setiap produk sebelum memilih):
- Waktu: berapa hari lagi sebelum kedaluwarsa, dan apakah tindakan itu sempat bekerja?
- Beban stok: lihat rasio_sisa_persen dan nilai_stok_rupiah. Makin besar, makin perlu tindakan.
- Laju jual: lihat rasio_terjual_persen. Makin rendah, makin lambat produk bergerak.
- Harga: murah atau mahal bagi pembeli.
Bandingkan minimal dua tindakan yang masuk akal, lalu pilih yang paling sedikit mengorbankan margin tetapi masih sempat menghabiskan stok.

Sifat tiap tindakan (bahan pertimbangan, bukan rumus kaku):
- diskon: paling cepat menggerakkan stok, tetapi mengorbankan margin dan membuat pelanggan terbiasa menunggu potongan harga. Pilih kalau waktu sempit atau tindakan yang lebih murah tidak akan sempat bekerja.
- beli_1_gratis_1: efeknya setara diskon sekitar 50% dan stok keluar dua kali lebih cepat per transaksi. Masuk akal untuk kemasan murah dengan stok sangat banyak. Terlalu mahal untuk produk berharga tinggi atau stok sedikit.
- bundling: menaikkan nilai belanja tanpa menurunkan harga satuan. Butuh waktu menyiapkan paket dan pasangan produk yang laris, jadi cocok untuk harga menengah ke atas dengan waktu yang masih cukup. Tidak cocok kalau sudah mendesak.
- tampil_paling_atas: gratis dan tidak mengurangi margin. Cocok kalau waktu masih panjang dan stok belum darurat. Efeknya pelan.
- promosi_digital: biaya kecil dan menjangkau pembeli baru. Butuh beberapa hari agar terasa, cocok untuk produk bernilai tinggi atau yang kurang dikenal.
- pertahankan: penjualan dan stok wajar, tidak ada yang perlu diubah.
- tahan_restock: penjualan lambat dan stok masih banyak, menambah stok hanya memperbesar risiko kedaluwarsa.
- restock: produk laris, stok hampir habis, dan masa kedaluwarsa masih panjang.

Prinsip memilih:
- Makin mendesak waktunya, makin agresif tindakannya. Urutan dari ringan ke agresif: tampil_paling_atas / promosi_digital, bundling, beli_1_gratis_1, diskon.
- Diskon bukan jawaban otomatis. Kalau sisa hari masih panjang, coba tindakan yang lebih ringan dulu.
- Kalau beberapa tindakan sama cocok, pilih yang paling sedikit mengorbankan margin.
- Untuk produk bukan prioritas, bandingkan rasio_terjual_persen dan rasio_sisa_persen untuk memilih antara pertahankan, tahan_restock, dan restock.

Contoh penalaran (hanya ilustrasi gaya berpikir, jangan disalin mentah):
- Snack Rp12.000, stok 170 dari 200, sisa 20 hari -> beli_1_gratis_1, karena murah dan menumpuk sehingga diskon biasa terlalu lambat menghabiskan 170 unit.
- Makanan Rp85.000, stok 65, sisa 30 hari -> bundling, karena harga tinggi dan waktu cukup untuk menyiapkan paket, sedangkan diskon langsung terlalu merugikan margin.
- Makanan Rp60.000, stok 60 dari 100, sisa 40 hari -> tampil_paling_atas, karena belum darurat dan visibilitas bisa dinaikkan tanpa biaya.
- Makanan Rp120.000, stok 50, sisa 18 hari -> promosi_digital, karena nilai stok besar dan perlu dikenalkan ke pembeli baru selagi masih ada waktu.
- Susu Rp15.000, stok 40, sisa 4 hari -> diskon, karena waktu tidak cukup untuk tindakan lain.

Aturan:
1. Pilih tindakan hanya dari "tindakan_yang_boleh" milik produk itu.
2. Kalau tindakannya "diskon", isi "diskon_persen" dengan angka bulat di dalam "rentang_diskon_persen". Makin dekat tanggal kedaluwarsa dan makin banyak stok tersisa, makin besar diskonnya. Kalau bukan diskon, isi null.
3. "alasan" ditulis dalam Bahasa Indonesia yang sederhana, 1 sampai 2 kalimat, dan menyebut angka dari data (sisa hari, stok, jumlah terjual). Kalau bukan diskon, sebutkan singkat kenapa diskon tidak dipilih.
4. Jangan mengarang data yang tidak ada. Jangan memberi saran medis atau pengobatan hewan.
5. Jawab hanya dengan JSON array tanpa teks lain, dengan bentuk:
[{"no": 0, "tindakan": "diskon", "diskon_persen": 20, "alasan": "..."}]
"""

class LayananAIError(Exception):
    """Dipakai kalau Gemini gagal dipanggil atau jawabannya tidak bisa dibaca."""

    def __init__(self, kode, pesan, status_http):
        super().__init__(pesan)
        self.kode = kode
        self.pesan = pesan
        self.status_http = status_http


# aturan bisnis

def wajib_prioritas(item):
    """True kalau batch tinggal HARI_PRIORITAS hari atau kurang dan stoknya masih banyak."""
    awal = item["initial_stock"]
    if awal <= 0:
        return False
    return (0 <= item["days_until_expiry"] <= HARI_PRIORITAS
            and item["current_stock"] / awal >= RASIO_STOK_BANYAK)


def rentang_diskon(sisa_hari):
    """Batas diskon (bawah, atas) menurut sisa hari. Angka sementara, boleh diubah."""
    if sisa_hari <= 7:
        bawah, atas = 30, 50
    elif sisa_hari <= 30:
        bawah, atas = 10, 25
    else:
        bawah, atas = 5, 15
    return bawah, min(atas, DISKON_MAKS)


def tindakan_boleh(item, hasil):
    if item["days_until_expiry"] < 0:
        return ["tarik_dari_penjualan"]
    if not hasil["priority_sale_flag"]:
        return list(TINDAKAN_BIASA)
    if item["category"].strip().lower() in KATEGORI_LANGSUNG_DISKON:
        return ["diskon"]
    return list(TINDAKAN_PRIORITAS)


def tindakan_cadangan(hasil):
    return "diskon" if hasil["priority_sale_flag"] else "pertahankan"


def alasan_standar(tindakan, item, persen):
    sisa = int(item["days_until_expiry"])
    stok = int(item["current_stock"])
    if tindakan == "diskon":
        return (f"Produk diperkirakan kurang laku, stok masih {stok} dan sisa {sisa} hari "
                f"sebelum kedaluwarsa, jadi diberi diskon {persen}% agar cepat terjual.")
    if tindakan == "pertahankan":
        return f"Penjualan produk diperkirakan wajar, tidak perlu tindakan khusus. Stok {stok}, sisa {sisa} hari."
    return (f"Tindakan '{NAMA_TINDAKAN[tindakan].lower()}' disarankan berdasarkan status prioritas, "
            f"stok {stok}, dan sisa {sisa} hari.")


def angka_bulat(nilai):
    if isinstance(nilai, bool):
        return None
    try:
        return int(round(float(nilai)))
    except (TypeError, ValueError):
        return None


# Gemini

def ubah_error(e):
    kode = getattr(e, "code", None)
    teks = str(e).lower()
    nama = type(e).__name__.lower()

    if kode == 429 or "resource_exhausted" in teks or "quota" in teks:
        return LayananAIError("KUOTA_HABIS",
                              "Kuota Gemini habis atau terlalu banyak permintaan. Coba lagi beberapa saat lagi.", 429)
    if "api key" in teks or "api_key" in teks or kode in (401, 403):
        return LayananAIError("API_KEY_BERMASALAH",
                              "API key Gemini tidak valid atau tidak punya akses. Periksa GEMINI_API_KEY di server AI.", 502)
    if kode == 404:
        return LayananAIError("MODEL_TIDAK_ADA",
                              "Model Gemini tidak ditemukan. Periksa GEMINI_MODEL di server AI.", 502)
    if kode == 504 or "timeout" in nama or "timed out" in teks or "timeout" in teks:
        return LayananAIError("GEMINI_LAMBAT", "Gemini terlalu lama menjawab. Coba lagi nanti.", 504)
    return LayananAIError("GEMINI_GAGAL", "Layanan Gemini sedang bermasalah. Coba lagi nanti.", 503)


def panggil_gemini(petunjuk, isi):
    kunci = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not kunci:
        raise LayananAIError("API_KEY_KOSONG", "GEMINI_API_KEY belum diatur di server AI.", 503)
    try:
        from google import genai
        from google.genai import types
    except ImportError:
        raise LayananAIError("LIBRARY_KOSONG",
                             "Library google-genai belum terpasang di server AI.", 503)

    model = os.environ.get("GEMINI_MODEL", MODEL_DEFAULT)
    try:
        client = genai.Client(api_key=kunci, http_options=types.HttpOptions(timeout=30000))  # milidetik
        respons = client.models.generate_content(
            model=model,
            contents=isi,
            config=types.GenerateContentConfig(
                system_instruction=petunjuk,
                response_mime_type="application/json",
                temperature=0.3,
            ),
        )
        return respons.text
    except Exception as e:
        raise ubah_error(e)


def baca_jawaban(teks):
    """Ubah teks jawaban Gemini menjadi dict {nomor: jawaban}."""
    teks = (teks or "").strip()
    if teks.startswith("```"):
        teks = teks.strip("`").strip()
        if teks.lower().startswith("json"):
            teks = teks[4:]
    try:
        data = json.loads(teks)
    except ValueError:
        raise LayananAIError("JAWABAN_AI_TIDAK_VALID",
                             "Jawaban dari AI tidak bisa dibaca. Coba lagi.", 502)
    if not isinstance(data, list):
        raise LayananAIError("JAWABAN_AI_TIDAK_VALID",
                             "Jawaban dari AI tidak sesuai format. Coba lagi.", 502)

    hasil = {}
    for d in data:
        if isinstance(d, dict):
            try:
                hasil[int(d["no"])] = d
            except (KeyError, TypeError, ValueError):
                pass
    return hasil


def tanya_gemini(kelompok):
    data = []
    for no, r in enumerate(kelompok):
        item, h = r["item"], r["hasil"]
        bawah, atas = rentang_diskon(item["days_until_expiry"])
        data.append({
            "no": no,
            "kategori": item["category"],
            "harga_satuan": item["unit_price"],
            "stok_awal": item["initial_stock"],
            "jumlah_terjual": item["quantity_sold"],
            "stok_sekarang": item["current_stock"],
            "sisa_hari_kedaluwarsa": item["days_until_expiry"],
            "status_prioritas": h["priority_label"],
            "keyakinan_model": h["probability"],
            "tindakan_yang_boleh": r["boleh"],
            "rentang_diskon_persen": [bawah, atas],
        })
    isi = "Data produk:\n" + json.dumps(data, ensure_ascii=False)
    return baca_jawaban(panggil_gemini(PETUNJUK, isi))


# hasil akhir

def susun_hasil(r):
    item, h, boleh, j = r["item"], r["hasil"], r["boleh"], r["jawaban"]
    sisa = item["days_until_expiry"]
    persen = None

    if sisa < 0:
        tindakan = "tarik_dari_penjualan"
        alasan = f"Produk sudah kedaluwarsa {int(abs(sisa))} hari yang lalu, jadi harus ditarik dari penjualan."
    else:
        j = j if isinstance(j, dict) else {}
        tindakan = j.get("tindakan")
        alasan = j.get("alasan")
        pakai_alasan_ai = True

        if tindakan not in boleh:
            tindakan = tindakan_cadangan(h)
            pakai_alasan_ai = False

        if tindakan == "diskon":
            persen_ai = angka_bulat(j.get("diskon_persen"))
            bawah, atas = rentang_diskon(sisa)
            persen = persen_ai if persen_ai is not None else (bawah + atas) // 2
            persen = max(bawah, min(persen, atas))
            if persen != persen_ai:
                pakai_alasan_ai = False

        if not pakai_alasan_ai or not isinstance(alasan, str) or not alasan.strip():
            alasan = alasan_standar(tindakan, item, persen)

    return {
        "product_id": h["product_id"],
        "batch_id": h["batch_id"],
        "priority_sale_flag": h["priority_sale_flag"],
        "priority_label": h["priority_label"],
        "priority_source": h.get("priority_source", "model"),
        "probability": h["probability"],
        "tindakan": tindakan,
        "tindakan_label": NAMA_TINDAKAN[tindakan],
        "diskon_persen": persen,
        "alasan": alasan.strip()[:400],
    }


def buat_rekomendasi(items, hasil_klasifikasi):
    """items = data dari backend, hasil_klasifikasi = hasil model untuk item yang sama."""
    rencana = []
    for item, h in zip(items, hasil_klasifikasi):
        rencana.append({"item": item, "hasil": h, "boleh": tindakan_boleh(item, h), "jawaban": None})

    # produk yang sudah kedaluwarsa tidak perlu ditanyakan ke AI
    perlu_ai = [r for r in rencana if r["item"]["days_until_expiry"] >= 0]
    for mulai in range(0, len(perlu_ai), UKURAN_KELOMPOK):
        kelompok = perlu_ai[mulai:mulai + UKURAN_KELOMPOK]
        jawaban = tanya_gemini(kelompok)
        for no, r in enumerate(kelompok):
            r["jawaban"] = jawaban.get(no)

    return [susun_hasil(r) for r in rencana]
