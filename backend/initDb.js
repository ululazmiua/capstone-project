async function initDb(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS karyawan (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      username VARCHAR(60) NOT NULL UNIQUE,
      email VARCHAR(150) NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'employee',
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      supplier_id SERIAL PRIMARY KEY,
      name VARCHAR(150) NOT NULL UNIQUE,
      phone VARCHAR(40),
      email VARCHAR(150),
      address TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS products (
      product_id SERIAL PRIMARY KEY,
      product_name VARCHAR(150) NOT NULL,
      category VARCHAR(100) NOT NULL,
      product_code VARCHAR(30),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_products_product_code
      ON products (product_code)
      WHERE product_code IS NOT NULL;

    CREATE TABLE IF NOT EXISTS batches (
      batch_id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
      batch_number VARCHAR(100) NOT NULL,
      batch_code VARCHAR(30),
      initial_stock INTEGER NOT NULL,
      current_stock INTEGER NOT NULL,
      unit_price NUMERIC NOT NULL,
      expiry_date DATE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uq_batches_batch_code
      ON batches (batch_code)
      WHERE batch_code IS NOT NULL;

    CREATE TABLE IF NOT EXISTS barang_masuk (
      barang_masuk_id SERIAL PRIMARY KEY,
      batch_id INTEGER NOT NULL REFERENCES batches(batch_id) ON DELETE CASCADE,
      supplier_id INTEGER REFERENCES suppliers(supplier_id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL,
      received_at DATE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      deleted_at TIMESTAMP,
      deleted_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL
    );

    ALTER TABLE barang_masuk ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
    ALTER TABLE barang_masuk ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS sales (
      sale_id SERIAL PRIMARY KEY,
      batch_id INTEGER NOT NULL REFERENCES batches(batch_id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL,
      unit_price NUMERIC NOT NULL,
      total NUMERIC NOT NULL,
      sold_at DATE NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      created_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL,
      deleted_at TIMESTAMP,
      deleted_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL
    );

    ALTER TABLE sales ADD COLUMN IF NOT EXISTS created_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL;
    ALTER TABLE sales ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
    ALTER TABLE sales ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL;

    CREATE TABLE IF NOT EXISTS riwayat_perubahan (
      id SERIAL PRIMARY KEY,
      jenis VARCHAR(50) NOT NULL,
      data_id INTEGER NOT NULL,
      edited_by INTEGER REFERENCES karyawan(id) ON DELETE SET NULL,
      edited_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      changes JSONB NOT NULL DEFAULT '[]'::jsonb
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES karyawan(id) ON DELETE CASCADE,
      role VARCHAR(20) NOT NULL,
      text TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_chat_user_created
      ON chat_messages (user_id, created_at);

    CREATE TABLE IF NOT EXISTS ai_classifications (
      classification_id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(product_id) ON DELETE CASCADE,
      batch_id INTEGER REFERENCES batches(batch_id) ON DELETE SET NULL,
      predicted_category VARCHAR(100) NOT NULL,
      confidence_score NUMERIC,
      model_name VARCHAR(100),
      classified_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function resetSequence(client, table, column) {
  await client.query(
    `SELECT setval(
       pg_get_serial_sequence($1, $2),
       COALESCE((SELECT MAX(${column}) FROM ${table}), 1),
       (SELECT MAX(${column}) IS NOT NULL FROM ${table})
     )`,
    [table, column]
  );
}

async function seedDatabase(pool, data = {}) {
  const client = await pool.connect();
  const counts = {};

  try {
    await client.query('BEGIN');

    if (data.truncateInventory === true) {
      await client.query(
        'TRUNCATE TABLE ai_classifications, sales, barang_masuk, batches, products, suppliers RESTART IDENTITY CASCADE'
      );
    }

    if (Array.isArray(data.karyawan)) {
      counts.karyawan = 0;
      for (const r of data.karyawan) {
        const res = await client.query(
          `INSERT INTO karyawan (id, name, username, email, password_hash, role, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, CURRENT_TIMESTAMP), COALESCE($9, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO NOTHING`,
          [r.id, r.name, r.username, r.email, r.password_hash, r.role, r.status, r.created_at, r.updated_at]
        );
        counts.karyawan += res.rowCount;
      }
      await resetSequence(client, 'karyawan', 'id');
    }

    if (Array.isArray(data.suppliers)) {
      counts.suppliers = 0;
      for (const r of data.suppliers) {
        const res = await client.query(
          `INSERT INTO suppliers (supplier_id, name, phone, email, address, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, COALESCE($6, CURRENT_TIMESTAMP), COALESCE($7, CURRENT_TIMESTAMP))
           ON CONFLICT (supplier_id) DO NOTHING`,
          [r.supplier_id, r.name, r.phone, r.email, r.address, r.created_at, r.updated_at]
        );
        counts.suppliers += res.rowCount;
      }
      await resetSequence(client, 'suppliers', 'supplier_id');
    }

    if (Array.isArray(data.products)) {
      counts.products = 0;
      for (const r of data.products) {
        const res = await client.query(
          `INSERT INTO products (product_id, product_name, category, product_code, created_at)
           VALUES ($1, $2, $3, $4, COALESCE($5, CURRENT_TIMESTAMP))
           ON CONFLICT (product_id) DO NOTHING`,
          [r.product_id, r.product_name, r.category, r.product_code || null, r.created_at]
        );
        counts.products += res.rowCount;
      }
      await resetSequence(client, 'products', 'product_id');
    }

    if (Array.isArray(data.batches)) {
      counts.batches = 0;
      for (const r of data.batches) {
        const res = await client.query(
          `INSERT INTO batches (batch_id, product_id, batch_number, batch_code, initial_stock, current_stock, unit_price, expiry_date, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9, CURRENT_TIMESTAMP))
           ON CONFLICT (batch_id) DO NOTHING`,
          [r.batch_id, r.product_id, r.batch_number, r.batch_code || null, r.initial_stock, r.current_stock, r.unit_price, r.expiry_date, r.created_at]
        );
        counts.batches += res.rowCount;
      }
      await resetSequence(client, 'batches', 'batch_id');
    }

    if (Array.isArray(data.barang_masuk)) {
      counts.barang_masuk = 0;
      for (const r of data.barang_masuk) {
        const res = await client.query(
          `INSERT INTO barang_masuk (barang_masuk_id, batch_id, supplier_id, quantity, received_at, created_at, deleted_at, deleted_by)
           VALUES ($1, $2, $3, $4, $5, COALESCE($6, CURRENT_TIMESTAMP), $7, $8)
           ON CONFLICT (barang_masuk_id) DO NOTHING`,
          [r.barang_masuk_id, r.batch_id, r.supplier_id, r.quantity, r.received_at, r.created_at, r.deleted_at || null, r.deleted_by || null]
        );
        counts.barang_masuk += res.rowCount;
      }
      await resetSequence(client, 'barang_masuk', 'barang_masuk_id');
    }

    if (Array.isArray(data.sales)) {
      counts.sales = 0;
      for (const r of data.sales) {
        const res = await client.query(
          `INSERT INTO sales (sale_id, batch_id, quantity, unit_price, total, sold_at, created_at, created_by, deleted_at, deleted_by)
           VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_TIMESTAMP), $8, $9, $10)
           ON CONFLICT (sale_id) DO NOTHING`,
          [r.sale_id, r.batch_id, r.quantity, r.unit_price, r.total, r.sold_at, r.created_at, r.created_by || null, r.deleted_at || null, r.deleted_by || null]
        );
        counts.sales += res.rowCount;
      }
      await resetSequence(client, 'sales', 'sale_id');
    }

    if (Array.isArray(data.chat_messages)) {
      counts.chat_messages = 0;
      for (const r of data.chat_messages) {
        const res = await client.query(
          `INSERT INTO chat_messages (id, user_id, role, text, created_at)
           VALUES ($1, $2, $3, $4, COALESCE($5, CURRENT_TIMESTAMP))
           ON CONFLICT (id) DO NOTHING`,
          [r.id, r.user_id, r.role, r.text, r.created_at]
        );
        counts.chat_messages += res.rowCount;
      }
      await resetSequence(client, 'chat_messages', 'id');
    }

    const checkRes = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM suppliers) AS jml_supplier,
        (SELECT COUNT(*)::int FROM products) AS jml_produk,
        (SELECT COUNT(*)::int FROM batches) AS jml_batch,
        (SELECT COUNT(*)::int FROM barang_masuk) AS jml_barang_masuk,
        (SELECT COUNT(*)::int FROM sales) AS jml_sales,
        (SELECT COUNT(*)::int FROM karyawan) AS jml_karyawan,
        (SELECT (COALESCE(SUM(b.initial_stock - b.current_stock), 0) - COALESCE((SELECT SUM(s.quantity) FROM sales s), 0))::int FROM batches b) AS selisih_stok
    `);
    counts.summary = checkRes.rows[0];

    await client.query('COMMIT');
    return counts;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  initDb,
  seedDatabase,
};
