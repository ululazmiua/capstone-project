
import axios from 'axios';

const SYSTEM_API_URL = (import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');

// UTILITAS
function fail(message) {
  throw new Error(message);
}

const TOKEN_STORAGE_KEYS = [
  'token',
  'accessToken',
  'access_token',
  'authToken',
  'jwt',
  'user',
  'auth',
  'session',
];

function extractTokenFromValue(value) {
  if (!value) {
    return '';
  }

  if (typeof value === 'string') {
    const trimmed = value.trim().replace(/^Bearer\s+/i, '');
    if (!trimmed) {
      return '';
    }

    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        return extractTokenFromValue(JSON.parse(trimmed));
      } catch {
        return '';
      }
    }

    return trimmed;
  }

  if (typeof value === 'object') {
    const candidates = [
      value.token,
      value.accessToken,
      value.access_token,
      value.authToken,
      value.jwt,
      value.data?.token,
      value.data?.accessToken,
      value.data?.access_token,
      value.user?.token,
      value.session?.token,
    ];

    for (const candidate of candidates) {
      const found = extractTokenFromValue(candidate);
      if (found) {
        return found;
      }
    }
  }

  return '';
}

export function getAuthToken() {
  if (typeof window === 'undefined') {
    return '';
  }

  const storages = [window.localStorage, window.sessionStorage];

  for (const storage of storages) {
    if (!storage) continue;

    for (const key of TOKEN_STORAGE_KEYS) {
      const token = extractTokenFromValue(storage.getItem(key));
      if (token) {
        return token;
      }
    }

    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key) continue;
      const token = extractTokenFromValue(storage.getItem(key));
      if (token) {
        return token;
      }
    }
  }

  return '';
}

export function setAuthToken(token) {
  if (typeof window === 'undefined') {
    return;
  }

  const clean = extractTokenFromValue(token);
  if (clean) {
    window.localStorage.setItem('token', clean);
  }
}

export function clearAuthToken() {
  if (typeof window === 'undefined') {
    return;
  }

  for (const key of TOKEN_STORAGE_KEYS) {
    window.localStorage.removeItem(key);
    window.sessionStorage.removeItem(key);
  }
}

function buildAuthHeaders(extraHeaders = {}) {
  const token = getAuthToken();
  const headers = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return headers;
}

function getResponseRows(result, errorMessage) {
  const rows = Array.isArray(result)
    ? result
    : Array.isArray(result?.data)
      ? result.data
      : Array.isArray(result?.value)
        ? result.value
        : null;

  if (!rows) {
    throw new Error(errorMessage);
  }

  return rows;
}

function todayText() {
  const d = new Date();

  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}

// TANGGAL DAN STATUS KEDALUWARSA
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
      ? 'KADALUARSA'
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

// VALIDASI INPUT BARANG MASUK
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

// HELPER REQUEST BARANG MASUK
const BARANG_MASUK_API =
  `${SYSTEM_API_URL}/api/barangmasuk`;

async function barangMasukRequest(
  method = 'GET',
  data = null,
  endpoint = ''
) {
  let response;

  try {
    response = await axios({
      url: `${BARANG_MASUK_API}${endpoint}`,
      method,
      headers: buildAuthHeaders(),
      data: data ?? undefined,
      validateStatus: () => true,
    });
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons dari server tidak valid.');
  }

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan barang masuk gagal.'
    );
  }

  return result;
}

// HELPER REQUEST PENJUALAN
const PENJUALAN_API =
  `${SYSTEM_API_URL}/api/penjualan`;

async function penjualanRequest(
  method = 'GET',
  data = null,
  endpoint = ''
) {
  let response;

  try {
    response = await axios({
      url: `${PENJUALAN_API}${endpoint}`,
      method,
      headers: buildAuthHeaders(),
      data: data ?? undefined,
      validateStatus: () => true,
    });
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons dari server tidak valid.');
  }

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      result.message ||
      result.error ||
      'Permintaan penjualan gagal.'
    );
  }

  return result;
}

// BARANG MASUK - POSTGRESQL
export async function getBarangMasuk() {
  const result = await barangMasukRequest('GET');

  const rows = getResponseRows(
    result,
    'Format data barang masuk dari server tidak valid.'
  );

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

export async function updateBarangMasuk(barangMasukId, batch) {
  const id = Number(barangMasukId);

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID barang masuk tidak valid.');
  }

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
    'PATCH',
    payload,
    `/${id}`
  );

  if (result.success === false) {
    throw new Error(
      result.message || 'Barang masuk gagal diperbarui.'
    );
  }

  return result.data || result;
}

export async function deleteBarangMasuk(barangMasukId) {
  const id = Number(barangMasukId);

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID barang masuk tidak valid.');
  }

  const result = await barangMasukRequest(
    'DELETE',
    null,
    `/${id}`
  );

  if (result.success === false) {
    throw new Error(
      result.message || 'Barang masuk gagal dihapus.'
    );
  }

  return result;
}

// BATCH / STOK - POSTGRESQL
export async function getBatches() {
  const [batches, salesResult] = await Promise.all([
    getBarangMasuk(),
    penjualanRequest('GET'),
  ]);

  const sales = getResponseRows(
    salesResult,
    'Format data penjualan dari server tidak valid.'
  );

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

// PENJUALAN - POSTGRESQL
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

export async function updateSale(saleId, sale) {
  const id = Number(saleId);
  const batchId = Number(sale.batch_id);
  const quantity = Number(sale.quantity);
  const soldAt = normalizeDate(sale.sold_at) || todayText();

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID penjualan tidak valid.');
  }

  if (!Number.isInteger(batchId) || batchId <= 0) {
    fail('Batch tidak valid.');
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    fail('Jumlah terjual tidak valid.');
  }

  const payload = {
    batch_id: batchId,
    quantity,
    sold_at: soldAt,
  };

  const result = await penjualanRequest('PATCH', payload, `/${id}`);

  if (result.success === false) {
    fail(result.message || 'Penjualan gagal diperbarui.');
  }

  return result.data || result;
}

export async function deleteSale(saleId) {
  const id = Number(saleId);

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID penjualan tidak valid.');
  }

  const result = await penjualanRequest('DELETE', null, `/${id}`);

  if (result.success === false) {
    fail(result.message || 'Penjualan gagal dihapus.');
  }

  return result;
}

// Tanggal dari server bisa berupa "YYYY-MM-DD" atau waktu ISO.
// Diubah ke tanggal kalender lokal agar tidak mundur satu hari.
function toLocalDateText(value) {
  const text = String(value || '').trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const date = new Date(text);

  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

// RIWAYAT PENJUALAN - POSTGRESQL
export async function getSales() {
  const result = await penjualanRequest('GET');

  const rows = getResponseRows(
    result,
    'Format data penjualan dari server tidak valid.'
  );

  return rows
    .map((sale) => ({
      ...sale,
      sale_id: Number(sale.sale_id),
      batch_id: String(sale.batch_id ?? ''),
      quantity: Number(sale.quantity || 0),
      unit_price: Number(sale.unit_price || 0),
      total: Number(sale.total || 0),
      sold_at: toLocalDateText(sale.sold_at),
    }))
    .sort(
      (a, b) =>
        b.sold_at.localeCompare(a.sold_at) ||
        b.sale_id - a.sale_id
    );
}

// SUPPLIER - POSTGRESQL
const SUPPLIER_API =
  `${SYSTEM_API_URL}/api/suppliers`;

async function supplierRequest(
  method = 'GET',
  data = null,
  id = ''
) {
  const endpoint =
    id !== null && id !== undefined && String(id).trim() !== ''
      ? `/${encodeURIComponent(String(id).trim())}`
      : '';

  let response;

  try {
    response = await axios({
      url: `${SUPPLIER_API}${endpoint}`,
      method,
      headers: buildAuthHeaders(),
      data: data ?? undefined,
      validateStatus: () => true,
    });
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons dari server tidak valid.');
  }

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      result.message ||
      result.error ||
      `Permintaan supplier gagal (HTTP ${response.status}).`
    );
  }

  return result;
}

function formatSupplier(item) {
  if (!item) {
    return item;
  }

  const id = item.supplier_id ?? item.id;

  return {
    ...item,
    id: id === null || id === undefined ? null : Number(id),
    supplier_id:
      id === null || id === undefined ? null : Number(id),
    name: item.name || '',
    email: item.email || '',
    phone: item.phone || '',
    address: item.address || '',
  };
}

function getSupplierId(value) {
  const rawId =
    value && typeof value === 'object'
      ? value.supplier_id ?? value.id
      : value;

  const id = Number(rawId);

  if (!Number.isInteger(id) || id <= 0) {
    fail('ID supplier tidak valid.');
  }

  return id;
}

export async function getSuppliers() {
  const result = await supplierRequest('GET');

  const rows = getResponseRows(
    result,
    'Format data supplier dari server tidak valid.'
  );

  return rows.map(formatSupplier);
}

export async function createSupplier(supplier) {
  const name = String(supplier?.name || '').trim();

  if (!name) {
    fail('Nama supplier wajib diisi.');
  }

  const payload = {
    name,
    phone: String(supplier.phone || '').trim(),
    email: String(supplier.email || '').trim(),
    address: String(supplier.address || '').trim(),
  };

  const result = await supplierRequest('POST', payload);

  if (result.success === false) {
    fail(result.message || 'Supplier gagal ditambahkan.');
  }

  return formatSupplier(result.data || result);
}

export async function updateSupplier(
  supplierId,
  supplier
) {
  // Mendukung pemanggilan dengan ID atau objek supplier.
  const supplierData =
    supplier ||
    (supplierId && typeof supplierId === 'object'
      ? supplierId
      : null);

  if (!supplierData || typeof supplierData !== 'object') {
    fail('Data supplier untuk diperbarui tidak valid.');
  }

  const id = getSupplierId(
    supplierId && typeof supplierId === 'object'
      ? supplierId
      : supplierId ?? supplierData
  );

  const name = String(supplierData.name || '').trim();

  if (!name) {
    fail('Nama supplier wajib diisi.');
  }

  const payload = {
    name,
    phone: String(supplierData.phone || '').trim(),
    email: String(supplierData.email || '').trim(),
    address: String(supplierData.address || '').trim(),
  };

  const result = await supplierRequest(
    'PATCH',
    payload,
    id
  );

  if (result.success === false) {
    fail(result.message || 'Supplier gagal diperbarui.');
  }

  return formatSupplier(result.data || result);
}

export async function deleteSupplier(supplierId) {
  const id = getSupplierId(supplierId);

  const result = await supplierRequest(
    'DELETE',
    null,
    id
  );

  if (result.success === false) {
    fail(result.message || 'Supplier gagal dihapus.');
  }

  return result;
}

// KARYAWAN DAN ADMIN - POSTGRESQL
const KARYAWAN_API =
  `${SYSTEM_API_URL}/api/karyawan`;

async function karyawanRequest(
  method = 'GET',
  data = null,
  id = ''
) {
  let response;

  try {
    response = await axios({
      url: `${KARYAWAN_API}${id ? `/${id}` : ''}`,
      method,
      headers: buildAuthHeaders(),
      data: data ?? undefined,
      validateStatus: () => true,
    });
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons dari server tidak valid.');
  }

  if (response.status < 200 || response.status >= 300) {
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

  const rows = getResponseRows(
    result,
    'Format data karyawan dari server tidak valid.'
  );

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

// LOGIN DAN PENDAFTARAN
const AUTH_API =
  `${SYSTEM_API_URL}/api/auth`;

async function authRequest(endpoint, data) {
  let response;

  try {
    response = await axios({
      url: `${AUTH_API}/${endpoint}`,
      method: 'POST',
      headers: buildAuthHeaders(),
      data: data ?? undefined,
      validateStatus: () => true,
    });
  } catch {
    throw new Error(
      'Backend tidak dapat dihubungi. Pastikan server berjalan.'
    );
  }

  const result = response.data;

  if (!result || typeof result !== 'object') {
    throw new Error('Respons dari server tidak valid.');
  }

  if (response.status < 200 || response.status >= 300) {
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

  const result = await authRequest('login', {
    email: identifier,
    username: identifier,
    password,
  });

  const token = extractTokenFromValue(result);
  if (token) {
    setAuthToken(token);
  }

  return result;
}

export async function registerUser(data) {
  return await authRequest('register', {
    name: data.name || data.full_name || '',
    username: data.username || '',
    email: data.email || '',
    password: data.password || '',
  });
}