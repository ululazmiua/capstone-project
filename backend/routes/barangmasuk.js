
const express = require('express');
const Joi = require('joi');
const pool = require('../db');
const { syncStockToAi } = require('../aiStockSync');

const router = express.Router();

async function syncAiAfterCommit() {
  try {
    await syncStockToAi(pool);
    return null;
  } catch (error) {
    console.error('Sinkronisasi stok ke backend AI gagal:', error);
    return error.message;
  }
}

// =====================================================
// FUNGSI BANTUAN
// =====================================================

function normalizeDate(value) {
  if (!value) return '';

  const text = String(value).trim();

  let match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);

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

function getToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const values = {};

  parts.forEach((part) => {
    if (part.type !== 'literal') {
      values[part.type] = part.value;
    }
  });

  return `${values.year}-${values.month}-${values.day}`;
}

const tanggalSchema = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!normalizeDate(value)) {
      return helpers.error('date.invalid');
    }

    return normalizeDate(value);
  })
  .messages({
    'date.invalid':
      'Format tanggal tidak valid. Gunakan YYYY-MM-DD atau DD-MM-YYYY.',
  });

// =====================================================
// VALIDASI BARANG MASUK
// =====================================================

const barangMasukSchema = Joi.object({
  product_id: Joi.alternatives()
    .try(
      Joi.number().integer().positive(),
      Joi.string().valid('')
    )
    .allow(null),

  product_name: Joi.string()
    .trim()
    .min(2)
    .max(150)
    .required()
    .messages({
      'string.empty': 'Nama produk wajib diisi.',
      'string.min': 'Nama produk minimal 2 karakter.',
      'string.max': 'Nama produk maksimal 150 karakter.',
      'any.required': 'Nama produk wajib diisi.',
    }),

  category: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Kategori wajib diisi.',
      'string.min': 'Kategori minimal 2 karakter.',
      'string.max': 'Kategori maksimal 100 karakter.',
      'any.required': 'Kategori wajib diisi.',
    }),

  batch_number: Joi.string()
    .trim()
    .min(1)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Nomor batch wajib diisi.',
      'any.required': 'Nomor batch wajib diisi.',
    }),

  quantity: Joi.number().integer().positive(),

  current_stock: Joi.number().integer().positive(),

  initial_stock: Joi.number().integer().positive(),

  unit_price: Joi.number()
    .min(0)
    .required()
    .messages({
      'number.base': 'Harga satuan harus berupa angka.',
      'number.min': 'Harga satuan tidak boleh negatif.',
      'any.required': 'Harga satuan wajib diisi.',
    }),

  expiry_date: tanggalSchema.required().messages({
    'any.required': 'Tanggal kedaluwarsa wajib diisi.',
  }),

  entry_date: Joi.alternatives().try(
    tanggalSchema,
    Joi.string().valid(''),
    Joi.valid(null)
  ),

  received_at: Joi.alternatives().try(
    tanggalSchema,
    Joi.string().valid(''),
    Joi.valid(null)
  ),

  supplier_id: Joi.alternatives()
    .try(
      Joi.number().integer().positive(),
      Joi.string().valid('')
    )
    .allow(null),
})
  .custom((value, helpers) => {
    const stock =
      value.quantity !== undefined
        ? value.quantity
        : value.current_stock !== undefined
          ? value.current_stock
          : value.initial_stock;

    if (stock === undefined || stock === null || stock === '') {
      return helpers.error('any.stockRequired');
    }

    return value;
  })
  .unknown(false)
  .messages({
    'any.stockRequired': 'Jumlah barang masuk wajib diisi.',
    'object.unknown': 'Field {{#label}} tidak diperbolehkan.',
  });

const idSchema = Joi.number()
  .integer()
  .positive()
  .required()
  .messages({
    'number.base': 'ID barang masuk harus berupa angka.',
    'number.integer': 'ID barang masuk harus berupa bilangan bulat.',
    'number.positive': 'ID barang masuk tidak valid.',
    'any.required': 'ID barang masuk wajib diisi.',
  });

// =====================================================
// CARI ATAU BUAT PRODUK
// =====================================================

async function resolveProduct(
  client,
  productId,
  productName,
  productCategory
) {
  if (
    productId !== null &&
    productId !== undefined &&
    productId !== ''
  ) {
    const id = Number(productId);

    if (!Number.isInteger(id) || id <= 0) {
      throw new Error('ID produk tidak valid.');
    }

    const result = await client.query(
      `
        SELECT product_id
        FROM products
        WHERE product_id = $1
      `,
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

// =====================================================
// GET: MENGAMBIL SELURUH RIWAYAT BARANG MASUK
// =====================================================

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
      data: result.rows,
    });
  } catch (error) {
    console.error('GET BARANG MASUK ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil riwayat barang masuk.',
      error: error.message,
    });
  }
});

// =====================================================
// POST: MENAMBAHKAN BARANG MASUK
// =====================================================

router.post('/', async (req, res) => {
  const { error, value } = barangMasukSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      success: false,
      message: error.details.map((item) => item.message).join(' '),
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
    supplier_id,
  } = value;

  const productName = product_name.trim();
  const productCategory = category.trim();
  const batchNumber = batch_number.trim();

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

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    if (supplierId !== null) {
      const supplierResult = await client.query(
        `
          SELECT supplier_id
          FROM suppliers
          WHERE supplier_id = $1
        `,
        [supplierId]
      );

      if (supplierResult.rows.length === 0) {
        throw new Error('Supplier tidak ditemukan.');
      }
    }

    const finalProductId = await resolveProduct(
      client,
      product_id,
      productName,
      productCategory
    );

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
        expiryDate,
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
      [
        batchId,
        supplierId,
        stock,
        entryDate,
      ]
    );

    const barangMasukId =
      barangMasukResult.rows[0].barang_masuk_id;

    await client.query('COMMIT');
    transactionStarted = false;
    const aiWarning = await syncAiAfterCommit();

    return res.status(201).json({
      success: true,
      message: 'Barang masuk berhasil ditambahkan.',
      ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {}),
      data: {
        barang_masuk_id: barangMasukId,
        batch_id: batchId,
        product_id: finalProductId,
        quantity: stock,
      },
    });
  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    console.error('POST BARANG MASUK ERROR:', error);

    const clientErrors = [
      'ID produk tidak valid.',
      'Produk tidak ditemukan.',
      'Supplier tidak ditemukan.',
      'Nomor batch sudah digunakan untuk produk ini.',
    ];

    const clientError = clientErrors.includes(error.message);

    return res.status(clientError ? 400 : 500).json({
      success: false,
      message: clientError
        ? error.message
        : 'Gagal menambahkan barang masuk.',
      error: error.message,
    });
  } finally {
    client.release();
  }
});

// =====================================================
// PATCH: MENGUBAH DATA BARANG MASUK
// =====================================================

router.patch('/:id', async (req, res) => {
  const { error: idError, value: validId } = idSchema.validate(
    req.params.id
  );

  if (idError) {
    return res.status(400).json({
      success: false,
      message: idError.details[0].message,
    });
  }

  const barangMasukId = validId;

  const { error, value } = barangMasukSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      success: false,
      message: error.details.map((item) => item.message).join(' '),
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
    supplier_id,
  } = value;

  const productName = product_name.trim();
  const productCategory = category.trim();
  const batchNumber = batch_number.trim();

  const newInitialStock = Number(
    quantity !== undefined
      ? quantity
      : current_stock !== undefined
        ? current_stock
        : initial_stock
  );

  const price = Number(unit_price);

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

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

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

    const finalEntryDate =
      requestedEntryDate ||
      normalizeDate(oldData.received_at);

    // Hitung barang yang sudah terjual dari selisih stok.
    // Tidak menggunakan kolom quantity_sold.
    const soldQuantity =
      Number(oldData.initial_stock) -
      Number(oldData.current_stock);

    if (newInitialStock < soldQuantity) {
      throw new Error(
        `Jumlah barang masuk tidak boleh kurang dari jumlah yang sudah terjual (${soldQuantity}).`
      );
    }

    if (supplierId !== null) {
      const supplierResult = await client.query(
        `
          SELECT supplier_id
          FROM suppliers
          WHERE supplier_id = $1
        `,
        [supplierId]
      );

      if (supplierResult.rows.length === 0) {
        throw new Error('Supplier tidak ditemukan.');
      }
    }

    const finalProductId = await resolveProduct(
      client,
      product_id,
      productName,
      productCategory
    );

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
        oldData.batch_id,
      ]
    );

    if (duplicateBatch.rows.length > 0) {
      throw new Error('Nomor batch sudah digunakan untuk produk ini.');
    }

    if (
      product_id === null ||
      product_id === undefined ||
      product_id === ''
    ) {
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
          finalProductId,
        ]
      );
    }

    const updatedCurrentStock = newInitialStock - soldQuantity;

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
        oldData.batch_id,
      ]
    );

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
        barangMasukId,
      ]
    );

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
    const aiWarning = await syncAiAfterCommit();

    return res.status(200).json({
      success: true,
      message: 'Barang masuk berhasil diperbarui.',
      ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {}),
      data: updatedResult.rows[0],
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
      'Nomor batch sudah digunakan untuk produk ini.',
    ];

    const isClientError =
      clientErrors.includes(error.message) ||
      error.message.startsWith(
        'Jumlah barang masuk tidak boleh kurang'
      );

    return res.status(isClientError ? 400 : 500).json({
      success: false,
      message: isClientError
        ? error.message
        : 'Gagal memperbarui barang masuk.',
      error: error.message,
    });
  } finally {
    client.release();
  }
});

// =====================================================
// DELETE: MENGHAPUS DATA BARANG MASUK
// =====================================================

router.delete('/:id', async (req, res) => {
  const { error: idError, value: barangMasukId } = idSchema.validate(
    req.params.id
  );

  if (idError) {
    return res.status(400).json({
      success: false,
      message: idError.details[0].message,
    });
  }

  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query('BEGIN');
    transactionStarted = true;

    const result = await client.query(
      `
        SELECT
          bm.barang_masuk_id,
          bm.batch_id,
          b.initial_stock,
          b.current_stock

        FROM barang_masuk bm
        JOIN batches b
          ON b.batch_id = bm.batch_id

        WHERE bm.barang_masuk_id = $1

        FOR UPDATE OF bm, b
      `,
      [barangMasukId]
    );

    if (result.rows.length === 0) {
      throw new Error('Data barang masuk tidak ditemukan.');
    }

    const data = result.rows[0];

    // Menghitung jumlah yang telah terjual tanpa quantity_sold.
    const soldQuantity =
      Number(data.initial_stock) -
      Number(data.current_stock);

    if (soldQuantity > 0) {
      throw new Error(
        `Barang tidak dapat dihapus karena sudah ada ${soldQuantity} unit yang terjual.`
      );
    }

    // Hapus riwayat barang masuk.
    await client.query(
      `
        DELETE FROM barang_masuk
        WHERE barang_masuk_id = $1
      `,
      [barangMasukId]
    );

    // Hapus batch terkait.
    await client.query(
      `
        DELETE FROM batches
        WHERE batch_id = $1
      `,
      [data.batch_id]
    );

    await client.query('COMMIT');
    transactionStarted = false;
    const aiWarning = await syncAiAfterCommit();

    return res.status(200).json({
      success: true,
      message: 'Data barang masuk berhasil dihapus.',
      ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {}),
    });
  } catch (error) {
    if (transactionStarted) {
      await client.query('ROLLBACK');
    }

    console.error('DELETE BARANG MASUK ERROR:', error);

    const isClientError =
      error.message === 'Data barang masuk tidak ditemukan.' ||
      error.message.startsWith('Barang tidak dapat dihapus');

    return res.status(isClientError ? 400 : 500).json({
      success: false,
      message: error.message,
      error: error.message,
    });
  } finally {
    client.release();
  }
});

module.exports = router;
