
require('dotenv').config();

const readline = require('readline');
const bcrypt = require('bcryptjs');
const Joi = require('joi');
const pool = require('./db');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// Schema validation menggunakan Joi
const passwordSchema = Joi.object({
  password: Joi.string()
    .min(8)
    .required()
    .messages({
      'string.empty': 'Password wajib diisi.',
      'string.min': 'Password minimal 8 karakter.',
      'any.required': 'Password wajib diisi.',
    }),
});

rl.question('Masukkan password baru: ', async (password) => {
  try {
    // Validasi password menggunakan Joi
    const { error } = passwordSchema.validate(
      { password },
      { abortEarly: true }
    );

    if (error) {
      console.log('Validasi gagal:', error.details[0].message);
      return;
    }

    // Hash password menggunakan bcrypt
    const hash = await bcrypt.hash(password, 10);

    // Update password admin di PostgreSQL
    const result = await pool.query(
      `UPDATE users
       SET password_hash = $1, updated_at = NOW()
       WHERE email = $2
       RETURNING id, email`,
      [hash, 'admin@royalpetcare.com']
    );

    if (result.rowCount === 0) {
      console.log('Akun admin tidak ditemukan.');
    } else {
      console.log('Password admin berhasil direset!');
      console.log('Email:', result.rows[0].email);
    }
  } catch (error) {
    console.error('Gagal reset password:', error.message);
  } finally {
    await pool.end();
    rl.close();
  }
});
