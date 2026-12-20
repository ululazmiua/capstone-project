const fs = require('fs');
const path = require('path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const STOCK_CSV = path.join(
  PROJECT_ROOT,
  'ai enggineering',
  'datasets',
  'data_sintesis_stok_petshop.csv'
);
const FALLBACK_CSV = path.join(
  PROJECT_ROOT,
  'data science',
  'data_sintesis_stok_petshop.csv'
);

const HEADERS = [
  'batch_id',
  'product_id',
  'product_name',
  'category',
  'supplier',
  'unit_price',
  'batch_number',
  'initial_stock',
  'quantity_sold',
  'current_stock',
  'entry_date',
  'expiry_date',
  'days_until_expiry',
  'status',
  'priority_sale_flag',
  'data_source'
];

let syncQueue = Promise.resolve();

function ensureStockCsv() {
  fs.mkdirSync(path.dirname(STOCK_CSV), { recursive: true });

  if (fs.existsSync(STOCK_CSV)) {
    return STOCK_CSV;
  }

  if (fs.existsSync(FALLBACK_CSV)) {
    fs.copyFileSync(FALLBACK_CSV, STOCK_CSV);
  } else {
    fs.writeFileSync(STOCK_CSV, `${HEADERS.join(',')}\n`, 'utf8');
  }

  return STOCK_CSV;
}

function parseCsvLine(line) {
  const values = [];
  let value = '';
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      values.push(value);
      value = '';
    } else {
      value += char;
    }
  }

  values.push(value);
  return values;
}

function readExistingRows() {
  if (!fs.existsSync(STOCK_CSV)) return new Map();

  const content = fs.readFileSync(STOCK_CSV, 'utf8').trim();
  if (!content) return new Map();

  const lines = content.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return new Map();

  const headers = parseCsvLine(lines[0]);
  const rows = new Map();

  for (const line of lines.slice(1)) {
    const values = parseCsvLine(line);
    const row = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? '';
    });
    if (row.batch_id) rows.set(row.batch_id, row);
  }

  return rows;
}

function csvValue(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text)
    ? `"${text.replace(/"/g, '""')}"`
    : text;
}

function dateOnly(value) {
  if (!value) return '';
  const text = String(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : text;
}

function formatId(prefix, value, length) {
  return `${prefix}${String(value).padStart(length, '0')}`;
}

function deriveStatus(days) {
  if (days < 0) return 'KADALUARSA';
  if (days <= 30) return 'KRITIS';
  if (days <= 60) return 'WASPADA';
  return 'AMAN';
}

async function writeStockCsv(pool) {
  ensureStockCsv();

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
      WHERE deleted_at IS NULL
      GROUP BY batch_id
    ) sales ON sales.batch_id = b.batch_id
    ORDER BY b.batch_id ASC
  `);

  const existing = readExistingRows();
  const rows = result.rows.map((row) => {
    const batchId = formatId('BTC', row.batch_id, 5);
    const oldRow = existing.get(batchId);
    const days = Number(row.days_until_expiry);

    return {
      batch_id: batchId,
      product_id: formatId('PRD', row.product_id, 3),
      product_name: row.product_name,
      category: row.category,
      supplier: row.supplier || '',
      unit_price: row.unit_price,
      batch_number: row.batch_number,
      initial_stock: row.initial_stock,
      quantity_sold: row.quantity_sold,
      current_stock: row.current_stock,
      entry_date: dateOnly(row.entry_date),
      expiry_date: dateOnly(row.expiry_date),
      days_until_expiry: days,
      status: deriveStatus(days),
      priority_sale_flag: oldRow?.priority_sale_flag || 'False',
      data_source: oldRow?.data_source || 'SINTETIS'
    };
  });

  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    lines.push(HEADERS.map((header) => csvValue(row[header])).join(','));
  }

  const tempFile = `${STOCK_CSV}.tmp`;
  fs.writeFileSync(tempFile, `${lines.join('\n')}\n`, 'utf8');
  fs.rmSync(STOCK_CSV, { force: true });
  fs.renameSync(tempFile, STOCK_CSV);
  return STOCK_CSV;
}

function syncStockCsv(pool) {
  const run = syncQueue.then(() => writeStockCsv(pool));
  syncQueue = run.catch(() => {});
  return run;
}

module.exports = {
  STOCK_CSV,
  ensureStockCsv,
  syncStockCsv
};
