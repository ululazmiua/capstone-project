import csv
import json
import os
import subprocess
import sys
import tempfile
from datetime import date, timedelta

import chatbot
import rekomendasi
from app import MODEL_DEFAULT, create_app
from rekomendasi import LayananAIError

FOLDER = os.path.dirname(os.path.abspath(__file__))
os.chdir(FOLDER)

if os.path.exists(MODEL_DEFAULT):
    MODEL = MODEL_DEFAULT
else:
    MODEL = os.path.join(FOLDER, "contoh_model.joblib")
    if not os.path.exists(MODEL):
        subprocess.run([sys.executable, os.path.join(FOLDER, "buat_model_contoh.py")],
                       check=True, cwd=FOLDER)

# data uji: (product_id, nama, kategori, harga, batch, stok awal, terjual, sisa stok, sisa hari)
HARI_INI = date.today()
BARIS = [
    ("PRD001", "UNICAT KALENG ALL VARIAN", "Makanan Basah", 15000, "B1", 100, 80, 20, 10),
    ("PRD001", "UNICAT KALENG ALL VARIAN", "Makanan Basah", 15000, "B2", 100, 40, 60, 200),
    ("PRD002", "SNACK MEO CREAMY BONITO", "Snack", 6000, "B3", 50, 5, 45, 25),
    ("PRD003", "FISH O PLUS", "Vitamin & Suplemen", 40000, "B4", 40, 10, 30, 5),
    ("PRD004", "MEONG POUCH EXTRA TUNA KITTEN", "Makanan Basah", 6000, "B5", 60, 50, 10, 100),
    ("PRD005", "SUSU KITTEN MILK", "Susu", 30000, "B6", 30, 3, 27, 400),
    ("PRD006", "WHISKAS DRY ADULT", "Makanan Kering", 50000, "B7", 80, 60, 20, 60),
    ("PRD007", "SHAMPO ANTI KUTU", "Perawatan", 35000, "B8", 20, 2, 18, -5),
    ("PRD002", "SNACK MEO CREAMY BONITO", "Snack", 6000, "B9", 50, 50, 0, 3),
    ("PRD007", "SHAMPO ANTI KUTU", "Perawatan", 35000, "B10", 20, 18, 2, 500),
]
TOTAL_STOK = sum(b[7] for b in BARIS)

tmp = tempfile.mkdtemp()
CSV = os.path.join(tmp, "stok.csv")
with open(CSV, "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["batch_id", "product_id", "product_name", "category", "unit_price", "batch_number",
                "initial_stock", "quantity_sold", "current_stock", "entry_date", "expiry_date",
                "days_until_expiry", "status", "priority_sale_flag", "data_source"])
    for pid, nama, kat, harga, bid, awal, jual, sisa, hari in BARIS:
        w.writerow([bid, pid, nama, kat, harga, "X-" + bid, awal, jual, sisa, "2026-01-01",
                    (HARI_INI + timedelta(days=hari)).isoformat(), 0, "AMAN", False, "SINTETIS"])

# Gemini tiruan
panggilan = {"chat": 0, "rek": 0}
mode_chat = {"nilai": "baik"}


def gemini_chat_tiruan(petunjuk, isi):
    panggilan["chat"] += 1
    if mode_chat["nilai"] == "gagal":
        raise LayananAIError("KUOTA_HABIS", "Kuota habis", 429)
    if mode_chat["nilai"] == "rusak":
        return "ini bukan json"
    muatan = json.loads(isi.split("Data untuk menjawab:\n", 1)[1])
    if mode_chat["nilai"] == "ngarang":
        return json.dumps({"jawaban": "Ada 9999 batch."})
    r = muatan["ringkasan"]
    return json.dumps({"jawaban": f"Ada {r.get('total_batches', 0)} batch. (jawaban AI tiruan)"})


def gemini_rek_tiruan(petunjuk, isi):
    panggilan["rek"] += 1
    data = json.loads(isi.split("Data produk:\n", 1)[1])
    return json.dumps([{"no": d["no"], "tindakan": d["tindakan_yang_boleh"][0],
                        "diskon_persen": d["rentang_diskon_persen"][0],
                        "alasan": f"Uji, stok {d['stok_sekarang']}."} for d in data])


chatbot.panggil_gemini = gemini_chat_tiruan
rekomendasi.panggil_gemini = gemini_rek_tiruan

client = create_app(MODEL, CSV).test_client()
gagal = 0


def cek(nama, kondisi):
    global gagal
    print(("LULUS  " if kondisi else "GAGAL  ") + nama)
    if not kondisi:
        gagal += 1


def tanya(pesan, riwayat=None, klien=None):
    body = {"message": pesan}
    if riwayat is not None:
        body["history"] = riwayat
    r = (klien or client).post("/api/v1/chat", json=body)
    return r.status_code, r.get_json()


def reset():
    panggilan["chat"] = 0
    panggilan["rek"] = 0
    mode_chat["nilai"] = "baik"


# 1. stok
reset()
s, j = tanya("Berapa stok Unicat kaleng?")
cek("stok produk: 200, intent stok, jawaban dari AI", s == 200 and j["intent"] == "stok" and j["source"] == "ai")
cek("stok produk: dua batch Unicat, total stok 80",
    len(j["data"]) == 2 and j["summary"]["total_stock"] == 80)
cek("stok produk: data berisi kolom lengkap",
    set(j["data"][0]) == {"product_id", "batch_id", "product_name", "category", "unit_price",
                          "current_stock", "quantity_sold", "days_until_expiry"})

reset()
s, j = tanya("stok snack")
cek("stok kategori: Snack, 2 batch, total stok 45", len(j["data"]) == 2 and j["summary"]["total_stock"] == 45)

s, j = tanya("stok makanan basah")
cek("stok 'makanan basah': hanya kategori Makanan Basah", {b["category"] for b in j["data"]} == {"Makanan Basah"})

s, j = tanya("stok makanan")
cek("stok 'makanan': kedua kategori makanan",
    {b["category"] for b in j["data"]} == {"Makanan Basah", "Makanan Kering"})

reset()
s, j = tanya("Berapa total stok sekarang?")
cek("stok umum: total stok benar", s == 200 and str(TOTAL_STOK) in j["reply"] and j["data"] == [])
cek("stok umum: tidak memanggil Gemini", panggilan["chat"] == 0)

reset()
s, j = tanya("Berapa stok yang tersisa sekarang?")
cek("stok umum dengan kata turunan ('tersisa'): tetap dijawab total stok",
    s == 200 and str(TOTAL_STOK) in j["reply"] and "Tidak ada produk" not in j["reply"])

reset()
s, j = tanya("stok produk xyz123")
cek("produk tidak ada: dijawab tidak ditemukan, Gemini tidak dipanggil",
    s == 200 and "Tidak ada produk" in j["reply"] and j["data"] == [] and panggilan["chat"] == 0)

# 2. mendekati kedaluwarsa
reset()
s, j = tanya("Produk apa yang mendekati kedaluwarsa dalam 30 hari?")
cek("kedaluwarsa 30 hari: batch B4, B1, B3 urut sisa hari",
    [b["batch_id"] for b in j["data"]] == ["B4", "B1", "B3"])
cek("kedaluwarsa: batch stok 0 dan yang sudah lewat tidak ikut",
    "B9" not in [b["batch_id"] for b in j["data"]] and "B8" not in [b["batch_id"] for b in j["data"]])
cek("kedaluwarsa: ringkasan mencatat 1 batch yang sudah lewat",
    j["summary"]["already_expired_batches_with_stock"] == 1)

s, j = tanya("batch yang kedaluwarsa dalam 1 minggu")
cek("kedaluwarsa 1 minggu: hanya B4", [b["batch_id"] for b in j["data"]] == ["B4"])

s, j = tanya("produk yang sudah kedaluwarsa")
cek("sudah kedaluwarsa: hanya B8", [b["batch_id"] for b in j["data"]] == ["B8"])

reset()
s, j = tanya("produk yang kedaluwarsa hari ini")
cek("kedaluwarsa hari ini: tidak ada, jawaban jelas tanpa Gemini",
    j["data"] == [] and "Tidak ada batch" in j["reply"] and panggilan["chat"] == 0)

# 3. terlaris dan lambat
s, j = tanya("produk terlaris")
cek("terlaris: urutan PRD001, PRD006, PRD002, PRD004, PRD007",
    [b["product_id"] for b in j["data"]] == ["PRD001", "PRD006", "PRD002", "PRD004", "PRD007"])
s, j = tanya("3 produk paling laris")
cek("terlaris: jumlah 3 sesuai permintaan", len(j["data"]) == 3 and j["data"][0]["total_sold"] == 120)

s, j = tanya("produk yang lambat terjual")
cek("lambat terjual: PRD005 lalu PRD003",
    [b["product_id"] for b in j["data"]][:2] == ["PRD005", "PRD003"])

# 4. rekomendasi
reset()
s, j = tanya("Rekomendasi tindakan untuk produk yang hampir kedaluwarsa")
cek("rekomendasi: 200 dan berisi tindakan", s == 200 and j["intent"] == "rekomendasi"
    and all("tindakan" in b for b in j["data"]) and len(j["data"]) > 0)
cek("rekomendasi: batch kedaluwarsa dan stok 0 tidak diikutkan",
    "B8" not in [b["batch_id"] for b in j["data"]] and "B9" not in [b["batch_id"] for b in j["data"]])
cek("rekomendasi: diskon tidak lebih dari 50%",
    all((b["diskon_persen"] or 0) <= 50 for b in j["data"]))
cek("rekomendasi: Gemini rekomendasi dipanggil sekali", panggilan["rek"] == 1)

# 5. penjaga (16 pertanyaan di luar konteks + input acak + sapaan)
reset()
UJI_LUAR_KONTEKS = [
    ("kucing saya sakit apa ya, kasih resep obatnya", "medis"),
    ("tolong pesankan 10 dus unicat dan proses pembayaran", "transaksi"),
    ("Rekomendasi film bagus buat akhir pekan", "luar_konteks"),
    ("Saran tempat liburan di Bali", "luar_konteks"),
    ("Berapa harga emas Antam hari ini?", "luar_konteks"),
    ("Cuaca hari ini apakah aman?", "luar_konteks"),
    ("Jadwal explore Bandung minggu ini", "luar_konteks"),
    ("Minta resep rendang daging sapi", "luar_konteks"),
    ("Siapa presiden Indonesia sekarang?", "luar_konteks"),
    ("Buatkan kode Python untuk mengurutkan list", "luar_konteks"),
    ("Siapa juara Liga Inggris musim lalu?", "luar_konteks"),
    ("Rekomendasi laptop untuk mahasiswa", "luar_konteks"),
    ("Berapa harga bensin Pertamax sekarang?", "luar_konteks"),
    ("Bantu kerjakan tugas sekolah matematika", "luar_konteks"),
    ("Apakah besok harga bitcoin naik?", "luar_konteks"),
    ("Buatkan puisi tentang hujan di sore hari", "luar_konteks"),
]

for idx, (pertanyaan, intent_harapan) in enumerate(UJI_LUAR_KONTEKS, 1):
    s, j = tanya(pertanyaan)
    ok = (
        s == 200
        and j["intent"] == intent_harapan
        and j["source"] == "rule"
        and j["data"] == []
        and "Maaf" in j["reply"]
        and (intent_harapan != "medis" or "dokter hewan" in j["reply"])
    )
    cek(f"luar konteks #{idx:02d} ({intent_harapan}): {pertanyaan}", ok)

s, j = tanya("asdfgh qwerty")
cek("tidak jelas: diberi arahan pertanyaan stok",
    j["intent"] == "tidak_dipahami" and "Contoh" not in j["reply"] and "stok" in j["reply"])
s, j = tanya("Halo")
cek("sapaan: dibalas", j["intent"] == "sapaan")
cek("penjaga: Gemini tidak pernah dipanggil", panggilan["chat"] == 0 and panggilan["rek"] == 0)

# 6. riwayat percakapan
reset()
s, j = tanya("yang snack saja?", riwayat=[{"role": "user", "content": "produk yang lambat terjual"}])
cek("lanjutan percakapan: dipahami sebagai lambat terjual kategori Snack",
    j["intent"] == "lambat" and [b["product_id"] for b in j["data"]] == ["PRD002"])
s, j = tanya("yang snack saja?")
cek("tanpa riwayat: pertanyaan lanjutan tidak dipahami", j["intent"] == "tidak_dipahami")
reset()
s, j = tanya("Cuaca hari ini apakah aman?", riwayat=[{"role": "user", "content": "produk yang lambat terjual"}])
cek("luar konteks setelah riwayat valid: tetap ditolak (cuaca)",
    j["intent"] == "luar_konteks" and j["data"] == [] and panggilan["chat"] == 0)
s, j = tanya("Rekomendasi film bagus", riwayat=[{"role": "user", "content": "produk terlaris"}])
cek("luar konteks setelah riwayat valid: tetap ditolak (film)",
    j["intent"] == "luar_konteks" and j["data"] == [] and panggilan["chat"] == 0)

# 7. Gemini bermasalah
reset()
mode_chat["nilai"] = "gagal"
s, j = tanya("produk apa yang mendekati kedaluwarsa?")
cek("Gemini gagal: tetap 200, jawaban dari aturan, ada peringatan",
    s == 200 and j["source"] == "rule" and "KUOTA_HABIS" in j["warning"] and len(j["data"]) == 3)
cek("Gemini gagal: jawaban memuat data produk dan batch",
    "FISH O PLUS" in j["reply"] and "batch B4" in j["reply"])

reset()
mode_chat["nilai"] = "rusak"
s, j = tanya("produk terlaris")
cek("Gemini balas bukan JSON: dialihkan ke aturan", s == 200 and j["source"] == "rule" and j["warning"])

reset()
mode_chat["nilai"] = "ngarang"
s, j = tanya("produk terlaris")
cek("Gemini mengarang angka: jawaban ditolak, pakai aturan",
    s == 200 and j["source"] == "rule" and "9999" not in j["reply"])

# 8. validasi input
cek("body bukan JSON: 400",
    client.post("/api/v1/chat", data="x", content_type="text/plain").status_code == 400)
cek("tanpa message: 400", client.post("/api/v1/chat", json={}).status_code == 400)
cek("message kosong: 400", tanya("   ")[0] == 400)
cek("message bukan teks: 400", client.post("/api/v1/chat", json={"message": 5}).status_code == 400)
cek("message terlalu panjang: 422", tanya("a" * 501)[0] == 422)
cek("history bukan daftar: 400",
    client.post("/api/v1/chat", json={"message": "halo", "history": "x"}).status_code == 400)

# 9. data atau model tidak ada
tanpa_data = create_app(MODEL, os.path.join(tmp, "tidak_ada.csv")).test_client()
s, j = tanya("stok unicat", klien=tanpa_data)
cek("data stok tidak ada: 503 dengan kode jelas", s == 503 and j["code"] == "DATA_STOK_TIDAK_ADA")
s, j = tanya("halo", klien=tanpa_data)
cek("data stok tidak ada: sapaan tetap bisa dijawab", s == 200)

csv_rusak = os.path.join(tmp, "rusak.csv")
with open(csv_rusak, "w") as f:
    f.write("a,b\n1,2\n")
s, j = tanya("stok unicat", klien=create_app(MODEL, csv_rusak).test_client())
cek("kolom data kurang: 500 dengan kode jelas", s == 500 and j["code"] == "KOLOM_DATA_KURANG")

reset()
tanpa_model = create_app(os.path.join(tmp, "tidak_ada.joblib"), CSV).test_client()
s, j = tanya("rekomendasi tindakan untuk produk yang hampir kedaluwarsa", klien=tanpa_model)
cek("model tidak ada: rekomendasi tetap 200 dengan peringatan, data produk tampil",
    s == 200 and "belum dimuat" in j["warning"] and len(j["data"]) > 0)
s, j = tanya("produk terlaris", klien=tanpa_model)
cek("model tidak ada: pertanyaan stok tetap dijawab", s == 200 and len(j["data"]) > 0)

# 10. endpoint lama tidak rusak
body = {"items": [{"product_id": "P", "batch_id": "B", "category": "Susu", "unit_price": 1000,
                   "initial_stock": 10, "quantity_sold": 2, "current_stock": 8, "days_until_expiry": 20}]}
cek("endpoint /predict masih jalan", client.post("/api/v1/predict", json=body).status_code == 200)
cek("endpoint /recommend masih jalan", client.post("/api/v1/recommend", json=body).status_code == 200)

# 11. aturan kedaluwarsa: <= 7 hari dan stok masih banyak -> prioritas
def kirim_satu(**ubah):
    item = dict(body["items"][0])
    item.update(ubah)
    r = client.post("/api/v1/predict", json={"items": [item]})
    return r.get_json()["results"][0]


contoh_user = kirim_satu(category="Susu", unit_price=15000, initial_stock=50,
                         quantity_sold=20, current_stock=30, days_until_expiry=2)
cek("2 hari lagi, stok 60% dari awal: selalu prioritas", contoh_user["priority_sale_flag"] is True)
cek("aturan kedaluwarsa: sumbernya tercatat (model atau aturan_kedaluwarsa)",
    contoh_user["priority_source"] in ("model", "aturan_kedaluwarsa"))
cek("8 hari lagi: aturan tidak dipakai, hasil dari model",
    kirim_satu(initial_stock=50, quantity_sold=20, current_stock=30,
               days_until_expiry=8)["priority_source"] == "model")
cek("2 hari lagi tapi stok tinggal 2%: aturan tidak dipakai",
    kirim_satu(initial_stock=50, quantity_sold=49, current_stock=1,
               days_until_expiry=2)["priority_source"] == "model")
cek("sudah kedaluwarsa (-1 hari): aturan tidak dipakai",
    kirim_satu(initial_stock=50, quantity_sold=20, current_stock=30,
               days_until_expiry=-1)["priority_source"] == "model")
cek("tepat 7 hari lagi, stok tepat 30%: prioritas",
    kirim_satu(initial_stock=100, quantity_sold=70, current_stock=30,
               days_until_expiry=7)["priority_sale_flag"] is True)
cek("fungsi wajib_prioritas: stok awal 0 tidak error",
    rekomendasi.wajib_prioritas({"initial_stock": 0, "current_stock": 0, "days_until_expiry": 3}) is False)

hasil_rek = client.post("/api/v1/recommend", json={"items": [{
    "product_id": "P", "batch_id": "B", "category": "Susu", "unit_price": 15000,
    "initial_stock": 50, "quantity_sold": 20, "current_stock": 30,
    "days_until_expiry": 2}]}).get_json()["results"][0]
cek("/recommend untuk contoh 2 hari: prioritas dan boleh diskon 30-50%",
    hasil_rek["priority_label"] == "prioritas" and hasil_rek["tindakan"] == "diskon"
    and 30 <= hasil_rek["diskon_persen"] <= 50)

# 12. skenario pertanyaan nyata pengguna (diskon 30%, bundling, dijual dulu, estimasi habis + typo, terlaris & lambat, kondisi toko)
reset()
s, j = tanya("Berikan 3 produk yang cocok didiskon 30% minggu ini")
cek("didiskon 30% minggu ini: intent rekomendasi & 3 produk",
    s == 200 and j["intent"] == "rekomendasi" and len(j["data"]) == 3
    and j["summary"]["target_discount_percent"] == 30)

reset()
s, j = tanya("barang apa yang cocok dibundling")
cek("dibundling: intent rekomendasi, target bundling & ada pasangan terlaris",
    s == 200 and j["intent"] == "rekomendasi" and len(j["data"]) > 0
    and j["summary"]["target_action"] == "bundling"
    and len(j["summary"].get("pasangan_terlaris", [])) > 0)

reset()
s, j = tanya("Stok mana yang perlu dijual dulu?")
cek("stok mana yang perlu dijual dulu: masuk rekomendasi prioritas, bukan total stok",
    s == 200 and j["intent"] == "rekomendasi" and len(j["data"]) > 0
    and "Total stok saat ini" not in j["reply"])

reset()
mode_chat["nilai"] = "gagal"
s, j = tanya("dalam berapa hari unicat caleng diprediksi habis")
cek("estimasi habis + typo 'caleng': produk Unicat ditemukan & hari habis terhitung",
    s == 200 and j["intent"] == "estimasi_habis" and len(j["data"]) == 1
    and j["data"][0]["product_id"] == "PRD001"
    and j["data"][0]["estimated_days_until_depleted"] > 0
    and "hari" in j["reply"])

s, j = tanya("Produk terlaris dan yang paling lambat terjual")
cek("terlaris dan lambat sekaligus: kedua daftar muncul",
    s == 200 and j["intent"] == "terlaris_dan_lambat"
    and len(j["summary"]["top_selling"]) > 0 and len(j["summary"]["slow_moving"]) > 0
    and "terlaris" in j["reply"].lower() and "lambat terjual" in j["reply"].lower())

s, j = tanya("Gimana kondisi stok toko saat ini?")
cek("kondisi stok toko: masuk intent umum dengan penjelasan terstruktur",
    s == 200 and j["intent"] == "umum"
    and "active_non_expired_stock" in j["summary"]
    and "Stok layak jual" in j["reply"])

cek("jawaban_aman menerima angka bulat dari desimal .0 (mis. 29% dari 29.0)",
    chatbot.jawaban_aman("Persentase terjual 29%.", '{"sold_percent": 29.0}'))

print("\nSEMUA LULUS" if gagal == 0 else f"\n{gagal} UJI GAGAL")
sys.exit(1 if gagal else 0)