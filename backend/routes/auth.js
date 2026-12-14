const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const pool = require('../db');

const router = express.Router();

// VALIDASI JOI

const registerSchema = Joi.object({
  name: Joi.string()
    .trim()
    .min(2)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Nama wajib diisi.',
      'string.min': 'Nama minimal 2 karakter.',
      'string.max': 'Nama maksimal 100 karakter.',
      'any.required': 'Nama wajib diisi.',
    }),

  username: Joi.string()
    .trim()
    .min(3)
    .max(50)
    .allow('')
    .optional()
    .messages({
      'string.min': 'Username minimal 3 karakter.',
      'string.max': 'Username maksimal 50 karakter.',
    }),

  email: Joi.string()
    .trim()
    .lowercase()
    .email()
    .max(100)
    .required()
    .messages({
      'string.empty': 'Email wajib diisi.',
      'string.email': 'Format email tidak valid.',
      'string.max': 'Email maksimal 100 karakter.',
      'any.required': 'Email wajib diisi.',
    }),

  password: Joi.string()
    .min(8)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Password wajib diisi.',
      'string.min': 'Password minimal 8 karakter.',
      'string.max': 'Password maksimal 100 karakter.',
      'any.required': 'Password wajib diisi.',
    }),
}).unknown(false);

const loginSchema = Joi.object({
  email: Joi.string()
    .trim()
    .allow('')
    .optional(),

  username: Joi.string()
    .trim()
    .allow('')
    .optional(),

  password: Joi.string()
    .min(1)
    .max(100)
    .required()
    .messages({
      'string.empty': 'Password wajib diisi.',
      'string.max': 'Password maksimal 100 karakter.',
      'any.required': 'Password wajib diisi.',
    }),
})
  .or('email', 'username')
  .custom((value, helpers) => {
    if (!(value.email || value.username)) {
      return helpers.error('any.identifier');
    }

    return value;
  })
  .unknown(false)
  .messages({
    'any.identifier': 'Email/username wajib diisi.',
    'object.missing': 'Email/username dan password wajib diisi.',
    'object.unknown': 'Terdapat field yang tidak diperbolehkan.',
  });

// FORMAT ROLE

function formatRole(role) {
  return role === 'admin' ? 'admin' : 'karyawan';
}


// VERIFIKASI PASSWORD


async function verifyPassword(plainPassword, storedHash) {
  if (!storedHash) return false;

  if (
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$') ||
    storedHash.startsWith('$2y$')
  ) {
    return bcrypt.compare(plainPassword, storedHash);
  }

  if (storedHash.includes(':')) {
    const [salt, key] = storedHash.split(':');

    const derivedKey = crypto
      .scryptSync(plainPassword, salt, 64)
      .toString('hex');

    return key === derivedKey;
  }

  return plainPassword === storedHash;
}

// REGISTRASI
// POST /api/auth/register

router.post('/register', async (req, res) => {
  try {
    const { error, value } = registerSchema.validate(req.body, {
      abortEarly: false,
      convert: true,
    });

    if (error) {
      return res.status(400).json({
        message: error.details.map((item) => item.message).join(' '),
      });
    }

    const { name, username, email, password } = value;

    const normalizedName = name.trim();
    const normalizedEmail = email.trim().toLowerCase();

    const normalizedUsername =
      username && username.trim()
        ? username.trim()
        : normalizedEmail.split('@')[0];

    if (normalizedUsername.length < 3) {
      return res.status(400).json({
        message: 'Username minimal 3 karakter.',
      });
    }

    const existing = await pool.query(
      `SELECT id, status, role
       FROM karyawan
       WHERE LOWER(email) = $1`,
      [normalizedEmail]
    );

    const passwordHash = await bcrypt.hash(password, 10);

    if (existing.rows.length > 0) {
      const account = existing.rows[0];

      if (account.status === 'active' || account.status === 'approved') {
        return res.status(409).json({
          message: 'Email sudah terdaftar dan aktif. Silakan langsung masuk.',
        });
      }

      const updated = await pool.query(
        `UPDATE karyawan
         SET name = $1,
             username = $2,
             password_hash = $3,
             role = 'employee',
             status = 'pending',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $4
         RETURNING id, name, username, email, role, status`,
        [
          normalizedName,
          normalizedUsername,
          passwordHash,
          account.id,
        ]
      );

      return res.status(201).json({
        message: 'Registrasi berhasil dikirim. Akun menunggu persetujuan admin.',
        user: {
          ...updated.rows[0],
          role: formatRole(updated.rows[0].role),
        },
      });
    }

    const result = await pool.query(
      `INSERT INTO karyawan
       (name, username, email, password_hash, role, status)
       VALUES ($1, $2, $3, $4, 'employee', 'pending')
       RETURNING id, name, username, email, role, status`,
      [
        normalizedName,
        normalizedUsername,
        normalizedEmail,
        passwordHash,
      ]
    );

    return res.status(201).json({
      message: 'Registrasi berhasil. Akun menunggu persetujuan admin.',
      user: {
        ...result.rows[0],
        role: formatRole(result.rows[0].role),
      },
    });
  } catch (error) {
    console.error('Register error:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Username atau email sudah digunakan.',
      });
    }

    return res.status(500).json({
      message: 'Terjadi kesalahan saat registrasi.',
    });
  }
});

// LOGIN
// POST /api/auth/login

router.post('/login', async (req, res) => {
  try {
    const { error, value } = loginSchema.validate(req.body, {
      abortEarly: false,
      convert: true,
    });

    if (error) {
      return res.status(400).json({
        message: error.details.map((item) => item.message).join(' '),
      });
    }

    const { email, username, password } = value;

    const identifier = String(email || username || '')
      .trim()
      .toLowerCase();

    const result = await pool.query(
      `SELECT id, name, username, email,
              password_hash, role, status
       FROM karyawan
       WHERE LOWER(email) = $1 OR LOWER(username) = $1`,
      [identifier]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        message: 'Email atau password salah.',
      });
    }

    const user = result.rows[0];

    const passwordMatch = await verifyPassword(
      password,
      user.password_hash
    );

    if (!passwordMatch) {
      return res.status(401).json({
        message: 'Email atau password salah.',
      });
    }

    if (user.status !== 'active' && user.status !== 'approved') {
      let message = 'Akun belum disetujui admin.';

      if (user.status === 'rejected') {
        message = 'Registrasi akun ditolak.';
      }

      if (user.status === 'inactive') {
        message = 'Akun Anda dinonaktifkan. Hubungi Admin.';
      }

      return res.status(403).json({
        message,
        status: user.status,
      });
    }

    const role = formatRole(user.role);
    const secret = process.env.JWT_SECRET;

    if (!secret) {
      return res.status(500).json({
        message: 'Konfigurasi autentikasi belum tersedia.',
      });
    }

    const token = jwt.sign(
      { id: user.id, role },
      secret,
      { expiresIn: '8h' }
    );

    return res.status(200).json({
      message: 'Login berhasil.',
      token,
      user: {
        id: user.id,
        karyawan_id: user.id,
        user_id: user.id,
        name: user.name,
        full_name: user.name,
        username: user.username,
        email: user.email,
        role,
        status: user.status,
      },
    });
  } catch (error) {
    console.error('Login error:', error.message);

    return res.status(500).json({
      message: 'Terjadi kesalahan saat login.',
    });
  }
});

module.exports = router;
