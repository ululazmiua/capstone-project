const express = require('express');
const bcrypt = require('bcryptjs');
const Joi = require('joi');
const pool = require('../db');
const router = express.Router();
const allowedRoles = ['admin', 'employee'];

const allowedStatuses = [
  'pending',
  'approved',
  'active',
  'inactive',
  'rejected',
];

// VALIDASI JOI
const idSchema = Joi.object({
  id: Joi.number()
    .integer()
    .positive()
    .required()
    .messages({
      'number.base': 'ID karyawan harus berupa angka.',
      'number.integer': 'ID karyawan harus bilangan bulat.',
      'number.positive': 'ID karyawan harus lebih dari 0.',
      'any.required': 'ID karyawan wajib diisi.',
    }),
});

const tambahKaryawanSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  full_name: Joi.string().trim().min(2).max(100),

  username: Joi.string()
    .trim()
    .min(3)
    .max(50)
    .required(),

  email: Joi.string()
    .trim()
    .email()
    .max(100)
    .required(),

  password: Joi.string()
    .min(8)
    .max(100)
    .required(),

  role: Joi.string()
    .valid(...allowedRoles)
    .default('employee'),

  status: Joi.string()
    .valid(...allowedStatuses)
    .default('active'),
})
.or('name', 'full_name')
.unknown(false)
.messages({
  'string.empty': 'Data tidak boleh kosong.',
  'string.min': 'Nama minimal 2 karakter, username minimal 3 karakter, dan password minimal 8 karakter.',
  'string.max': 'Data melebihi batas karakter.',
  'string.email': 'Format email tidak valid.',
  'any.required': 'Username, email, dan password wajib diisi.',
  'any.only': 'Role atau status yang dipilih tidak valid.',
  'object.missing': 'Nama karyawan wajib diisi.',
  'object.unknown': 'Terdapat field yang tidak diperbolehkan.',
});

const editKaryawanSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  full_name: Joi.string().trim().min(2).max(100),

  username: Joi.string()
    .trim()
    .min(3)
    .max(50),

  email: Joi.string()
    .trim()
    .email()
    .max(100),

  password: Joi.string()
    .min(8)
    .max(100)
    .allow(''),

  role: Joi.string()
    .valid(...allowedRoles),

  status: Joi.string()
    .valid(...allowedStatuses),
})
.min(1)
.unknown(false)
.messages({
  'string.empty': 'Data tidak boleh kosong.',
  'string.min': 'Nama minimal 2 karakter, username minimal 3 karakter, dan password minimal 8 karakter.',
  'string.max': 'Data melebihi batas karakter.',
  'string.email': 'Format email tidak valid.',
  'any.only': 'Role atau status yang dipilih tidak valid.',
  'object.min': 'Minimal satu data harus diisi untuk diperbarui.',
  'object.unknown': 'Terdapat field yang tidak diperbolehkan.',
});

// MIDDLEWARE VALIDASI ID
function validateId(req, res, next) {
  const { error, value } = idSchema.validate(req.params, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: 'ID karyawan tidak valid.',
      errors: error.details.map(item => item.message),
    });
  }

  req.params.id = String(value.id);
  next();
}

// FORMAT DATA KARYAWAN
function formatAccount(row) {
  return {
    id: row.id,
    user_id: row.id,
    karyawan_id: row.id,
    employee_id: row.id,
    name: row.name,
    full_name: row.name,
    username: row.username,
    email: row.email,
    phone: '',
    position: '',
    role: row.role,
    status: row.status,
    created_at: row.created_at,
  };
}

// GET SEMUA KARYAWAN
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, name, username, email, role, status, created_at
      FROM karyawan
      WHERE role IN ('admin', 'employee')
      ORDER BY id DESC
    `);

    return res.json(result.rows.map(formatAccount));

  } catch (error) {
    console.error('Get karyawan error:', error.message);

    return res.status(500).json({
      message: 'Gagal mengambil data karyawan.',
    });
  }
});

// GET KARYAWAN BERDASARKAN ID
router.get('/:id', validateId, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, name, username, email, role, status, created_at
      FROM karyawan
      WHERE id = $1
        AND role IN ('admin', 'employee')
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Karyawan tidak ditemukan.',
      });
    }

    return res.json(formatAccount(result.rows[0]));

  } catch (error) {
    console.error('Get karyawan error:', error.message);

    return res.status(500).json({
      message: 'Gagal mengambil data karyawan.',
    });
  }
});

// TAMBAH KARYAWAN
router.post('/', async (req, res) => {

  // VALIDASI JOI
  const { error, value } = tambahKaryawanSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: 'Data karyawan tidak valid.',
      errors: error.details.map(item => item.message),
    });
  }

  try {
    const cleanName = (value.full_name || value.name).trim();
    const cleanUsername = value.username;
    const cleanEmail = value.email.toLowerCase();
    const cleanPassword = value.password;

    const newRole = value.role;
    const newStatus = value.status;

    const result = await pool.query(`
      INSERT INTO karyawan
        (name, username, email, password_hash, role, status)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, name, username, email, role, status, created_at
    `, [
      cleanName,
      cleanUsername,
      cleanEmail,
      await bcrypt.hash(cleanPassword, 10),
      newRole,
      newStatus,
    ]);

    return res.status(201).json(formatAccount(result.rows[0]));

  } catch (error) {
    console.error('Create karyawan error:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Username atau email sudah terdaftar.',
      });
    }

    return res.status(500).json({
      message: 'Gagal menambahkan karyawan.',
    });
  }
});

// EDIT KARYAWAN

router.patch('/:id', validateId, async (req, res) => {

  // VALIDASI JOI
  const { error, value } = editKaryawanSchema.validate(req.body, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    return res.status(400).json({
      message: 'Data karyawan tidak valid.',
      errors: error.details.map(item => item.message),
    });
  }

  try {
    const existing = await pool.query(`
      SELECT id, name, username, email, role, status
      FROM karyawan
      WHERE id = $1
    `, [req.params.id]);

    if (existing.rows.length === 0) {
      return res.status(404).json({
        message: 'Karyawan tidak ditemukan.',
      });
    }

    const account = existing.rows[0];

    const newName = (
      value.full_name !== undefined
        ? value.full_name
        : value.name !== undefined
          ? value.name
          : account.name
    ).trim();

    const newUsername = (
      value.username !== undefined
        ? value.username
        : account.username
    ).trim();

    const newEmail = (
      value.email !== undefined
        ? value.email.toLowerCase()
        : account.email
    ).trim();

    const newRole = value.role !== undefined
      ? value.role
      : account.role;

    const newStatus = value.status !== undefined
      ? value.status
      : account.status;

    const newPassword = value.password || '';

    const passwordHash = newPassword
      ? await bcrypt.hash(newPassword, 10)
      : null;

    const result = await pool.query(`
      UPDATE karyawan
      SET name = $1,
          username = $2,
          email = $3,
          role = $4,
          status = $5,
          password_hash = COALESCE($6, password_hash),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING id, name, username, email, role, status, created_at
    `, [
      newName,
      newUsername,
      newEmail,
      newRole,
      newStatus,
      passwordHash,
      account.id,
    ]);

    return res.json(formatAccount(result.rows[0]));

  } catch (error) {
    console.error('Update karyawan error:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Username atau email sudah digunakan akun lain.',
      });
    }

    return res.status(500).json({
      message: 'Gagal memperbarui data karyawan.',
    });
  }
});


// HAPUS KARYAWAN

router.delete('/:id', validateId, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT id, role
      FROM karyawan
      WHERE id = $1
    `, [req.params.id]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        message: 'Karyawan tidak ditemukan.',
      });
    }

    const account = result.rows[0];

    // ADMIN TERAKHIR TIDAK BOLEH DIHAPUS
    if (account.role === 'admin') {
      const adminCount = await pool.query(`
        SELECT COUNT(*)::INTEGER AS total
        FROM karyawan
        WHERE role = 'admin'
      `);

      if (adminCount.rows[0].total <= 1) {
        return res.status(400).json({
          message: 'Admin terakhir tidak dapat dihapus.',
        });
      }
    }

    await pool.query(
      'DELETE FROM karyawan WHERE id = $1',
      [account.id]
    );

    return res.json({
      message: 'Data karyawan berhasil dihapus.',
    });

  } catch (error) {
    console.error('Delete karyawan error:', error.message);

    return res.status(500).json({
      message: 'Gagal menghapus data karyawan.',
    });
  }
});

module.exports = router;
