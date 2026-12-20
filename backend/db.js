const { Pool } = require('pg');
require('dotenv').config();

const poolConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.PGSSLMODE === 'disable' ||
        process.env.DATABASE_SSL === 'false'
          ? false
          : { rejectUnauthorized: false },
    }
  : {
      user: process.env.DB_USER || 'postgres',
      host: process.env.DB_HOST || 'localhost',
      database: process.env.DB_NAME || 'petcare_db',
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 5433),
    };

const pool = new Pool(poolConfig);

pool.on('connect', () => {
  console.log('PostgreSQL berhasil terhubung.');
});

pool.on('error', (err) => {
  console.error('Kesalahan koneksi PostgreSQL:', err.message);
});

module.exports = pool;