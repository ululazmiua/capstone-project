require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const { ensureStockCsv } = require('./csvStock');
const app = express();
const PORT = process.env.PORT || 5000;

ensureStockCsv();

// MIDDLEWARE
app.use(cors({
  origin: 'http://localhost:5173',
}));

app.use(express.json());

// ROUTE UTAMA
app.get('/', (req, res) => {
  res.json({
    message: 'Backend Royal PetCare berhasil dijalankan!',
    status: 'success',
  });
});

// CEK KONEKSI DATABASE
app.get('/api/db-check', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW()');

    res.json({
      message: 'Database petcare_db berhasil terhubung!',
      status: 'success',
      time: result.rows[0].now,
    });
  } catch (error) {
    console.error('Database error:', error.message);

    res.status(500).json({
      message: 'Koneksi database gagal.',
      status: 'error',
    });
  }
});

// ROUTE AUTENTIKASI
app.use('/api/auth', require('./routes/auth'));

// ROUTE KARYAWAN
app.use('/api/karyawan', require('./routes/karyawan'));

// ROUTE SUPPLIER
app.use('/api/suppliers', require('./routes/suppliers'));

// ROUTE BARANG MASUK
app.use('/api/barangmasuk', require('./routes/barangmasuk'));

// ROUTE PENJUALAN
app.use('/api/penjualan', require('./routes/penjualan'));


// ROUTE PREDIKSI AI
app.use('/api/prediksi', require('./routes/prediksi'));

// ROUTE CHAT AI
app.use('/api/chat', require('./routes/chat'));

// MENJALANKAN SERVER
app.listen(PORT, () => {
  console.log(`Server berjalan di http://localhost:${PORT}`);
});
