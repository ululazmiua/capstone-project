
const express = require('express');
const pool = require('../db');

const router = express.Router();

const RECOMMEND_URL = 'http://127.0.0.1:5001/api/v1/recommend';
const PREDICT_URL = 'http://127.0.0.1:5001/api/v1/predict';

const MODEL_NAME = 'Random Forest';
const AI_TIMEOUT = 120000;
const CHUNK_SIZE = 10;
const MAX_RETRY = 1;

const RETRYABLE_CODES = new Set([
  'GEMINI_LAMBAT',
  'AI_TIMEOUT',
  'AI_CONNECTION_ERROR'
]);

const ACTION_LABELS = {
  diskon: 'Beri diskon',
  beli_1_gratis_1: 'Beli 1 gratis 1',
  bundling: 'Jual dalam paket bundling',
  tampil_paling_atas: 'Tampilkan di posisi paling atas',
  promosi_digital: 'Promosikan secara digital',
  tarik_dari_penjualan: 'Tarik dari penjualan',
  pertahankan: 'Pertahankan, tidak perlu tindakan',
  tahan_restock: 'Tahan restock',
  restock: 'Tambah stok (restock)'
};

// ======================================================
// NORMALISASI KATEGORI
// ======================================================

function normalizeCategory(category) {
  const value = String(category || '').trim().toLowerCase();

  const categoryMap = {
    'makanan basah': 'Makanan Basah',
    'makanan kering': 'Makanan Kering',
    'perawatan': 'Perawatan',
    'snack': 'Snack',
    'susu': 'Susu',
    'vitamin': 'Vitamin & Suplemen',
    'vitamin dan suplemen': 'Vitamin & Suplemen',
    'vitamin & suplemen': 'Vitamin & Suplemen',
    'suplemen': 'Vitamin & Suplemen'
  };

  return categoryMap[value] || null;
}

// ======================================================
// REQUEST AI ENGINE
// ======================================================

async function requestEndpoint(url, items) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(AI_TIMEOUT)
    });

    const text = await response.text();

    let body;

    try {
      body = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'AI Engine mengembalikan respons bukan JSON.'
        }
      };
    }

    if (!response.ok || body.status !== 'success') {
      return {
        success: false,
        error: body
      };
    }

    return {
      success: true,
      data: body
    };

  } catch (error) {
    return {
      success: false,
      error: {
        code:
          error.name === 'TimeoutError' ||
          error.name === 'AbortError'
            ? 'AI_TIMEOUT'
            : 'AI_CONNECTION_ERROR',
        message: error.message
      }
    };
  }
}

// ======================================================
// REQUEST RECOMMEND DENGAN RETRY
// ======================================================

async function requestRecommend(items) {
  let result;

  for (let attempt = 0; attempt <= MAX_RETRY; attempt++) {
    result = await requestEndpoint(RECOMMEND_URL, items);

    if (result.success) {
      return result;
    }

    const code = result.error?.code;

    if (!RETRYABLE_CODES.has(code)) {
      return result;
    }

    if (attempt < MAX_RETRY) {
      await new Promise(resolve => setTimeout(resolve, 2000));
    }
  }

  return result;
}

// ======================================================
// VALIDASI PREDIKSI
// ======================================================

function validatePredictions(results, items) {
  if (!Array.isArray(results) || results.length !== items.length) {
    return 'Jumlah hasil klasifikasi Random Forest tidak sesuai.';
  }

  const itemMap = new Map(
    items.map(item => [String(item.batch_id), item])
  );

  const seen = new Set();

  for (const result of results) {
    if (!result || typeof result !== 'object') {
      return 'Format hasil Random Forest tidak valid.';
    }

    const batchId = String(result.batch_id);
    const original = itemMap.get(batchId);

    if (
      !original ||
      seen.has(batchId) ||
      String(result.product_id) !== String(original.product_id) ||
      typeof result.priority_sale_flag !== 'boolean' ||
      !Number.isFinite(Number(result.probability)) ||
      Number(result.probability) < 0 ||
      Number(result.probability) > 1
    ) {
      return 'Data klasifikasi Random Forest tidak valid.';
    }

    seen.add(batchId);
  }

  return null;
}

// ======================================================
// VALIDASI REKOMENDASI
// ======================================================

function validateRecommendations(results, items) {
  if (!Array.isArray(results) || results.length !== items.length) {
    return 'Jumlah hasil rekomendasi tidak sesuai.';
  }

  const itemMap = new Map(
    items.map(item => [String(item.batch_id), item])
  );

  const seen = new Set();

  for (const result of results) {
    if (!result || typeof result !== 'object') {
      return 'Format hasil rekomendasi tidak valid.';
    }

    const batchId = String(result.batch_id);
    const original = itemMap.get(batchId);

    if (
      !original ||
      seen.has(batchId) ||
      String(result.product_id) !== String(original.product_id) ||
      typeof result.priority_sale_flag !== 'boolean' ||
      !Number.isFinite(Number(result.probability)) ||
      Number(result.probability) < 0 ||
      Number(result.probability) > 1 ||
      !Object.prototype.hasOwnProperty.call(ACTION_LABELS, result.tindakan) ||
      typeof result.alasan !== 'string' ||
      !result.alasan.trim()
    ) {
      return 'Hasil rekomendasi AI mengandung data tidak valid.';
    }

    if (
      result.tindakan === 'diskon' &&
      (
        !Number.isInteger(Number(result.diskon_persen)) ||
        Number(result.diskon_persen) < 5 ||
        Number(result.diskon_persen) > 50
      )
    ) {
      return 'Persentase diskon dari AI tidak valid.';
    }

    if (
      result.tindakan !== 'diskon' &&
      result.diskon_persen !== null
    ) {
      return 'Diskon tidak boleh diisi jika tindakan bukan diskon.';
    }

    seen.add(batchId);
  }

  return null;
}

// ======================================================
// FALLBACK REKOMENDASI
// ======================================================

function createFallbackRecommendation(prediction, item) {
  const days = item.days_until_expiry;

  const stockRatio = item.initial_stock > 0
    ? item.current_stock / item.initial_stock
    : 0;

  const soldRatio = item.initial_stock > 0
    ? item.quantity_sold / item.initial_stock
    : 0;

  let tindakan;
  let diskon_persen = null;
  let alasan = '';

  if (prediction.priority_sale_flag) {
    if (
      days <= 7 ||
      ['Perawatan', 'Vitamin & Suplemen'].includes(item.category)
    ) {
      tindakan = 'diskon';
      diskon_persen = days <= 7 ? 40 : 30;
      alasan = `Produk termasuk prioritas penjualan. Berikan diskon ${diskon_persen}% untuk mempercepat penjualan.`;

    } else if (days <= 30) {
      tindakan = 'bundling';
      alasan = 'Produk termasuk prioritas dan masa kedaluwarsanya kurang dari 30 hari. Disarankan dijual melalui paket bundling.';

    } else {
      tindakan = 'tampil_paling_atas';
      alasan = 'Produk termasuk prioritas penjualan. Tingkatkan visibilitas produk agar lebih cepat terjual.';
    }

  } else {
    if (days > 30 && stockRatio <= 0.2) {
      tindakan = 'restock';
      alasan = 'Stok produk rendah dan masa kedaluwarsa masih cukup panjang. Pertimbangkan penambahan stok.';

    } else if (stockRatio > 0.5 && soldRatio < 0.3) {
      tindakan = 'tahan_restock';
      alasan = 'Stok masih tinggi sementara penjualan relatif rendah. Tunda pembelian stok baru.';

    } else {
      tindakan = 'pertahankan';
      alasan = 'Produk tidak termasuk prioritas penjualan. Pertahankan strategi penjualan saat ini.';
    }
  }

  return {
    product_id: prediction.product_id,
    batch_id: prediction.batch_id,
    priority_sale_flag: prediction.priority_sale_flag,
    priority_label: prediction.priority_sale_flag
      ? 'PRIORITAS'
      : 'BUKAN PRIORITAS',
    probability: Number(prediction.probability),
    tindakan,
    tindakan_label: ACTION_LABELS[tindakan],
    diskon_persen,
    alasan
  };
}

// ======================================================
// AMBIL DATA BATCH DARI DATABASE
// ======================================================

async function getBatchById(batchId) {
  const result = await pool.query(`
    SELECT
      p.product_id,
      b.batch_id,
      p.category,
      b.unit_price,
      b.initial_stock,
      COALESCE(s.quantity_sold, 0)::INTEGER AS quantity_sold,
      b.current_stock,
      (b.expiry_date - CURRENT_DATE)::INTEGER AS days_until_expiry
    FROM batches b
    JOIN products p ON p.product_id = b.product_id
    LEFT JOIN (
      SELECT batch_id, SUM(quantity) AS quantity_sold
      FROM sales
      GROUP BY batch_id
    ) s ON s.batch_id = b.batch_id
    WHERE b.batch_id = $1
      AND b.current_stock > 0
  `, [batchId]);

  return result.rows[0] || null;
}

// ======================================================
// FORMAT DATA BATCH UNTUK AI
// ======================================================

function formatBatch(batch) {
  const category = normalizeCategory(batch.category);

  if (!category) {
    throw new Error(`Kategori ${batch.category} belum sesuai dengan model AI.`);
  }

  return {
    product_id: Number(batch.product_id),
    batch_id: Number(batch.batch_id),
    category,
    unit_price: Number(batch.unit_price),
    initial_stock: Number(batch.initial_stock),
    quantity_sold: Number(batch.quantity_sold),
    current_stock: Number(batch.current_stock),
    days_until_expiry: Number(batch.days_until_expiry)
  };
}

// ======================================================
// ENDPOINT GET PRIORITAS
// RANDOM FOREST SAJA, TANPA GEMINI
// ======================================================

router.get('/prioritas', async (req, res) => {
  let client;
  let transactionStarted = false;

  try {
    const batchResult = await pool.query(`
      SELECT
        p.product_id,
        b.batch_id,
        p.category,
        b.unit_price,
        b.initial_stock,
        COALESCE(s.quantity_sold, 0)::INTEGER AS quantity_sold,
        b.current_stock,
        (b.expiry_date - CURRENT_DATE)::INTEGER AS days_until_expiry
      FROM batches b
      JOIN products p ON p.product_id = b.product_id
      LEFT JOIN (
        SELECT batch_id, SUM(quantity) AS quantity_sold
        FROM sales
        GROUP BY batch_id
      ) s ON s.batch_id = b.batch_id
      WHERE b.current_stock > 0
      ORDER BY b.expiry_date ASC, b.batch_id ASC
    `);

    const batches = batchResult.rows;

    if (batches.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'Tidak ada batch yang tersedia.',
        total: 0,
        data: [],
        recommendation_source: 'random_forest'
      });
    }

    const items = batches.map(formatBatch);

    const invalidItems = items.filter(item =>
      !Number.isSafeInteger(item.product_id) ||
      !Number.isSafeInteger(item.batch_id) ||
      !Number.isFinite(item.unit_price) ||
      item.unit_price < 0 ||
      !Number.isInteger(item.initial_stock) ||
      !Number.isInteger(item.quantity_sold) ||
      !Number.isInteger(item.current_stock) ||
      !Number.isInteger(item.days_until_expiry) ||
      item.initial_stock < 0 ||
      item.quantity_sold < 0 ||
      item.current_stock < 0 ||
      item.quantity_sold > item.initial_stock ||
      item.current_stock > item.initial_stock
    );

    if (invalidItems.length > 0) {
      return res.status(422).json({
        success: false,
        message: 'Terdapat data batch yang tidak valid.',
        invalid_items: invalidItems
      });
    }

    const activeItems = items.filter(item => item.days_until_expiry >= 0);
    const predictionMap = new Map();

    const chunks = chunkArray(activeItems, CHUNK_SIZE);

    for (let i = 0; i < chunks.length; i++) {
      console.log(`Random Forest kelompok ${i + 1}/${chunks.length}`);

      const response = await requestEndpoint(PREDICT_URL, chunks[i]);

      if (!response.success) {
        return res.status(502).json({
          success: false,
          message: 'Klasifikasi Random Forest gagal diproses.',
          error: response.error
        });
      }

      const validationError = validatePredictions(
        response.data.results,
        chunks[i]
      );

      if (validationError) {
        return res.status(502).json({
          success: false,
          message: validationError
        });
      }

      for (const prediction of response.data.results) {
        predictionMap.set(String(prediction.batch_id), prediction);
      }
    }

    const data = items.map(item => {
      if (item.days_until_expiry < 0) {
        return {
          ...item,
          priority_sale_flag: false,
          priority_label: 'EXPIRED',
          probability: null,
          tindakan: 'tarik_dari_penjualan',
          tindakan_label: ACTION_LABELS.tarik_dari_penjualan,
          diskon_persen: null,
          alasan: `Produk sudah melewati tanggal kedaluwarsa ${Math.abs(item.days_until_expiry)} hari sehingga harus ditarik dari penjualan.`,
          recommendation_source: 'backend_expired'
        };
      }

      const prediction = predictionMap.get(String(item.batch_id));

      if (!prediction) {
        throw new Error(`Hasil Random Forest untuk batch ${item.batch_id} tidak ditemukan.`);
      }

      return {
        ...item,
        ...prediction,
        priority_label: prediction.priority_sale_flag
          ? 'PRIORITAS'
          : 'BUKAN PRIORITAS',
        tindakan: null,
        tindakan_label: null,
        diskon_persen: null,
        alasan: null,
        recommendation_source: 'random_forest'
      };
    });

    // Simpan riwayat klasifikasi
    client = await pool.connect();

    await client.query('BEGIN');
    transactionStarted = true;

    for (const item of data) {
      if (item.probability === null) continue;

      const confidenceScore = Number(
        (Number(item.probability) * 100).toFixed(2)
      );

      await client.query(`
        INSERT INTO ai_classifications (
          product_id,
          batch_id,
          predicted_category,
          confidence_score,
          model_name
        )
        VALUES ($1, $2, $3, $4, $5)
      `, [
        item.product_id,
        item.batch_id,
        item.priority_label,
        confidenceScore,
        MODEL_NAME
      ]);
    }

    await client.query('COMMIT');
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: 'Klasifikasi Random Forest berhasil diproses.',
      total: data.length,
      data,
      recommendation_source: 'random_forest'
    });

  } catch (error) {
    console.error('PREDIKSI PRIORITAS ERROR:', error);

    if (client && transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('ROLLBACK ERROR:', rollbackError);
      }
    }

    return res.status(500).json({
      success: false,
      message: 'Gagal melakukan klasifikasi Random Forest.',
      error: error.message
    });

  } finally {
    if (client) client.release();
  }
});

// ======================================================
// ENDPOINT REKOMENDASI PER BATCH
// GEMINI HANYA DIPANGGIL KETIKA TOMBOL DIKLIK
// ======================================================

router.post('/:batchId/rekomendasi', async (req, res) => {
  try {
    const batchId = req.params.batchId;

    if (!/^\d+$/.test(batchId)) {
      return res.status(400).json({
        success: false,
        message: 'ID batch tidak valid.'
      });
    }

    const batch = await getBatchById(batchId);

    if (!batch) {
      return res.status(404).json({
        success: false,
        message: 'Batch tidak ditemukan atau stok sudah habis.'
      });
    }

    const item = formatBatch(batch);

    if (
      !Number.isSafeInteger(item.product_id) ||
      !Number.isSafeInteger(item.batch_id) ||
      !Number.isFinite(item.unit_price) ||
      !Number.isInteger(item.initial_stock) ||
      !Number.isInteger(item.current_stock) ||
      !Number.isInteger(item.quantity_sold)
    ) {
      return res.status(422).json({
        success: false,
        message: 'Data batch tidak valid.'
      });
    }

    // Produk kedaluwarsa tidak perlu diproses Gemini
    if (item.days_until_expiry < 0) {
      return res.status(200).json({
        success: true,
        recommendation_source: 'backend_expired',
        data: {
          product_id: item.product_id,
          batch_id: item.batch_id,
          priority_sale_flag: false,
          priority_label: 'EXPIRED',
          probability: null,
          tindakan: 'tarik_dari_penjualan',
          tindakan_label: ACTION_LABELS.tarik_dari_penjualan,
          diskon_persen: null,
          alasan: 'Produk sudah kedaluwarsa dan harus ditarik dari penjualan.'
        }
      });
    }

    // A. Minta rekomendasi Gemini untuk SATU batch
    const recommendResponse = await requestRecommend([item]);

    if (recommendResponse.success) {
      const results = recommendResponse.data.results;

      const validationError = validateRecommendations(
        results,
        [item]
      );

      if (!validationError) {
        const recommendation = results[0];

        return res.status(200).json({
          success: true,
          recommendation_source: 'random_forest+gemini',
          data: {
            ...recommendation,
            priority_label: recommendation.priority_sale_flag
              ? 'PRIORITAS'
              : 'BUKAN PRIORITAS',
            tindakan_label: ACTION_LABELS[recommendation.tindakan]
          }
        });
      }

      console.warn('Validasi rekomendasi gagal:', validationError);
    } else {
      console.warn('Gemini gagal:', recommendResponse.error);
    }

    // B. Jika Gemini gagal, jalankan Random Forest satu batch
    const predictResponse = await requestEndpoint(
      PREDICT_URL,
      [item]
    );

    if (!predictResponse.success) {
      return res.status(502).json({
        success: false,
        message: 'Gemini dan Random Forest gagal memberikan rekomendasi.',
        error: predictResponse.error
      });
    }

    const predictionError = validatePredictions(
      predictResponse.data.results,
      [item]
    );

    if (predictionError) {
      return res.status(502).json({
        success: false,
        message: predictionError
      });
    }

    const prediction = predictResponse.data.results[0];

    const fallback = createFallbackRecommendation(
      prediction,
      item
    );

    return res.status(200).json({
      success: true,
      message: 'Gemini tidak tersedia. Rekomendasi menggunakan fallback backend.',
      recommendation_source: 'backend_fallback',
      data: fallback
    });

  } catch (error) {
    console.error('REKOMENDASI BATCH ERROR:', error);

    return res.status(500).json({
      success: false,
      message: 'Gagal mendapatkan rekomendasi batch.',
      error: error.message
    });
  }
});

// ======================================================
// CHUNK ARRAY
// ======================================================

function chunkArray(array, size) {
  const chunks = [];

  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }

  return chunks;
}

module.exports = router;
