# Royal PetCare – Backend (Tim A26-CS071)

Backend menggunakan Node.js, Express.js, dan PostgreSQL sebagai pengelola data utama aplikasi.

## Menjalankan

Pastikan PostgreSQL sudah berjalan dan database `petcare_db` telah tersedia.

Masuk ke folder backend:

```bash
cd backend
```

Instal seluruh dependency:

```bash
npm install
```

Buat file `.env` pada folder backend dengan konfigurasi berikut:

```env
PORT=5000
DB_USER=postgres
DB_HOST=localhost
DB_NAME=petcare_db
DB_PASSWORD=password_postgresql
DB_PORT=5433
```

Sesuaikan `DB_PASSWORD` dengan password PostgreSQL pada komputer masing-masing.

Jalankan backend dalam mode development:

```bash
npm run dev
```

Atau jalankan dalam mode biasa:

```bash
npm start
```

Backend berjalan di:

```text
http://localhost:5000
```

Frontend menggunakan backend ini untuk mengambil dan mengelola data aplikasi melalui REST API. Frontend dijalankan di `http://localhost:5173`, yang telah diizinkan melalui konfigurasi CORS backend.

Layanan model AI pada folder `ai enggineering` berjalan secara terpisah di `http://127.0.0.1:5001`. Layanan tersebut diperlukan untuk menampilkan hasil klasifikasi prioritas penjualan pada halaman Stok & Batch.

## Teknologi yang Digunakan

- **Node.js** – Runtime JavaScript untuk menjalankan backend.
- **Express.js** – Framework untuk membangun REST API.
- **PostgreSQL** – Database relasional untuk menyimpan data aplikasi.
- **pg** – Library koneksi Node.js dengan PostgreSQL.
- **bcryptjs** – Library untuk hashing password.
- **jsonwebtoken (JWT)** – Autentikasi berbasis token.
- **Joi** – Validasi data request API.
- **dotenv** – Pengelolaan konfigurasi environment.
- **cors** – Pengaturan akses komunikasi frontend dan backend.
- **nodemon** – Menjalankan ulang server secara otomatis selama pengembangan.

## Sumber Data

- Data pengguna dan autentikasi dikelola melalui backend dan disimpan di PostgreSQL.
- Data produk dan batch digunakan untuk mengelola informasi stok serta tanggal kedaluwarsa.
- Data barang masuk digunakan untuk mencatat penambahan persediaan.
- Data penjualan digunakan untuk mencatat transaksi dan jumlah produk terjual.
- Data supplier digunakan untuk mengelola informasi pemasok.
- Data klasifikasi AI digunakan untuk menentukan prioritas penjualan produk berdasarkan kondisi stok dan masa kedaluwarsa.

## Integrasi Sistem

Backend menjadi penghubung antara frontend, database PostgreSQL, dan layanan AI.

- **Frontend:** `http://localhost:5173`
- **Backend REST API:** `http://localhost:5000`
- **AI Engineering:** `http://127.0.0.1:5001`
- **Database:** PostgreSQL (`petcare_db`)

Jika layanan AI tidak berjalan, fitur klasifikasi prioritas yang membutuhkan layanan tersebut tidak dapat memperoleh hasil prediksi.

## Struktur

```text
backend/
├── routes/
│   ├── barangmasuk.js
│   ├── penjualan.js
│   ├── prediksi.js
│   ├── suppliers.js
│   ├── auth.js
│   └── karyawan.js
├── .env
├── .gitignore
├── db.js
├── index.js
├── package.json
├── package-lock.json
└── reset-admin.js
```

## Catatan

- Pastikan PostgreSQL berjalan sebelum menjalankan backend.
- Pastikan konfigurasi database pada `.env` sesuai dengan lingkungan lokal.
- Jangan mengunggah file `.env` yang berisi password atau kredensial rahasia ke repository publik.
- Backend harus berjalan agar frontend dapat mengakses data aplikasi.

---

**Royal PetCare – Sistem Informasi Manajemen Inventaris Pet Shop**

Backend Development – Tim A26-CS071