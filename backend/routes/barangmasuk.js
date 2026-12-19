
const express = require('express');
const Joi = require('joi');
const jwt = require('jsonwebtoken');
const pool = require('../db');

const router = express.Router();

// =====================================================
// HELPER
// =====================================================

const tanggalHariIni = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const values = {};

  parts.forEach((part) => {
    if (part.type !== 'literal') values[part.type] = part.value;
  });

  return `${values.year}-${values.month}-${values.day}`;
};

const normalizeDate = (value) => {
  if (!value) return null;

  const text = String(value).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const match = text.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);

  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) return null;

  return date.toISOString().slice(0, 10);
};

const validDate = (value) => {
  const normalized = normalizeDate(value);
  if (!normalized) return false;

  const date = new Date(`${normalized}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === normalized
  );
};

const getUserId = (user) =>
  user?.id ??
  user?.userId ??
  user?.user_id ??
  user?.karyawan_id ??
  user?.sub ??
  null;

const getRole = (user) =>
  String(user?.role ?? user?.peran ?? '').toLowerCase().trim();

// =====================================================
// AUTHENTICATION
// =====================================================

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ')
    ? authHeader.split(' ')[1]
    : null;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Token tidak ditemukan.',
    });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(403).json({
      success: false,
      message: 'Token tidak valid atau sudah kedaluwarsa.',
    });
  }
};

const ROLE_KARYAWAN = ['karyawan', 'employee'];

const hanyaKaryawan = (req, res, next) => {
  const role = getRole(req.user);

  if (!ROLE_KARYAWAN.includes(role)) {
    return res.status(403).json({
      success: false,
      message: 'Hanya karyawan yang dapat melakukan perubahan data.',
    });
  }

  next();
};

// =====================================================
// VALIDATION
// =====================================================

const barangMasukSchema = Joi.object({
  product_id: Joi.number().integer().allow(null).optional(),
  product_name: Joi.string().trim().min(1).required(),
  category: Joi.string().trim().min(1).required(),
  batch_number: Joi.string().trim().min(1).required(),
  quantity: Joi.number().integer().min(1).required(),
  current_stock: Joi.number().integer().min(1).optional(),
  unit_price: Joi.number().min(0).required(),
  expiry_date: Joi.date().iso().required(),
  received_at: Joi.alternatives()
    .try(Joi.date().iso(), Joi.string().trim())
    .optional(),
  entry_date: Joi.alternatives()
    .try(Joi.date().iso(), Joi.string().trim())
    .optional(),
  supplier_id: Joi.number().integer().allow(null).optional(),
});

const editBarangMasukSchema = Joi.object({
  product_id: Joi.number().integer().allow(null).optional(),
  product_name: Joi.string().trim().min(1).optional(),
  category: Joi.string().trim().min(1).optional(),
  batch_number: Joi.string().trim().min(1).optional(),
  quantity: Joi.number().integer().min(1).optional(),
  current_stock: Joi.number().integer().min(1).optional(),
  unit_price: Joi.number().min(0).optional(),
  expiry_date: Joi.date().iso().optional(),
  received_at: Joi.alternatives()
    .try(Joi.date().iso(), Joi.string().trim())
    .optional(),
  entry_date: Joi.alternatives()
    .try(Joi.date().iso(), Joi.string().trim())
    .optional(),
  supplier_id: Joi.number().integer().allow(null).optional(),
}).min(1);

// =====================================================
// PRODUCT
// =====================================================

const resolveProduct = async (client, data) => {
  if (data.product_id) {
    const result = await client.query(
      `SELECT product_id, product_name, category
       FROM products
       WHERE product_id = $1`,
      [data.product_id]
    );

    if (result.rows.length === 0) {
      throw new Error('Produk tidak ditemukan.');
    }

    return result.rows[0];
  }

  const existing = await client.query(
    `SELECT product_id, product_name, category
     FROM products
     WHERE LOWER(TRIM(product_name)) = LOWER(TRIM($1))
       AND LOWER(TRIM(category)) = LOWER(TRIM($2))
     LIMIT 1`,
    [data.product_name, data.category]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0];
  }

  const inserted = await client.query(
    `INSERT INTO products (product_name, category)
     VALUES ($1, $2)
     RETURNING product_id, product_name, category`,
    [data.product_name.trim(), data.category.trim()]
  );

  return inserted.rows[0];
};

// =====================================================
// HISTORY
// Struktur riwayat_perubahan:
// id, jenis, data_id, edited_by, edited_at, changes
// =====================================================

const simpanRiwayat = async (
  client,
  barangMasukId,
  userId,
  perubahan
) => {
  if (!perubahan || perubahan.length === 0) return;

  await client.query(
    `INSERT INTO riwayat_perubahan
      (jenis, data_id, edited_by, edited_at, changes)
     VALUES ($1, $2, $3, NOW(), $4::jsonb)`,
    [
      'barang_masuk',
      barangMasukId,
      userId,
      JSON.stringify(
        perubahan.map((item) => ({
          kolom: item.kolom,
          nilai_lama: item.lama,
          nilai_baru: item.baru,
        }))
      ),
    ]
  );
};

// =====================================================
// GET BARANG MASUK
// =====================================================

router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        bm.barang_masuk_id,
        bm.batch_id,
        bm.supplier_id,
        bm.quantity,
        bm.received_at,
        bm.received_at AS entry_date,
        bm.created_at,
        bm.deleted_at,
        bm.deleted_by,

        b.batch_number,
        b.initial_stock,
        b.current_stock,
        b.unit_price,
        b.expiry_date,

        p.product_id,
        p.product_name,
        p.category,

        s.name AS supplier_name,

        creator.name AS created_by_name,
        deleter.name AS deleted_by_name,

        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', rp.id,
                'changes', rp.changes,
                'diubah_oleh', rp.edited_by,
                'edited_by_name', editor.name,
                'created_at', rp.edited_at
              )
              ORDER BY rp.edited_at DESC
            )
            FROM riwayat_perubahan rp
            LEFT JOIN karyawan editor
              ON editor.id = rp.edited_by
            WHERE rp.data_id = bm.barang_masuk_id
              AND rp.jenis = 'barang_masuk'
          ),
          '[]'::json
        ) AS edits

      FROM barang_masuk bm
      JOIN batches b ON bm.batch_id = b.batch_id
      JOIN products p ON b.product_id = p.product_id
      LEFT JOIN suppliers s ON bm.supplier_id = s.supplier_id
      LEFT JOIN karyawan creator ON bm.created_by = creator.id
      LEFT JOIN karyawan deleter ON bm.deleted_by = deleter.id

      ORDER BY bm.created_at DESC
    `);

    return res.json({
      success: true,
      data: result.rows,
    });
  } catch (error) {
    console.error('GET BARANG MASUK:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil data barang masuk.',
      error: error.message,
    });
  }
});

// =====================================================
// CREATE BARANG MASUK
// =====================================================

router.post(
  '/',
  authenticateToken,
  hanyaKaryawan,
  async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
      const { error, value } = barangMasukSchema.validate(req.body, {
        abortEarly: false,
        convert: true,
      });

      if (error) {
        return res.status(400).json({
          success: false,
          message: 'Data barang masuk tidak valid.',
          errors: error.details.map((item) => item.message),
        });
      }

      const userId = getUserId(req.user);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: 'Identitas pengguna tidak ditemukan.',
        });
      }

      const tanggalMasuk = normalizeDate(
        value.received_at || value.entry_date || tanggalHariIni()
      );

      if (!validDate(tanggalMasuk)) {
        return res.status(400).json({
          success: false,
          message: 'Tanggal barang masuk tidak valid.',
        });
      }

      if (tanggalMasuk !== tanggalHariIni()) {
        return res.status(400).json({
          success: false,
          message: 'Barang masuk hanya dapat dicatat untuk hari ini.',
        });
      }

      const tanggalKedaluwarsa = normalizeDate(value.expiry_date);

      if (!validDate(tanggalKedaluwarsa)) {
        return res.status(400).json({
          success: false,
          message: 'Tanggal kedaluwarsa tidak valid.',
        });
      }

      if (value.supplier_id) {
        const supplier = await client.query(
          `SELECT supplier_id
           FROM suppliers
           WHERE supplier_id = $1`,
          [value.supplier_id]
        );

        if (supplier.rows.length === 0) {
          return res.status(400).json({
            success: false,
            message: 'Supplier tidak ditemukan.',
          });
        }
      }

      await client.query('BEGIN');
      transactionStarted = true;

      const product = await resolveProduct(client, value);

      const duplicate = await client.query(
        `SELECT batch_id
         FROM batches
         WHERE batch_number = $1`,
        [value.batch_number.trim()]
      );

      if (duplicate.rows.length > 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(409).json({
          success: false,
          message: 'Nomor batch sudah digunakan.',
        });
      }

      const batchResult = await client.query(
        `INSERT INTO batches
          (
            product_id,
            batch_number,
            initial_stock,
            current_stock,
            unit_price,
            expiry_date
          )
         VALUES ($1, $2, $3, $3, $4, $5)
         RETURNING *`,
        [
          product.product_id,
          value.batch_number.trim(),
          value.quantity,
          value.unit_price,
          tanggalKedaluwarsa,
        ]
      );

      const batch = batchResult.rows[0];

      const receiptResult = await client.query(
        `INSERT INTO barang_masuk
          (
            batch_id,
            supplier_id,
            quantity,
            received_at,
            created_by
          )
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          batch.batch_id,
          value.supplier_id || null,
          value.quantity,
          tanggalMasuk,
          userId,
        ]
      );

      await client.query('COMMIT');
      transactionStarted = false;

      return res.status(201).json({
        success: true,
        message: 'Barang masuk berhasil ditambahkan.',
        data: {
          ...receiptResult.rows[0],
          ...batch,
          entry_date: tanggalMasuk,
          product_name: product.product_name,
          category: product.category,
        },
      });
    } catch (error) {
      if (transactionStarted) {
        await client.query('ROLLBACK');
      }

      console.error('POST BARANG MASUK:', error);

      return res.status(500).json({
        success: false,
        message: 'Gagal menambahkan barang masuk.',
        error: error.message,
      });
    } finally {
      client.release();
    }
  }
);

// =====================================================
// UPDATE BARANG MASUK
// PATCH /api/barangmasuk/:id
// =====================================================

router.patch(
  '/:id',
  authenticateToken,
  hanyaKaryawan,
  async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
      const barangMasukId = Number(req.params.id);

      if (!Number.isInteger(barangMasukId) || barangMasukId <= 0) {
        return res.status(400).json({
          success: false,
          message: 'ID barang masuk tidak valid.',
        });
      }

      const { error, value } = editBarangMasukSchema.validate(req.body, {
        abortEarly: false,
        convert: true,
      });

      if (error) {
        return res.status(400).json({
          success: false,
          message: 'Data perubahan tidak valid.',
          errors: error.details.map((item) => item.message),
        });
      }

      const userId = getUserId(req.user);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: 'Identitas pengguna tidak ditemukan.',
        });
      }

      await client.query('BEGIN');
      transactionStarted = true;

      const oldResult = await client.query(
        `SELECT
           bm.*,
           b.product_id,
           b.batch_number,
           b.initial_stock,
           b.current_stock,
           b.unit_price,
           b.expiry_date,
           p.product_name,
           p.category
         FROM barang_masuk bm
         JOIN batches b ON bm.batch_id = b.batch_id
         JOIN products p ON b.product_id = p.product_id
         WHERE bm.barang_masuk_id = $1
         FOR UPDATE OF bm, b`,
        [barangMasukId]
      );

      if (oldResult.rows.length === 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(404).json({
          success: false,
          message: 'Data barang masuk tidak ditemukan.',
        });
      }

      const old = oldResult.rows[0];

      if (old.deleted_at) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message: 'Data barang masuk sudah dihapus.',
        });
      }

      const tanggalLama = normalizeDate(old.received_at);

      if (tanggalLama !== tanggalHariIni()) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(403).json({
          success: false,
          message: 'Barang masuk hanya dapat diedit pada hari pencatatan.',
        });
      }

      if (value.received_at || value.entry_date) {
        const tanggalBaru = normalizeDate(
          value.received_at || value.entry_date
        );

        if (!validDate(tanggalBaru) || tanggalBaru !== tanggalLama) {
          await client.query('ROLLBACK');
          transactionStarted = false;

          return res.status(400).json({
            success: false,
            message: 'Tanggal barang masuk tidak dapat diubah.',
          });
        }
      }

      const quantityBaru = Number(
        value.quantity ?? value.current_stock ?? old.quantity
      );

      const hargaBaru = Number(value.unit_price ?? old.unit_price);

      const batchNumberBaru = String(
        value.batch_number ?? old.batch_number
      ).trim();

      const expiryBaru = normalizeDate(
        value.expiry_date ?? old.expiry_date
      );

      if (!validDate(expiryBaru)) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message: 'Tanggal kedaluwarsa tidak valid.',
        });
      }

      const productData = {
        product_id: value.product_id ?? old.product_id,
        product_name: value.product_name ?? old.product_name,
        category: value.category ?? old.category,
      };

      if (!productData.product_name || !productData.category) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message: 'Nama produk dan kategori wajib tersedia.',
        });
      }

      const supplierId =
        value.supplier_id === undefined
          ? old.supplier_id
          : value.supplier_id;

      if (supplierId !== null && supplierId !== undefined) {
        const supplier = await client.query(
          `SELECT supplier_id
           FROM suppliers
           WHERE supplier_id = $1`,
          [supplierId]
        );

        if (supplier.rows.length === 0) {
          await client.query('ROLLBACK');
          transactionStarted = false;

          return res.status(400).json({
            success: false,
            message: 'Supplier tidak ditemukan.',
          });
        }
      }

      const duplicate = await client.query(
        `SELECT batch_id
         FROM batches
         WHERE batch_number = $1
           AND batch_id <> $2`,
        [batchNumberBaru, old.batch_id]
      );

      if (duplicate.rows.length > 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(409).json({
          success: false,
          message: 'Nomor batch sudah digunakan.',
        });
      }

      // Hitung jumlah barang yang sudah terjual.
      const soldResult = await client.query(
        `SELECT COALESCE(SUM(quantity_sold), 0) AS total
         FROM sales
         WHERE batch_id = $1
           AND deleted_at IS NULL`,
        [old.batch_id]
      );

      const totalTerjual = Number(soldResult.rows[0].total);

      // Hitung total barang masuk dari seluruh receipt aktif.
      const receiptResult = await client.query(
        `SELECT COALESCE(SUM(quantity), 0) AS total
         FROM barang_masuk
         WHERE batch_id = $1
           AND deleted_at IS NULL`,
        [old.batch_id]
      );

      const totalMasukLama = Number(receiptResult.rows[0].total);

      const totalMasukBaru =
        totalMasukLama - Number(old.quantity) + quantityBaru;

      if (totalMasukBaru < totalTerjual) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message:
            'Jumlah barang masuk tidak boleh lebih sedikit daripada jumlah barang yang sudah terjual.',
        });
      }

      const product = await resolveProduct(client, productData);

      const perubahan = [];

      const tambahPerubahan = (kolom, lama, baru) => {
        if (String(lama ?? '') !== String(baru ?? '')) {
          perubahan.push({
            kolom,
            lama,
            baru,
          });
        }
      };

      tambahPerubahan(
        'product_name',
        old.product_name,
        product.product_name
      );

      tambahPerubahan(
        'category',
        old.category,
        product.category
      );

      tambahPerubahan(
        'batch_number',
        old.batch_number,
        batchNumberBaru
      );

      tambahPerubahan(
        'quantity',
        old.quantity,
        quantityBaru
      );

      tambahPerubahan(
        'unit_price',
        old.unit_price,
        hargaBaru
      );

      tambahPerubahan(
        'expiry_date',
        normalizeDate(old.expiry_date),
        expiryBaru
      );

      tambahPerubahan(
        'supplier_id',
        old.supplier_id,
        supplierId
      );

      await client.query(
        `UPDATE batches
         SET
           product_id = $1,
           batch_number = $2,
           initial_stock = $3,
           current_stock = $4,
           unit_price = $5,
           expiry_date = $6
         WHERE batch_id = $7`,
        [
          product.product_id,
          batchNumberBaru,
          totalMasukBaru,
          totalMasukBaru - totalTerjual,
          hargaBaru,
          expiryBaru,
          old.batch_id,
        ]
      );

      const updatedReceipt = await client.query(
        `UPDATE barang_masuk
         SET
           supplier_id = $1,
           quantity = $2
         WHERE barang_masuk_id = $3
         RETURNING *`,
        [
          supplierId || null,
          quantityBaru,
          barangMasukId,
        ]
      );

      await simpanRiwayat(
        client,
        barangMasukId,
        userId,
        perubahan
      );

      await client.query('COMMIT');
      transactionStarted = false;

      return res.json({
        success: true,
        message: 'Barang masuk berhasil diperbarui.',
        data: {
          ...updatedReceipt.rows[0],
          batch_id: old.batch_id,
          product_id: product.product_id,
          product_name: product.product_name,
          category: product.category,
          batch_number: batchNumberBaru,
          initial_stock: totalMasukBaru,
          current_stock: totalMasukBaru - totalTerjual,
          unit_price: hargaBaru,
          expiry_date: expiryBaru,
          entry_date: normalizeDate(updatedReceipt.rows[0].received_at),
        },
      });
    } catch (error) {
      if (transactionStarted) {
        await client.query('ROLLBACK');
      }

      console.error('PATCH BARANG MASUK:', error);

      return res.status(500).json({
        success: false,
        message: 'Gagal memperbarui barang masuk.',
        error: error.message,
      });
    } finally {
      client.release();
    }
  }
);

// =====================================================
// DELETE BARANG MASUK
// =====================================================

router.delete(
  '/:id',
  authenticateToken,
  hanyaKaryawan,
  async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
      const barangMasukId = Number(req.params.id);

      if (!Number.isInteger(barangMasukId) || barangMasukId <= 0) {
        return res.status(400).json({
          success: false,
          message: 'ID barang masuk tidak valid.',
        });
      }

      const userId = getUserId(req.user);

      if (!userId) {
        return res.status(401).json({
          success: false,
          message: 'Identitas pengguna tidak ditemukan.',
        });
      }

      await client.query('BEGIN');
      transactionStarted = true;

      const result = await client.query(
        `SELECT
           bm.*,
           b.batch_id,
           b.initial_stock,
           b.current_stock
         FROM barang_masuk bm
         JOIN batches b ON bm.batch_id = b.batch_id
         WHERE bm.barang_masuk_id = $1
         FOR UPDATE OF bm, b`,
        [barangMasukId]
      );

      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(404).json({
          success: false,
          message: 'Data barang masuk tidak ditemukan.',
        });
      }

      const old = result.rows[0];

      if (old.deleted_at) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message: 'Data barang masuk sudah dihapus.',
        });
      }

      if (normalizeDate(old.received_at) !== tanggalHariIni()) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(403).json({
          success: false,
          message:
            'Barang masuk hanya dapat dihapus pada hari pencatatan.',
        });
      }

      const sales = await client.query(
        `SELECT COALESCE(SUM(quantity_sold), 0) AS total
         FROM sales
         WHERE batch_id = $1
           AND deleted_at IS NULL`,
        [old.batch_id]
      );

      const totalTerjual = Number(sales.rows[0].total);

      if (totalTerjual > 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          success: false,
          message:
            'Barang masuk tidak dapat dihapus karena batch sudah memiliki transaksi penjualan.',
        });
      }

      const receiptTotal = await client.query(
        `SELECT COALESCE(SUM(quantity), 0) AS total
         FROM barang_masuk
         WHERE batch_id = $1
           AND deleted_at IS NULL
           AND barang_masuk_id <> $2`,
        [old.batch_id, barangMasukId]
      );

      const totalSisa = Number(receiptTotal.rows[0].total);

      await client.query(
        `UPDATE barang_masuk
         SET
           deleted_at = NOW(),
           deleted_by = $1
         WHERE barang_masuk_id = $2`,
        [userId, barangMasukId]
      );

      await client.query(
        `UPDATE batches
         SET
           initial_stock = $1,
           current_stock = $1
         WHERE batch_id = $2`,
        [totalSisa, old.batch_id]
      );

      await client.query('COMMIT');
      transactionStarted = false;

      return res.json({
        success: true,
        message: 'Barang masuk berhasil dihapus.',
      });
    } catch (error) {
      if (transactionStarted) {
        await client.query('ROLLBACK');
      }

      console.error('DELETE BARANG MASUK:', error);

      return res.status(500).json({
        success: false,
        message: 'Gagal menghapus barang masuk.',
        error: error.message,
      });
    } finally {
      client.release();
    }
  }
);

module.exports = router;
