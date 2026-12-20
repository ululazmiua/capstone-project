const AI_URL = (
  process.env.AI_API_URL ||
  process.env.AI_SERVICE_URL ||
  'http://127.0.0.1:5001'
).replace(/\/$/, '');

let syncQueue = Promise.resolve();

function formatId(prefix, value, length) {
  return `${prefix}${String(value).padStart(length, '0')}`;
}

async function fetchStockRows(pool) {
  const result = await pool.query(`
    SELECT
      b.batch_id,
      p.product_id,
      p.product_name,
      p.category,
      s.name AS supplier,
      b.unit_price,
      b.batch_number,
      b.initial_stock,
      COALESCE(sales.quantity_sold, 0)::INTEGER AS quantity_sold,
      b.current_stock,
      TO_CHAR(bm.received_at, 'YYYY-MM-DD') AS entry_date,
      TO_CHAR(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,
      (b.expiry_date - CURRENT_DATE)::INTEGER AS days_until_expiry
    FROM batches b
    JOIN products p ON p.product_id = b.product_id
    LEFT JOIN LATERAL (
      SELECT supplier_id, received_at
      FROM barang_masuk
      WHERE batch_id = b.batch_id
      ORDER BY received_at DESC, barang_masuk_id DESC
      LIMIT 1
    ) bm ON TRUE
    LEFT JOIN suppliers s ON s.supplier_id = bm.supplier_id
    LEFT JOIN (
      SELECT batch_id, SUM(quantity)::INTEGER AS quantity_sold
      FROM sales
      GROUP BY batch_id
    ) sales ON sales.batch_id = b.batch_id
    ORDER BY b.batch_id ASC
  `);

  return result.rows.map((row) => ({
    batch_id: formatId('BTC', row.batch_id, 5),
    product_id: formatId('PRD', row.product_id, 3),
    product_name: row.product_name,
    category: row.category,
    supplier: row.supplier || '',
    unit_price: row.unit_price,
    batch_number: row.batch_number,
    initial_stock: row.initial_stock,
    quantity_sold: row.quantity_sold,
    current_stock: row.current_stock,
    entry_date: row.entry_date,
    expiry_date: row.expiry_date,
    days_until_expiry: row.days_until_expiry
  }));
}

async function sendStockToAi(pool) {
  const rows = await fetchStockRows(pool);
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  if (process.env.AI_SYNC_SECRET) {
    headers['X-AI-Sync-Token'] = process.env.AI_SYNC_SECRET;
  }

  const response = await fetch(`${AI_URL}/api/v1/stock/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ rows }),
    signal: AbortSignal.timeout(Number(process.env.AI_SYNC_TIMEOUT_MS || 15000))
  });

  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`AI stok mengembalikan respons bukan JSON (${response.status}).`);
  }

  if (!response.ok || body.status !== 'success') {
    throw new Error(body.message || `Sinkronisasi AI stok gagal (${response.status}).`);
  }

  return body;
}

function syncStockToAi(pool) {
  const run = syncQueue.then(() => sendStockToAi(pool));
  syncQueue = run.catch(() => {});
  return run;
}

module.exports = {
  sendStockToAi,
  syncStockToAi
};
