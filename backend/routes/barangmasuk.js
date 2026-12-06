
const express = require('express');
const pool = require('../db');

const router = express.Router();

/* FUNGSI BANTUAN */

function normalizeDate(value) {
  if (!value) return '';

  const text = String(value).trim();

  // Format YYYY-MM-DD
  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);

  // Format DD-MM-YYYY atau DD/MM/YYYY
  if (!match) {
    const otherFormat = text.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);

    if (!otherFormat) return '';

    const day = Number(otherFormat[1]);
    const month = Number(otherFormat[2]);
    const year = Number(otherFormat[3]);

    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return '';
    }

    return `${otherFormat[3]}-${otherFormat[2]}-${otherFormat[1]}`;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return '';
  }

  return `${match[1]}-${match[2]}-${match[3]}`;
}

function validDate(value) {
  return normalizeDate(value) !== '';
}

function getToday() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

// Cari produk berdasarkan ID atau nama dan kategori.
// Jika belum ada, buat produk baru.
async function resolveProduct(
  client,
  productId,
  productName,
  productCategory
) {
  if (productId !== null && productId !== undefined && productId !== '') {
    const id = Number(productId);

    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('ID produk tidak valid.');
    }

    const result = await client.query(
      `SELECT product_id FROM products WHERE product_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      throw new Error('Produk tidak ditemukan.');
    }

    return id;
  }

  let result = await client.query(
    `
      SELECT product_id
      FROM products
      WHERE LOWER(TRIM(product_name)) = LOWER(TRIM($1))
        AND LOWER(TRIM(category)) = LOWER(TRIM($2))
      LIMIT 1
    `,
    [productName, productCategory]
  );

  if (result.rows.length === 0) {
    result = await client.query(
      `
        INSERT INTO products (product_name, category)
        VALUES ($1, $2)
        RETURNING product_id
      `,
      [productName, productCategory]
    );
  }

  return result.rows[0].product_id;
}

// GET: Mengambil seluruh riwayat barang masuk


router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        bm.barang_masuk_id,
        bm.batch_id,
        bm.supplier_id,
        bm.quantity,
        TO_CHAR(bm.received_at, 'YYYY-MM-DD') AS entry_date,

        b.batch_number,
        b.initial_stock,
        b.current_stock,
        b.unit_price,
        TO_CHAR(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,

        p.product_id,
        p.product_name,
        p.category,

        s.name AS supplier_name

      FROM barang_masuk bm
      JOIN batches b
        ON b.batch_id = bm.batch_id
      JOIN products p
        ON p.product_id = b.product_id
      LEFT JOIN suppliers s
        ON s.supplier_id = bm.supplier_id

      ORDER BY
        bm.received_at DESC,
        bm.barang_masuk_id DESC
    `);

    return res.status(200).json({
      success: true,
      data: result.rows
    });
  } catch (error) {
    console.error('GET BARANG MASUK ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil riwayat barang masuk.',
      error: error.message
    });
  }
});

// POST: Menambahkan barang masuk

router.post('/', async (req, res) => {
  const {
    product_id,
    product_name,
    category,
    batch_number,
    current_stock,
    initial_stock,
    quantity,
    unit_price,
    expiry_date,
    entry_date,
    received_at,
    supplier_id
  } = req.body;

  const productName = String(product_name || '').trim();
  const productCategory = String(category || '').trim();
  const batchNumber = String(batch_number || '').trim();

  const stock = Number(
    quantity !== undefined
      ? quantity
      : current_stock !== undefined
        ? current_stock
        : initial_stock
  );

  const price = Number(unit_price);

  const entryDate = normalizeDate(
    entry_date || received_at || getToday()
  );

  const expiryDate = normalizeDate(expiry_date);

  const supplierId =
    supplier_id === null ||
    supplier_id === undefined ||
    supplier_id === ''
      ? null
      : Number(supplier_id);

  if (!productName || !productCategory || !batchNumber) {
    return res.status(400).json({
      success: false,
      message: 'Nama produk, kategori, dan nomor batch wajib diisi.'
    });
  }

  if (!Number.isInteger(stock) || stock <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Jumlah barang masuk harus berupa bilangan bulat lebih dari 0.'
    });
  }

  if (!Number.isFinite(price) || price < 0) {
    return res.status(400).json({
      success: false,
      message: 'Harga satuan tidak valid.'
    });
  }

  if (!validDate(entryDate) || !validDate(expiryDate)) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal masuk atau tanggal kedaluwarsa tidak valid.'
    });
  }

  if (
    supplierId !== null &&
    (!Number.isInteger(supplierId) || supplierId <= 0)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Supplier tidak valid.'
    });
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // Validasi supplier
    if (supplierId !== null) {
      const supplierResult = await client.query(
        `SELECT supplier_id FROM suppliers WHERE supplier_id = $1`,
        [supplierId]
      );

      if (supplierResult.rows.length === 0) {
        throw new Error('Supplier tidak ditemukan.');
      }
    }

    // Cari atau gunakan produk berdasarkan product_id
    const finalProductId = await resolveProduct(
      client,
      product_id,
      productName,
      productCategory
    );

    // Cek nomor batch agar tidak duplikat pada produk yang sama
    const existingBatch = await client.query(
      `
        SELECT batch_id
        FROM batches
        WHERE product_id = $1
          AND LOWER(TRIM(batch_number)) = LOWER(TRIM($2))
      `,
      [finalProductId, batchNumber]
    );

    if (existingBatch.rows.length > 0) {
      throw new Error('Nomor batch sudah digunakan untuk produk ini.');
    }

    // Simpan batch baru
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

    // Simpan riwayat barang masuk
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
      [
        batchId,
        supplierId,
        stock,
        entryDate
      ]
    );

    const barangMasukId =
      barangMasukResult.rows[0].barang_masuk_id;

    await client.query('COMMIT');
    transactionStarted = false;

    return res.status(201).json({
      success: true,
      message: 'Barang masuk berhasil ditambahkan.',
      data: {
        barang_masuk_id: barangMasukId,
        batch_id: batchId,
        product_id: finalProductId,
        quantity: stock
      }
    });

  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    console.error('POST BARANG MASUK ERROR:', error);

    const clientError = [
      'ID produk tidak valid.',
      'Produk tidak ditemukan.',
      'Supplier tidak ditemukan.',
      'Nomor batch sudah digunakan untuk produk ini.'
    ].includes(error.message);

    return res.status(clientError ? 400 : 500).json({
      success: false,
      message: clientError
        ? error.message
        : 'Gagal menambahkan barang masuk.',
      error: error.message
    });

  } finally {
    client.release();
  }
});


// PATCH: Mengubah data barang masuk


router.patch('/:id', async (req, res) => {
  const barangMasukId = Number(req.params.id);

  if (!Number.isInteger(barangMasukId) || barangMasukId <= 0) {
    return res.status(400).json({
      success: false,
      message: 'ID barang masuk tidak valid.'
    });
  }

  const {
    product_id,
    product_name,
    category,
    batch_number,
    current_stock,
    initial_stock,
    quantity,
    unit_price,
    expiry_date,
    entry_date,
    received_at,
    supplier_id
  } = req.body;

  const productName = String(product_name || '').trim();
  const productCategory = String(category || '').trim();
  const batchNumber = String(batch_number || '').trim();

  const newInitialStock = Number(
    quantity !== undefined
      ? quantity
      : current_stock !== undefined
        ? current_stock
        : initial_stock
  );

  const price = Number(unit_price);

  // Tanggal masuk hanya diproses jika dikirim frontend.
  const rawEntryDate = entry_date || received_at;
  const requestedEntryDate = rawEntryDate
    ? normalizeDate(rawEntryDate)
    : null;

  const expiryDate = normalizeDate(expiry_date);

  const supplierId =
    supplier_id === null ||
    supplier_id === undefined ||
    supplier_id === ''
      ? null
      : Number(supplier_id);

  if (!productName || !productCategory || !batchNumber) {
    return res.status(400).json({
      success: false,
      message: 'Nama produk, kategori, dan nomor batch wajib diisi.'
    });
  }

  if (!Number.isInteger(newInitialStock) || newInitialStock <= 0) {
    return res.status(400).json({
      success: false,
      message: 'Jumlah barang masuk harus berupa bilangan bulat lebih dari 0.'
    });
  }

  if (!Number.isFinite(price) || price < 0) {
    return res.status(400).json({
      success: false,
      message: 'Harga satuan tidak valid.'
    });
  }

  if (!validDate(expiryDate)) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal kedaluwarsa tidak valid.'
    });
  }

  if (rawEntryDate && !validDate(requestedEntryDate)) {
    return res.status(400).json({
      success: false,
      message: 'Tanggal masuk tidak valid.'
    });
  }

  if (
    supplierId !== null &&
    (!Number.isInteger(supplierId) || supplierId <= 0)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Supplier tidak valid.'
    });
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    // Ambil data lama dan kunci baris selama transaksi
    const oldResult = await client.query(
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
          b.expiry_date

        FROM barang_masuk bm
        JOIN batches b
          ON b.batch_id = bm.batch_id

        WHERE bm.barang_masuk_id = $1

        FOR UPDATE OF bm, b
      `,
      [barangMasukId]
    );

    if (oldResult.rows.length === 0) {
      throw new Error('Data barang masuk tidak ditemukan.');
    }

    const oldData = oldResult.rows[0];

    // Pertahankan tanggal lama jika frontend tidak mengirim tanggal baru
    const finalEntryDate =
      requestedEntryDate ||
      normalizeDate(oldData.received_at);

    // Hitung jumlah barang yang sudah terjual
    const soldQuantity =
      Number(oldData.initial_stock) -
      Number(oldData.current_stock);

    if (newInitialStock < soldQuantity) {
      throw new Error(
        `Jumlah barang masuk tidak boleh kurang dari jumlah yang sudah terjual (${soldQuantity}).`
      );
    }

    // Validasi supplier
    if (supplierId !== null) {
      const supplierResult = await client.query(
        `SELECT supplier_id FROM suppliers WHERE supplier_id = $1`,
        [supplierId]
      );

      if (supplierResult.rows.length === 0) {
        throw new Error('Supplier tidak ditemukan.');
      }
    }

    // Cari atau gunakan produk berdasarkan product_id
    const finalProductId = await resolveProduct(
      client,
      product_id,
      productName,
      productCategory
    );

    // Cek duplikasi nomor batch pada produk yang sama
    const duplicateBatch = await client.query(
      `
        SELECT batch_id
        FROM batches
        WHERE product_id = $1
          AND LOWER(TRIM(batch_number)) = LOWER(TRIM($2))
          AND batch_id <> $3
      `,
      [
        finalProductId,
        batchNumber,
        oldData.batch_id
      ]
    );

    if (duplicateBatch.rows.length > 0) {
      throw new Error('Nomor batch sudah digunakan untuk produk ini.');
    }

    // Jika product_id tidak dikirim, perbarui nama dan kategori produk
    if (product_id === null || product_id === undefined || product_id === '') {
      await client.query(
        `
          UPDATE products
          SET
            product_name = $1,
            category = $2
          WHERE product_id = $3
        `,
        [
          productName,
          productCategory,
          finalProductId
        ]
      );
    }

    // Hitung stok terbaru setelah memperhitungkan barang terjual
    const updatedCurrentStock = newInitialStock - soldQuantity;

    // Update batch
    await client.query(
      `
        UPDATE batches
        SET
          product_id = $1,
          batch_number = $2,
          initial_stock = $3,
          current_stock = $4,
          unit_price = $5,
          expiry_date = $6
        WHERE batch_id = $7
      `,
      [
        finalProductId,
        batchNumber,
        newInitialStock,
        updatedCurrentStock,
        price,
        expiryDate,
        oldData.batch_id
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
        newInitialStock,
        finalEntryDate,
        barangMasukId
      ]
    );

    // Ambil data terbaru
    const updatedResult = await client.query(
      `
        SELECT
          bm.barang_masuk_id,
          bm.batch_id,
          bm.supplier_id,
          bm.quantity,
          TO_CHAR(bm.received_at, 'YYYY-MM-DD') AS entry_date,

          b.batch_number,
          b.initial_stock,
          b.current_stock,
          b.unit_price,
          TO_CHAR(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,

          p.product_id,
          p.product_name,
          p.category,

          s.name AS supplier_name

        FROM barang_masuk bm
        JOIN batches b
          ON b.batch_id = bm.batch_id
        JOIN products p
          ON p.product_id = b.product_id
        LEFT JOIN suppliers s
          ON s.supplier_id = bm.supplier_id

        WHERE bm.barang_masuk_id = $1
      `,
      [barangMasukId]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: 'Barang masuk berhasil diperbarui.',
      data: updatedResult.rows[0]
    });

  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    console.error('PATCH BARANG MASUK ERROR:', error);

    const clientErrors = [
      'Data barang masuk tidak ditemukan.',
      'Supplier tidak ditemukan.',
      'Produk tidak ditemukan.',
      'ID produk tidak valid.',
      'Nomor batch sudah digunakan untuk produk ini.'
    ];

    const isClientError =
      clientErrors.includes(error.message) ||
      error.message.startsWith('Jumlah barang masuk tidak boleh kurang');

    return res.status(isClientError ? 400 : 500).json({
      success: false,
      message: isClientError
        ? error.message
        : 'Gagal memperbarui barang masuk.',
      error: error.message
    });

  } finally {
    client.release();
  }
});

module.exports = router;
