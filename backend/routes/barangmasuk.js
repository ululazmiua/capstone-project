
const express = require('express');
const pool = require('../db');

const router = express.Router();

// =====================================================
// GET: Mengambil riwayat barang masuk
// =====================================================
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        bm.barang_masuk_id,
        bm.batch_id,
        bm.supplier_id,
        bm.quantity,
        bm.received_at AS entry_date,

        b.batch_number,
        b.initial_stock,
        b.current_stock,
        b.unit_price,
        b.expiry_date,

        p.product_id,
        p.product_name,
        p.category,

        s.name AS supplier_name

      FROM barang_masuk bm
      JOIN batches b ON b.batch_id = bm.batch_id
      JOIN products p ON p.product_id = b.product_id
      LEFT JOIN suppliers s ON s.supplier_id = bm.supplier_id

      ORDER BY
        bm.received_at DESC,
        bm.barang_masuk_id DESC
    `);

    res.json(result.rows);

  } catch (error) {
    console.error('GET BARANG MASUK ERROR:', error);

    res.status(500).json({
      success: false,
      message: 'Gagal mengambil data barang masuk.'
    });
  }
});

// =====================================================
// POST: Menambahkan barang masuk
// =====================================================
router.post('/', async (req, res) => {
  const {
    product_id,
    product_name,
    category,
    batch_number,
    current_stock,
    unit_price,
    expiry_date,
    received_at,
    supplier_id
  } = req.body;

  const productName = String(product_name || '').trim();
  const productCategory = String(category || '').trim();
  const batchNumber = String(batch_number || '').trim();

  const stock = Number(current_stock);
  const price = Number(unit_price);
  const supplierId = Number(supplier_id);

  if (!productName || !productCategory || !batchNumber) {
    return res.status(400).json({
      success: false,
      message: 'Nama produk, kategori, dan nomor batch wajib diisi.'
    });
  }

  if (!Number.isInteger(stock) || stock <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Jumlah stok harus berupa bilangan bulat positif.'
    });
  }

  if (!Number.isFinite(price) || price < 0) {
    return res.status(400).json({
      success: false,
      message: 'Harga barang tidak valid.'
    });
  }

  if (!expiry_date || !received_at) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal penerimaan dan kedaluwarsa wajib diisi.'
    });
  }

  if (!Number.isInteger(supplierId) || supplierId <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Supplier wajib dipilih.'
    });
  }

  const entryDate = String(received_at).slice(0, 10);
  const expiryDate = String(expiry_date).slice(0, 10);

  const validDate = (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const date = new Date(`${value}T00:00:00Z`);

    return (
      !Number.isNaN(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
    );
  };

  if (!validDate(entryDate) || !validDate(expiryDate)) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal tidak valid.'
    });
  }

  const today = new Date();
  const todayText = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0')
  ].join('-');

  if (entryDate > todayText) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal penerimaan tidak boleh lebih dari hari ini.'
    });
  }

  if (expiryDate <= entryDate) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal kedaluwarsa harus setelah tanggal penerimaan.'
    });
  }

  let client;

  try {
    client = await pool.connect();

    await client.query('BEGIN');

    const supplierResult = await client.query(
      `SELECT supplier_id FROM suppliers WHERE supplier_id = $1`,
      [supplierId]
    );

    if (supplierResult.rows.length === 0) {
      throw Object.assign(new Error('Supplier tidak ditemukan.'), {
        statusCode: 404
      });
    }

    let finalProductId;

    if (product_id) {
      const existingProduct = await client.query(
        `SELECT product_id FROM products WHERE product_id = $1`,
        [Number(product_id)]
      );

      if (existingProduct.rows.length === 0) {
        throw Object.assign(new Error('Produk tidak ditemukan.'), {
          statusCode: 404
        });
      }

      finalProductId = existingProduct.rows[0].product_id;

    } else {
      const existingProduct = await client.query(
        `
          SELECT product_id
          FROM products
          WHERE LOWER(product_name) = LOWER($1)
            AND LOWER(category) = LOWER($2)
          LIMIT 1
        `,
        [productName, productCategory]
      );

      if (existingProduct.rows.length > 0) {
        finalProductId = existingProduct.rows[0].product_id;
      } else {
        const newProduct = await client.query(
          `
            INSERT INTO products (product_name, category)
            VALUES ($1, $2)
            RETURNING product_id
          `,
          [productName, productCategory]
        );

        finalProductId = newProduct.rows[0].product_id;
      }
    }

    const batchResult = await client.query(
      `
        INSERT INTO batches (
          product_id,
          batch_number,
          initial_stock,
          current_stock,
          unit_price,
          expiry_date
        )
        VALUES ($1, $2, $3, $3, $4, $5)
        RETURNING batch_id
      `,
      [
        finalProductId,
        batchNumber,
        stock,
        price,
        expiryDate
      ]
    );

    const batchId = batchResult.rows[0].batch_id;

    const barangMasukResult = await client.query(
      `
        INSERT INTO barang_masuk (
          batch_id,
          supplier_id,
          quantity,
          received_at
        )
        VALUES ($1, $2, $3, $4)
        RETURNING barang_masuk_id
      `,
      [batchId, supplierId, stock, entryDate]
    );

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: 'Barang masuk berhasil disimpan.',
      data: {
        barang_masuk_id: barangMasukResult.rows[0].barang_masuk_id,
        batch_id: batchId,
        product_id: finalProductId
      }
    });

  } catch (error) {
    if (client) await client.query('ROLLBACK');

    console.error('POST BARANG MASUK ERROR:', error);

    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : 'Gagal menyimpan barang masuk.'
    });

  } finally {
    if (client) client.release();
  }
});

// =====================================================
// PATCH: Mengedit barang masuk dan informasi batch
// URL: PATCH /api/barangmasuk/:id
// =====================================================
router.patch('/:id', async (req, res) => {
  const barangMasukId = Number(req.params.id);

  if (!Number.isInteger(barangMasukId) || barangMasukId <= 0) {
    return res.status(400).json({
      success: false,
      message: 'ID barang masuk tidak valid.'
    });
  }

  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();

    await client.query('BEGIN');
    transactionStarted = true;

    // Ambil data lama dan kunci baris selama proses edit
    const existingResult = await client.query(
      `
        SELECT
          bm.barang_masuk_id,
          bm.batch_id,
          bm.supplier_id,
          bm.quantity,
          bm.received_at,

          b.product_id,
          b.batch_number,
          b.initial_stock,
          b.current_stock,
          b.unit_price,
          b.expiry_date,

          p.product_name,
          p.category

        FROM barang_masuk bm
        JOIN batches b ON b.batch_id = bm.batch_id
        JOIN products p ON p.product_id = b.product_id

        WHERE bm.barang_masuk_id = $1

        FOR UPDATE OF bm, b
      `,
      [barangMasukId]
    );

    if (existingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: 'Data barang masuk tidak ditemukan.'
      });
    }

    const old = existingResult.rows[0];

    // Data baru, jika tidak dikirim gunakan data lama
    const productName =
      req.body.product_name !== undefined
        ? String(req.body.product_name).trim()
        : old.product_name;

    const category =
      req.body.category !== undefined
        ? String(req.body.category).trim()
        : old.category;

    const batchNumber =
      req.body.batch_number !== undefined
        ? String(req.body.batch_number).trim()
        : old.batch_number;

    const unitPrice =
      req.body.unit_price !== undefined
        ? Number(req.body.unit_price)
        : Number(old.unit_price);

    const expiryDate =
      req.body.expiry_date !== undefined
        ? String(req.body.expiry_date).slice(0, 10)
        : String(old.expiry_date).slice(0, 10);

    const entryDate =
      req.body.received_at !== undefined
        ? String(req.body.received_at).slice(0, 10)
        : String(old.received_at).slice(0, 10);

    const supplierId =
      req.body.supplier_id !== undefined
        ? Number(req.body.supplier_id)
        : Number(old.supplier_id);

    // quantity adalah jumlah penerimaan baru.
    // initial_stock juga didukung untuk form edit batch.
    const stockInput =
      req.body.quantity !== undefined
        ? req.body.quantity
        : req.body.initial_stock !== undefined
          ? req.body.initial_stock
          : req.body.current_stock !== undefined
            ? req.body.current_stock
            : old.quantity;

    const newQuantity = Number(stockInput);

    // Validasi
    if (!productName || !category || !batchNumber) {
      throw Object.assign(
        new Error('Nama produk, kategori, dan nomor batch wajib diisi.'),
        { statusCode: 400 }
      );
    }

    if (!Number.isInteger(newQuantity) || newQuantity <= 0) {
      throw Object.assign(
        new Error('Jumlah stok harus berupa bilangan bulat positif.'),
        { statusCode: 400 }
      );
    }

    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      throw Object.assign(
        new Error('Harga barang tidak valid.'),
        { statusCode: 400 }
      );
    }

    const validDate = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

      const date = new Date(`${value}T00:00:00Z`);

      return (
        !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value
      );
    };

    if (!validDate(entryDate) || !validDate(expiryDate)) {
      throw Object.assign(
        new Error('Format tanggal tidak valid.'),
        { statusCode: 400 }
      );
    }

    if (expiryDate <= entryDate) {
      throw Object.assign(
        new Error('Tanggal kedaluwarsa harus setelah tanggal penerimaan.'),
        { statusCode: 400 }
      );
    }

    const today = new Date();
    const todayText = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0')
    ].join('-');

    if (entryDate > todayText) {
      throw Object.assign(
        new Error('Tanggal penerimaan tidak boleh lebih dari hari ini.'),
        { statusCode: 400 }
      );
    }

    // Periksa supplier
    const supplierResult = await client.query(
      `SELECT supplier_id FROM suppliers WHERE supplier_id = $1`,
      [supplierId]
    );

    if (supplierResult.rows.length === 0) {
      throw Object.assign(
        new Error('Supplier tidak ditemukan.'),
        { statusCode: 404 }
      );
    }

    // Hitung selisih jumlah barang masuk
    const oldQuantity = Number(old.quantity);
    const oldInitialStock = Number(old.initial_stock);
    const oldCurrentStock = Number(old.current_stock);

    const difference = newQuantity - oldQuantity;

    // Jangan sampai stok menjadi negatif jika jumlah penerimaan dikurangi
    const newCurrentStock = oldCurrentStock + difference;

    if (newCurrentStock < 0) {
      throw Object.assign(
        new Error(
          'Jumlah barang masuk tidak dapat dikurangi karena stok sudah digunakan dalam penjualan.'
        ),
        { statusCode: 400 }
      );
    }

    const newInitialStock = oldInitialStock + difference;

    // Update produk
    await client.query(
      `
        UPDATE products
        SET
          product_name = $1,
          category = $2
        WHERE product_id = $3
      `,
      [productName, category, old.product_id]
    );

    // Update batch
    await client.query(
      `
        UPDATE batches
        SET
          batch_number = $1,
          initial_stock = $2,
          current_stock = $3,
          unit_price = $4,
          expiry_date = $5
        WHERE batch_id = $6
      `,
      [
        batchNumber,
        newInitialStock,
        newCurrentStock,
        unitPrice,
        expiryDate,
        old.batch_id
      ]
    );

    // Update riwayat barang masuk
    await client.query(
      `
        UPDATE barang_masuk
        SET
          supplier_id = $1,
          quantity = $2,
          received_at = $3
        WHERE barang_masuk_id = $4
      `,
      [
        supplierId,
        newQuantity,
        entryDate,
        barangMasukId
      ]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    // Ambil data terbaru
    const updatedResult = await pool.query(
      `
        SELECT
          bm.barang_masuk_id,
          bm.batch_id,
          bm.supplier_id,
          bm.quantity,
          bm.received_at AS entry_date,

          b.batch_number,
          b.initial_stock,
          b.current_stock,
          b.unit_price,
          b.expiry_date,

          p.product_id,
          p.product_name,
          p.category,

          s.name AS supplier_name

        FROM barang_masuk bm
        JOIN batches b ON b.batch_id = bm.batch_id
        JOIN products p ON p.product_id = b.product_id
        LEFT JOIN suppliers s ON s.supplier_id = bm.supplier_id

        WHERE bm.barang_masuk_id = $1
      `,
      [barangMasukId]
    );

    res.json({
      success: true,
      message: 'Barang masuk dan batch berhasil diperbarui.',
      data: updatedResult.rows[0]
    });

  } catch (error) {
    if (client && transactionStarted) {
      await client.query('ROLLBACK');
    }

    console.error('PATCH BARANG MASUK ERROR:', error);

    res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : 'Gagal memperbarui barang masuk.'
    });

  } finally {
    if (client) client.release();
  }
});

module.exports = router;
