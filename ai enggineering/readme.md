# Klasifikasi Prioritas Penjualan Produk - Royal PetCare
 
## Permasalahan
Petshop punya banyak stok produk. Ada yang cepat laku, ada yang lambat, dan ada yang sudah mendekati tanggal kedaluwarsa. Kalau dicek satu per satu, butuh waktu lama dan bisa ada produk yang terlewat.

Akibatnya, produk bisa terlanjur kedaluwarsa sebelum terjual sehingga tidak layak dijual dan harus dibuang. Petshop jadi rugi, stok menumpuk di gudang, dan modal tertahan di barang yang tidak laku. Kalau produk kedaluwarsa tidak sengaja terjual, kesehatan hewan peliharaan bisa terganggu dan kepercayaan pelanggan menurun.

Model ini membantu memilih produk mana yang perlu dijual lebih dulu. Setiap batch produk dikelompokkan menjadi:

- **Prioritas** (`priority_sale_flag = True`): perlu segera dijual
- **Bukan prioritas** (`priority_sale_flag = False`): belum perlu didahulukan
 
## Dataset
- File: `datasets/data_sintesis_stok_petshop.csv` dari tim Data Science
- Jenis: data **sintetis** (kolom `data_source` = `SINTETIS`)
- Jumlah: 1.300 baris, tanpa missing value
 
## Preprocessing
- **Label:** `priority_sale_flag`
- **Fitur:** `category`, `unit_price`, `initial_stock`, `quantity_sold`, `current_stock`, `days_until_expiry`
- **Tidak dipakai:** `batch_id`, `product_id`, `product_name`, `batch_number` (identitas), `entry_date`, `expiry_date` (sudah terwakili `days_until_expiry`), `status` (turunan `days_until_expiry`), `data_source` (nilainya sama semua)
- One-hot encoding pada `category` (`drop_first=True`, patokan: Makanan Basah)
- Tanpa scaling karena model berbasis pohon tidak bergantung pada skala fitur
- Split 80:20 (1.040 data latih, 260 data uji), `stratify`, `random_state=42`
 
## Penanganan Kelas Tidak Seimbang
| Kelas | Seluruh data | Data latih |
|---|---|---|
| False | 764 (58,8%) | 611 (58,8%) |
| True | 536 (41,2%) | 429 (41,2%) |
 
Data tidak seimbang dengan tingkat ringan. Penanganannya memakai `class_weight='balanced'`, yaitu memberi bobot lebih besar pada kelas yang lebih sedikit saat training, tanpa menambah atau membuang data.
 
Pengaruh pada Random Forest (rata-rata 5-fold cross validation, data latih):
 
| Skenario | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|
| Tanpa penanganan | 0,8703 | 0,8927 | 0,8814 | 0,8982 |
| `class_weight='balanced'` | 0,8494 | 0,9137 | 0,8802 | 0,8950 |
 
Recall kelas prioritas naik 0,0210, tetapi precision turun 0,0209, sehingga F1 praktis tidak berubah. `class_weight='balanced'` tetap dipakai dengan pertimbangan bahwa melewatkan batch prioritas lebih merugikan daripada salah menandai batch biasa.
 
## Perbandingan Model
| Model | CV F1 | Accuracy | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|---|---|
| Decision Tree | 0,8435 | 0,8577 | 0,8571 | 0,7850 | 0,8195 | 0,8510 |
| Random Forest | 0,8802 | 0,9192 | 0,9135 | 0,8879 | 0,9005 | 0,9163 |
| **Random Forest (tuning)** | **0,8851** | **0,9231** | **0,9223** | **0,8879** | **0,9048** | **0,9201** |
 
CV F1 dihitung pada data latih; kolom lain pada data uji. Precision, recall, dan F1 adalah untuk kelas True.
 
## Hyperparameter Tuning
GridSearchCV 5-fold dengan metrik F1.
 
| Parameter | Nilai yang dicoba | Terbaik |
|---|---|---|
| `n_estimators` | 50, 100, 200 | 200 |
| `max_depth` | None, 10, 20 | 20 |
| `min_samples_split` | 2, 5, 10 | 2 |
 
Dibanding Random Forest default: CV F1 naik 0,0049, F1 data uji naik 0,0043, precision naik 0,0088, dan recall tetap. Peningkatannya **sangat kecil**; pada data uji, selisih accuracy setara dengan 1 data dari 260.
 
## Model Terpilih
**Random Forest hasil tuning** (`tuning_classification.joblib`), karena memiliki CV F1 tertinggi. Keunggulannya jelas terhadap Decision Tree, tetapi tipis terhadap Random Forest default.
 
## Hasil pada Data Uji
| | Prediksi False | Prediksi True |
|---|---|---|
| **Aktual False** | 145 | 8 |
| **Aktual True** | 12 | 95 |
 
Dari 107 batch prioritas, 95 terdeteksi dan 12 terlewat. Dari 103 batch yang diprediksi prioritas, 95 benar.
 
## Keterbatasan
- Model dilatih dan diuji pada data sintetis. Performa pada data asli belum diuji.
- Peningkatan dari tuning terlalu kecil untuk disimpulkan bermakna.
 
## Menjalankan REST API
Letakkan `app.py`, `openapi.json`, dan `tuning_classification.joblib` dalam satu folder.
 
```bash
pip install flask pandas==3.0.6 joblib==1.6.0 scikit-learn==1.9.1
python app.py
```
 
- Endpoint: `POST http://localhost:5001/api/v1/predict`
- Dokumentasi Swagger: `http://localhost:5001/docs`
 
## Sumber
- Dataset: tim Data Science (data sintetis)
- Bahasa: Python 3.14.4
- Library: pandas 3.0.6, scikit-learn 1.9.1, joblib 1.6.0, Flask
- Dokumentasi API: Swagger UI 5.17.14 (CDN jsDelivr)
 