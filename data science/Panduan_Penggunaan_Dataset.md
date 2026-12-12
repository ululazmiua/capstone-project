**Panduan Penggunaan Dataset**

*Untuk Tim AI Engineer dan Full-Stack - Proyek A26-CS071, Royal PetCare.*
# **Bagian A - AI Engineer**
**Target (y):** priority\_sale\_flag (klasifikasi biner - produk yang perlu didahulukan dijual).

**Fitur (X) yang dipakai:** category (one-hot), unit\_price, initial\_stock, quantity\_sold, current\_stock, days\_until\_expiry. Fitur turunan opsional: sell\_through = quantity\_sold / initial\_stock; stock\_value = current\_stock \* unit\_price.

**Fitur turunan dari sales\_daily (opsional):** Dari tabel sales\_daily dapat dihitung laju jual harian rata-rata (quantity\_sold dibagi umur batch dalam hari), penjualan 7 atau 30 hari terakhir sebelum snapshot, dan days\_of\_cover = current\_stock / laju jual harian. Sales\_daily berhenti di snapshot, jadi fitur ini tidak memakai data masa depan dan realistis dipakai di produksi. Laju jual memang erat kaitannya dengan label (pada 1.300 batch awal label dibuat dari permintaan harian yang sama), sehingga bandingkan hasil model dengan dan tanpa fitur ini, dan laporkan keduanya.

**Jangan dijadikan fitur:** batch\_id, product\_id, product\_name, batch\_number (ID/teks unik, memicu hafalan), entry\_date & expiry\_date mentah (sudah diwakili days\_until\_expiry), sale\_date mentah, data\_source (konstan), dan supplier. Supplier adalah pengelompokan merek buatan tim (fiktif), bukan sinyal bisnis yang nyata, sehingga tidak dipakai untuk model. Pada uji cepat di data terbaru, menambahkan supplier tidak menaikkan akurasi uji (sekitar 0,89 dengan supplier dan sekitar 0,90 tanpa supplier). Kolom ini dipertahankan di dataset untuk kebutuhan aplikasi (tampilan dan filter), bukan untuk model.

**Antisipasi "model terlalu bagus" (risiko #129):** label sudah dibuat dari simulasi masa depan, bukan rumus langsung dari fitur, sehingga relasinya tidak sempurna (dan pada batch awal ~2% label sengaja dibalik acak). Tetap wajib: laporkan akurasi data uji (bukan latih), gunakan train/test split dan cross-validation, serta bandingkan dengan baseline aturan sederhana (misal flag = current\_stock > 0 dan 0 <= days\_until\_expiry <= 90; batch yang sudah kedaluwarsa dikecualikan karena labelnya selalu False). Jika model tidak mengungguli baseline, laporkan apa adanya beserta keterbatasannya. Akurasi mendekati 1,0 patut dicurigai sebagai kebocoran data.

**Ekspektasi angka:** pada 10.000 batch, uji cepat Random Forest (max\_depth=8, min\_samples\_leaf=5, tiga kali pembagian acak) memberi akurasi uji sekitar 0,89 sampai 0,90. Baseline tebak kelas mayoritas sekitar 0,61; baseline aturan di atas sekitar 0,80. Jadi keunggulan model atas baseline aturan sekitar 10 poin dan perlu dilaporkan apa adanya. Selisih latih-uji kecil bila model diregularisasi (max\_depth, min\_samples\_leaf). Angka final yang dilaporkan harus berasal dari hasil eksperimen tim AE sendiri.

**Dua kelompok data:** Dataset kini berisi dua kelompok batch: 1.300 batch awal (BTC00001 s/d BTC01300, stok 4 s/d 80) dan 8.700 batch tambahan dari tim AE (BTC01301 s/d BTC10000, stok 1 s/d 500). Pola labelnya berbeda: pada batch awal, peluang True turun pada stok besar (sekitar 13% untuk stok 40 s/d 80), sedangkan pada batch tambahan relatif sama di semua ukuran stok (sekitar 32 s/d 40%). Pada uji cepat, model yang dilatih pada satu kelompok dan diuji pada kelompok lain hanya mencapai akurasi sekitar 0,70. Karena itu: catat dan jelaskan cara pembuatan label batch tambahan; laporkan akurasi uji terpisah untuk kedua kelompok, bukan hanya akurasi gabungan; dan batasi input endpoint /predict pada rentang data latih (stok 1 s/d 500), karena model berbasis pohon tidak mengekstrapolasi di luar rentang itu.

**Rekomendasi model:** Logistic Regression (baseline), Decision Tree / Random Forest, opsional XGBoost.

**Penyajian via REST API (sesuai plan):** latih model, simpan dengan joblib, sediakan endpoint Flask POST /predict yang menerima JSON fitur satu batch dan membalas, contoh: {"priority\_sale\_flag": true, "probability": 0.82}.
# **Bagian B - Full-Stack Developer**
**Konsumsi data:** gunakan berkas JSON (array of records) atau CSV untuk tabel batch, dan CSV untuk sales\_daily. Disarankan memecah menjadi tiga tabel: products (product\_id PK, product\_name, category, unit\_price, supplier), batches (batch\_id PK, product\_id FK, batch\_number, initial\_stock, quantity\_sold, current\_stock, entry\_date, expiry\_date, status, priority\_sale\_flag), dan sales\_daily (sale\_id PK buatan database, batch\_id FK, product\_id FK, sale\_date, qty). Supplier melekat pada produk (1 produk = 1 supplier), jadi simpan di products; saat mengisi awal tabel products, ambil pasangan product\_id dan supplier unik dari berkas batch. Jika ingin tabel pemasok tersendiri (supplier\_id PK, supplier\_name), ekstrak 4 nilai unik dan hubungkan lewat FK.

**Tipe kolom di PostgreSQL:** id, nama, dan supplier memakai VARCHAR; harga, stok, dan qty memakai INTEGER; tanggal (entry\_date, expiry\_date, sale\_date) memakai DATE; priority\_sale\_flag memakai BOOLEAN. Jangan beri constraint UNIQUE pada batch\_number karena ada nomor yang sama pada batch berbeda; primary key batch adalah batch\_id.

**Urutan impor:** isi tabel berurutan: products, lalu batches, lalu sales\_daily, karena sales\_daily bergantung pada kedua tabel sebelumnya lewat foreign key.

**days\_until\_expiry jangan disimpan permanen:** hitung saat query atau tampil dengan expiry\_date dikurangi tanggal hari ini (CURRENT\_DATE). Dataset ini memakai snapshot 25 November 2026; di aplikasi gunakan tanggal hari ini agar nilainya otomatis berkurang. Nilai status juga diturunkan ulang dari days\_until\_expiry (ambang: >90 AMAN, 31-90 WASPADA, 0-30 KRITIS, <0 KADALUARSA).

**Konsistensi stok:** total qty di sales\_daily per batch sama dengan quantity\_sold, dan current\_stock = initial\_stock - quantity\_sold. Saat aplikasi mencatat penjualan baru, simpan baris sales\_daily dan perbarui stok batch dalam satu transaksi agar keduanya tidak selisih.

**Dashboard dan filter periode:** gunakan sale\_date untuk filter periode dan grafik tren penjualan (bukan entry\_date). Hari tanpa penjualan tidak punya baris, sehingga grafik harian perlu mengisi hari kosong dengan 0. Data penjualan mencakup 2022-11-18 sampai 2026-11-24 (305.255 baris, sekitar 11,6 MB), jadi jumlahkan di database dan bukan di browser. Untuk demo, atur periode bawaan 6 bulan terakhir. Metrik sell-through = quantity\_sold / initial\_stock. Days of cover = current\_stock / rata-rata penjualan harian N hari terakhir; nilainya estimasi karena penjualan harian bersifat sintetis.

**priority\_sale\_flag di produksi:** nilai baku dari model AI (endpoint Flask tim AE) saat batch dibuat atau diperbarui, bukan dari berkas ini. Di dataset, kolom ini adalah label latih/demo.

**Stok kedaluwarsa:** batch berstatus KADALUARSA yang masih punya stok (1.681 batch dari 1.968 kedaluwarsa pada dataset) tampilkan sebagai stok yang perlu dibuang, bukan prioritas jual (labelnya selalu False). Nilai stok terbuang dapat dihitung current\_stock \* unit\_price.

**Tampilan (UI):** status menjadi badge warna (AMAN hijau, WASPADA kuning, KRITIS oranye, KADALUARSA merah); priority\_sale\_flag bernilai true diberi tanda "Prioritas Jual". Supplier ditampilkan pada detail produk/batch dan disediakan sebagai filter (4 pilihan).

**Validasi input:** stok tidak boleh negatif; expiry\_date harus lebih besar dari entry\_date; qty penjualan minimal 1 dan tidak boleh melebihi current\_stock; kolom wajib tidak boleh kosong.

**Kolom data\_source dan supplier fiktif:** bernilai SINTETIS, dapat ditampilkan atau difilter untuk menandai bahwa data bukan transaksi riil (transparansi). Nama supplier juga fiktif dan bukan data pemasok Royal PetCare.
