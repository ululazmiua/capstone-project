# Data Science - Royal PetCare

Folder ini berisi hasil kerja bidang Data Science untuk proyek capstone Asah (tim A26-CS071): dataset sintetis (skala penuh dan data demo), dokumentasi data, pertanyaan bisnis, analisis stok dan penjualan, serta validasi perhitungan dashboard web Royal PetCare.

## Permasalahan

Royal PetCare memantau stok secara manual tanpa pencatatan batch dan tanggal kedaluwarsa yang terstruktur. Akibatnya, produk sering kedaluwarsa sebelum terjual dan nilainya hilang. Bidang Data Science menyiapkan data, analisis, dan validasi perhitungan agar pemilik serta karyawan bisa melihat produk yang cepat atau lambat terjual, batch yang berisiko kedaluwarsa, dan nilai stok yang berisiko.

## Isi Folder

| File | Keterangan |
|---|---|
| `data_sintesis_stok_petshop.csv` | Dataset batch stok utama untuk analisis (10.000 baris, 16 kolom, termasuk supplier) |
| `sales_daily_sintetis.csv` | Dataset penjualan harian utama untuk analisis (305.255 baris, 5 kolom) |
| `data_demo.xlsx` | Data demo mentah (tanpa rumus) berisi 5 sheet tabel yang sinkron dengan database demo web (`suppliers`, `products`, `batches`, `barang_masuk`, `sales`) |
| `Kamus_Data.md` | Penjelasan setiap kolom, tipe data, dan aturan pembuatan data |
| `Panduan_Penggunaan_Dataset.md` | Cara memakai dataset untuk tim AI Engineer dan Full-Stack |
| `PertanyaanBisnis.md` | Tiga pertanyaan bisnis beserta metrik dan rumusnya |
| `Analisis_Data_Stok_dan_Sales_RoyalPetCare.ipynb` | Notebook gathering, assessing, cleaning, EDA, visualisasi, dan kesimpulan (dataset utama) |
| `validasi_perhitungan_dashboard.ipynb` | Notebook validasi independen seluruh metrik dashboard web menggunakan `data_demo.xlsx` |
| `Dasbor Streamlit/` | Prototipe dashboard Streamlit (`dashboard.py`, `requirements.txt`, `README.md`). Cara menjalankan ada di README di dalam folder tersebut |

## Dataset

### A. Dataset Analisis Utama (Skala Penuh)

- **Jenis:** data sintetis (kolom `data_source` = SINTETIS), tanpa data pribadi pelanggan.
- **Acuan:** buku operasional kasir Royal PetCare 2026 (daftar produk, kategori, harga, contoh laporan penjualan harian).
- **Pembuatan:** skrip Python dengan seed tetap sehingga hasilnya bisa direproduksi. Tanggal acuan (snapshot) data: `2026-11-25`.
- **Hubungan tabel:** `sales_daily_sintetis.csv` terhubung ke tabel batch lewat `batch_id` dan `product_id`.

| Tabel | Jumlah baris | Kolom |
|---|---|---|
| Batch stok | 10.000 (73 produk, 6 kategori, 4 supplier) | `batch_id`, `product_id`, `product_name`, `category`, `supplier`, `unit_price`, `batch_number`, `initial_stock`, `quantity_sold`, `current_stock`, `entry_date`, `expiry_date`, `days_until_expiry`, `status`, `priority_sale_flag`, `data_source` |
| Penjualan | 305.255 (tanggal 2022-11-18 s.d. 2026-11-24) | `batch_id`, `product_id`, `sale_date`, `qty`, `data_source` |

Penjelasan lengkap tiap kolom ada di `Kamus_Data.md`.

### B. Data Demo & Validasi Dashboard (`data_demo.xlsx`)

- **Jenis:** subset/data demo sintetis mentah (tanpa rumus Excel) yang disinkronkan dengan database demo website Royal PetCare (`PostgreSQL`) untuk pengujian dan validasi silang hasil dashboard.
- **Hubungan tabel:** `batches` terhubung ke `products` lewat `product_id`; `barang_masuk` dan `sales` terhubung ke `batches` lewat `batch_id`; `barang_masuk` terhubung ke `suppliers` lewat `supplier_id`.
- **Tanggal acuan validasi:** `2026-12-19` (sesuai tanggal pengujian dashboard web).

| Sheet / Tabel | Jumlah baris | Kolom | Keterangan |
|---|---|---|---|
| `suppliers` | 4 | `supplier_id`, `name`, `phone`, `email`, `address` | Master data supplier |
| `products` | 30 | `product_id`, `product_name`, `category`, `product_code` | Master produk (6 kategori: Makanan Basah, Makanan Kering, Perawatan, Snack, Susu, Vitamin & Suplemen) |
| `batches` | 100 | `batch_id`, `product_id`, `batch_number`, `initial_stock`, `current_stock`, `unit_price`, `expiry_date`, `created_at`, `batch_code` | Masuk `2026-07-01` s.d. `2026-12-05`; kedaluwarsa `2026-10-18` s.d. `2029-02-19` |
| `barang_masuk` | 100 | `barang_masuk_id`, `batch_id`, `supplier_id`, `quantity`, `received_at`, `created_at` | Tanggal terima `2026-07-01` s.d. `2026-12-05` (total `4.928` unit) |
| `sales` | 1.000 | `sale_id`, `batch_id`, `quantity`, `unit_price`, `total`, `sold_at`, `created_at` | Transaksi `2026-07-07` s.d. `2026-12-18` (total `1.474` unit, omzet `Rp51.004.900`) |

## Pertanyaan Bisnis

1. Produk apa yang paling cepat dan paling lambat terjual (unit per hari), dan kategori apa yang volume penjualannya terbesar? Produk mana yang sudah tersimpan 90 hari atau lebih dengan penjualan kurang dari 10% stok awal?
2. Pada tanggal acuan, berapa unit stok yang sudah kedaluwarsa serta akan kedaluwarsa dalam 0-30 hari dan 31-60 hari, dan batch mana yang diperkirakan tidak habis sebelum kedaluwarsa?
3. Pada tanggal acuan, berapa nilai jual (Rp) stok yang sudah kedaluwarsa atau diperkirakan tidak terjual per kategori, dan 10 produk mana yang nilainya paling besar?

*(Pada analisis dataset utama, tanggal acuan yang digunakan adalah 25 November 2026; pada validasi dashboard data demo digunakan tanggal acuan 19 Desember 2026.)*

Metrik yang dipakai (contoh hitung ada di `PertanyaanBisnis.md`):

| Metrik | Perhitungan |
|---|---|
| Sell-through | `quantity_sold / initial_stock` (atau dalam persen `x 100%`) |
| Unit per hari (peringkat produk) | `total_terjual_periode / jumlah_hari_periode` |
| Kecepatan jual per batch (velocity) | `quantity_sold / hari_jual`, dengan `hari_jual = max(1, min(tanggal_acuan, expiry_date) - entry_date)` |
| Nilai stok | `current_stock x unit_price` |
| Dead stock / stok mengendap | `umur_batch >= 90 hari`, `current_stock > 0`, dan `sell-through < 10%` |
| Proyeksi sisa stok saat kedaluwarsa | `max(0, current_stock - (velocity x sisa_hari))` jika `sisa_hari >= 0`, selain itu `0` |
| Nilai stok berisiko | `nilai_kedaluwarsa` (`sisa_hari < 0`) + `nilai_tidak_terjual` (`perkiraan_sisa x unit_price`), tidak dihitung ganda |

## Pengolahan Data (Assessing & Cleaning)

**Dataset Analisis Utama**

| Pemeriksaan | Data stok | Data penjualan |
|---|---|---|
| Data kosong | Tidak ada | Tidak ada |
| Data duplikat | 0 baris | 0 baris |
| Konsistensi `initial_stock = quantity_sold + current_stock` | Semua baris konsisten | - |
| Nilai kategori dan status | Konsisten, tidak ada typo | - |
| Integritas `product_id` | - | Semua terdaftar di data stok |
| Masalah ditemukan | `entry_date` dan `expiry_date` bertipe string | `sale_date` bertipe string |
| Penanganan | Diubah ke `datetime` | Diubah ke `datetime` |

**Data Demo (`data_demo.xlsx`)**

- Tidak ada data kosong maupun baris duplikat pada kelima sheet.
- Integritas stok konsisten (selisih = `0`): `SUM(initial_stock - current_stock)` = `4.928 - 3.454` = `1.474` unit (sama dengan `SUM(sales.quantity)`), dan `SUM(barang_masuk.quantity)` = `4.928` unit (sama dengan `SUM(batches.initial_stock)`).
- Seluruh baris `sales` konsisten (`quantity x unit_price = total`), dan seluruh *foreign key* (`product_id`, `batch_id`, `supplier_id`) valid.
- Kolom tanggal (`created_at`, `expiry_date`, `received_at`, `sold_at`) dikonversi ke `datetime` di dalam notebook `validasi_perhitungan_dashboard.ipynb`.

## Hasil Analisis (Dataset Utama — Snapshot 2026-11-25)

**Kecepatan jual dan dead stock**
- Sell-through tertinggi: Makanan Basah (51,2%), Snack (49,2%), Susu (47,5%). Terendah: Makanan Kering (41,1%).
- Volume penjualan terbesar: Makanan Kering (243.476 unit) dan Makanan Basah (133.034 unit).
- Dead stock: 2.088 batch (20,9% dari 10.000 batch), 414.995 unit, bernilai Rp24.038.411.770 (54,4% dari total nilai stok).

**Risiko kedaluwarsa**
- Dari stok yang masih tercatat (730.646 unit): 151.103 unit sudah kedaluwarsa, 167.339 unit akan kedaluwarsa dalam 0-30 hari, 88.102 unit dalam 31-60 hari, dan 324.102 unit masih di atas 60 hari.
- Diproyeksikan 6.048 batch (70,2% dari batch yang masih memiliki stok) tidak habis terjual sebelum kedaluwarsa, sekitar 627.796 unit.

**Nilai stok berisiko**
- Per kategori: Makanan Kering Rp24,46 miliar, Vitamin & Suplemen Rp5,91 miliar, Perawatan Rp4,27 miliar.
- Produk teratas: NUTRI-PLUS GEL (Rp4,97 miliar) dan SHAMPO SEBAZOLE (Rp3,37 miliar).

Rekomendasi tindakan dan visualisasi lengkap ada di bagian *Conclusion & Recommendation* notebook `Analisis_Data_Stok_dan_Sales_RoyalPetCare.ipynb`.

## Validasi Perhitungan Dashboard (Data Demo — 2026-12-19)

Perhitungan independen di `validasi_perhitungan_dashboard.ipynb` menggunakan filter bawaan (`Semua kategori`, `6 bulan terakhir`: `2026-07-01` s.d. `2026-12-19`, **172 hari**) telah dicocokkan dengan dashboard web Royal PetCare dengan hasil **sesuai (selisih = 0)** pada keempat kartu utama dan konsisten pada seluruh metrik pendukung:

| Komponen Dashboard | Hasil Perhitungan Notebook | Nilai Persis |
|---|---|---|
| Sudah kedaluwarsa (`< 0 hari`) | `491 unit` · `14 batch` · `Rp40,0 jt` | `Rp39.994.000` |
| Kedaluwarsa `0-30 hari` | `582 unit` · `14 batch` | - |
| Kedaluwarsa `31-60 hari` | `566 unit` · `12 batch` | - |
| Nilai stok berisiko | `Rp131,1 jt` · `1.380 unit` tidak habis | `Rp131.067.359` (`1.380,33 unit`) |
| Stok mengendap (`>= 90 hari`, `< 10%` terjual) | `16 batch` dari `13 produk` (`698 unit`) | - |
| Tabel Perlu Diperhatikan (`0-30 hari`, stok `> 0`) | `14 batch` total (5 teratas tampil di dashboard) | - |

Ringkasan tambahan pada data demo:
- **Penjualan bulanan (total `1.474 unit` / `Rp51.004.900`):** Jul `59`, Agu `130`, Sep `167`, Okt `245`, Nov `535`, Des `338`.
- **Nilai berisiko per kategori (total persis `Rp131.067.359`):** Makanan Kering `Rp63,5 jt` (`34` batch), Vitamin & Suplemen `Rp36,9 jt` (`11` batch), Perawatan `Rp19,3 jt` (`9` batch), Makanan Basah `Rp4,7 jt` (`25` batch), Snack `Rp4,1 jt` (`12` batch), Susu `Rp2,5 jt` (`9` batch).

Rincian peringkat Top 5 produk terlaris/paling lambat, daftar stok mengendap, daftar perlu diperhatikan, serta Top 10 produk berisiko dapat dilihat langsung di notebook `validasi_perhitungan_dashboard.ipynb`.

## Dashboard

Folder [Dasbor Streamlit](Dasbor%20Streamlit/README.md) berisi prototipe dashboard Streamlit dari tim Data Science untuk menampilkan hasil analisis stok dan penjualan. Dashboard final yang dipakai pengguna adalah dashboard yang terintegrasi di website (dikerjakan tim Full-Stack), dan logika perhitungannya divalidasi secara independen lewat `validasi_perhitungan_dashboard.ipynb`. Cara menjalankan prototipe ada di `README.md` di dalam folder tersebut.

## Keterbatasan

- Seluruh data (baik dataset analisis utama maupun data demo) bersifat sintetis dan dibuat berdasarkan asumsi serta acuan buku kasir, sehingga hasil analisis belum menggambarkan kondisi usaha sebenarnya.
- Dataset analisis utama (`10.000 batch`, snapshot `2026-11-25`) dan data demo (`100 batch`, tanggal acuan `2026-12-19`) memiliki skala dan rentang tanggal yang berbeda, sehingga angka keduanya tidak dibandingkan langsung.
- Pola dan tren penjualan adalah hasil simulasi, termasuk kenaikan volume penjualan bulanan, jadi tidak bisa ditafsirkan sebagai pertumbuhan bisnis nyata.
- Nilai stok dihitung dari harga jual (`unit_price`), bukan harga modal.
- Proyeksi sisa stok memakai kecepatan jual rata-rata batch (`quantity_sold / hari_jual`), sehingga hanya perkiraan kasar.
- Pada validasi data demo, jumlah tampilan ringkas per kategori yang dibulatkan 1 desimal (`131,0 jt`) berbeda `0,1 jt` dari total nilai persis (`Rp131.067.359` → `Rp131,1 jt`) semata karena pembulatan tampilan per baris, bukan selisih perhitungan.

## Cara Menjalankan Notebook

Instal library terlebih dahulu (`openpyxl` diperlukan untuk membaca file `.xlsx`):

```bash
pip install numpy pandas matplotlib seaborn openpyxl jupyter
```

### 1. `Analisis_Data_Stok_dan_Sales_RoyalPetCare.ipynb`
1. Buka notebook di Jupyter atau Google Colab, lalu jalankan semua sel (*Run All*).
2. Notebook membaca dataset dari tautan Google Drive. Untuk memakai file lokal, ganti `pd.read_csv(...)` pada bagian *Gathering Data* dengan path ke `data_sintesis_stok_petshop.csv` dan `sales_daily_sintetis.csv`.

### 2. `validasi_perhitungan_dashboard.ipynb`
1. Siapkan file `data_demo.xlsx` di folder lokal atau Google Drive.
2. Pada sel pertama, sesuaikan variabel `file_path` (path lokal, hasil `files.upload()`, atau path Google Drive setelah `drive.mount('/content/drive')`).
3. Sesuaikan parameter di sel konfigurasi bila diperlukan (`TANGGAL_ACUAN`, `FILTER_KATEGORI`, `FILTER_PERIODE`), lalu jalankan semua sel (*Run All*) untuk mereproduksi dan mencocokkan angka dengan dashboard web.

## Sumber

- Data acuan: buku operasional kasir Royal PetCare 2026
- Dataset: dibuat tim Data Science (data sintetis)
- Bahasa: Python 3.13.18
- Library: numpy 2.4.6, pandas 2.2.3, matplotlib 3.10.0, seaborn 0.13.2, openpyxl

## Anggota Data Science

- Andini Febrina: pembuatan data sintetis, pengolahan data (assessing & cleaning), kamus data, perancangan dashboard
- Cut Jazlin Amina: perumusan pertanyaan bisnis dan metrik, analisis penjualan dan stok, validasi hasil analisis
