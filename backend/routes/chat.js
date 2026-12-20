
const express = require('express');
const jwt = require('jsonwebtoken');
const Joi = require('joi');
const pool = require('../db');

const router = express.Router();

const AI_CHAT_URL =
  process.env.AI_CHAT_URL ||
  `${(process.env.AI_API_URL || 'http://127.0.0.1:5001').replace(/\/$/, '')}/api/v1/chat`;

const AI_TIMEOUT = Number(process.env.AI_TIMEOUT || 90000);
const BATAS_PESAN = 500;

// ==========================================
// VALIDASI JOI
// ==========================================

const chatSchema = Joi.object({
  message: Joi.string()
    .trim()
    .min(1)
    .max(BATAS_PESAN)
    .required()
    .messages({
      'string.base': 'Pesan harus berupa teks.',
      'string.empty': 'Pesan tidak boleh kosong.',
      'string.min': 'Pesan tidak boleh kosong.',
      'string.max': `Pesan maksimal ${BATAS_PESAN} karakter.`,
      'any.required': 'Pesan wajib diisi.',
    }),
}).unknown(false);

// ==========================================
// MIDDLEWARE AUTENTIKASI CHAT
// ==========================================

function autentikasiChat(req, res, next) {
  try {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        code: 'TIDAK_LOGIN',
        message: 'Silakan login terlebih dahulu.',
      });
    }

    const token = authorization.split(' ')[1];
    const secret = process.env.JWT_SECRET;

    if (!secret) {
      return res.status(500).json({
        success: false,
        code: 'UMUM',
        message: 'Konfigurasi autentikasi belum tersedia.',
      });
    }

    const decoded = jwt.verify(token, secret);

    if (!decoded.id) {
      return res.status(401).json({
        success: false,
        code: 'TIDAK_LOGIN',
        message: 'Token login tidak valid.',
      });
    }

    req.user = {
      id: decoded.id,
      role: decoded.role,
    };

    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      code: 'TIDAK_LOGIN',
      message: 'Sesi login tidak valid atau sudah berakhir.',
    });
  }
}

// ==========================================
// FORMAT PESAN
// ==========================================

function formatPesan(row) {
  return {
    id: row.id,
    role: row.role,
    text: row.text,
    created_at: row.created_at,
  };
}

// ==========================================
// MENGAMBIL RIWAYAT CHAT
// GET /api/chat/riwayat
// ==========================================

router.get('/riwayat', autentikasiChat, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, role, text, created_at
       FROM chat_messages
       WHERE user_id = $1
       ORDER BY created_at ASC, id ASC`,
      [req.user.id]
    );

    return res.status(200).json({
      success: true,
      data: result.rows.map(formatPesan),
    });
  } catch (error) {
    console.error('Gagal mengambil riwayat chat:', error.message);

    return res.status(500).json({
      success: false,
      code: 'UMUM',
      message: 'Riwayat chat gagal dimuat.',
    });
  }
});

// ==========================================
// MENGIRIM PESAN KE AI
// POST /api/chat
// ==========================================

router.post('/', autentikasiChat, async (req, res) => {
  try {
    // VALIDASI JOI
    const { error, value } = chatSchema.validate(req.body, {
      abortEarly: false,
      convert: true,
    });

    if (error) {
      return res.status(400).json({
        success: false,
        code: 'VALIDASI_GAGAL',
        message: error.details.map((item) => item.message).join(' '),
      });
    }

    const pesan = value.message;

    // Ambil 10 pesan terakhir milik pengguna
    const historyResult = await pool.query(
      `SELECT role, text
       FROM chat_messages
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 10`,
      [req.user.id]
    );

    // Format riwayat sesuai kebutuhan Flask
    const history = historyResult.rows
      .reverse()
      .map((item) => ({
        role: item.role,
        content: item.text,
      }));

    // Kirim pertanyaan ke AI Flask
    let aiResponse;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), AI_TIMEOUT);

    try {
      aiResponse = await fetch(AI_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: pesan,
          history,
        }),
        signal: controller.signal,
      });
    } catch (error) {
      if (error.name === 'AbortError') {
        return res.status(504).json({
          success: false,
          code: 'TIMEOUT',
          message: 'Asisten terlalu lama menjawab.',
        });
      }

      console.error('AI Service tidak terhubung:', error.message);

      return res.status(503).json({
        success: false,
        code: 'TIDAK_TERHUBUNG',
        message: 'AI Service tidak dapat dihubungi.',
      });
    } finally {
      clearTimeout(timeout);
    }

    // Membaca respons AI
    let hasilAI;

    try {
      hasilAI = await aiResponse.json();
    } catch (error) {
      console.error('Respons AI bukan JSON yang valid.');

      return res.status(502).json({
        success: false,
        code: 'UMUM',
        message: 'Respons dari AI tidak valid.',
      });
    }

    // Periksa status dari Flask
    if (!aiResponse.ok || hasilAI.status !== 'success') {
      console.error('AI gagal:', aiResponse.status, hasilAI);

      const status =
        aiResponse.status === 429 ? 429 :
        aiResponse.status === 504 ? 504 : 502;

      const code =
        status === 429 ? 'KUOTA_HABIS' :
        status === 504 ? 'TIMEOUT' : 'UMUM';

      return res.status(status).json({
        success: false,
        code,
        message: hasilAI.message || 'AI gagal memproses pertanyaan.',
      });
    }

    if (
      typeof hasilAI.reply !== 'string' ||
      !hasilAI.reply.trim()
    ) {
      return res.status(502).json({
        success: false,
        code: 'UMUM',
        message: 'AI tidak memberikan jawaban yang valid.',
      });
    }

    const jawaban = hasilAI.reply.trim();

    // Simpan pertanyaan dan jawaban dalam satu transaksi
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO chat_messages (user_id, role, text)
         VALUES ($1, 'user', $2)`,
        [req.user.id, pesan]
      );

      const savedAnswer = await client.query(
        `INSERT INTO chat_messages (user_id, role, text)
         VALUES ($1, 'bot', $2)
         RETURNING id, role, text, created_at`,
        [req.user.id, jawaban]
      );

      await client.query('COMMIT');

      return res.status(200).json({
        success: true,
        data: formatPesan(savedAnswer.rows[0]),
        intent: hasilAI.intent || null,
        source: hasilAI.source || null,
        warning: hasilAI.warning || null,
      });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('Chat error:', error.message);

    return res.status(500).json({
      success: false,
      code: 'UMUM',
      message: 'Terjadi kesalahan saat memproses chat.',
    });
  }
});

// MENGHAPUS RIWAYAT CHAT

router.delete('/riwayat', autentikasiChat, async (req, res) => {
  try {
    await pool.query(
      `DELETE FROM chat_messages
       WHERE user_id = $1`,
      [req.user.id]
    );

    return res.status(200).json({
      success: true,
      message: 'Riwayat chat berhasil dihapus.',
    });
  } catch (error) {
    console.error('Gagal menghapus riwayat chat:', error.message);

    return res.status(500).json({
      success: false,
      code: 'UMUM',
      message: 'Riwayat chat gagal dihapus.',
    });
  }
});

module.exports = router;
