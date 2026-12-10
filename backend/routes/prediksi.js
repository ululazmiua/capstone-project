
const express = require('express');
const pool = require('../db');

const router = express.Router();

const AI_API_URL = 'http://127.0.0.1:5001/api/v1/predict';
const MODEL_NAME = 'Random Forest';

// Menyesuaikan kategori PostgreSQL dengan kategori model AI.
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

// GET: Prediksi prioritas penjualan seluruh batch
router.get('/prioritas', async (req, res) => {
  let client;

  try {
    // 1. Mengambil data batch dan total penjualan.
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

      JOIN products p
        ON p.product_id = b.product_id

      LEFT JOIN (
        SELECT
          batch_id,
          SUM(quantity) AS quantity_sold
        FROM sales
        GROUP BY batch_id
      ) s
        ON s.batch_id = b.batch_id

      WHERE b.current_stock > 0
        AND b.expiry_date >= CURRENT_DATE

      ORDER BY b.expiry_date ASC, b.batch_id ASC
    `);

    const batches = batchResult.rows;

    // 2. Memeriksa ketersediaan batch.
    if (batches.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'Tidak ada batch yang tersedia untuk diprediksi.',
        total: 0,
        data: []
      });
    }

    // 3. Menyiapkan data untuk AI.
    const items = [];
    const invalidCategories = [];

    for (const batch of batches) {
      const category = normalizeCategory(batch.category);

      if (!category) {
        invalidCategories.push({
          batch_id: String(batch.batch_id),
          product_id: String(batch.product_id),
          category: batch.category
        });

        continue;
      }

      items.push({
        product_id: Number(batch.product_id),
        batch_id: Number(batch.batch_id),
        category,
        unit_price: Number(batch.unit_price),
        initial_stock: Number(batch.initial_stock),
        quantity_sold: Number(batch.quantity_sold),
        current_stock: Number(batch.current_stock),
        days_until_expiry: Number(batch.days_until_expiry)
      });
    }

    // 4. Validasi kategori.
    if (invalidCategories.length > 0) {
      return res.status(422).json({
        success: false,
        message: 'Terdapat kategori produk yang belum sesuai dengan kategori model AI.',
        invalid_categories: invalidCategories
      });
    }

    // 5. Validasi data numerik.
    const invalidItems = items.filter((item) =>
      !Number.isFinite(item.unit_price) ||
      item.unit_price < 0 ||
      !Number.isInteger(item.initial_stock) ||
      !Number.isInteger(item.quantity_sold) ||
      !Number.isInteger(item.current_stock) ||
      !Number.isInteger(item.days_until_expiry)
    );

    if (invalidItems.length > 0) {
      return res.status(422).json({
        success: false,
        message: 'Terdapat data batch yang tidak valid untuk prediksi AI.',
        invalid_items: invalidItems
      });
    }

    // 6. Mengirim data ke Flask Random Forest.
    const aiResponse = await fetch(AI_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(30000)
    });

    const responseText = await aiResponse.text();

    let aiResult;

    try {
      aiResult = JSON.parse(responseText);
    } catch {
      console.error('Respons AI bukan JSON:', responseText);

      return res.status(502).json({
        success: false,
        message: 'Respons API AI tidak valid.'
      });
    }

    // 7. Memeriksa respons Flask.
    if (!aiResponse.ok) {
      console.error('AI API ERROR:', aiResult);

      return res.status(502).json({
        success: false,
        message: 'API AI gagal memproses prediksi.',
        error: aiResult
      });
    }

    if (
      aiResult.status !== 'success' ||
      !Array.isArray(aiResult.results) ||
      aiResult.results.length !== items.length
    ) {
      return res.status(502).json({
        success: false,
        message: 'Format atau jumlah hasil prediksi AI tidak sesuai.'
      });
    }

    // 8. Memeriksa dan mencocokkan hasil berdasarkan batch.
    const batchMap = new Map(
      items.map(item => [String(item.batch_id), item])
    );

    const predictionMap = new Map();

    for (const prediction of aiResult.results) {
      const batchId = String(prediction.batch_id);
      const originalBatch = batchMap.get(batchId);

      const probability = Number(prediction.probability);

      if (
        !originalBatch ||
        predictionMap.has(batchId) ||
        String(prediction.product_id) !== String(originalBatch.product_id) ||
        typeof prediction.priority_sale_flag !== 'boolean' ||
        !Number.isFinite(probability) ||
        probability < 0 ||
        probability > 1
      ) {
        return res.status(502).json({
          success: false,
          message: 'Hasil prediksi AI mengandung data yang tidak valid.'
        });
      }

      predictionMap.set(batchId, prediction);
    }

    // 9. Menggabungkan data batch dengan hasil AI.
    const data = batches.map(batch => {
      const prediction = predictionMap.get(String(batch.batch_id));

      if (!prediction) {
        return null;
      }

      return {
        ...batch,
        priority_sale_flag: prediction.priority_sale_flag,
        priority_label: prediction.priority_label,
        probability: Number(prediction.probability)
      };
    });

    if (data.some(item => item === null)) {
      return res.status(502).json({
        success: false,
        message: 'Terdapat batch yang tidak memiliki hasil prediksi AI.'
      });
    }

    // 10. Menyimpan riwayat klasifikasi ke PostgreSQL.
    client = await pool.connect();

    try {
      await client.query('BEGIN');

      for (const item of data) {
        const confidenceScore = Number(
          (item.probability * 100).toFixed(2)
        );

        await client.query(
          `INSERT INTO ai_classifications (
            product_id,
            batch_id,
            predicted_category,
            confidence_score,
            model_name
          )
          VALUES ($1, $2, $3, $4, $5)`,
          [
            item.product_id,
            item.batch_id,
            item.priority_label,
            confidenceScore,
            MODEL_NAME
          ]
        );
      }

      await client.query('COMMIT');

    } catch (dbError) {
      await client.query('ROLLBACK');
      throw dbError;
    }

    // 11. Mengirim hasil prediksi ke frontend.
    return res.status(200).json({
      success: true,
      message: 'Prediksi berhasil dan riwayat klasifikasi berhasil disimpan.',
      total: data.length,
      data
    });

  } catch (error) {
    console.error('PREDIKSI AI ERROR:', error);

    const isTimeout =
      error.name === 'TimeoutError' ||
      error.name === 'AbortError';

    return res.status(isTimeout ? 504 : 500).json({
      success: false,
      message: isTimeout
        ? 'API AI tidak merespons dalam batas waktu.'
        : 'Gagal melakukan prediksi prioritas penjualan.',
      error: error.message
    });

  } finally {
    if (client) {
      client.release();
    }
  }
});

module.exports = router;
