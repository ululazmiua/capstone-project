require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const { syncStockToAi } = require('./aiStockSync');
const app = express();
const PORT = process.env.PORT || 5000;

// MIDDLEWARE
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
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

app.post('/api/stock/sync', async (req, res) => {
  if (
    process.env.INTERNAL_SYNC_SECRET &&
    req.get('X-Internal-Sync-Token') !== process.env.INTERNAL_SYNC_SECRET
  ) {
    return res.status(401).json({ success: false, message: 'Unauthorized.' });
  }

  try {
    const data = await syncStockToAi(pool);
    return res.json({ success: true, data });
  } catch (error) {
    return res.status(502).json({ success: false, message: error.message });
  }
});

// Sinkronisasi awal setiap kali proses backend system start/cold start.
syncStockToAi(pool).catch((error) => {
  console.error('Sinkronisasi stok awal ke backend AI gagal:', error.message);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Server berjalan di http://localhost:${PORT}`);
  });
}

module.exports = app;
