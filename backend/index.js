require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');
const { initDb, seedDatabase } = require('./initDb');
const { syncStockToAi } = require('./aiStockSync');
const app = express();
const PORT = process.env.PORT || 5000;

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((url) => url.trim().replace(/\/$/, ''))
  .filter(Boolean);

// MIDDLEWARE
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes('*')) {
        return callback(null, true);
      }
      const normalized = origin.replace(/\/$/, '');
      if (allowedOrigins.includes(normalized)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} tidak diizinkan oleh CORS.`));
    },
  })
);

app.use(express.json({ limit: '10mb' }));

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

app.post('/api/internal/seed', express.json({ limit: '10mb' }), async (req, res) => {
  if (
    !process.env.INTERNAL_SYNC_SECRET ||
    req.get('X-Internal-Sync-Token') !== process.env.INTERNAL_SYNC_SECRET
  ) {
    return res.status(401).json({ success: false, message: 'Unauthorized.' });
  }

  try {
    await initDb(pool);
    const inserted = await seedDatabase(pool, req.body);
    let aiSync = null;
    try {
      aiSync = await syncStockToAi(pool);
    } catch (syncErr) {
      aiSync = { warning: syncErr.message };
    }
    return res.json({ success: true, inserted, aiSync });
  } catch (error) {
    console.error('Seed error:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

const readyPromise = initDb(pool)
  .then(() => {
    console.log('Skema database siap.');
    return syncStockToAi(pool).catch((error) => {
      console.error('Sinkronisasi stok awal ke backend AI gagal:', error.message);
    });
  })
  .catch((error) => {
    console.error('Inisialisasi skema database gagal:', error.message);
  });

if (require.main === module) {
  readyPromise.finally(() => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server berjalan di http://0.0.0.0:${PORT}`);
    });
  });
}

module.exports = app;
