const express = require('express');
const Joi = require('joi');
const pool = require('../db');
const { syncStockToAi } = require('../aiStockSync');

const router = express.Router();

async function syncCsvAfterChange() {
  try {
    await syncStockToAi(pool);
  } catch (error) {
    console.error('Sinkronisasi CSV stok gagal:', error);
  }
}

// SKEMA VALIDASI JOI
const supplierSchema = Joi.object({
  name: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Nama supplier wajib diisi.',
      'string.min': 'Nama supplier minimal 2 karakter.',
      'string.max': 'Nama supplier maksimal 100 karakter.',
      'any.required': 'Nama supplier wajib diisi.',
    }),

  phone: Joi.string()
    .trim()
    .max(20)
    .allow('')
    .optional()
    .messages({
      'string.base': 'Nomor telepon harus berupa teks.',
      'string.max': 'Nomor telepon maksimal 20 karakter.',
    }),

  email: Joi.string()
    .trim()
    .email()
    .max(100)
    .allow('')
    .optional()
    .messages({
      'string.email': 'Format email tidak valid.',
      'string.max': 'Email maksimal 100 karakter.',
    }),

  address: Joi.string()
    .trim()
    .max(255)
    .allow('')
    .optional()
    .messages({
      'string.base': 'Alamat harus berupa teks.',
      'string.max': 'Alamat maksimal 255 karakter.',
    }),
}).unknown(false);

const idSchema = Joi.object({
  id: Joi.number()
    .integer()
    .positive()
    .required()
    .messages({
      'number.base': 'ID supplier harus berupa angka.',
      'number.integer': 'ID supplier harus berupa bilangan bulat.',
      'number.positive': 'ID supplier harus lebih dari 0.',
      'any.required': 'ID supplier wajib diisi.',
    }),
});

// FUNGSI VALIDASI
function validasiSupplier(req, res, next) {
  const { error, value } = supplierSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
    stripUnknown: false,
  });

  if (error) {
    return res.status(400).json({
      success: false,
      message: 'Data supplier tidak valid.',
      errors: error.details.map((item) => item.message),
    });
  }

  req.body = value;
  next();
}

function validasiId(req, res, next) {
  const { error } = idSchema.validate(req.params, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      success: false,
      message: 'ID supplier tidak valid.',
      errors: error.details.map((item) => item.message),
    });
  }

  next();
}

// GET: MENAMPILKAN SEMUA SUPPLIER
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT *
       FROM suppliers
       ORDER BY supplier_id ASC`
    );

    return res.status(200).json(result.rows);
  } catch (error) {
    console.error('Gagal mengambil supplier:', error.message);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil data supplier.',
    });
  }
});

// GET: MENAMPILKAN SUPPLIER BERDASARKAN ID
router.get('/:id', validasiId, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT *
       FROM suppliers
       WHERE supplier_id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Supplier tidak ditemukan.',
      });
    }

    return res.status(200).json(result.rows[0]);
  } catch (error) {
    console.error('Gagal mengambil supplier:', error.message);

    return res.status(500).json({
      success: false,
      message: 'Gagal mengambil data supplier.',
    });
  }
});

// POST: MENAMBAHKAN SUPPLIER
router.post('/', validasiSupplier, async (req, res) => {
  try {
    const {
      name,
      phone = '',
      email = '',
      address = '',
    } = req.body;

    const result = await pool.query(
      `INSERT INTO suppliers
        (name, phone, email, address)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [name, phone, email, address]
    );
    await syncCsvAfterChange();

    return res.status(201).json({
      success: true,
      message: 'Supplier berhasil ditambahkan.',
      data: result.rows[0],
    });
  } catch (error) {
    console.error('Gagal menambahkan supplier:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'Supplier dengan nama ini sudah ada.',
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Supplier gagal ditambahkan.',
    });
  }
});

// PATCH: MENGUBAH SUPPLIER
router.patch('/:id', validasiId, validasiSupplier, async (req, res) => {
  try {
    const {
      name,
      phone = '',
      email = '',
      address = '',
    } = req.body;

    const result = await pool.query(
      `UPDATE suppliers
       SET name = $1,
           phone = $2,
           email = $3,
           address = $4,
           updated_at = NOW()
       WHERE supplier_id = $5
       RETURNING *`,
      [
        name,
        phone,
        email,
        address,
        req.params.id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Supplier tidak ditemukan.',
      });
    }
    await syncCsvAfterChange();

    return res.status(200).json({
      success: true,
      message: 'Supplier berhasil diperbarui.',
      data: result.rows[0],
    });
  } catch (error) {
    console.error('Gagal mengubah supplier:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        message: 'Nama supplier sudah digunakan.',
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Supplier gagal diperbarui.',
    });
  }
});

// DELETE: MENGHAPUS SUPPLIER
router.delete('/:id', validasiId, async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM suppliers
       WHERE supplier_id = $1
       RETURNING *`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Supplier tidak ditemukan.',
      });
    }
    await syncCsvAfterChange();

    return res.status(200).json({
      success: true,
      message: 'Supplier berhasil dihapus.',
      data: result.rows[0],
    });
  } catch (error) {
    console.error('Gagal menghapus supplier:', error.message);

    if (error.code === '23503') {
      return res.status(409).json({
        success: false,
        message: 'Supplier tidak dapat dihapus karena masih digunakan dalam transaksi.',
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Supplier gagal dihapus.',
    });
  }
});

module.exports = router;
