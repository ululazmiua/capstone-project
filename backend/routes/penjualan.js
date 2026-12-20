
const express = require('express');
const Joi = require('joi');
const jwt = require('jsonwebtoken');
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

const tanggalHariIni = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(new Date());

    const values = {};
    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
};

const normalizeDate = (value) => {
    if (!value) return null;

    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return [
            value.getUTCFullYear(),
            String(value.getUTCMonth() + 1).padStart(2, '0'),
            String(value.getUTCDate()).padStart(2, '0')
        ].join('-');
    }

    const text = String(value).trim();

    if (/^\d{4}-\d{2}-\d{2}/.test(text)) {
        return text.substring(0, 10);
    }

    const match = text.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);

    if (match) {
        return `${match[3]}-${match[2]}-${match[1]}`;
    }

    return null;
};

const validDate = (value) => {
    const date = normalizeDate(value);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;

    const parsed = new Date(`${date}T00:00:00Z`);

    return !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().substring(0, 10) === date;
};

const authenticateToken = (req, res, next) => {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith('Bearer ')) {
        return res.status(401).json({
            success: false,
            message: 'Token tidak ditemukan.'
        });
    }

    const token = authorization.split(' ')[1];

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const idMentah = decoded.id ?? decoded.userId ??
            decoded.user_id ?? decoded.karyawan_id ?? decoded.sub ?? null;

        const roleMentah = decoded.role ?? decoded.peran ?? null;

        if (idMentah === null || roleMentah === null) {
            console.warn(
                '[JWT] Payload token tidak punya id/role. Field yang ada:',
                Object.keys(decoded).join(', ')
            );
        }

        req.user = {
            id: Number.isInteger(Number(idMentah)) ? Number(idMentah) : null,
            role: String(roleMentah || '').toLowerCase()
        };

        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: 'Token tidak valid atau sudah kedaluwarsa.'
        });
    }
};

const ROLE_KARYAWAN = ['karyawan', 'employee'];

const hanyaKaryawan = (req, res, next) => {
    if (!ROLE_KARYAWAN.includes(req.user.role)) {
        return res.status(403).json({
            success: false,
            message: 'Admin hanya dapat melihat data.'
        });
    }

    if (!req.user.id) {
        return res.status(401).json({
            success: false,
            message: 'Identitas pengguna pada token tidak valid.'
        });
    }

    next();
};

const idSchema = Joi.number().integer().positive();

const penjualanBaruSchema = Joi.object({
    batch_id: Joi.number().integer().positive().required(),
    quantity: Joi.number().integer().min(1).required(),
    sold_at: Joi.string().trim().allow('', null).optional()
}).unknown(true);

const penjualanUbahSchema = Joi.object({
    batch_id: Joi.number().integer().positive().required(),
    quantity: Joi.number().integer().min(1).required(),
    sold_at: Joi.string().trim().allow('', null).optional()
}).unknown(true);

const formatTanggal = (column) => `
    CASE
        WHEN ${column} IS NULL THEN NULL
        ELSE TO_CHAR(${column}, 'YYYY-MM-DD"T"HH24:MI:SS') || '+07:00'
    END
`;

const bulat2 = (angka) => Math.round(Number(angka) * 100) / 100;

const simpanRiwayat = async (client, id, userId, changes) => {
    if (!changes.length) return;

    await client.query(
        `INSERT INTO riwayat_perubahan
            (jenis, data_id, edited_by, edited_at, changes)
         VALUES
            ('penjualan', $1, $2,
             CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta', $3::jsonb)`,
        [id, userId, JSON.stringify(changes)]
    );
};

const selectPenjualan = (where = '') => `
    SELECT
        s.sale_id,
        s.batch_id,
        s.quantity,
        s.unit_price::float8 AS unit_price,
        s.total::float8 AS total,
        TO_CHAR(s.sold_at, 'YYYY-MM-DD') AS sold_at,
        b.batch_number,
        b.current_stock,
        b.product_id,
        b.expiry_date,
        p.product_name,
        p.category,
        ${formatTanggal('s.created_at')} AS created_at,
        COALESCE(pembuat.name, '') AS created_by_name,
        ${formatTanggal('s.deleted_at')} AS deleted_at,
        COALESCE(penghapus.name, '') AS deleted_by_name,
        COALESCE(riwayat.edits, '[]'::json) AS edits
    FROM sales s
    LEFT JOIN batches b ON b.batch_id = s.batch_id
    LEFT JOIN products p ON p.product_id = b.product_id
    LEFT JOIN karyawan pembuat ON pembuat.id = s.created_by
    LEFT JOIN karyawan penghapus ON penghapus.id = s.deleted_by
    LEFT JOIN LATERAL (
        SELECT JSON_AGG(
            JSON_BUILD_OBJECT(
                'edited_at', ${formatTanggal('rp.edited_at')},
                'edited_by_name', editor.name,
                'changes', rp.changes
            )
            ORDER BY rp.edited_at ASC
        ) AS edits
        FROM riwayat_perubahan rp
        LEFT JOIN karyawan editor ON editor.id = rp.edited_by
        WHERE rp.jenis = 'penjualan'
          AND rp.data_id = s.sale_id
    ) riwayat ON TRUE
    ${where}
    ORDER BY s.sale_id DESC
`;

const kunciBatch = async (client, ids) => {
    const result = await client.query(
        `SELECT b.batch_id,
                b.batch_number,
                b.product_id,
                b.unit_price,
                b.current_stock,
                b.expiry_date,
                (
                    EXISTS (
                        SELECT 1 FROM barang_masuk x
                        WHERE x.batch_id = b.batch_id
                    )
                    AND NOT EXISTS (
                        SELECT 1 FROM barang_masuk x
                        WHERE x.batch_id = b.batch_id
                          AND x.deleted_at IS NULL
                    )
                ) AS batch_dihapus
         FROM batches b
         WHERE b.batch_id = ANY($1::int[])
         ORDER BY b.batch_id
         FOR UPDATE OF b`,
        [ids]
    );

    const peta = {};

    result.rows.forEach(row => {
        peta[row.batch_id] = row;
    });

    return peta;
};

router.use(authenticateToken);

// GET /api/penjualan
router.get('/', async (req, res) => {
    try {
        const result = await pool.query(selectPenjualan());
        res.json(result.rows);
    } catch (error) {
        console.error('GET penjualan:', error);

        res.status(500).json({
            success: false,
            message: 'Gagal mengambil data penjualan.',
            detail: error.message
        });
    }
});

// POST /api/penjualan
router.post('/', hanyaKaryawan, async (req, res) => {
    const { error, value } = penjualanBaruSchema.validate(req.body, {
        abortEarly: false,
        convert: true
    });

    if (error) {
        return res.status(400).json({
            success: false,
            message: error.details.map(item => item.message).join(', ')
        });
    }

    const soldAt = normalizeDate(value.sold_at || tanggalHariIni());

    if (!validDate(soldAt)) {
        return res.status(400).json({
            success: false,
            message: 'Tanggal penjualan tidak valid.'
        });
    }

    if (soldAt !== tanggalHariIni()) {
        return res.status(400).json({
            success: false,
            message: 'Tanggal penjualan harus tanggal hari ini.'
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const peta = await kunciBatch(client, [value.batch_id]);
        const batch = peta[value.batch_id];

        if (!batch) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: 'Batch tidak ditemukan.'
            });
        }

        if (batch.batch_dihapus) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Batch ${batch.batch_number} sudah dihapus dan tidak dapat digunakan untuk penjualan.`
            });
        }

        if (!normalizeDate(batch.expiry_date) ||
            normalizeDate(batch.expiry_date) < tanggalHariIni()) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Batch ${batch.batch_number} sudah kedaluwarsa dan tidak dapat dijual.`
            });
        }

        if (Number(batch.current_stock) < value.quantity) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Stok batch ${batch.batch_number} hanya ${batch.current_stock}, sehingga stok akan menjadi minus.`
            });
        }

        const unitPrice = Number(batch.unit_price);
        const total = bulat2(unitPrice * value.quantity);

        const insertResult = await client.query(
            `INSERT INTO sales
                (batch_id, quantity, unit_price, total, sold_at,
                 created_by, created_at)
             VALUES
                ($1, $2, $3, $4, $5, $6,
                 CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')
             RETURNING sale_id`,
            [
                value.batch_id,
                value.quantity,
                unitPrice,
                total,
                soldAt,
                req.user.id
            ]
        );

        await client.query(
            `UPDATE batches
             SET current_stock = current_stock - $1
             WHERE batch_id = $2`,
            [value.quantity, value.batch_id]
        );

        const saleId = insertResult.rows[0].sale_id;

        const row = await client.query(
            selectPenjualan('WHERE s.sale_id = $1'),
            [saleId]
        );

        await client.query('COMMIT');
        const aiWarning = await syncAiAfterCommit();

        res.status(201).json({
            success: true,
            message: 'Data penjualan berhasil ditambahkan.',
            ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {}),
            data: row.rows[0]
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('POST penjualan:', error);

        res.status(500).json({
            success: false,
            message: 'Gagal menambahkan data penjualan.'
        });
    } finally {
        client.release();
    }
});

// PATCH /api/penjualan/:id
router.patch('/:id', hanyaKaryawan, async (req, res) => {
    const id = Number(req.params.id);

    if (idSchema.validate(id).error) {
        return res.status(400).json({
            success: false,
            message: 'ID penjualan tidak valid.'
        });
    }

    const { error, value } = penjualanUbahSchema.validate(req.body, {
        abortEarly: false,
        convert: true
    });

    if (error) {
        return res.status(400).json({
            success: false,
            message: error.details.map(item => item.message).join(', ')
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const saleResult = await client.query(
            `SELECT s.*,
                    TO_CHAR(s.sold_at, 'YYYY-MM-DD') AS sold_at_text,
                    (s.created_at::date =
                        (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date)
                        AS is_today
             FROM sales s
             WHERE s.sale_id = $1
             FOR UPDATE OF s`,
            [id]
        );

        if (!saleResult.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: 'Data penjualan tidak ditemukan.'
            });
        }

        const old = saleResult.rows[0];

        if (old.deleted_at) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: 'Data penjualan sudah dihapus.'
            });
        }

        if (!old.is_today) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                success: false,
                message: 'Data hanya bisa diubah atau dihapus pada hari yang sama dengan waktu dicatat.'
            });
        }

        if (value.sold_at &&
            normalizeDate(value.sold_at) !== old.sold_at_text) {
            await client.query('ROLLBACK');
            return res.status(400).json({
                success: false,
                message: 'Tanggal penjualan tidak dapat diubah.'
            });
        }

        const oldBatchId = Number(old.batch_id);
        const newBatchId = Number(value.batch_id);
        const oldQty = Number(old.quantity);
        const newQty = Number(value.quantity);
        const sameBatch = oldBatchId === newBatchId;

        const peta = await kunciBatch(
            client,
            sameBatch ? [oldBatchId] : [oldBatchId, newBatchId]
        );

        const oldBatch = peta[oldBatchId];
        const newBatch = peta[newBatchId];

        if (!oldBatch) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: 'Batch penjualan sebelumnya tidak ditemukan.'
            });
        }

        if (!newBatch) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: 'Batch tidak ditemukan.'
            });
        }

        if (newBatch.batch_dihapus) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Batch ${newBatch.batch_number} sudah dihapus dan tidak dapat digunakan untuk penjualan.`
            });
        }

        if (!normalizeDate(newBatch.expiry_date) ||
            normalizeDate(newBatch.expiry_date) < tanggalHariIni()) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Batch ${newBatch.batch_number} sudah kedaluwarsa dan tidak dapat digunakan untuk penjualan.`
            });
        }

        const tersedia = sameBatch
            ? Number(newBatch.current_stock) + oldQty
            : Number(newBatch.current_stock);

        if (tersedia < newQty) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: `Gagal mengubah. Stok batch ${newBatch.batch_number} hanya ${tersedia}, sehingga stok akan menjadi minus.`
            });
        }

        if (sameBatch) {
            await client.query(
                `UPDATE batches
                 SET current_stock = current_stock + $1 - $2
                 WHERE batch_id = $3`,
                [oldQty, newQty, oldBatchId]
            );
        } else {
            await client.query(
                `UPDATE batches
                 SET current_stock = current_stock + $1
                 WHERE batch_id = $2`,
                [oldQty, oldBatchId]
            );

            await client.query(
                `UPDATE batches
                 SET current_stock = current_stock - $1
                 WHERE batch_id = $2`,
                [newQty, newBatchId]
            );
        }

        const unitPrice = Number(newBatch.unit_price);
        const total = bulat2(unitPrice * newQty);

        const changes = [];

        const addChange = (field, oldValue, newValue) => {
            const oldText = oldValue === null || oldValue === undefined
                ? null : String(oldValue);
            const newText = newValue === null || newValue === undefined
                ? null : String(newValue);

            if (oldText !== newText) {
                changes.push({
                    field,
                    old_value: oldValue,
                    new_value: newValue
                });
            }
        };

        const namaProduk = async (productId) => {
            const hasil = await client.query(
                'SELECT product_name FROM products WHERE product_id = $1',
                [productId]
            );

            return hasil.rows[0]?.product_name || null;
        };

        const oldProductName = await namaProduk(oldBatch.product_id);
        const newProductName = await namaProduk(newBatch.product_id);

        addChange('product_name', oldProductName, newProductName);
        addChange('batch_number', oldBatch.batch_number, newBatch.batch_number);
        addChange('quantity', oldQty, newQty);
        addChange('total', Number(old.total), total);

        await client.query(
            `UPDATE sales
             SET batch_id = $1,
                 quantity = $2,
                 unit_price = $3,
                 total = $4
             WHERE sale_id = $5`,
            [newBatchId, newQty, unitPrice, total, id]
        );

        await simpanRiwayat(client, id, req.user.id, changes);

        const row = await client.query(
            selectPenjualan('WHERE s.sale_id = $1'),
            [id]
        );

        await client.query('COMMIT');
        const aiWarning = await syncAiAfterCommit();

        res.json({
            success: true,
            message: 'Data penjualan berhasil diperbarui.',
            ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {}),
            data: row.rows[0]
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('PATCH penjualan:', error);

        res.status(500).json({
            success: false,
            message: 'Gagal mengubah data penjualan.'
        });
    } finally {
        client.release();
    }
});

// DELETE /api/penjualan/:id
router.delete('/:id', hanyaKaryawan, async (req, res) => {
    const id = Number(req.params.id);

    if (idSchema.validate(id).error) {
        return res.status(400).json({
            success: false,
            message: 'ID penjualan tidak valid.'
        });
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const saleResult = await client.query(
            `SELECT s.*,
                    (s.created_at::date =
                        (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta')::date)
                        AS is_today
             FROM sales s
             WHERE s.sale_id = $1
             FOR UPDATE OF s`,
            [id]
        );

        if (!saleResult.rows.length) {
            await client.query('ROLLBACK');
            return res.status(404).json({
                success: false,
                message: 'Data penjualan tidak ditemukan.'
            });
        }

        const sale = saleResult.rows[0];

        if (sale.deleted_at) {
            await client.query('ROLLBACK');
            return res.status(409).json({
                success: false,
                message: 'Data penjualan sudah dihapus.'
            });
        }

        if (!sale.is_today) {
            await client.query('ROLLBACK');
            return res.status(403).json({
                success: false,
                message: 'Data hanya bisa diubah atau dihapus pada hari yang sama dengan waktu dicatat.'
            });
        }

        await kunciBatch(client, [Number(sale.batch_id)]);

        await client.query(
            `UPDATE batches
             SET current_stock = current_stock + $1
             WHERE batch_id = $2`,
            [sale.quantity, sale.batch_id]
        );

        await client.query(
            `UPDATE sales
             SET deleted_at = CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Jakarta',
                 deleted_by = $1
             WHERE sale_id = $2`,
            [req.user.id, id]
        );

        await client.query('COMMIT');
        const aiWarning = await syncAiAfterCommit();

        res.json({
            success: true,
            message: 'Data penjualan berhasil dihapus.',
            ...(aiWarning ? { ai_sync_warning: `Data tersimpan, tetapi stok gagal dikirim ke backend AI: ${aiWarning}` } : {})
        });
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('DELETE penjualan:', error);

        res.status(500).json({
            success: false,
            message: 'Gagal menghapus data penjualan.'
        });
    } finally {
        client.release();
    }
});

module.exports = router;
