# Klasifikasi Prioritas Penjualan Produk - Royal PetCare
 
## Permasalahan
Petshop punya banyak stok produk. Ada yang cepat laku, ada yang lambat, dan ada yang sudah mendekati tanggal kedaluwarsa. Kalau dicek satu per satu, butuh waktu lama dan bisa ada produk yang terlewat.
 
Akibatnya, produk bisa terlanjur kedaluwarsa sebelum terjual sehingga tidak layak dijual dan harus dibuang. Petshop jadi rugi, stok menumpuk di gudang, dan modal tertahan di barang yang tidak laku. Kalau produk kedaluwarsa tidak sengaja terjual, kesehatan hewan peliharaan bisa terganggu dan kepercayaan pelanggan menurun.
 
Model ini membantu memilih produk mana yang perlu dijual lebih dulu. Setiap batch produk yang masih aktif (belum kedaluwarsa dan stoknya masih ada) dikelompokkan menjadi:
 
- **Prioritas** (`priority_sale_flag = True`): perlu segera dijual
- **Bukan prioritas** (`priority_sale_flag = False`): belum perlu didahulukan
 
## Dataset
- File: `datasets/data_sintesis_stok_petshop.csv` dari tim Data Science
- Jenis: data **sintetis** (kolom `data_source` = `SINTETIS`)
- Jumlah: 1.300 baris, tanpa missing value
- Yang dipakai untuk melatih model: 981 baris batch aktif (lihat bagian berikutnya). File dataset tidak diubah.
 
## Data yang Dipakai untuk Melatih
Model hanya dilatih pada **batch aktif**, yaitu batch yang belum kedaluwarsa (`days_until_expiry >= 0`) dan stoknya masih ada (`current_stock > 0`). Batch lainnya tidak diprediksi oleh aplikasi sehingga tidak perlu dipelajari model.
 
| Kelompok | Jumlah | Berlabel prioritas | Dipakai melatih |
|---|---|---|---|
| Batch aktif (belum kedaluwarsa, stok > 0) | 981 | 536 (54,6%) | Ya |
| Stok habis, belum kedaluwarsa | 266 | 0 | Tidak |
| Sudah kedaluwarsa (5 di antaranya juga stok habis) | 53 | 0 | Tidak |
 
Kedua kelompok yang dikeluarkan (319 baris) berlabel bukan prioritas semua. Jika ikut dilatih, model salah mempelajari bahwa sisa hari yang sedikit berarti bukan prioritas, karena baris kedaluwarsa memiliki sisa hari negatif. Pada batch aktif, batch dengan sisa hari kecil justru hampir selalu prioritas.
 
## Preprocessing
- **Label:** `priority_sale_flag`
- **Fitur:** `category`, `unit_price`, `initial_stock`, `quantity_sold`, `current_stock`, `days_until_expiry`
- **Tidak dipakai:** `batch_id`, `product_id`, `product_name`, `batch_number` (identitas), `entry_date`, `expiry_date` (sudah terwakili `days_until_expiry`), `status` (turunan `days_until_expiry`), `data_source` (nilainya sama semua)
- **Filter data latih:** hanya batch aktif (981 dari 1.300 baris)
- One-hot encoding pada `category` (`drop_first=True`, patokan: Makanan Basah)
- Tanpa scaling karena model berbasis pohon tidak bergantung pada skala fitur
- Split 80:20 dari 981 batch aktif (784 data latih, 197 data uji), `stratify`, `random_state=42`
 
## Penanganan Kelas Tidak Seimbang
| Kelas | Seluruh data (1.300) | Batch aktif (981) | Data latih (784) |
|---|---|---|---|
| False | 764 (58,8%) | 445 (45,4%) | 356 (45,4%) |
| True | 536 (41,2%) | 536 (54,6%) | 428 (54,6%) |
 
Pada data latih, kelas hampir seimbang (45,4% : 54,6%). Penanganannya memakai `class_weight='balanced'`, yaitu menyesuaikan bobot tiap kelas saat training agar kedua kelas dihitung secara adil, tanpa menambah atau membuang data.
 
Pengaruh pada Random Forest (rata-rata 5-fold cross validation, data latih):
 
| Skenario | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|
| Tanpa penanganan | 0,8794 | 0,9018 | 0,8904 | 0,8774 |
| `class_weight='balanced'` | 0,8935 | 0,8995 | 0,8964 | 0,8854 |
 
Precision naik 0,0141 dan recall turun 0,0023, sehingga F1 naik tipis sebesar 0,0060. Pengaruhnya kecil karena kelasnya sudah hampir seimbang, tetapi tidak merugikan, jadi `class_weight='balanced'` tetap dipakai.
 
## Perbandingan Model
| Model | CV F1 | Accuracy | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|---|---|
| Decision Tree | 0,8535 | 0,8173 | 0,8000 | 0,8889 | 0,8421 | 0,8126 |
| Random Forest | 0,8964 | 0,8782 | 0,8500 | 0,9444 | 0,8947 | 0,8751 |
| **Random Forest (tuning)** | 0,8979 | 0,8782 | 0,8559 | 0,9352 | 0,8938 | 0,8755 |
 
CV F1 dihitung pada data latih; kolom lain pada data uji (197 data). Precision, recall, dan F1 adalah untuk kelas True.
 
## Hyperparameter Tuning
GridSearchCV 5-fold dengan metrik F1.
 
| Parameter | Nilai yang dicoba | Terbaik |
|---|---|---|
| `n_estimators` | 50, 100, 200 | 50 |
| `max_depth` | None, 10, 20 | 10 |
| `min_samples_split` | 2, 5, 10 | 5 |
 
Dibanding Random Forest default: CV F1 naik 0,0015, accuracy sama, precision naik 0,0059, recall turun 0,0092 (setara 1 dari 108 batch prioritas), dan F1 data uji turun 0,0009. Tidak ada peningkatan yang berarti dari tuning.
 
## Model Terpilih
**Random Forest hasil tuning** (`tuning_classification.joblib`), karena memiliki CV F1 tertinggi. Keunggulannya jelas terhadap Decision Tree, tetapi hampir tidak ada bedanya dengan Random Forest default (CV F1 0,8979 dibanding 0,8964).
 
## Hasil pada Data Uji
| | Prediksi False | Prediksi True |
|---|---|---|
| **Aktual False** | 72 | 17 |
| **Aktual True** | 7 | 101 |
 
Dari 108 batch prioritas, 101 terdeteksi dan 7 terlewat. Dari 118 batch yang diprediksi prioritas, 101 benar dan 17 salah.
 
## Contoh Prediksi Data Baru
Hasil uji pada notebook dengan model hasil tuning (probabilitas prioritas, ambang 0,5):
 
| Kategori | Harga | Stok awal | Terjual | Stok saat ini | Sisa hari | Probabilitas | Prediksi |
|---|---|---|---|---|---|---|---|
| Makanan Basah | 15.000 | 12 | 0 | 12 | 1 | 0,745 | Prioritas |
| Vitamin & Suplemen | 40.000 | 12 | 0 | 12 | 1 | 0,963 | Prioritas |
| Makanan Kering | 95.000 | 23 | 12 | 11 | 5 | 0,719 | Prioritas |
| Snack | 6.000 | 50 | 45 | 5 | 300 | 0,000 | Bukan prioritas |
 
Nama kategori harus sama persis dengan yang ada di dataset (`Makanan Basah`, `Makanan Kering`, `Perawatan`, `Snack`, `Susu`, `Vitamin & Suplemen`). Kategori yang salah ketik akan terbaca sebagai Makanan Basah (patokan one-hot) tanpa error.
 
## Keterbatasan
- Model dilatih dan diuji pada data sintetis. Performa pada data asli belum diuji.
- Model hanya untuk batch aktif. Batch yang sudah kedaluwarsa atau stoknya habis tidak diprediksi.
- Batch aktif dengan sisa hari ≤ 90 hanya 56 dari 981 baris, sehingga pola batch yang mendekati kedaluwarsa dipelajari dari contoh yang sedikit.
- Nilai probabilitas adalah tingkat keyakinan model terhadap status prioritas, bukan kepastian bahwa produk akan terjual.
- Peningkatan dari tuning terlalu kecil untuk disimpulkan bermakna.
 
## Menjalankan REST API
Letakkan `app.py`, `openapi.json`, dan `tuning_classification.joblib` dalam satu folder. Pastikan file `tuning_classification.joblib` berasal dari hasil Run All notebook versi ini.
 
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
 