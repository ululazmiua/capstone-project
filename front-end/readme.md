# Royal PetCare – Front End (Tim A26-CS071)

Antarmuka web untuk pengelolaan stok, penjualan, supplier, dan akun pengguna.

## Menjalankan

Semua data (login, pendaftaran, supplier, akun karyawan, barang masuk, dan penjualan) berasal dari backend PostgreSQL di folder `backend`, yang harus berjalan di `http://localhost:5000`. Status prioritas di halaman Stok & Batch diambil backend dari REST API model AI (folder `ai enggineering`) di `http://127.0.0.1:5001`; jika layanan itu tidak berjalan, status prioritas tidak muncul.

Jalankan front-end dari folder ini:

```bash
npm install
npm run dev
```

Buka aplikasi di `http://localhost:5173` (bukan `127.0.0.1`), karena hanya alamat itu yang diizinkan oleh backend. Jika port 5173 sedang dipakai, `npm run dev` akan berhenti dengan pesan kesalahan; tutup aplikasi yang memakai port tersebut lalu jalankan ulang. Untuk membuat build produksi, jalankan `npm run build`.

## Sumber data

- Data batch (barang masuk) dan penjualan diambil dari backend lewat `src/api.js`.
- Status `AMAN`, `WASPADA`, `KRITIS`, dan `KADALUARSA`, beserta jumlah hari menuju kedaluwarsa, dihitung ulang berdasarkan tanggal hari ini.
- Status prioritas (Prioritas / Bukan prioritas) di halaman Stok & Batch berasal dari hasil model AI lewat `/api/prediksi/prioritas`.
- Angka dan grafik di Dashboard dihitung di front-end oleh `src/dashboardData.js`, mengikuti rumus dari tim Data Science.

## Struktur

```text
front-end/
├── public/
│   └── favicon.png
├── src/
│   ├── layouts/
│   ├── pages/
│   │   └── admin/
│   ├── routes/
│   ├── api.js
│   ├── App.jsx
│   ├── dashboardData.js
│   ├── main.jsx
│   ├── prediksiAi.js
│   ├── styles.css
│   └── util.js
├── Logo.jpg
├── index.html
├── package.json
├── package-lock.json
├── tailwind.config.js
└── vite.config.js
```
