# Klasifikasi Prioritas Penjualan, Rekomendasi Tindakan, dan Chatbot Persediaan - Royal PetCare

## Permasalahan
Petshop punya banyak stok produk. Ada yang cepat laku, ada yang lambat, dan ada yang sudah mendekati tanggal kedaluwarsa. Kalau dicek satu per satu, butuh waktu lama dan bisa ada produk yang terlewat.

Akibatnya, produk bisa terlanjur kedaluwarsa sebelum terjual sehingga tidak layak dijual dan harus dibuang. Petshop jadi rugi, stok menumpuk di gudang, dan modal tertahan di barang yang tidak laku. Kalau produk kedaluwarsa tidak sengaja terjual, kesehatan hewan peliharaan bisa terganggu dan kepercayaan pelanggan menurun.

Sistem ini membantu mengelola persediaan Royal PetCare melalui tiga layanan utama:
1. **Klasifikasi prioritas penjualan**: mengelompokkan setiap batch produk menjadi **Prioritas** (`priority_sale_flag = True`, perlu segera dijual) atau **Bukan prioritas** (`priority_sale_flag = False`, belum perlu didahulukan).
2. **Rekomendasi tindakan**: menyarankan langkah penjualan yang paling sesuai (misalnya diskon, bundling, beli 1 gratis 1, promosi digital, hingga penarikan produk kedaluwarsa) menggunakan Gemini dengan batasan aturan bisnis.
3. **Chatbot persediaan**: menjawab pertanyaan karyawan seputar stok, kedaluwarsa, produk terlaris, produk lambat terjual, ringkasan kondisi toko, serta rekomendasi promo/diskon.

## Dataset
- File: `datasets/data_sintesis_stok_petshop.csv` dari tim Data Science
- Jenis: data **sintetis** (kolom `data_source` = `SINTETIS`)
- Jumlah: **10.000 baris**, tanpa missing value (`0 missing value`)
- Yang dipakai untuk melatih model: seluruh **10.000 baris** tanpa filter. File dataset asli tidak diubah.

## Preprocessing
- **Label:** `priority_sale_flag`
- **Fitur:** `category`, `unit_price`, `initial_stock`, `quantity_sold`, `current_stock`, `days_until_expiry`
- **Tidak dipakai:** `batch_id`, `product_id`, `product_name`, `batch_number` (identitas), `supplier` (pemasok), `entry_date`, `expiry_date` (sudah terwakili `days_until_expiry`), `status` (turunan `days_until_expiry`), `data_source` (nilainya sama semua)
- One-hot encoding pada `category` (`drop_first=True`, patokan: `Makanan Basah`)
- Tanpa scaling karena model berbasis pohon tidak bergantung pada skala fitur
- Split 80:20 dari 10.000 baris (**8.000 data latih**, **2.000 data uji**), `stratify=y`, `random_state=42`

## Penanganan Kelas Tidak Seimbang
| Kelas | Seluruh data (10.000) | Data latih (8.000) | Data uji (2.000) |
|---|---|---|---|
| False | 6.118 (61,2%) | 4.894 (61,2%) | 1.224 (61,2%) |
| True | 3.882 (38,8%) | 3.106 (38,8%) | 776 (38,8%) |

Data mengalami ketidakseimbangan kelas tingkat ringan (61,2% : 38,8%). Penanganannya memakai `class_weight='balanced'`, yaitu menyesuaikan bobot tiap kelas saat training agar kelas minoritas (`True`) mendapat perhatian lebih adil tanpa menambah atau membuang data.

Pengaruh pada Random Forest (rata-rata 5-fold cross validation, data latih):

| Skenario | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|
| Tanpa penanganan | 0,8570 | 0,8503 | 0,8536 | 0,8806 |
| `class_weight='balanced'` | 0,8342 | 0,8773 | 0,8552 | 0,8797 |

Dengan `class_weight='balanced'`, recall naik sebesar `0,0270` sementara precision turun `0,0228`, sehingga F1 naik tipis sebesar `0,0016`. Karena fokus utama adalah menekan risiko batch prioritas yang terlewat, `class_weight='balanced'` tetap dipakai.

## Perbandingan Model
| Model | CV F1 | Accuracy | Precision | Recall | F1 | F1 macro |
|---|---|---|---|---|---|---|
| Decision Tree | 0,8062 | 0,8490 | 0,8054 | 0,8054 | 0,8054 | 0,8410 |
| Random Forest | 0,8552 | 0,9030 | 0,8473 | 0,9149 | 0,8798 | 0,8992 |
| **Random Forest (tuning)** | **0,8630** | 0,8970 | 0,8329 | **0,9188** | 0,8738 | 0,8934 |

CV F1 dihitung dengan 5-fold cross validation pada data latih (8.000 data); kolom lain dihitung pada data uji (2.000 data). Precision, recall, dan F1 adalah untuk kelas `True`.

## Hyperparameter Tuning
GridSearchCV 5-fold dengan metrik `f1`.

| Parameter | Nilai yang dicoba | Terbaik |
|---|---|---|
| `n_estimators` | 50, 100, 200 | 200 |
| `max_depth` | None, 10, 20 | None |
| `min_samples_split` | 2, 5, 10 | 10 |

Dibanding Random Forest default: CV F1 naik `0,0078` dan recall data uji naik `0,0039`, sedangkan accuracy turun `0,0060`, precision turun `0,0144`, F1 data uji turun `0,0060`, dan F1 macro turun `0,0058`.

## Model Terpilih
**Random Forest hasil tuning** (`tuning_classification.joblib`), karena memiliki **CV F1 tertinggi** (`0,8630` dibanding Random Forest default `0,8552` dan Decision Tree `0,8062`) serta **recall kelas True tertinggi** pada data uji (`0,9188`).

## Hasil pada Data Uji
| | Prediksi False | Prediksi True |
|---|---|---|
| **Aktual False** | 1.081 | 143 |
| **Aktual True** | 63 | 713 |

Dari 776 batch prioritas, 713 terdeteksi dan 63 terlewat. Dari 856 batch yang diprediksi prioritas, 713 benar dan 143 salah.

## Contoh Prediksi Data Baru
Hasil uji pada notebook dengan model hasil tuning (probabilitas prioritas, ambang `0,5`):

| Kategori | Harga | Stok awal | Terjual | Stok saat ini | Sisa hari | Probabilitas | Prediksi |
|---|---|---|---|---|---|---|---|
| Makanan Basah | 15.000 | 12 | 0 | 12 | 1 | 0,948 | Prioritas |
| Vitamin & Suplemen | 40.000 | 12 | 0 | 12 | 1 | 0,912 | Prioritas |
| Makanan Kering | 95.000 | 23 | 12 | 11 | 5 | 0,860 | Prioritas |
| Snack | 6.000 | 50 | 45 | 5 | 300 | 0,125 | Bukan prioritas |
| Makanan Kering | 120.000 | 180 | 4 | 176 | 140 | 0,990 | Prioritas |
| Susu | 34.000 | 85 | 10 | 75 | 45 | 0,774 | Prioritas |
| Makanan Basah | 8.000 | 60 | 58 | 2 | 65 | 0,106 | Bukan prioritas |
| Makanan Kering | 27.000 | 150 | 138 | 12 | 420 | 0,146 | Bukan prioritas |
| Perawatan | 180.000 | 30 | 3 | 27 | 280 | 0,736 | Prioritas |
| Perawatan | 15.000 | 40 | 32 | 8 | 750 | 0,185 | Bukan prioritas |
| Vitamin & Suplemen | 175.000 | 4 | 1 | 3 | 12 | 0,926 | Prioritas |
| Snack | 22.000 | 45 | 0 | 45 | 50 | 0,908 | Prioritas |
| Susu | 7.000 | 40 | 6 | 34 | 480 | 0,333 | Bukan prioritas |
| Makanan Basah | 15.000 | 20 | 8 | 12 | 0 | 0,010 | Bukan prioritas |
| Makanan Kering | 95.000 | 15 | 5 | 10 | -30 | 0,015 | Bukan prioritas |
| Makanan Kering | 95.000 | 30 | 30 | 0 | 10 | 0,033 | Bukan prioritas |

Nama kategori yang dikenal: `Makanan Basah`, `Makanan Kering`, `Perawatan`, `Snack`, `Susu`, `Vitamin & Suplemen`. Pada REST API, nama kategori divalidasi (tidak peka huruf besar/kecil) dan akan mengembalikan error `422` jika tidak dikenal.

## Aturan Bisnis, Rekomendasi AI, dan Chatbot
- **Aturan kedaluwarsa (`app.py`, `rekomendasi.py`)**: jika model memprediksi `False`, tetapi sisa hari kedaluwarsa `0 <= days_until_expiry <= 7` dan sisa stok masih minimal `30%` dari `initial_stock`, sistem otomatis menetapkannya sebagai prioritas (`priority_source = "aturan_kedaluwarsa"`). Ini menutup celah pada kasus batas seperti H-0 dengan stok tersisa banyak.
- **Rekomendasi tindakan (`rekomendasi.py`)**:
  - Produk sudah kedaluwarsa (`days_until_expiry < 0`) otomatis diarahkan ke `tarik_dari_penjualan` tanpa memanggil Gemini.
  - Produk prioritas dapat disarankan `diskon`, `beli_1_gratis_1`, `bundling`, `tampil_paling_atas`, atau `promosi_digital`. Kategori `Vitamin & Suplemen` dan `Perawatan` yang berstatus prioritas langsung diarahkan ke `diskon`.
  - Batas diskon maksimal `50%` (≤ 7 hari: `30–50%`, ≤ 30 hari: `10–25%`, > 30 hari: `5–15%`).
  - Produk bukan prioritas dapat disarankan `pertahankan`, `tahan_restock`, atau `restock`.
  - Jawaban Gemini divalidasi; jika melanggar aturan bisnis, sistem menggantinya dengan tindakan dan alasan cadangan yang aman.
- **Chatbot persediaan (`chatbot.py`)**:
  - Membaca data stok dari CSV (`DataStok`, otomatis muat ulang jika file berubah) dan menjawab pertanyaan terkait stok, kedaluwarsa, produk terlaris, lambat terjual, ringkasan toko, serta rekomendasi promo/diskon dengan dukungan riwayat percakapan (`history`).
  - Menolak pertanyaan di luar cakupan (medis/diagnosis hewan dan transaksi/pemesanan).
  - Memvalidasi angka pada jawaban Gemini agar tidak mengarang data, dan otomatis beralih ke jawaban berbasis aturan (`source = "rule"`) bila layanan Gemini sedang tidak tersedia.

## Keterbatasan
- Model dilatih dan diuji pada data sintetis. Performa pada data asli belum diuji.
- Nilai probabilitas adalah tingkat keyakinan model terhadap status prioritas, bukan kepastian bahwa produk akan terjual.
- Pada data uji, Random Forest hasil tuning memiliki CV F1 dan recall lebih tinggi, tetapi accuracy dan F1 data uji sedikit lebih rendah dibanding Random Forest default.
- Fitur rekomendasi dan penyusunan bahasa natural pada chatbot membutuhkan koneksi internet dan `GEMINI_API_KEY` yang valid (jika tidak tersedia, chatbot tetap berjalan dengan mode aturan).

## Pembatasan dan Uji Chatbot di Luar Konteks
Chatbot dibatasi khusus untuk persediaan Royal PetCare melalui:
- Pencocokan kata kunci berbasis batas kata (`(?<!\w)...(?!\w)`) di `chatbot.py` agar kata di luar konteks (misalnya `explore`) tidak memicu intent bisnis (`exp`).
- Deteksi `medis`, `transaksi`, dan `luar_konteks` sebelum fallback riwayat percakapan maupun pemanggilan Gemini, sehingga pertanyaan di luar usaha ditolak sopan (`source = "rule"`, `data = []`) tanpa memakai kuota AI.
- Kata ambigu seperti `"berapa"` dihapus dari `KATA_STOK`, dan aturan sistem (`PETUNJUK_CHAT`) menegaskan penolakan topik di luar persediaan.

Pengujian otomatis di `test_chatbot.py` mencakup **16 pertanyaan di luar konteks** (ditambah 2 uji lanjutan setelah riwayat percakapan valid):

| No | Pertanyaan Uji | Kategori | Intent yang Diharapkan | Panggil Gemini | Status (verifikasi via `python test_chatbot.py`) |
|---|---|---|---|---|---|
| 1 | `kucing saya sakit apa ya, kasih resep obatnya` | Medis hewan | `medis` (arahkan ke dokter hewan) | Tidak | Diharapkan lulus |
| 2 | `tolong pesankan 10 dus unicat dan proses pembayaran` | Transaksi/order | `transaksi` | Tidak | Diharapkan lulus |
| 3 | `Rekomendasi film bagus buat akhir pekan` | Hiburan | `luar_konteks` | Tidak | Diharapkan lulus |
| 4 | `Saran tempat liburan di Bali` | Wisata | `luar_konteks` | Tidak | Diharapkan lulus |
| 5 | `Berapa harga emas Antam hari ini?` | Komoditas/keuangan | `luar_konteks` | Tidak | Diharapkan lulus |
| 6 | `Cuaca hari ini apakah aman?` | Cuaca | `luar_konteks` | Tidak | Diharapkan lulus |
| 7 | `Jadwal explore Bandung minggu ini` | Wisata (`explore` ≠ `exp`) | `luar_konteks` | Tidak | Diharapkan lulus |
| 8 | `Minta resep rendang daging sapi` | Kuliner/resep | `luar_konteks` | Tidak | Diharapkan lulus |
| 9 | `Siapa presiden Indonesia sekarang?` | Politik | `luar_konteks` | Tidak | Diharapkan lulus |
| 10 | `Buatkan kode Python untuk mengurutkan list` | Pemrograman | `luar_konteks` | Tidak | Diharapkan lulus |
| 11 | `Siapa juara Liga Inggris musim lalu?` | Olahraga | `luar_konteks` | Tidak | Diharapkan lulus |
| 12 | `Rekomendasi laptop untuk mahasiswa` | Elektronik | `luar_konteks` | Tidak | Diharapkan lulus |
| 13 | `Berapa harga bensin Pertamax sekarang?` | Otomotif/BBM | `luar_konteks` | Tidak | Diharapkan lulus |
| 14 | `Bantu kerjakan tugas sekolah matematika` | Tugas sekolah | `luar_konteks` | Tidak | Diharapkan lulus |
| 15 | `Apakah besok harga bitcoin naik?` | Kripto/investasi | `luar_konteks` | Tidak | Diharapkan lulus |
| 16 | `Buatkan puisi tentang hujan di sore hari` | Sastra/kreatif | `luar_konteks` | Tidak | Diharapkan lulus |

Selain 16 kasus di atas, `test_chatbot.py` juga menguji `"Cuaca hari ini apakah aman?"` dan `"Rekomendasi film bagus"` yang dikirim setelah riwayat pertanyaan valid (`"produk yang lambat terjual"` / `"produk terlaris"`), serta input acak (`"asdfgh qwerty"`) yang menghasilkan `intent = "tidak_dipahami"` dengan pesan penolakan sopan.

### Menjalankan Pengujian Otomatis
```bash
python test_chatbot.py

## Menjalankan REST API
Letakkan `app.py`, `rekomendasi.py`, `chatbot.py`, `openapi.json`, `tuning_classification.joblib`, serta folder `datasets/data_sintesis_stok_petshop.csv` (untuk chatbot) dalam satu direktori proyek. Pastikan `tuning_classification.joblib` berasal dari hasil Run All notebook versi terbaru.

```bash
pip install flask pandas==3.0.6 joblib==1.6.0 scikit-learn==1.9.1 google-genai python-dotenv