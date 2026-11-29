
const express = require('express');
const pool = require('../db');

const router = express.Router();

// =====================================================
// HELPER: VALIDASI FORMAT TANGGAL
// =====================================================
function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

// =====================================================
// HELPER: TANGGAL HARI INI
// =====================================================
function getToday() {
  const now = new Date();

  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0')
  ].join('-');
}

// =====================================================
// GET: Mengambil seluruh riwayat penjualan
// =====================================================
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        s.sale_id,
        s.batch_id,
        s.quantity,
        s.unit_price,
        s.total,
        s.sold_at,
        b.batch_number,
        b.current_stock,
        b.product_id,
        p.product_name,
        p.category
      FROM sales s
      JOIN batches b
        ON b.batch_id = s.batch_id
      JOIN products p
        ON p.product_id = b.product_id
      ORDER BY
        s.sold_at DESC,
        s.sale_id DESC
    `);

    return res.json(result.rows);

  } catch (error) {
    console.error('GET PENJUALAN ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil riwayat penjualan.'
    });
  }
});

// =====================================================
// POST: Menyimpan transaksi penjualan
// Sekaligus mengurangi stok batch
// =====================================================
router.post('/', async (req, res) => {
  const { batch_id, quantity, sold_at } = req.body;

  const batchId = Number(batch_id);
  const qty = Number(quantity);

  // ---------------------------------------------------
  // VALIDASI BATCH
  // ---------------------------------------------------
  if (!Number.isInteger(batchId) || batchId <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Batch tidak valid.'
    });
  }

  // ---------------------------------------------------
  // VALIDASI JUMLAH
  // ---------------------------------------------------
  if (!Number.isInteger(qty) || qty <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Jumlah penjualan harus berupa bilangan bulat positif.'
    });
  }

  // ---------------------------------------------------
  // VALIDASI TANGGAL PENJUALAN
  // ---------------------------------------------------
  if (!sold_at) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal penjualan wajib diisi.'
    });
  }

  const saleDate = String(sold_at).slice(0, 10);

  if (!isValidDate(saleDate)) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal penjualan tidak valid.'
    });
  }

  const today = getToday();

  if (saleDate > today) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal penjualan tidak boleh lebih dari hari ini.'
    });
  }

  let client;

  try {
    client = await pool.connect();

    await client.query('BEGIN');

    // -------------------------------------------------
    // MENGAMBIL DAN MENGUNCI DATA BATCH
    // TANGGAL LANGSUNG DIFORMAT YYYY-MM-DD
    // -------------------------------------------------
    const batchResult = await client.query(`
      SELECT
        b.batch_id,
        b.current_stock,
        b.unit_price,

        TO_CHAR(
          b.expiry_date::date,
          'YYYY-MM-DD'
        ) AS expiry_date,

        (
          SELECT TO_CHAR(
            MIN(bm.received_at)::date,
            'YYYY-MM-DD'
          )
          FROM barang_masuk bm
          WHERE bm.batch_id = b.batch_id
        ) AS received_at

      FROM batches b
      WHERE b.batch_id = $1
      FOR UPDATE
    `, [batchId]);

    if (batchResult.rows.length === 0) {
      await client.query('ROLLBACK');

      return res.status(404).json({
        success: false,
        message: 'Batch tidak ditemukan.'
      });
    }

    const batch = batchResult.rows[0];

    const stock = Number(batch.current_stock);
    const price = Number(batch.unit_price);

    // -------------------------------------------------
    // VALIDASI TANGGAL MASUK BATCH
    // -------------------------------------------------
    const entryDate = batch.received_at;

    if (!entryDate) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Tanggal masuk batch tidak ditemukan.'
      });
    }

    if (!isValidDate(entryDate)) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Tanggal masuk batch tidak valid.'
      });
    }

    if (saleDate < entryDate) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Tanggal penjualan tidak boleh sebelum tanggal masuk batch.'
      });
    }

    // -------------------------------------------------
    // VALIDASI STOK
    // -------------------------------------------------
    if (!Number.isFinite(stock) || stock <= 0) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Stok batch sudah habis.'
      });
    }

    if (qty > stock) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Jumlah penjualan melebihi stok yang tersedia.'
      });
    }

    // -------------------------------------------------
    // VALIDASI TANGGAL KEDALUWARSA
    // -------------------------------------------------
    const expiryDate = batch.expiry_date;

    if (!expiryDate) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Tanggal kedaluwarsa batch tidak ditemukan.'
      });
    }

    if (!isValidDate(expiryDate)) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Tanggal kedaluwarsa batch tidak valid.'
      });
    }

    if (expiryDate < today) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Batch sudah kedaluwarsa dan tidak dapat dijual.'
      });
    }

    // -------------------------------------------------
    // VALIDASI HARGA
    // -------------------------------------------------
    if (!Number.isFinite(price) || price < 0) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        success: false,
        message: 'Harga batch tidak valid.'
      });
    }

    // -------------------------------------------------
    // MENGHITUNG TOTAL PENJUALAN
    // -------------------------------------------------
    const total = qty * price;

    // -------------------------------------------------
    // MENYIMPAN TRANSAKSI PENJUALAN
    // -------------------------------------------------
    const saleResult = await client.query(`
      INSERT INTO sales (
        batch_id,
        quantity,
        unit_price,
        total,
        sold_at
      )
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [
      batchId,
      qty,
      price,
      total,
      saleDate
    ]);

    // -------------------------------------------------
    // MENGURANGI STOK BATCH
    // -------------------------------------------------
    const updateResult = await client.query(`
      UPDATE batches
      SET current_stock = current_stock - $1
      WHERE batch_id = $2
      RETURNING current_stock
    `, [
      qty,
      batchId
    ]);

    await client.query('COMMIT');

    return res.status(201).json({
      success: true,
      message: 'Penjualan berhasil dicatat dan stok diperbarui.',
      data: {
        ...saleResult.rows[0],
        current_stock: updateResult.rows[0].current_stock
      }
    });

  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('ROLLBACK PENJUALAN ERROR:', rollbackError);
      }
    }

    console.error('POST PENJUALAN ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan saat menyimpan penjualan.'
    });

  } finally {
    if (client) {
      client.release();
    }
  }
});

// =====================================================
// GET: Ringkasan penjualan
// =====================================================
router.get('/summary', async (req, res) => {
  try {
    const { from, to } = req.query;

    if (from && !isValidDate(String(from))) {
      return res.status(400).json({
        success: false,
        message: 'Tanggal awal ringkasan tidak valid.'
      });
    }

    if (to && !isValidDate(String(to))) {
      return res.status(400).json({
        success: false,
        message: 'Tanggal akhir ringkasan tidak valid.'
      });
    }

    if (from && to && String(from) > String(to)) {
      return res.status(400).json({
        success: false,
        message: 'Tanggal awal tidak boleh melebihi tanggal akhir.'
      });
    }

    const result = await pool.query(`
      SELECT
        COALESCE(SUM(quantity * unit_price), 0) AS revenue,
        COUNT(*) AS transaction_count,
        COALESCE(SUM(quantity), 0) AS quantity_sold
      FROM sales
      WHERE
        ($1::date IS NULL OR sold_at >= $1::date)
        AND
        ($2::date IS NULL OR sold_at <= $2::date)
    `, [
      from || null,
      to || null
    ]);

    return res.json({
      success: true,
      data: {
        revenue: Number(result.rows[0].revenue),
        gross_revenue: Number(result.rows[0].revenue),
        transaction_count: Number(result.rows[0].transaction_count),
        quantity_sold: Number(result.rows[0].quantity_sold)
      }
    });

  } catch (error) {
    console.error('GET RINGKASAN PENJUALAN ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil ringkasan penjualan.'
    });
  }
});

module.exports = router;
