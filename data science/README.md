# Data Science - Royal PetCare

Folder ini berisi hasil kerja bidang Data Science untuk proyek capstone Asah (tim A26-CS071): dataset sintetis, dokumentasi data, pertanyaan bisnis, serta analisis stok dan penjualan Royal PetCare.

## Permasalahan

Royal PetCare memantau stok secara manual tanpa pencatatan batch dan tanggal kedaluwarsa yang terstruktur. Akibatnya, produk sering kedaluwarsa sebelum terjual dan nilainya hilang. Bidang Data Science menyiapkan data dan analisis agar pemilik dan karyawan bisa melihat produk yang cepat atau lambat terjual, batch yang berisiko kedaluwarsa, dan nilai stok yang berisiko.

## Isi Folder

| File | Keterangan |
|---|---|
| `data_sintesis_stok_petshop.csv` | Dataset batch stok (10.000 baris, 16 kolom, termasuk supplier) |
| `sales_daily_sintetis.csv` | Dataset penjualan (305.255 baris, 5 kolom) |
| `Kamus_Data.md` | Penjelasan setiap kolom, tipe data, dan aturan pembuatan data |
| `Panduan_Penggunaan_Dataset.md` | Cara memakai dataset untuk tim AI Engineer dan Full-Stack |
| `PertanyaanBisnis.md` | Tiga pertanyaan bisnis beserta metrik dan rumusnya |
| `Analisis_Data_Stok_dan_Sales_RoyalPetCare.ipynb` | Notebook gathering, assessing, cleaning, EDA, visualisasi, dan kesimpulan |
| `Dasbor Streamlit/` | Prototipe dashboard Streamlit (`dashboard.py`, `requirements.txt`, `README.md`). Cara menjalankan ada di README di dalam folder tersebut |

## Dataset

- **Jenis:** data sintetis (kolom `data_source` = SINTETIS), tanpa data pribadi pelanggan.
- **Acuan:** buku operasional kasir Royal PetCare 2026 (daftar produk, kategori, harga, contoh laporan penjualan harian).
- **Pembuatan:** skrip Python dengan seed tetap sehingga hasilnya bisa direproduksi. Tanggal acuan (snapshot) data: 2026-11-25.
- **Hubungan tabel:** `sales_daily_sintetis.csv` terhubung ke tabel batch lewat `batch_id` dan `product_id`.

| Tabel | Jumlah baris | Kolom |
|---|---|---|
| Batch stok | 10.000 (73 produk, 6 kategori, 4 supplier) | `batch_id`, `product_id`, `product_name`, `category`, `supplier`, `unit_price`, `batch_number`, `initial_stock`, `quantity_sold`, `current_stock`, `entry_date`, `expiry_date`, `days_until_expiry`, `status`, `priority_sale_flag`, `data_source` |
| Penjualan | 305.255 (tanggal 2022-11-18 s.d. 2026-11-24) | `batch_id`, `product_id`, `sale_date`, `qty`, `data_source` |

Penjelasan lengkap tiap kolom ada di `Kamus_Data.md`.

## Pertanyaan Bisnis

1. Produk apa yang paling cepat dan paling lambat terjual (unit per hari), dan kategori apa yang volume penjualannya terbesar? Produk mana yang sudah tersimpan 90 hari atau lebih dengan penjualan kurang dari 10% stok awal per 25 November 2026?
2. Per 25 November 2026, berapa unit stok yang sudah kedaluwarsa serta akan kedaluwarsa dalam 0-30 hari dan 31-60 hari, dan batch mana yang diperkirakan tidak habis sebelum kedaluwarsa?
3. Per 25 November 2026, berapa nilai jual (Rp) stok yang sudah kedaluwarsa atau diperkirakan tidak terjual per kategori, dan 10 produk mana yang nilainya paling besar?

Metrik yang dipakai (rumus lengkap ada di `PertanyaanBisnis.md`):

| Metrik | Perhitungan |
|---|---|
| Sell-through | `quantity_sold / initial_stock` |
| Kecepatan jual (velocity) | `quantity_sold / umur batch (hari)` |
| Nilai stok | `current_stock x unit_price` |
| Dead stock | umur batch >= 90 hari, stok masih ada, sell-through < 10% |
| Proyeksi sisa stok saat kedaluwarsa | `current_stock - (velocity x sisa hari kedaluwarsa)` |

## Pengolahan Data (Assessing & Cleaning)

| Pemeriksaan | Data stok | Data penjualan |
|---|---|---|
| Data kosong | Tidak ada | Tidak ada |
| Data duplikat | 0 baris | 0 baris |
| Konsistensi `initial_stock = quantity_sold + current_stock` | Semua baris konsisten | - |
| Nilai kategori dan status | Konsisten, tidak ada typo | - |
| Integritas `product_id` | - | Semua terdaftar di data stok |
| Masalah ditemukan | `entry_date` dan `expiry_date` bertipe string | `sale_date` bertipe string |
| Penanganan | Diubah ke `datetime` | Diubah ke `datetime` |

## Hasil Analisis

**Kecepatan jual dan dead stock**
- Sell-through tertinggi: Makanan Basah (51,2%), Snack (49,2%), Susu (47,5%). Terendah: Makanan Kering (41,1%).
- Volume penjualan terbesar: Makanan Kering (243.476 unit) dan Makanan Basah (133.034 unit).
- Dead stock: 2.088 batch (20,9% dari 10.000 batch), 414.995 unit, bernilai Rp24.038.411.770 (54,4% dari total nilai stok).

**Risiko kedaluwarsa**
- Dari stok yang masih tercatat: 151.103 unit sudah kedaluwarsa, 167.339 unit akan kedaluwarsa dalam 0-30 hari, 88.102 unit dalam 31-60 hari, dan 324.102 unit masih di atas 60 hari.
- Diproyeksikan 6.048 batch (70,2% dari batch yang masih memiliki stok) tidak habis terjual sebelum kedaluwarsa, sekitar 627.796 unit.

**Nilai stok berisiko**
- Per kategori: Makanan Kering Rp24,46 miliar, Vitamin & Suplemen Rp5,91 miliar, Perawatan Rp4,27 miliar.
- Produk teratas: NUTRI-PLUS GEL (Rp4,97 miliar) dan SHAMPO SEBAZOLE (Rp3,37 miliar).

Rekomendasi tindakan dan visualisasi lengkap ada di bagian *Conclusion & Recommendation* notebook.

## Dashboard

Folder [Dasbor Streamlit](Dasbor%20Streamlit/README.md) berisi prototipe dashboard Streamlit dari tim Data Science untuk menampilkan hasil analisis stok dan penjualan. Dashboard final yang dipakai pengguna adalah dashboard yang terintegrasi di website (dikerjakan tim Full-Stack). Cara menjalankan prototipe ada di `README.md` di dalam folder tersebut.

## Keterbatasan

- Seluruh data bersifat sintetis dan dibuat berdasarkan asumsi serta acuan buku kasir, sehingga hasil analisis belum menggambarkan kondisi usaha sebenarnya.
- Pola dan tren penjualan adalah hasil simulasi, termasuk kenaikan volume penjualan bulanan, jadi tidak bisa ditafsirkan sebagai pertumbuhan bisnis nyata.
- Nilai stok dihitung dari harga jual (`unit_price`), bukan harga modal.
- Proyeksi sisa stok memakai kecepatan jual rata-rata sepanjang umur batch, sehingga hanya perkiraan kasar.

## Cara Menjalankan Notebook

1. Instal library:

   ```
   pip install numpy pandas matplotlib seaborn jupyter
   ```
2. Buka `Analisis_Data_Stok_dan_Sales_RoyalPetCare.ipynb`, lalu jalankan semua sel (Run All).
3. Notebook membaca dataset dari tautan Google Drive. Untuk memakai file lokal, ganti `pd.read_csv(...)` pada bagian *Gathering Data* dengan path ke `data_sintesis_stok_petshop.csv` dan `sales_daily_sintetis.csv`.

## Sumber

- Data acuan: buku operasional kasir Royal PetCare 2026
- Dataset: dibuat tim Data Science (data sintetis)
- Bahasa: Python [3.13.18]
- Library: numpy [2.4.6], pandas [2.2.3], matplotlib [3.10.0], seaborn [0.13.2]

## Anggota Data Science

- Andini Febrina: pembuatan data sintetis, pengolahan data (assessing & cleaning), kamus data, perancangan dashboard
- Cut Jazlin Amina: perumusan pertanyaan bisnis dan metrik, analisis penjualan dan stok, validasi hasil analisis
