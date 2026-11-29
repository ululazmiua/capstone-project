
// =====================================================================
// ROYAL PETCARE - API
//
// PostgreSQL melalui backend:
// - Barang masuk
// - Batch / stok
// - Penjualan
// - Supplier
// - Karyawan
// - Login dan pendaftaran
//
// localStorage:
// - Batch yang ditarik dari rak
// =====================================================================

const PREFIX = 'royal-petcare-demo-v2:';

const KEYS = {
  batches: `${PREFIX}batches`,
  suppliers: `${PREFIX}suppliers`,
  sales: `${PREFIX}sales`,
  pulled: `${PREFIX}pulled`,
};

// =====================================================================
// UTILITAS
// =====================================================================

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn('Data gagal disimpan di browser:', error);
  }

  return value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function fail(message) {
  throw new Error(message);
}

function todayText() {
  const d = new Date();

  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

// =====================================================================
// RESET DATA DEMO
// =====================================================================

export function resetDemoData() {
  Object.values(KEYS).forEach((key) => {
    window.localStorage.removeItem(key);
  });
}

if (typeof window !== 'undefined') {
  window.resetDemoData = resetDemoData;
}

// =====================================================================
// BATCH YANG DITARIK DARI RAK
// =====================================================================

export function getPulledIds() {
  const saved = read(KEYS.pulled, []);
  return Array.isArray(saved) ? saved : [];
}

export function savePulledIds(ids) {
  write(KEYS.pulled, [...ids]);
}

// =====================================================================
// TANGGAL DAN STATUS KEDALUWARSA
// =====================================================================

function normalizeDate(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const text = String(value).trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);

    const date = new Date(year, month - 1, day);

    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      throw new Error('Tanggal tidak valid.');
    }

    return `${match[1]}-${match[2]}-${match[3]}`;
  }

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) {
    throw new Error('Tanggal tidak valid.');
  }

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function expiryInfo(expiryDate, stock) {
  const normalized = normalizeDate(expiryDate);

  if (!normalized) {
    return {
      days_until_expiry: 0,
      status: 'AMAN',
      priority_sale_flag: false,
    };
  }

  const [y, m, d] = normalized.split('-').map(Number);
  const expiry = new Date(y, m - 1, d);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const days = Math.round(
    (expiry.getTime() - today.getTime()) / 86400000
  );

  const status =
    days < 0
      ? 'EXPIRED'
      : days <= 30
        ? 'KRITIS'
        : days <= 90
          ? 'WASPADA'
          : 'AMAN';

  return {
    days_until_expiry: days,
    status,
    priority_sale_flag:
      days >= 0 && days <= 30 && Number(stock) > 0,
  };
}

// =====================================================================
// VALIDASI INPUT BARANG MASUK
// =====================================================================

function cleanBatchInput(batch) {
  const productName = String(
    batch.product_name || ''
  ).trim();

  const category = String(
    batch.category || ''
  ).trim();

  const stock = Number(batch.current_stock);
  const price = Number(batch.unit_price);
  const expiry = normalizeDate(batch.expiry_date);

  if (!productName) {
    fail('Nama produk wajib diisi.');
  }

  if (!category) {
    fail('Kategori produk wajib diisi.');
  }

  if (!Number.isInteger(stock) || stock < 1) {
    fail('Jumlah stok harus berupa bilangan bulat minimal 1.');
  }

  if (!Number.isFinite(price) || price < 0) {
    fail('Harga tidak valid.');
  }

  if (!expiry) {
    fail('Tanggal kedaluwarsa wajib diisi.');
  }

  return {
    productName,
    category,
    stock,
    price,
    expiry,
  };
}

// =====================================================================
// HELPER REQUEST BARANG MASUK
// =====================================================================

const BARANG_MASUK_API =
  'http://127.0.0.1:5000/api/barangmasuk';

async function barangMasukRequest(
  method = 'GET',
  data = null,
  endpoint = ''
) {
  let response;

  try {
    response = await fetch(
      `${BARANG_MASUK_API}${endpoint}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        ...(data !== null
          ? { body: JSON.stringify(data) }
          : {}),
      }
    );
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons dari server tidak valid.');
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan barang masuk gagal.'
    );
  }

  return result;
}

// =====================================================================
// HELPER REQUEST PENJUALAN
// =====================================================================

const PENJUALAN_API =
  'http://127.0.0.1:5000/api/penjualan';

async function penjualanRequest(
  method = 'GET',
  data = null,
  endpoint = ''
) {
  let response;

  try {
    response = await fetch(
      `${PENJUALAN_API}${endpoint}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        ...(data !== null
          ? { body: JSON.stringify(data) }
          : {}),
      }
    );
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons dari server tidak valid.');
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan penjualan gagal.'
    );
  }

  return result;
}

// =====================================================================
// BARANG MASUK - POSTGRESQL
// =====================================================================

export async function getBarangMasuk() {
  const result = await barangMasukRequest('GET');

  const rows = Array.isArray(result)
    ? result
    : result?.data;

  if (!Array.isArray(rows)) {
    throw new Error(
      'Format data barang masuk dari server tidak valid.'
    );
  }

  return rows.map((item) => {
    const expiryDate = String(
      item.expiry_date || ''
    ).slice(0, 10);

    return {
      ...item,
      barang_masuk_id: Number(item.barang_masuk_id),
      batch_id: String(item.batch_id ?? ''),
      product_id: Number(item.product_id),
      supplier_id:
        item.supplier_id === null ||
        item.supplier_id === undefined
          ? null
          : Number(item.supplier_id),
      initial_stock: Number(item.initial_stock || 0),
      current_stock: Number(item.current_stock || 0),
      unit_price: Number(item.unit_price || 0),
      quantity: Number(item.quantity || 0),
      entry_date: String(
        item.entry_date || ''
      ).slice(0, 10),
      expiry_date: expiryDate,
      ...expiryInfo(
        expiryDate,
        Number(item.current_stock || 0)
      ),
    };
  });
}

export async function createBarangMasuk(batch) {
  const {
    productName,
    category,
    stock,
    price,
    expiry,
  } = cleanBatchInput(batch);

  const entryDate = normalizeDate(batch.received_at);

  if (!entryDate) {
    fail('Tanggal penerimaan wajib diisi.');
  }

  if (entryDate > todayText()) {
    fail('Tanggal penerimaan tidak boleh lebih dari hari ini.');
  }

  if (expiry <= entryDate) {
    fail(
      'Tanggal kedaluwarsa harus setelah tanggal penerimaan.'
    );
  }

  const supplierId = Number(batch.supplier_id);

  if (!Number.isInteger(supplierId) || supplierId <= 0) {
    fail('Supplier wajib dipilih.');
  }

  const batchNumber = String(
    batch.batch_number || ''
  ).trim();

  if (!batchNumber) {
    fail('Nomor batch wajib diisi.');
  }

  const payload = {
    product_id: batch.product_id || null,
    product_name: productName,
    category,
    batch_number: batchNumber,
    current_stock: stock,
    unit_price: price,
    expiry_date: expiry,
    received_at: entryDate,
    supplier_id: supplierId,
  };

  const result = await barangMasukRequest(
    'POST',
    payload
  );

  if (result.success === false) {
    throw new Error(
      result.message || 'Barang masuk gagal disimpan.'
    );
  }

  const history = await getBarangMasuk();

  return (
    history.find(
      (item) =>
        Number(item.barang_masuk_id) ===
        Number(result.data?.barang_masuk_id)
    ) || result.data
  );
}

// =====================================================================
// BATCH / STOK - POSTGRESQL
// =====================================================================

export async function getBatches() {
  const [batches, salesResult] = await Promise.all([
    getBarangMasuk(),
    penjualanRequest('GET'),
  ]);

  const sales = Array.isArray(salesResult)
    ? salesResult
    : salesResult?.data;

  if (!Array.isArray(sales)) {
    throw new Error(
      'Format data penjualan dari server tidak valid.'
    );
  }

  const soldByBatch = {};

  sales.forEach((sale) => {
    const id = Number(sale.batch_id);

    soldByBatch[id] =
      (soldByBatch[id] || 0) +
      Number(sale.quantity || 0);
  });

  return batches.map((batch) => ({
    ...batch,
    quantity_sold:
      soldByBatch[Number(batch.batch_id)] || 0,
  }));
}

export async function createBatch(batch) {
  return await createBarangMasuk(batch);
}

export async function updateBatch(batchId, batch) {
  const id = Number(batchId);

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID barang masuk tidak valid.');
  }

  const productName = String(
    batch.product_name || ''
  ).trim();

  const category = String(
    batch.category || ''
  ).trim();

  const batchNumber = String(
    batch.batch_number || ''
  ).trim();

  const stock = Number(batch.current_stock);
  const price = Number(batch.unit_price);
  const expiry = normalizeDate(batch.expiry_date);

  if (!productName) {
    fail('Nama produk wajib diisi.');
  }

  if (!category) {
    fail('Kategori produk wajib diisi.');
  }

  if (!batchNumber) {
    fail('Nomor batch wajib diisi.');
  }

  if (!Number.isInteger(stock) || stock < 0) {
    fail('Stok harus berupa bilangan bulat minimal 0.');
  }

  if (!Number.isFinite(price) || price < 0) {
    fail('Harga tidak valid.');
  }

  if (!expiry) {
    fail('Tanggal kedaluwarsa wajib diisi.');
  }

  const supplierId =
    batch.supplier_id === '' ||
    batch.supplier_id === null ||
    batch.supplier_id === undefined
      ? null
      : Number(batch.supplier_id);

  if (
    supplierId !== null &&
    (!Number.isInteger(supplierId) || supplierId <= 0)
  ) {
    fail('Supplier tidak valid.');
  }

  const payload = {
    product_name: productName,
    category,
    batch_number: batchNumber,
    current_stock: stock,
    unit_price: price,
    expiry_date: expiry,
    supplier_id: supplierId,
  };

  const result = await barangMasukRequest(
    'PATCH',
    payload,
    `/${id}`
  );

  if (result.success === false) {
    fail(
      result.message || 'Batch gagal diperbarui.'
    );
  }

  const history = await getBarangMasuk();

  return (
    history.find(
      (item) =>
        Number(item.barang_masuk_id) === id
    ) || result.data
  );
}

// =====================================================================
// PENJUALAN - POSTGRESQL
// =====================================================================

export async function createSale(sale) {
  const batchId = Number(sale.batch_id);
  const quantity = Number(sale.quantity);
  const soldAt =
    normalizeDate(sale.sold_at) || todayText();

  if (!Number.isInteger(batchId) || batchId <= 0) {
    fail('Batch tidak valid.');
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    fail('Jumlah terjual tidak valid.');
  }

  const batches = await getBarangMasuk();

  const selectedBatch = batches.find(
    (batch) => Number(batch.batch_id) === batchId
  );

  if (!selectedBatch) {
    fail('Batch tidak ditemukan.');
  }

  const entryDate = normalizeDate(
    selectedBatch.entry_date
  );

  if (!entryDate) {
    fail('Tanggal masuk batch tidak ditemukan.');
  }

  if (soldAt < entryDate) {
    fail(
      'Tanggal penjualan tidak boleh sebelum tanggal masuk batch.'
    );
  }

  const result = await penjualanRequest(
    'POST',
    {
      batch_id: batchId,
      quantity,
      sold_at: soldAt,
    }
  );

  if (result.success === false) {
    fail(
      result.message || 'Penjualan gagal disimpan.'
    );
  }

  return result.data;
}

export async function getSalesSummary(from, to) {
  const params = new URLSearchParams();

  if (from) {
    params.set('from', from);
  }

  if (to) {
    params.set('to', to);
  }

  const query = params.toString()
    ? `?${params.toString()}`
    : '';

  const result = await penjualanRequest(
    'GET',
    null,
    `/summary${query}`
  );

  return result.data;
}

// =====================================================================
// SUPPLIER - POSTGRESQL
// =====================================================================

const SUPPLIER_API =
  'http://127.0.0.1:5000/api/suppliers';

async function supplierRequest(
  method = 'GET',
  data = null,
  id = ''
) {
  let response;

  try {
    response = await fetch(
      `${SUPPLIER_API}${id ? `/${id}` : ''}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        ...(data !== null
          ? { body: JSON.stringify(data) }
          : {}),
      }
    );
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons dari server tidak valid.');
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan data supplier gagal.'
    );
  }

  return result;
}

export async function getSuppliers() {
  const result = await supplierRequest('GET');

  const rows = Array.isArray(result)
    ? result
    : result?.data;

  if (!Array.isArray(rows)) {
    throw new Error(
      'Format data supplier dari server tidak valid.'
    );
  }

  return rows;
}

export async function createSupplier(supplier) {
  const name = String(
    supplier.name || ''
  ).trim();

  if (!name) {
    fail('Nama supplier wajib diisi.');
  }

  return await supplierRequest('POST', {
    name,
    phone: String(supplier.phone || '').trim(),
    email: String(supplier.email || '').trim(),
    address: String(supplier.address || '').trim(),
  });
}

export async function updateSupplier(
  supplierId,
  supplier
) {
  const name = String(
    supplier.name || ''
  ).trim();

  if (!name) {
    fail('Nama supplier wajib diisi.');
  }

  return await supplierRequest(
    'PATCH',
    {
      name,
      phone: String(supplier.phone || '').trim(),
      email: String(supplier.email || '').trim(),
      address: String(supplier.address || '').trim(),
    },
    supplierId
  );
}

export async function deleteSupplier(supplierId) {
  return await supplierRequest(
    'DELETE',
    null,
    supplierId
  );
}

// =====================================================================
// KARYAWAN DAN ADMIN - POSTGRESQL
// =====================================================================

const KARYAWAN_API =
  'http://127.0.0.1:5000/api/karyawan';

async function karyawanRequest(
  method = 'GET',
  data = null,
  id = ''
) {
  let response;

  try {
    response = await fetch(
      `${KARYAWAN_API}${id ? `/${id}` : ''}`,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
        },
        ...(data !== null
          ? { body: JSON.stringify(data) }
          : {}),
      }
    );
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons dari server tidak valid.');
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan data karyawan gagal.'
    );
  }

  return result;
}

function formatKaryawan(item) {
  if (!item) {
    return item;
  }

  return {
    ...item,
    karyawan_id: item.user_id ?? item.id,
    user_id: item.user_id ?? item.id,
    full_name: item.name || item.full_name || '',
    role: item.role === 'admin' ? 'admin' : 'karyawan',
    phone: item.phone || '',
    email: item.email || '',
    username: item.username || '',
  };
}

export async function getKaryawan() {
  const result = await karyawanRequest('GET');

  const rows = Array.isArray(result)
    ? result
    : result?.data;

  if (!Array.isArray(rows)) {
    throw new Error(
      'Format data karyawan dari server tidak valid.'
    );
  }

  return rows.map(formatKaryawan);
}

export async function createKaryawan(karyawan) {
  const fullName = String(
    karyawan.full_name || karyawan.name || ''
  ).trim();

  const username = String(
    karyawan.username || ''
  ).trim();

  const email = String(
    karyawan.email || ''
  ).trim();

  const password = String(
    karyawan.password || ''
  );

  if (!fullName) {
    fail('Nama lengkap wajib diisi.');
  }

  if (!username) {
    fail('Username wajib diisi.');
  }

  if (!email) {
    fail('Email wajib diisi.');
  }

  if (password.length < 8) {
    fail('Password minimal 8 karakter.');
  }

  const result = await karyawanRequest(
    'POST',
    {
      name: fullName,
      username,
      email,
      password,
      phone: String(karyawan.phone || '').trim(),
      role:
        karyawan.role === 'admin'
          ? 'admin'
          : 'employee',
      status: 'active',
    }
  );

  return formatKaryawan(result.data || result);
}

export async function updateKaryawan(
  karyawanId,
  karyawan
) {
  const fullName = String(
    karyawan.full_name || karyawan.name || ''
  ).trim();

  const username = String(
    karyawan.username || ''
  ).trim();

  const email = String(
    karyawan.email || ''
  ).trim();

  if (!fullName) {
    fail('Nama lengkap wajib diisi.');
  }

  if (!username) {
    fail('Username wajib diisi.');
  }

  if (!email) {
    fail('Email wajib diisi.');
  }

  const data = {
    name: fullName,
    username,
    email,
    phone: String(karyawan.phone || '').trim(),
    role:
      karyawan.role === 'admin'
        ? 'admin'
        : 'employee',
  };

  if (karyawan.status) {
    data.status = karyawan.status;
  }

  if (karyawan.password) {
    data.password = String(karyawan.password);
  }

  const result = await karyawanRequest(
    'PATCH',
    data,
    karyawanId
  );

  return formatKaryawan(result.data || result);
}

export async function deleteKaryawan(karyawanId) {
  return await karyawanRequest(
    'DELETE',
    null,
    karyawanId
  );
}

// =====================================================================
// LOGIN DAN PENDAFTARAN
// =====================================================================

const AUTH_API =
  'http://127.0.0.1:5000/api/auth';

async function authRequest(endpoint, data) {
  let response;

  try {
    response = await fetch(
      `${AUTH_API}/${endpoint}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      }
    );
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('Respons dari server tidak valid.');
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan gagal diproses.'
    );
  }

  return result;
}

export async function loginUser(credentials) {
  const identifier = String(
    credentials.username ||
    credentials.email ||
    ''
  ).trim();

  const password = String(
    credentials.password || ''
  );

  if (!identifier || !password) {
    fail('Username/email dan password wajib diisi.');
  }

  return await authRequest('login', {
    email: identifier,
    username: identifier,
    password,
  });
}

export async function registerUser(data) {
  return await authRequest('register', {
    name: data.name || data.full_name || '',
    username: data.username || '',
    email: data.email || '',
    password: data.password || '',
  });
}
