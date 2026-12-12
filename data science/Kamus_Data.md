**Kamus Data & Metadata**

_Dataset Stok Royal PetCare (SINTETIS) - Proyek A26-CS071. Versi revisi: ditambah kolom supplier, tabel penjualan harian (sales\_daily), dan batch tambahan dari tim AI Engineer (total 10.000 batch)._

# **Metadata Dataset**

| **Atribut** | **Nilai** |
| --- | --- |
| Jumlah tabel | 2 tabel: batch (stok per batch) dan sales\_daily (penjualan harian) |
| Nama berkas tabel batch | data\_sintesis\_stok\_petshop.csv / .json |
| Nama berkas tabel penjualan harian | sales\_daily\_sintetis.csv |
| Jumlah baris tabel batch | 10.000 (1 baris = 1 batch) |
| Komposisi tabel batch | BTC00001 s/d BTC01300 (1.300 batch awal, stok awal 4 s/d 80) dan BTC01301 s/d BTC10000 (8.700 batch tambahan dari tim AE, stok awal 1 s/d 500) |
| Jumlah kolom tabel batch | 16 (kolom baru: supplier; data\_source sudah ada sebelumnya) |
| Jumlah baris tabel sales\_daily | 305.255 baris (sekitar 11,6 MB), total 591.765 unit terjual (tervalidasi: dijumlah per batch = quantity\_sold) |
| Jumlah kolom tabel sales\_daily | 5 |
| Jumlah produk unik | 73 |
| Jumlah supplier | 4 (nama fiktif) |
| Tanggal snapshot | 2026-11-25 |
| Rentang entry\_date (barang masuk) | 2022-10-25 s/d 2026-11-25 |
| Rentang sale\_date (penjualan harian) | 2022-11-18 s/d 2026-11-24 |
| Seed (reproducibility) | 42 untuk 1.300 batch awal; batch tambahan dibuat tim AE (seed dan metodenya mengikuti catatan tim AE); 43 (seed + 1) untuk tabel sales\_daily |
| Proporsi label | priority\_sale\_flag True ~39% (3.882 batch) : False ~61% (6.118 batch) |
| Sumber data | SINTETIS (bukan transaksi riil) |
| Format tersedia | CSV dan JSON (array of records) untuk tabel batch; CSV untuk sales\_daily |

# **Kamus Data - Tabel batch**

| **Kolom** | **Tipe** | **Deskripsi** | **Contoh** | **Catatan** |
| --- | --- | --- | --- | --- |
| batch\_id | string | ID unik tiap batch | BTC00001 | Primary key |
| product\_id | string | ID produk | PRD001 | FK ke master produk |
| product\_name | string | Nama produk | MEO ADULT TUNA 500 GR | \- |
| category | string | Kategori produk | Makanan Kering | 6 nilai (lihat bawah) |
| supplier | string | Nama pemasok (distributor) produk tersebut | PT Prima Pet Distribusi | BARU. 4 nilai fiktif (lihat bawah); 1 produk = 1 supplier |
| unit\_price | integer | Harga satuan (Rupiah) | 28000 | \- |
| batch\_number | string | Nomor batch | MEO-202602-736 | Format PREFIX-YYYYMM-xxx. Tidak unik (5 baris berbagi nomor dengan batch lain), jangan dipakai sebagai key |
| initial\_stock | integer | Stok awal saat masuk | 38 | \> 0; rentang 1 s/d 500 |
| quantity\_sold | integer | Terjual kumulatif s/d snapshot | 20 | 0 s/d initial\_stock; sama dengan jumlah qty batch tsb di sales\_daily |
| current\_stock | integer | Sisa stok = awal - terjual | 18 | \>= 0 |
| entry\_date | date | Tanggal barang masuk | 2026-05-17 | ISO 8601 |
| expiry\_date | date | Tanggal kedaluwarsa | 2027-10-20 | entry + masa simpan (dengan variasi +/- 20 hari antar batch) |
| days\_until\_expiry | integer | expiry - snapshot | 329 | Bisa negatif (terendah -365) |
| status | string | Status waktu | AMAN | 4 nilai (lihat bawah) |
| priority\_sale\_flag | boolean | TARGET: perlu didahulukan dijual | True | Label untuk model AI. Selalu False bila stok 0 atau sudah kedaluwarsa. Pada 1.300 batch awal ~2% label dibalik acak (noise); label batch tambahan dibuat tim AE |
| data\_source | string | Penanda sumber data | SINTETIS | Konstan (transparansi) |

## **Nilai Kategori (category)**

- Makanan Kering, Makanan Basah, Snack, Susu, Vitamin & Suplemen, Perawatan.

## **Nilai & Ambang Status (status)**

- **AMAN** : days\_until\_expiry > 90 hari
- **WASPADA** : 31 - 90 hari
- **KRITIS** : 0 - 30 hari
- **KADALUARSA** : < 0 hari (sudah lewat)
- Sebaran pada snapshot 2026-11-25: AMAN 4.784 batch, WASPADA 1.645, KRITIS 1.603, KADALUARSA 1.968. Status dihitung dari days\_until\_expiry (0 hari = KRITIS).

## **Nilai Supplier (supplier)**

- **PT Prima Pet Distribusi** : Royal Canin, Pro Plan, NB (diet pemulihan), Happy Cat, Nutri-Plus Gel (26 produk, 3.458 batch).
- **PT Mitra Satwa Nusantara** : Me-O, Meong, Whiskas, Cleo, dan snack kucing (22 produk, 2.747 batch).
- **CV Sumatera Pakan Hewan** : Bolt, Excel, Cat Choize, Maxi, Kitchen Flavor, Life Cat, Lezato, Cattie Care, Omega, Unicat, Luna Cat, Universal Milk (18 produk, 1.834 batch).
- **UD Aceh Pet Supply** : susu (Top Grow, Growsy), Fish O Plus, minyak ikan, shampo, bedak kutu (7 produk, 1.961 batch).
- Nama supplier dan pembagian merek ke supplier adalah KARANGAN tim (bukan data pemasok riil Royal PetCare). Produk dikelompokkan per merek agar menyerupai distribusi pet food pada umumnya.
- Setiap produk hanya punya satu supplier. Supplier ditetapkan setelah kolom lain dibuat dan tidak dipakai untuk menghitung stok, tanggal, maupun label.

# **Kamus Data - Tabel sales\_daily**

Satu baris = jumlah unit satu batch yang terjual pada satu hari. Hari tanpa penjualan tidak punya baris.

| **Kolom** | **Tipe** | **Deskripsi** | **Contoh** | **Catatan** |
| --- | --- | --- | --- | --- |
| batch\_id | string | ID batch yang terjual | BTC00001 | FK ke batch.batch\_id |
| product\_id | string | ID produk | PRD058 | FK ke produk; diulang agar mudah diagregasi per produk |
| sale\_date | date | Tanggal penjualan | 2026-05-25 | ISO 8601; antara entry\_date dan min(snapshot, expiry\_date) |
| qty | integer | Unit terjual pada hari tsb | 3 | \>= 1 (maksimum 173 per baris) |
| data\_source | string | Penanda sumber data | SINTETIS | Konstan (transparansi) |

## **Cara Pembuatan sales\_daily**

- Dipecah dari quantity\_sold setiap batch. 996 batch dengan quantity\_sold = 0 tidak punya baris; 9.004 batch punya penjualan.
- Tanggal tiap unit terjual ditarik acak seragam dari hari aktif batch (entry\_date sampai min(snapshot, expiry\_date)), lalu dijumlahkan per hari. Ini sejalan dengan asumsi permintaan harian konstan per batch saat quantity\_sold dibangkitkan.
- Tidak ada penjualan sebelum entry\_date, setelah expiry\_date, atau setelah snapshot. Penjualan terakhir jatuh pada 2026-11-24.
- Relasi: 1 batch memiliki banyak baris sales\_daily. SUM(qty) per batch sama dengan quantity\_sold (diperiksa dengan assert). Pasangan (batch\_id, sale\_date) tidak duplikat.
- Keterbatasan: pola penjualan harian seragam (tidak ada efek akhir pekan, musim, atau promo). Data ini bukan jurnal kasir riil, sehingga cocok untuk filter periode dan tren, tetapi bukan untuk menyimpulkan pola belanja pelanggan.

# **Catatan Kualitas Data**

- Tidak ada nilai kosong, tidak ada duplikat batch\_id, tidak ada stok negatif.
- expiry\_date selalu lebih besar dari entry\_date; current\_stock = initial\_stock - quantity\_sold pada seluruh baris.
- batch\_number tidak dijamin unik (5 baris memakai nomor yang sama dengan batch lain). Gunakan batch\_id sebagai primary key.
- 1.681 dari 1.968 batch berstatus KADALUARSA masih memiliki current\_stock > 0 (stok sisa yang tidak boleh dijual); labelnya False karena sudah lewat tanggal.
- Batch tambahan (BTC01301 s/d BTC10000) memakai 73 produk, nama, harga, kategori, dan supplier yang sama dengan batch awal. Perbedaannya ada pada rentang stok dan tanggal yang jauh lebih lebar (stok sampai 500, barang masuk sejak 2022, 5.322 batch bestok awal di atas 80).
- Pola label berbeda antara batch awal dan batch tambahan. Pada batch awal, peluang label True turun pada stok besar (sekitar 65% untuk stok 10 ke bawah, 13% untuk stok 40 s/d 80); pada batch tambahan peluangnya relatif sama (sekitar 32 s/d 40%) di semua ukuran stok. Pengguna data perlu mengetahui hal ini sebelum menggabungkan keduanya.
- Dataset dihasilkan ulang dengan skrip ber-seed tetap sehingga dapat direproduksi. Hasil yang sama hanya didapat bila skrip dijalankan berurutan dari awal.
- Seluruh data bersifat SINTETIS, dibuat berdasarkan daftar produk dan harga riil Royal PetCare serta asumsi masa simpan dari riset umum pet food.