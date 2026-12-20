"""
REST API klasifikasi prioritas penjualan produk - Royal PetCare.

Alur: backend (Binta) kirim data batch -> API ini panggil model -> balas apakah
batch itu perlu diprioritaskan untuk dijual.

Endpoint:
- POST /api/v1/predict    : klasifikasi prioritas saja
- POST /api/v1/recommend  : klasifikasi + rekomendasi tindakan dari AI (logikanya di rekomendasi.py)
- POST /api/v1/chat       : chatbot persediaan (logikanya di chatbot.py)

Model: tuning_classification.joblib (Random Forest hasil GridSearchCV dari Ulul).
Label model: priority_sale_flag (True = prioritas dijual, False = bukan prioritas).
"""
import os
import joblib
import pandas as pd
from flask import Flask, jsonify, request, send_from_directory

from chatbot import BATAS_PESAN, DATA_DEFAULT, DataChatbotError, DataStok, buat_jawaban
from rekomendasi import LayananAIError, buat_rekomendasi, wajib_prioritas

FOLDER = os.path.dirname(os.path.abspath(__file__))
MODEL_DEFAULT = os.environ.get("MODEL_PATH", os.path.join(FOLDER, "tuning_classification.joblib"))

# Di notebook: pd.get_dummies(..., columns=['category'], drop_first=True)
# Kategori pertama (urut abjad) dibuang sebagai patokan, jadi tidak punya kolom sendiri.
KATEGORI_PATOKAN = "Makanan Basah"

# Urutan kolom persis seperti X_train di notebook (dipakai kalau model tidak menyimpan nama kolomnya)
KOLOM_DEFAULT = [
    "unit_price", "initial_stock", "quantity_sold", "current_stock", "days_until_expiry",
    "category_Makanan Kering", "category_Perawatan", "category_Snack",
    "category_Susu", "category_Vitamin & Suplemen",
]

ANGKA_TIDAK_NEGATIF = ["unit_price", "initial_stock", "quantity_sold", "current_stock"]

# Halaman Swagger UI. Asetnya diambil dari CDN, jadi browser perlu internet.
SWAGGER_HTML = """<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <title>Swagger - Royal PetCare API</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({ url: "/openapi.json", dom_id: "#swagger-ui" });
  </script>
</body>
</html>
"""


def muat_model(path):
    if not os.path.exists(path):
        return None
    return joblib.load(path)


def apakah_angka(nilai):
    return isinstance(nilai, (int, float)) and not isinstance(nilai, bool)


class Penyiap:
    """Mengubah data mentah dari backend menjadi tabel yang sama dengan data latih."""

    def __init__(self, model):
        nama = getattr(model, "feature_names_in_", None)
        self.kolom = list(nama) if nama is not None else KOLOM_DEFAULT
        # kategori_dikenal: huruf kecil -> nama asli
        semua = [KATEGORI_PATOKAN] + [k[len("category_"):] for k in self.kolom
                                      if k.startswith("category_")]
        self.kategori_dikenal = {k.lower(): k for k in semua}

    def daftar_kategori(self):
        return sorted(self.kategori_dikenal.values())

    def cek_item(self, item):
        """Daftar pesan error untuk satu item (kosong kalau semuanya benar)."""
        if not isinstance(item, dict):
            return ["Item harus berupa objek JSON"]

        error = []

        kategori = item.get("category")
        if not isinstance(kategori, str) or not kategori.strip():
            error.append("category wajib diisi (teks)")
        elif kategori.strip().lower() not in self.kategori_dikenal:
            error.append(f"category '{kategori}' tidak dikenal. Pilihan: "
                         + ", ".join(self.daftar_kategori()))

        for kolom in ANGKA_TIDAK_NEGATIF:
            nilai = item.get(kolom)
            if nilai is None:
                error.append(f"{kolom} wajib diisi")
            elif not apakah_angka(nilai):
                error.append(f"{kolom} harus berupa angka")
            elif nilai < 0:
                error.append(f"{kolom} tidak boleh negatif")

        hari = item.get("days_until_expiry")
        if hari is None:
            error.append("days_until_expiry wajib diisi")
        elif not apakah_angka(hari):
            error.append("days_until_expiry harus berupa angka")

        # Pemeriksaan logika stok (hanya kalau angkanya sudah valid)
        if not error:
            if item["quantity_sold"] > item["initial_stock"]:
                error.append("quantity_sold tidak boleh lebih besar dari initial_stock")
            if item["current_stock"] > item["initial_stock"]:
                error.append("current_stock tidak boleh lebih besar dari initial_stock")

        return error

    def buat_tabel(self, items):
        baris = []
        for item in items:
            kategori = self.kategori_dikenal[item["category"].strip().lower()]
            baris.append({
                "unit_price": item["unit_price"],
                "initial_stock": item["initial_stock"],
                "quantity_sold": item["quantity_sold"],
                "current_stock": item["current_stock"],
                "days_until_expiry": item["days_until_expiry"],
                **{k: int(k == "category_" + kategori)
                   for k in self.kolom if k.startswith("category_")},
            })
        return pd.DataFrame(baris, columns=self.kolom)


def create_app(model_path=MODEL_DEFAULT, data_path=DATA_DEFAULT):
    app = Flask(__name__)
    model = muat_model(model_path)
    penyiap = Penyiap(model) if model is not None else None
    data_stok = DataStok(data_path)

    @app.post("/api/v1/stock/sync")
    def sync_stock():
        secret = os.environ.get("AI_SYNC_SECRET")
        if secret and request.headers.get("X-AI-Sync-Token") != secret:
            return jsonify({"status": "error", "message": "Unauthorized."}), 401

        data = request.get_json(silent=True)
        rows = data.get("rows") if isinstance(data, dict) else None
        if not isinstance(rows, list):
            return jsonify({"status": "error", "message": "Field 'rows' wajib berupa daftar."}), 400

        headers = [
            "batch_id", "product_id", "product_name", "category", "supplier",
            "unit_price", "batch_number", "initial_stock", "quantity_sold",
            "current_stock", "entry_date", "expiry_date", "days_until_expiry",
            "status", "priority_sale_flag", "data_source",
        ]
        incoming = pd.DataFrame(rows)
        if incoming.empty:
            os.makedirs(os.path.dirname(data_stok.path) or ".", exist_ok=True)
            pd.DataFrame(columns=headers).to_csv(data_stok.path, index=False)
            return jsonify({
                "status": "success",
                "message": "CSV stok backend AI dikosongkan.",
                "path": data_stok.path,
                "rows": 0,
            }), 200

        required = [
            "batch_id", "product_id", "product_name", "category", "supplier",
            "unit_price", "batch_number", "initial_stock", "quantity_sold",
            "current_stock", "entry_date", "expiry_date", "days_until_expiry",
        ]
        missing = [column for column in required if column not in incoming.columns]
        if missing:
            return jsonify({
                "status": "error",
                "message": "Kolom data stok tidak lengkap.",
                "missing": missing,
            }), 400

        existing = pd.DataFrame(columns=["batch_id", "priority_sale_flag", "data_source"])
        try:
            existing = pd.read_csv(data_stok.path)
        except Exception:
            pass
        existing_by_id = {
            str(row.get("batch_id")): row
            for row in existing.to_dict("records")
            if row.get("batch_id") is not None
        }

        output = incoming.copy()
        output["days_until_expiry"] = pd.to_numeric(output["days_until_expiry"], errors="coerce")
        output["status"] = output["days_until_expiry"].apply(
            lambda days: "KADALUARSA" if pd.notna(days) and days < 0
            else "KRITIS" if pd.notna(days) and days <= 30
            else "WASPADA" if pd.notna(days) and days <= 60
            else "AMAN"
        )

        priority = []
        data_source = []
        for batch_id in output["batch_id"].astype(str):
            old = existing_by_id.get(batch_id, {})
            priority.append(old.get("priority_sale_flag", "False"))
            data_source.append(old.get("data_source", "DATABASE"))
        output["priority_sale_flag"] = priority
        output["data_source"] = data_source
        output = output.reindex(columns=headers)

        os.makedirs(os.path.dirname(data_stok.path) or ".", exist_ok=True)
        temp_path = f"{data_stok.path}.tmp"
        output.to_csv(temp_path, index=False)
        os.replace(temp_path, data_stok.path)
        data_stok.path = data_stok.path

        return jsonify({
            "status": "success",
            "message": "CSV stok backend AI berhasil diperbarui.",
            "path": data_stok.path,
            "rows": len(output),
        }), 200

    def periksa_request():
        """Cek model, body, dan isi items. Mengembalikan (items, respons_error)."""
        if model is None:
            return None, (jsonify({
                "status": "error",
                "message": "Model belum dimuat. Pastikan file tuning_classification.joblib "
                           "ada di folder yang sama dengan app.py",
            }), 503)

        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return None, (jsonify({"status": "error", "message": "Body harus JSON yang valid"}), 400)

        items = data.get("items")
        if not isinstance(items, list) or len(items) == 0:
            return None, (jsonify({"status": "error",
                                   "message": "Field 'items' wajib berisi minimal 1 data"}), 400)

        masalah = []
        for i, item in enumerate(items):
            for pesan in penyiap.cek_item(item):
                masalah.append({"index": i, "message": pesan})
        if masalah:
            return None, (jsonify({"status": "error", "message": "Data tidak valid",
                                   "errors": masalah}), 422)

        return items, None

    def klasifikasi(items):
        tabel = penyiap.buat_tabel(items)
        hasil = model.predict(tabel)
        peluang = model.predict_proba(tabel)
        kolom_true = list(model.classes_).index(True)

        results = []
        for i, item in enumerate(items):
            prioritas = bool(hasil[i])
            sumber = "model"
            # aturan kedaluwarsa: sisa hari sedikit dan stok masih banyak -> selalu prioritas
            if not prioritas and wajib_prioritas(item):
                prioritas = True
                sumber = "aturan_kedaluwarsa"
            results.append({
                "product_id": item.get("product_id"),
                "batch_id": item.get("batch_id"),
                "priority_sale_flag": prioritas,
                "priority_label": "prioritas" if prioritas else "bukan_prioritas",
                "priority_source": sumber,
                "probability": round(float(peluang[i][kolom_true]), 4),
            })
        return results

    def gagal_prediksi(e):
        app.logger.exception("Prediksi gagal")
        return jsonify({"status": "error",
                        "message": "Prediksi gagal, cek kecocokan data dengan model",
                        "detail": str(e)}), 500

    @app.get("/health")
    def health():
        return jsonify({"status": "ok", "model_loaded": model is not None}), 200

    @app.get("/docs")
    def docs():
        return SWAGGER_HTML

    @app.get("/openapi.json")
    def openapi_spec():
        return send_from_directory(FOLDER, "openapi.json", mimetype="application/json")

    @app.post("/api/v1/predict")
    def predict():
        items, gagal = periksa_request()
        if gagal:
            return gagal
        try:
            results = klasifikasi(items)
        except Exception as e:
            return gagal_prediksi(e)
        return jsonify({"status": "success", "results": results})

    @app.post("/api/v1/recommend")
    def recommend():
        items, gagal = periksa_request()
        if gagal:
            return gagal
        try:
            hasil_klasifikasi = klasifikasi(items)
        except Exception as e:
            return gagal_prediksi(e)

        try:
            results = buat_rekomendasi(items, hasil_klasifikasi)
        except LayananAIError as e:
            return jsonify({"status": "error", "code": e.kode, "message": e.pesan}), e.status_http
        except Exception:
            app.logger.exception("Rekomendasi gagal")
            return jsonify({"status": "error", "code": "REKOMENDASI_GAGAL",
                            "message": "Rekomendasi gagal diproses. Coba lagi nanti."}), 500

        return jsonify({"status": "success", "results": results})

    def rekomendasi_untuk_chat(items):
        """Dipakai chatbot: klasifikasi lalu rekomendasi, hanya untuk item yang datanya valid."""
        valid = [it for it in items if not penyiap.cek_item(it)]
        if not valid:
            return []
        return buat_rekomendasi(valid, klasifikasi(valid))

    @app.post("/api/v1/chat")
    def chat():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"status": "error", "message": "Body harus JSON yang valid"}), 400

        pesan = data.get("message")
        if not isinstance(pesan, str) or not pesan.strip():
            return jsonify({"status": "error",
                            "message": "Field 'message' wajib diisi (teks)"}), 400
        if len(pesan) > BATAS_PESAN:
            return jsonify({"status": "error",
                            "message": f"Pesan terlalu panjang (maksimal {BATAS_PESAN} karakter)"}), 422

        riwayat = data.get("history")
        if riwayat is None:
            riwayat = []
        if not isinstance(riwayat, list):
            return jsonify({"status": "error",
                            "message": "Field 'history' harus berupa daftar"}), 400

        try:
            hasil = buat_jawaban(pesan.strip(), riwayat[-10:], data_stok,
                                 rekomendasi_untuk_chat if model is not None else None)
        except DataChatbotError as e:
            return jsonify({"status": "error", "code": e.kode, "message": e.pesan}), e.status_http
        except Exception:
            app.logger.exception("Chatbot gagal")
            return jsonify({"status": "error", "code": "CHATBOT_GAGAL",
                            "message": "Chatbot gagal memproses pesan. Coba lagi nanti."}), 500

        return jsonify({"status": "success", **hasil})

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5001))
    app.run(host="0.0.0.0", port=port, debug=False)
