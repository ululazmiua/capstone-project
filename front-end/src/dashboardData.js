// Perhitungan untuk halaman Dashboard (mengikuti dokumen "Gambaran Isi Dashboard").
// Semua fungsi di sini murni: tanggal acuan (today) diberikan dari luar supaya mudah diuji.

const DAY_MS = 86400000
const DATE_RE = /^\d{4}-\d{2}-\d{2}/

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

const pad = (n) => String(n).padStart(2, '0')

function toUtc(text) {
  const [y, m, d] = String(text).slice(0, 10).split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function fromUtc(ms) {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function todayText(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const daysBetween = (from, to) => Math.round((toUtc(to) - toUtc(from)) / DAY_MS)

export const addDays = (text, n) => fromUtc(toUtc(text) + n * DAY_MS)

export function addMonths(text, n) {
  const [y, m, d] = String(text).slice(0, 10).split('-').map(Number)
  const total = y * 12 + (m - 1) + n
  const year = Math.floor(total / 12)
  const month = total % 12
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return `${year}-${pad(month + 1)}-${pad(Math.min(d, lastDay))}`
}

// ---------------------------------------------------------------------------
// FORMAT ANGKA
// ---------------------------------------------------------------------------
export const formatNumber = (value, digits = 0) =>
  Number(value || 0).toLocaleString('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })

// Rupiah singkat: "Rp 237,2 jt", "Rp 1,2 M", "Rp 12 rb"
export function formatRupiahShort(value) {
  const n = Math.round(Number(value) || 0)
  const abs = Math.abs(n)

  if (abs >= 1e9) return `Rp ${formatNumber(n / 1e9, 1)} M`
  if (abs >= 1e6) return `Rp ${formatNumber(n / 1e6, 1)} jt`
  if (abs >= 1e3) return `Rp ${formatNumber(n / 1e3, 0)} rb`
  return `Rp ${formatNumber(n, 0)}`
}

// ---------------------------------------------------------------------------
// KOLOM BANTU PER BATCH
// ---------------------------------------------------------------------------
export function enrichBatch(batch, today) {
  const initial = Number(batch.initial_stock) || 0
  const sold = Number(batch.quantity_sold) || 0
  const stock = Number(batch.current_stock) || 0
  const price = Number(batch.unit_price) || 0

  const hasEntry = DATE_RE.test(String(batch.entry_date || ''))
  const hasExpiry = DATE_RE.test(String(batch.expiry_date || ''))
  const entry = hasEntry ? String(batch.entry_date).slice(0, 10) : null
  const expiry = hasExpiry ? String(batch.expiry_date).slice(0, 10) : null

  // sisa_hari = expiry_date - tanggal_acuan (minus = sudah lewat)
  const sisaHari = expiry ? daysBetween(today, expiry) : null
  // umur_batch = tanggal_acuan - entry_date
  const umurBatch = entry ? daysBetween(entry, today) : 0
  // persen_terjual = quantity_sold / initial_stock x 100
  const persenTerjual = initial > 0 ? (sold / initial) * 100 : 0
  // hari_jual = tanggal yang lebih awal antara tanggal_acuan dan expiry_date, dikurangi entry_date (minimal 1)
  const endSale = expiry && expiry < today ? expiry : today
  const hariJual = entry ? Math.max(1, daysBetween(entry, endSale)) : 1
  // laju_jual_harian = quantity_sold / hari_jual
  const lajuJualHarian = sold / hariJual
  // perkiraan_sisa: hanya jika sisa_hari >= 0; yang sudah kedaluwarsa diisi 0
  const perkiraanSisa =
    sisaHari !== null && sisaHari >= 0 ? Math.max(0, stock - lajuJualHarian * sisaHari) : 0
  // nilai_kedaluwarsa = current_stock x unit_price jika sisa_hari < 0, selain itu 0
  const nilaiKedaluwarsa = sisaHari !== null && sisaHari < 0 ? stock * price : 0
  // nilai_tidak_terjual = perkiraan_sisa x unit_price
  const nilaiTidakTerjual = perkiraanSisa * price

  return {
    ...batch,
    sisa_hari: sisaHari,
    umur_batch: umurBatch,
    persen_terjual: persenTerjual,
    hari_jual: hariJual,
    laju_jual_harian: lajuJualHarian,
    perkiraan_sisa: perkiraanSisa,
    nilai_kedaluwarsa: nilaiKedaluwarsa,
    nilai_tidak_terjual: nilaiTidakTerjual,
    // nilai_berisiko = nilai_kedaluwarsa + nilai_tidak_terjual (tidak dihitung ganda)
    nilai_berisiko: nilaiKedaluwarsa + nilaiTidakTerjual,
  }
}

// ---------------------------------------------------------------------------
// KARTU ANGKA, TABEL "PERLU DIPERHATIKAN", NILAI BERISIKO PER KATEGORI
// ---------------------------------------------------------------------------
export function buildStockSummary(batches, today, category = 'all') {
  const rows = batches
    .map((batch) => enrichBatch(batch, today))
    .filter((row) => category === 'all' || row.category === category)

  const inRange = (row, from, to) =>
    row.sisa_hari !== null && row.sisa_hari >= from && row.sisa_hari <= to

  const sumStock = (list) => list.reduce((total, row) => total + (Number(row.current_stock) || 0), 0)

  const expired = rows.filter((row) => row.sisa_hari !== null && row.sisa_hari < 0)
  const within30 = rows.filter((row) => inRange(row, 0, 30))
  const within60 = rows.filter((row) => inRange(row, 31, 60))

  const attentionAll = within30
    .filter((row) => Number(row.current_stock) > 0)
    .sort(
      (a, b) =>
        a.sisa_hari - b.sisa_hari || Number(b.current_stock) - Number(a.current_stock)
    )

  const byCategory = new Map()
  rows.forEach((row) => {
    const name = row.category || 'Tanpa kategori'
    byCategory.set(name, (byCategory.get(name) || 0) + row.nilai_berisiko)
  })

  return {
    cards: {
      expired: {
        stock: sumStock(expired),
        batches: expired.length,
        value: expired.reduce((total, row) => total + row.nilai_kedaluwarsa, 0),
      },
      within30: { stock: sumStock(within30), batches: within30.length },
      within60: { stock: sumStock(within60), batches: within60.length },
      risk: {
        value: rows.reduce((total, row) => total + row.nilai_berisiko, 0),
        expectedLeft: rows.reduce((total, row) => total + row.perkiraan_sisa, 0),
      },
    },
    attention: attentionAll.slice(0, 5),
    attentionTotal: attentionAll.length,
    riskByCategory: [...byCategory.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)),
  }
}

// ---------------------------------------------------------------------------
// PERIODE, RINGKASAN PENJUALAN, PERINGKAT PRODUK
// ---------------------------------------------------------------------------
export const PERIODS = [
  { value: '6m', label: '6 bulan terakhir' },
  { value: '3m', label: '3 bulan terakhir' },
  { value: 'all', label: 'Seluruh periode' },
]

// Rentang tanggal (dihitung termasuk hari pertama dan hari terakhir).
export function periodRange(key, today, sales = []) {
  let from

  if (key === '3m') {
    from = addMonths(today, -3)
  } else if (key === 'all') {
    from = sales.reduce((min, sale) => (sale.sold_at && sale.sold_at < min ? sale.sold_at : min), today)
  } else {
    from = addMonths(today, -6)
  }

  return { from, to: today, days: daysBetween(from, today) + 1 }
}

function salesInRange(sales, range, category) {
  return sales.filter(
    (sale) =>
      sale.sold_at >= range.from &&
      sale.sold_at <= range.to &&
      (category === 'all' || sale.category === category)
  )
}

function weekStart(text) {
  const day = new Date(toUtc(text)).getUTCDay() // 0 = Minggu
  return addDays(text, -((day + 6) % 7)) // minggu dimulai hari Senin
}

const shortDate = (text) => `${Number(text.slice(8, 10))} ${MONTH_NAMES[Number(text.slice(5, 7)) - 1]}`

// mode: 'harian' | 'mingguan' | 'bulanan'. Hari, minggu, atau bulan tanpa penjualan diisi 0.
export function salesSeries(sales, range, mode, category = 'all') {
  const list = salesInRange(sales, range, category)
  const totals = new Map()

  const keyOf = (text) =>
    mode === 'harian' ? text : mode === 'mingguan' ? weekStart(text) : text.slice(0, 7)

  list.forEach((sale) => {
    const key = keyOf(sale.sold_at)
    totals.set(key, (totals.get(key) || 0) + (Number(sale.quantity) || 0))
  })

  const points = []

  if (mode === 'bulanan') {
    let [year, month] = range.from.slice(0, 7).split('-').map(Number)
    const [endYear, endMonth] = range.to.slice(0, 7).split('-').map(Number)

    while (year < endYear || (year === endYear && month <= endMonth)) {
      const key = `${year}-${pad(month)}`
      const name = MONTH_NAMES[month - 1]
      points.push({
        key,
        label: `${name} ${String(year).slice(2)}`,
        full: `${name} ${year}`,
        value: totals.get(key) || 0,
      })
      month += 1
      if (month > 12) {
        month = 1
        year += 1
      }
    }
  } else if (mode === 'mingguan') {
    for (let day = weekStart(range.from); day <= range.to; day = addDays(day, 7)) {
      const last = addDays(day, 6)
      points.push({
        key: day,
        label: shortDate(day),
        full: `Minggu ${shortDate(day)} – ${shortDate(last)} ${last.slice(0, 4)}`,
        value: totals.get(day) || 0,
      })
    }
  } else {
    for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
      points.push({
        key: day,
        label: shortDate(day),
        full: `${shortDate(day)} ${day.slice(0, 4)}`,
        value: totals.get(day) || 0,
      })
    }
  }

  return points
}

// Unit per hari = jumlah qty pada periode / jumlah hari periode. Urut dari terbesar.
export function productRanking(sales, range, category = 'all', limit = 5) {
  const totals = new Map()

  salesInRange(sales, range, category).forEach((sale) => {
    const key = String(sale.product_id ?? sale.product_name)
    const current = totals.get(key) || { name: sale.product_name || key, total: 0 }
    current.total += Number(sale.quantity) || 0
    totals.set(key, current)
  })

  return [...totals.entries()]
    .map(([key, item]) => ({ key, name: item.name, total: item.total, perDay: item.total / range.days }))
    .sort((a, b) => b.perDay - a.perDay || a.name.localeCompare(b.name))
    .slice(0, limit)
}

// Skala sumbu Y yang rapi: langkah kelipatan 1, 2, atau 5 x 10^n (minimal 1 karena data berupa unit).
export function niceScale(maxValue) {
  if (!(maxValue > 0)) return { max: 4, step: 1 }

  const rough = maxValue / 4
  const pow = 10 ** Math.floor(Math.log10(rough))
  const f = rough / pow
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  const step = Math.max(1, nice * pow)

  return { max: step * Math.ceil(maxValue / step), step }
}
