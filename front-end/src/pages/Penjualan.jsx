import { useCallback, useEffect, useMemo, useState } from 'react'
import { getSales } from '../api.js'
import { usePrediksiPrioritas } from '../prediksiAi.js'
import { fmtDate, rp } from '../util.js'
import {
  AuditNote,
  Dialog,
  RowActions,
  StatusBadge,
  canChangeToday,
  deletedRowClass,
  deletedTextClass,
} from '../components/Jejak.jsx'

const lockedClass = 'mt-1 block w-full rounded-[10px] border border-[#dfe7e1] bg-[#f5f8f6] px-3 py-2.5 text-sm text-[#52685f] outline-none'
const controlClass = 'mt-1 w-full rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#19352e] outline-none focus:border-[#7eae96] focus:shadow-[0_0_0_3px_rgba(23,115,91,0.1)]'

function localDate() {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

function SaleForm({ data, onSubmit }) {
  const [productQuery, setProductQuery] = useState('')
  // Kosong = pakai batch yang disarankan. Terisi jika petugas memilih batch lain.
  const [batchChoice, setBatchChoice] = useState('')
  const [quantity, setQuantity] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const { byBatch } = usePrediksiPrioritas()

  const availableBatches = useMemo(
    () => data
      .filter((batch) => batch.current_stock > 0 && batch.status !== 'KADALUARSA')
      .sort((a, b) => a.product_name.localeCompare(b.product_name, 'id') || a.days_until_expiry - b.days_until_expiry),
    [data]
  )
  const productOptions = useMemo(() => {
    const products = new Map()
    availableBatches.forEach((item) => {
      const key = item.product_id || item.product_name
      if (!products.has(key)) {
        products.set(key, { key, name: item.product_name, productId: item.product_id })
      }
    })
    const productList = [...products.values()]
    const nameCounts = new Map()
    productList.forEach(({ name }) => nameCounts.set(name, (nameCounts.get(name) || 0) + 1))
    return productList.map((product) => ({
      ...product,
      label: nameCounts.get(product.name) > 1 ? `${product.name} · ${product.productId}` : product.name,
    }))
  }, [availableBatches])
  const selectedProduct = productOptions.find((product) => product.label === productQuery)
  const productBatches = useMemo(
    () => (selectedProduct
      ? availableBatches.filter((item) => (item.product_id || item.product_name) === selectedProduct.key)
      : []),
    [availableBatches, selectedProduct]
  )
  // Batch yang disarankan: batch berstatus prioritas menurut analisis prioritas (AI) yang paling dekat
  // kedaluwarsa. Jika tidak ada yang berstatus prioritas (atau hasil analisis belum ada), dipakai
  // batch yang paling dekat kedaluwarsa.
  const recommended = useMemo(() => {
    const daysLeft = (item) => (item.expiry_date ? Number(item.days_until_expiry) : Infinity)
    const byExpiry = [...productBatches].sort((a, b) => daysLeft(a) - daysLeft(b))
    const prioritized = byExpiry.filter((item) => byBatch.get(String(item.batch_id))?.priority_sale_flag)
    return prioritized[0] || byExpiry[0] || null
  }, [productBatches, byBatch])
  // Pilihan batch memakai nomor batch (mis. ROY-202512-493), bukan id angka.
  // Jika ada nomor batch kembar pada produk yang sama, id ditambahkan agar tetap bisa dibedakan.
  // Batch yang disarankan ada di urutan pertama, batch lainnya tetap bisa dipilih.
  const batchOptions = useMemo(() => {
    const counts = new Map()
    productBatches.forEach((item) => {
      const base = String(item.batch_number || item.batch_id)
      counts.set(base, (counts.get(base) || 0) + 1)
    })
    const rest = productBatches.filter((item) => item !== recommended)
    return (recommended ? [recommended, ...rest] : rest).map((item) => {
      const base = String(item.batch_number || item.batch_id)
      return {
        batch: item,
        key: String(item.batch_id),
        label: counts.get(base) > 1 ? `${base} · ${item.batch_id}` : base,
        isRecommended: item === recommended,
      }
    })
  }, [productBatches, recommended])
  const selectedOption = batchOptions.find((option) => option.key === batchChoice) || batchOptions[0]
  const batch = selectedOption?.batch

  const submit = async (event) => {
    event.preventDefault()
    const units = Number(quantity)
    if (!selectedProduct || !batch || !Number.isInteger(units) || units < 1 || units > batch.current_stock) {
      setMessage({ type: 'error', text: 'Pilih produk dan batch, lalu isi jumlah sesuai stok saat ini.' })
      return
    }

    setSaving(true)
    setMessage(null)
    try {
      await onSubmit({ batch_id: batch.batch_id, quantity: units, sold_at: localDate() })
      setProductQuery('')
      setBatchChoice('')
      setQuantity('')
      setMessage({ type: 'success', text: `${units} unit ${batch.product_name} berhasil dicatat sebagai penjualan.` })
    } catch (error) {
      setMessage({ type: 'error', text: error?.message || 'Penjualan gagal dicatat. Periksa data lalu coba lagi.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mb-5 rounded-[15px] border border-[#e7ece8] bg-white px-[15px] py-[17px] shadow-[0_4px_16px_rgba(29,56,44,0.025)] sm:px-[22px] sm:py-[21px]">
      <div className="mb-5">
        <h3 className="mb-1 text-[15px] font-bold tracking-[-0.015em]">Catat barang terjual</h3>
        <p className="text-xs text-[#788984]">Pilih batch agar jumlah stok dan ringkasan penjualan ikut diperbarui.</p>
      </div>
      {availableBatches.length === 0 ? (
        <p className="rounded-lg bg-[#f5f8f6] px-3 py-3 text-sm text-[#788984]" role="status">Tidak ada batch tersedia untuk dicatat sebagai penjualan.</p>
      ) : (
        <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
            Produk *
            <input
              className={controlClass}
              type="text"
              list="sale-product-options"
              value={productQuery}
              onChange={(event) => { setProductQuery(event.target.value); setBatchChoice(''); setQuantity(''); setMessage(null) }}
              required
              autoComplete="off"
              placeholder="Ketik atau pilih produk"
            />
            <datalist id="sale-product-options">
              {productOptions.map((product) => (
                <option key={product.key} value={product.label} />
              ))}
            </datalist>
          </label>
          <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
            Batch *
            {/* Pilihan asli (select) ada di atas tampilan agar bisa diklik dan dibaca pembaca layar.
                Tampilan di bawahnya hanya menampilkan nomor batch supaya tidak terpotong; stok dan
                tanggal kedaluwarsa tiap batch ada di daftar pilihan. */}
            <span className="relative mt-1 block">
              <select
                id="sale-batch"
                className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
                value={selectedOption?.key ?? ''}
                onChange={(event) => { setBatchChoice(event.target.value); setQuantity(''); setMessage(null) }}
                required
                disabled={!selectedProduct}
              >
                {!selectedProduct && <option value="">Pilih produk terlebih dahulu</option>}
                {batchOptions.map(({ batch: item, key, label, isRecommended }) => (
                  <option key={key} value={key}>
                    {`${label} · stok ${item.current_stock} · kedaluwarsa ${item.expiry_date ? fmtDate(item.expiry_date) : '-'}${isRecommended ? ' · disarankan' : ''}`}
                  </option>
                ))}
              </select>
              <span
                aria-hidden="true"
                className="flex w-full items-center gap-2 rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#19352e] peer-focus:border-[#7eae96] peer-focus:shadow-[0_0_0_3px_rgba(23,115,91,0.1)]"
              >
                {selectedOption ? (
                  <>
                    <span className="min-w-0 flex-1 truncate">{selectedOption.label}</span>
                    {selectedOption.isRecommended && (
                      <span className="shrink-0 rounded-full bg-[#e3f1ea] px-2.5 py-0.5 text-[11px] font-bold text-[#17735b]">
                        Disarankan
                      </span>
                    )}
                  </>
                ) : (
                  <span className="min-w-0 flex-1 truncate font-normal text-[#9aa7a1]">Pilih produk terlebih dahulu</span>
                )}
                <svg className="h-4 w-4 shrink-0 text-[#788984]" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m5 7.5 5 5 5-5" />
                </svg>
              </span>
            </span>
          </label>
          <label className="text-xs font-semibold text-[#52685f]">
            Stok saat ini
            <input
              className={`${controlClass} bg-[#f5f8f6] text-[#52685f]`}
              type="text"
              value={batch ? `${batch.current_stock} unit` : ''}
              readOnly
              placeholder="Pilih produk dulu"
              aria-label="Stok saat ini pada batch terpilih"
            />
          </label>
          <label className="text-xs font-semibold text-[#52685f]">
            Jumlah *
            <input className={controlClass} type="number" min="1" max={batch?.current_stock || undefined} step="1" value={quantity} onChange={(event) => { setQuantity(event.target.value); setMessage(null) }} required placeholder={batch ? `Maks. ${batch.current_stock}` : 'Pilih produk dulu'} />
          </label>
          <label className="text-xs font-semibold text-[#52685f]">
            Tanggal
            <input className={lockedClass} type="text" value={`Hari ini · ${fmtDate(localDate())}`} readOnly aria-label="Tanggal penjualan" />
            <span className="mt-1 block font-normal text-[#788984]">Otomatis hari ini, tidak bisa diganti.</span>
          </label>
          {message && (
            <p className={`rounded-lg px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-4 ${message.type === 'success' ? 'bg-[#e6f4ed] text-[#236b51]' : 'bg-[#fbeae7] text-[#a43e32]'}`} role={message.type === 'success' ? 'status' : 'alert'}>
              {message.text}
            </p>
          )}
          <div className="flex justify-end border-t border-[#edf0ed] pt-4 sm:col-span-2 lg:col-span-4">
            <button type="submit" disabled={saving || !batch} className="rounded-lg bg-[#104b6b] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#0b3c56] disabled:cursor-wait disabled:opacity-60">
              {saving ? 'Mencatat penjualan…' : 'Catat penjualan'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

// Form ubah penjualan. Tanggal tidak bisa diganti. Jika batch diganti, stok batch lama
// dikembalikan dan stok batch baru dikurangi oleh backend.
function EditSaleForm({ sale, data, onClose, onSave }) {
  const choices = useMemo(
    () =>
      data
        .filter(
          (item) =>
            !item.deleted &&
            (String(item.batch_id) === String(sale.batch_id) ||
              (item.current_stock > 0 && item.status !== 'KADALUARSA'))
        )
        .sort((a, b) => a.product_name.localeCompare(b.product_name, 'id') || a.days_until_expiry - b.days_until_expiry),
    [data, sale.batch_id]
  )
  const products = useMemo(() => {
    const map = new Map()
    choices.forEach((item) => {
      const key = String(item.product_id || item.product_name)
      if (!map.has(key)) map.set(key, { key, name: item.product_name })
    })
    return [...map.values()]
  }, [choices])

  const original = choices.find((item) => String(item.batch_id) === String(sale.batch_id))
  const [productKey, setProductKey] = useState(
    original ? String(original.product_id || original.product_name) : products[0]?.key || ''
  )
  const [batchId, setBatchId] = useState(String(sale.batch_id))
  const [quantity, setQuantity] = useState(String(sale.quantity))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  const productBatches = choices.filter((item) => String(item.product_id || item.product_name) === productKey)
  const batch = productBatches.find((item) => String(item.batch_id) === batchId) || null
  const sameBatch = batch && String(batch.batch_id) === String(sale.batch_id)
  const available = batch ? Number(batch.current_stock || 0) + (sameBatch ? Number(sale.quantity || 0) : 0) : 0
  const units = Number(quantity)
  const total = batch && Number.isInteger(units) && units > 0 ? units * Number(batch.unit_price || 0) : 0

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return

    if (!batch) {
      setMessage('Pilih produk dan batch terlebih dahulu.')
      return
    }

    if (!Number.isInteger(units) || units < 1) {
      setMessage('Jumlah harus berupa bilangan bulat minimal 1.')
      return
    }

    if (units > available) {
      setMessage(
        `Gagal mengubah. Stok batch ${batch.batch_number || batch.batch_id} hanya ${available}, sehingga stok akan menjadi minus.`
      )
      return
    }

    setSaving(true)
    setMessage(null)

    try {
      await onSave(sale.sale_id, { batch_id: batch.batch_id, quantity: units })
      onClose()
    } catch (error) {
      setMessage(error.message || 'Penjualan gagal diubah. Coba lagi.')
      setSaving(false)
    }
  }

  return (
    <Dialog title="Ubah penjualan" onClose={onClose} busy={saving} labelledBy="edit-sale-title">
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <p className="-mt-2 text-xs text-[#788984] sm:col-span-2">Hanya bisa diubah hari ini, sampai pukul 23.59.</p>

        <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
          Produk *
          <select
            className={controlClass}
            value={productKey}
            onChange={(event) => {
              const key = event.target.value
              const first = choices.find((item) => String(item.product_id || item.product_name) === key)
              setProductKey(key)
              setBatchId(first ? String(first.batch_id) : '')
              setMessage(null)
            }}
            required
          >
            {products.map((product) => (
              <option key={product.key} value={product.key}>
                {product.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
          Batch *
          <select
            className={controlClass}
            value={batchId}
            onChange={(event) => {
              setBatchId(event.target.value)
              setMessage(null)
            }}
            required
          >
            {productBatches.map((item) => {
              const stock =
                Number(item.current_stock || 0) +
                (String(item.batch_id) === String(sale.batch_id) ? Number(sale.quantity || 0) : 0)
              return (
                <option key={String(item.batch_id)} value={String(item.batch_id)}>
                  {`${item.batch_number || item.batch_id} · stok ${stock} · kedaluwarsa ${item.expiry_date ? fmtDate(item.expiry_date) : '-'}`}
                </option>
              )
            })}
          </select>
          {batch && !sameBatch && (
            <span className="mt-1 block font-normal text-[#788984]">
              Stok batch {sale.batch_number} dikembalikan {sale.quantity} unit, stok batch {batch.batch_number} dikurangi.
            </span>
          )}
        </label>

        <label className="text-xs font-semibold text-[#52685f]">
          Jumlah *
          <input
            className={controlClass}
            type="number"
            min="1"
            step="1"
            value={quantity}
            onChange={(event) => {
              setQuantity(event.target.value)
              setMessage(null)
            }}
            required
          />
          {batch && <span className="mt-1 block font-normal text-[#788984]">Maks. {available} unit.</span>}
        </label>

        <label className="text-xs font-semibold text-[#52685f]">
          Tanggal
          <input className={lockedClass} type="text" value={fmtDate(sale.sold_at)} readOnly aria-label="Tanggal penjualan" />
          <span className="mt-1 block font-normal text-[#788984]">Tanggal tidak bisa diubah.</span>
        </label>

        <p className="text-sm text-[#52685f] sm:col-span-2">
          Total: <b className="text-[#19352e]">{rp(total)}</b>
        </p>

        {message && (
          <p className="rounded-lg bg-[#fbeae7] px-3 py-2.5 text-sm text-[#a43e32] sm:col-span-2" role="alert">
            {message}
          </p>
        )}

        <div className="flex justify-end gap-2 border-t border-[#edf0ed] pt-4 sm:col-span-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg border border-[#dfe7e1] px-4 py-2.5 text-sm font-semibold text-[#486158] disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#104b6b] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#0b3c56] disabled:cursor-wait disabled:opacity-60"
          >
            {saving ? 'Menyimpan…' : 'Simpan perubahan'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function DeleteSaleDialog({ sale, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      await onConfirm(sale.sale_id)
      onClose()
    } catch (error) {
      setMessage(error.message || 'Penjualan gagal dihapus. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <Dialog title="Hapus penjualan ini?" onClose={onClose} busy={busy} labelledBy="delete-sale-title">
      <p className="text-sm text-[#52685f]">
        <b className="font-semibold text-[#19352e]">{sale.product_name}</b> · {sale.batch_number} · {sale.quantity} unit ·{' '}
        {fmtDate(sale.sold_at)}
      </p>
      <p className="mt-3 text-xs leading-relaxed text-[#788984]">
        Stok batch akan dikembalikan {sale.quantity} unit. Data tetap tampil di riwayat dengan tanda merah, beserta nama
        yang menghapus dan waktunya.
      </p>
      {message && (
        <p className="mt-4 rounded-lg bg-[#fbeae7] px-3 py-2.5 text-sm text-[#a43e32]" role="alert">
          {message}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2 border-t border-[#edf0ed] pt-4">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="rounded-lg border border-[#dfe7e1] px-4 py-2.5 text-sm font-semibold text-[#486158] disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="rounded-lg bg-[#a43e32] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#8d3328] disabled:cursor-wait disabled:opacity-60"
        >
          {busy ? 'Menghapus…' : 'Hapus'}
        </button>
      </div>
    </Dialog>
  )
}

const PAGE_SIZE = 10

function SalesHistory({ refreshKey, data, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [sales, setSales] = useState([])
  const [state, setState] = useState('loading')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)

  const load = useCallback(() => {
    setState('loading')
    getSales()
      .then((rows) => {
        setSales(rows)
        setState('ok')
      })
      .catch(() => setState('error'))
  }, [])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  const rows = useMemo(
    () => sales.filter((sale) => (!from || sale.sold_at >= from) && (!to || sale.sold_at <= to)),
    [sales, from, to]
  )

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visible = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const activeRows = rows.filter((sale) => !sale.deleted)
  const deletedCount = rows.length - activeRows.length
  const totalUnits = activeRows.reduce((sum, sale) => sum + sale.quantity, 0)
  const totalRevenue = activeRows.reduce((sum, sale) => sum + sale.total, 0)
  const filtered = Boolean(from || to)

  return (
    <section className="mb-5 rounded-[15px] border border-[#e7ece8] bg-white px-[15px] py-[17px] shadow-[0_4px_16px_rgba(29,56,44,0.025)] sm:px-[22px] sm:py-[21px]">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="mb-1 text-[15px] font-bold tracking-[-0.015em]">Riwayat penjualan</h3>
          <p className="text-xs text-[#788984]">
            {state === 'ok'
              ? `${activeRows.length} transaksi · ${totalUnits} unit · ${rp(totalRevenue)}${deletedCount ? ` · ${deletedCount} dihapus` : ''}`
              : 'Daftar transaksi penjualan yang sudah dicatat.'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-semibold text-[#52685f]">
            Dari tanggal
            <input
              className={controlClass}
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => { setFrom(event.target.value); setPage(1) }}
            />
          </label>
          <label className="text-xs font-semibold text-[#52685f]">
            Sampai tanggal
            <input
              className={controlClass}
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => { setTo(event.target.value); setPage(1) }}
            />
          </label>
          {filtered && (
            <button
              type="button"
              className="mb-px rounded-[10px] border border-[#dfe7e1] px-3 py-2.5 text-sm font-semibold text-[#486158] hover:bg-[#f4f8f4]"
              onClick={() => { setFrom(''); setTo(''); setPage(1) }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {state === 'loading' && (
        <p className="rounded-lg bg-[#f5f8f6] px-3 py-3 text-center text-sm text-[#788984]" role="status">
          Memuat riwayat penjualan…
        </p>
      )}

      {state === 'error' && (
        <div className="rounded-lg bg-[#fbeae7] px-3 py-3 text-center text-sm text-[#a43e32]" role="alert">
          Riwayat penjualan gagal dimuat.{' '}
          <button type="button" className="font-bold underline" onClick={load}>Muat ulang</button>
        </div>
      )}

      {state === 'ok' && rows.length === 0 && (
        <p className="rounded-lg bg-[#f5f8f6] px-3 py-3 text-center text-sm text-[#788984]" role="status">
          {filtered ? 'Tidak ada penjualan pada rentang tanggal ini.' : 'Belum ada penjualan yang dicatat.'}
        </p>
      )}

      {state === 'ok' && rows.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead>
                <tr>
                  {['Tanggal', 'Produk', 'Batch', 'Jumlah', 'Harga satuan', 'Total', 'Aksi'].map((heading, index) => (
                    <th
                      key={heading}
                      className={`border-b border-[#e6ece7] px-2.5 py-2.5 text-[10px] font-bold uppercase tracking-[0.07em] text-[#809089] ${index >= 3 ? 'text-center' : 'text-left'}`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((sale) => {
                  const strike = sale.deleted ? deletedTextClass : ''
                  const cell = 'border-b border-[#edf0ed] px-2.5 py-3 text-xs'

                  return (
                    <tr className={sale.deleted ? deletedRowClass : 'hover:bg-[#fafcf9]'} key={sale.sale_id} data-testid="riwayat-penjualan">
                      <td className={`${cell} ${strike}`}>{fmtDate(sale.sold_at)}</td>
                      <td className={cell}>
                        <b className={`font-semibold ${strike}`}>{sale.product_name}</b>
                        <br />
                        <small className={`text-[#788984] ${strike}`}>{sale.category}</small>
                        {!sale.deleted && (
                          <span className="ml-1.5">
                            <StatusBadge row={sale} />
                          </span>
                        )}
                        <AuditNote row={sale} />
                      </td>
                      <td className={`${cell} ${strike}`}>{sale.batch_number}</td>
                      <td className={`${cell} text-center ${strike}`}>{sale.quantity}</td>
                      <td className={`${cell} text-center ${strike}`}>{rp(sale.unit_price)}</td>
                      <td className={`${cell} text-center font-semibold ${strike}`}>{rp(sale.total)}</td>
                      <td className={`${cell} text-center`}>
                        {sale.deleted ? (
                          <StatusBadge row={sale} />
                        ) : (
                          <RowActions
                            allowed={canChangeToday(sale, sale.sold_at)}
                            onEdit={() => setEditing(sale)}
                            onDelete={() => setDeleting(sale)}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[#788984]">
            <span>Halaman {currentPage} dari {totalPages}</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={currentPage <= 1}
                className="rounded-lg border border-[#dfe7e1] px-3 py-2 font-semibold text-[#486158] hover:bg-[#f4f8f4] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setPage(currentPage - 1)}
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                className="rounded-lg border border-[#dfe7e1] px-3 py-2 font-semibold text-[#486158] hover:bg-[#f4f8f4] disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => setPage(currentPage + 1)}
              >
                Berikutnya
              </button>
            </div>
          </div>
        </>
      )}

      {editing && (
        <EditSaleForm sale={editing} data={data} onClose={() => setEditing(null)} onSave={onUpdate} />
      )}

      {deleting && (
        <DeleteSaleDialog sale={deleting} onClose={() => setDeleting(null)} onConfirm={onDelete} />
      )}
    </section>
  )
}

export default function Penjualan({ data, onRecordSale, onUpdateSale, onDeleteSale }) {
  const [refreshKey, setRefreshKey] = useState(0)
  const activeData = useMemo(() => data.filter((batch) => !batch.deleted), [data])

  const recordSale = async (sale) => {
    await onRecordSale(sale)
    setRefreshKey((key) => key + 1)
  }

  const updateSale = async (saleId, sale) => {
    await onUpdateSale(saleId, sale)
    setRefreshKey((key) => key + 1)
  }

  const deleteSale = async (saleId) => {
    await onDeleteSale(saleId)
    setRefreshKey((key) => key + 1)
  }

  return (
    <>
      <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">Penjualan</h2>
      <p className="mb-[22px] mt-[7px] text-sm text-[#788984]">Catat barang terjual dan lihat riwayat transaksi penjualan.</p>
      <SaleForm data={activeData} onSubmit={recordSale} />
      <SalesHistory refreshKey={refreshKey} data={data} onUpdate={updateSale} onDelete={deleteSale} />
    </>
  )
}
