# Royal PetCare – Front End (Tim A26-CS071)

Antarmuka web Royal PetCare untuk mengelola stok, barang masuk, penjualan, supplier, dan akun karyawan toko. Halaman Stok & Batch menampilkan status prioritas dan rekomendasi dari model AI, dan pengguna dapat bertanya melalui chatbot asisten.

## Menjalankan

Front-end mengambil semua data dari backend, sehingga backend (`http://127.0.0.1:5000`) harus sudah berjalan. Status prioritas, rekomendasi, dan jawaban chatbot juga membutuhkan layanan AI (`http://127.0.0.1:5001`); jika layanan itu tidak berjalan, halaman lain tetap bisa dipakai. Cara menjalankan keduanya ada di README folder `backend` dan `ai enggineering`.

Masuk ke folder front-end:

```bash
cd front-end
```

Instal seluruh dependency:

```bash
npm install
```

Jalankan dalam mode development:

```bash
npm run dev
```

Buka aplikasi di `http://localhost:5173` (bukan `127.0.0.1`), karena hanya alamat itu yang diizinkan oleh backend. Jika port 5173 sedang dipakai, `npm run dev` akan berhenti dengan pesan kesalahan; tutup aplikasi yang memakai port tersebut lalu jalankan ulang.

Untuk membuat build produksi:

```bash
npm run build
```

## Teknologi yang Digunakan

- **React 18** – Library untuk membangun antarmuka.
- **Vite 5** – Module bundler dan server development.
- **Tailwind CSS** – Framework CSS untuk tampilan dan tata letak responsif.
- **React Router** – Navigasi antarhalaman dan pembatasan halaman sesuai peran.
- **axios** – Pemanggilan REST API ke backend.

## Akun dan Peran

1. Halaman awal (Landing) menjelaskan fitur aplikasi, arti status batch, dan panduan penggunaan, lalu mengarahkan ke Daftar atau Masuk.
2. Karyawan baru mendaftar dengan nama lengkap, username, email, dan password.
3. Akun baru hanya bisa dipakai setelah disetujui admin.
4. Masuk memakai email atau username dan password. Sesi login disimpan di browser sampai pengguna menekan Keluar.

| Halaman | Admin | Karyawan |
|---|---|---|
| Dashboard | Lihat | Lihat |
| Stok & Batch | Lihat | Lihat |
| Penjualan | – | Catat dan lihat riwayat |
| Barang Masuk | Lihat riwayat per periode | Catat dan lihat riwayat |
| Supplier | Lihat | Tambah, ubah, hapus |
| Kelola Karyawan | Kelola akun dan pendaftaran | – |

Tombol **Tanya Asisten** (chatbot) tersedia di semua halaman setelah login, untuk admin maupun karyawan.

## Fitur per Halaman

### Dashboard
- Kartu ringkasan: batch yang sudah kedaluwarsa, kedaluwarsa dalam 0–30 hari, kedaluwarsa dalam 31–60 hari, dan nilai stok berisiko.
- Grafik ringkasan penjualan per hari, minggu, atau bulan.
- Peringkat produk berdasarkan rata-rata terjual per hari, daftar batch yang perlu diperhatikan, dan nilai berisiko per kategori.
- Dapat disaring per kategori dan per periode (6 bulan terakhir, 3 bulan terakhir, atau seluruh periode).
- Angka dihitung di front-end oleh `src/dashboardData.js` dengan rumus dari tim Data Science.

### Stok & Batch
- Daftar batch diurutkan dari yang paling dekat kedaluwarsa, ditampilkan 30 baris dulu dengan tombol **Tampilkan 30 lagi**.
- Pencarian berdasarkan nama produk atau nomor batch, filter masa simpan, kategori, dan prioritas, serta tombol **Stok menipis**.
- Status masa simpan dihitung dari tanggal hari ini: `Aman`, `Waspada (31–90 hari)`, `Kritis (≤ 30 hari)`, dan `Kedaluwarsa`. Kolom Sisa hari menampilkan "… hari lagi" atau "Lewat … hari".
- Kolom **Status** menampilkan Prioritas Dijual atau Bukan prioritas dari model AI. Batch kedaluwarsa selalu Bukan prioritas, sedangkan batch yang stoknya habis ditandai "–". Jika status gagal dimuat, muncul pesan dengan tombol **Coba lagi**.
- Tombol **Lihat Saran** menampilkan rekomendasi tindakan beserta alasannya. Rekomendasi baru diminta saat tombol diklik. Untuk batch kedaluwarsa, saran "Tarik dari penjualan" langsung ditampilkan.
- Tombol **Stok menipis** menampilkan batch dari produk yang total stoknya (dari batch yang belum kedaluwarsa) tinggal 30 atau kurang, sebagai pengingat untuk menambah stok. Angka di tombol menunjukkan jumlah produk tersebut.

### Penjualan (karyawan)
- Mencatat barang terjual: pilih produk, pilih batch, lalu isi jumlah dan tanggal. Jumlah tidak bisa melebihi stok batch, dan tanggal tidak bisa melewati hari ini.
- Hanya batch yang belum kedaluwarsa dan masih punya stok yang bisa dipilih. Batch yang disarankan (berstatus prioritas dan paling dekat kedaluwarsa) otomatis terpilih, tetapi batch lain tetap bisa dipilih.
- Riwayat penjualan dapat disaring berdasarkan rentang tanggal, lengkap dengan jumlah transaksi, total unit, dan total pendapatan.

### Barang Masuk
- Karyawan mencatat barang masuk untuk **produk baru** atau **produk terdaftar**: produk, kategori, jumlah, harga satuan, tanggal masuk, tanggal kedaluwarsa, dan supplier. Nomor batch dibuat otomatis.
- Karyawan dapat mencari riwayat barang masuk berdasarkan produk, batch, atau supplier.
- Admin melihat riwayat barang masuk berdasarkan periode tanggal.

### Supplier
- Karyawan dapat menambah, mengubah, dan menghapus supplier (nama, email, telepon, dan alamat).
- Admin hanya dapat melihat daftar supplier.

### Kelola Karyawan (admin)
- **Permintaan pendaftaran**: menyetujui atau menolak akun baru. Jumlah permintaan yang menunggu tampil sebagai angka di menu dan diperbarui setiap 30 detik.
- **Riwayat penolakan**: daftar pendaftaran yang ditolak, yang bisa dihapus.
- **Akun pengguna**: menambah, mengubah, dan menghapus akun, serta mengatur role (Admin atau Karyawan) dan status (Aktif atau Nonaktif).

### Chatbot Asisten
- Chatbot internal toko untuk bertanya tentang stok, penjualan, dan rekomendasi. Tersedia pertanyaan cepat, dan satu pertanyaan maksimal 500 karakter.
- Riwayat percakapan tersimpan per akun dan dapat dihapus melalui tombol hapus percakapan.
- Jika sesi login habis, muncul tombol **Login ulang**. Jika asisten sibuk, terlalu lama menjawab, atau tidak bisa dihubungi, muncul pesan yang mudah dipahami dan tombol **Coba lagi**.

## Sumber Data

Semua data diambil dari REST API backend dengan axios.

| File | Endpoint backend |
|---|---|
| `src/api.js` | Login, pendaftaran, barang masuk, penjualan, supplier, dan akun karyawan |
| `src/prediksiAi.js` | `GET /api/prediksi/prioritas` (status prioritas) |
| `src/pages/Batch.jsx` | `POST /api/prediksi/:batchId/rekomendasi` (rekomendasi per batch) |
| `src/chatApi.js` | `POST /api/chat`, `GET /api/chat/riwayat`, `DELETE /api/chat/riwayat` |

## Struktur

```text
front-end/
├── public/
│   └── favicon.png
├── src/
│   ├── components/
│   │   └── Chatbot.jsx
│   ├── layouts/
│   │   └── DashboardLayout.jsx
│   ├── pages/
│   │   ├── admin/
│   │   │   ├── BarangMasuk.jsx
│   │   │   ├── components.jsx
│   │   │   ├── dates.js
│   │   │   ├── Karyawan.jsx
│   │   │   └── Supplier.jsx
│   │   ├── BarangMasuk.jsx
│   │   ├── Batch.jsx
│   │   ├── Dashboard.jsx
│   │   ├── Landing.jsx
│   │   ├── Login.jsx
│   │   ├── Penjualan.jsx
│   │   ├── Register.jsx
│   │   └── Suppliers.jsx
│   ├── routes/
│   │   └── ProtectedRoute.jsx
│   ├── api.js
│   ├── App.jsx
│   ├── chatApi.js
│   ├── dashboardData.js
│   ├── main.jsx
│   ├── prediksiAi.js
│   ├── styles.css
│   └── util.js
├── .gitignore
├── Logo.jpg
├── index.html
├── package.json
├── package-lock.json
├── readme.md
├── tailwind.config.js
└── vite.config.js
```

## Catatan

- Jalankan backend lebih dulu sebelum membuka front-end, karena semua data diambil dari backend.
- Buka aplikasi melalui `http://localhost:5173` agar tidak ditolak oleh pengaturan CORS backend.
- Folder `node_modules` dan `dist` tidak diunggah ke repository; jalankan `npm install` setelah clone.

---

**Royal PetCare – Sistem Informasi Manajemen Inventaris Pet Shop**

Front-End Development – Tim A26-CS071
