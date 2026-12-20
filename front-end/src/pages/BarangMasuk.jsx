import { useEffect, useMemo, useState } from 'react'
import { getBarangMasuk } from '../api.js'
import { CATEGORIES, fmtDate, rp } from '../util.js'
import {
  AuditNote,
  Dialog,
  RowActions,
  StatusBadge,
  canChangeToday,
  deletedRowClass,
  deletedTextClass,
} from '../components/Jejak.jsx'

const controlClass =
  'mt-1 w-full rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-sm text-[#19352e] outline-none focus:border-[#7eae96] focus:shadow-[0_0_0_3px_rgba(23,115,91,0.1)]'
const PAGE_SIZE = 20
const MAX_BATCH_SEQUENCE = 999

const lockedClass =
  'block w-full rounded-[10px] border border-[#dfe7e1] bg-[#f5f8f6] px-3 py-2.5 text-sm outline-none'

const today = () => {
  const date = new Date()
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const getSupplierId = (supplier) =>
  supplier.id ?? supplier.supplier_id


function batchPrefix(productName) {
  const firstWord =
    String(productName || '')
      .trim()
      .split(/\s+/)
      .find((word) => /[A-Za-z0-9]/.test(word)) || ''

  return firstWord
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3)
}

function batchHeadText(productName, receivedAt) {
  const code = batchPrefix(productName)
  const month = String(receivedAt || '').slice(0, 7).replace('-', '')

  return code && month.length === 6 ? `${code}-${month}-` : ''
}

// Nomor urut terkecil yang belum dipakai untuk awalan + bulan ini.
// Nomor batch dengan format lain (mis. data lama) diabaikan.
function nextBatchNumber(head, batchNumbers) {
  if (!head) return ''

  const headUpper = head.toUpperCase()
  const used = new Set()

  batchNumbers.forEach((value) => {
    const text = String(value || '').trim().toUpperCase()
    const tail = text.slice(headUpper.length)

    if (text.startsWith(headUpper) && /^\d{3}$/.test(tail)) {
      used.add(Number(tail))
    }
  })

  for (let number = 1; number <= MAX_BATCH_SEQUENCE; number += 1) {
    if (!used.has(number)) {
      return `${head}${String(number).padStart(3, '0')}`
    }
  }

  return ''
}

const isDuplicateBatchError = (error) =>
  /sudah digunakan|duplikat|duplicate/i.test(String(error?.message || ''))

function newReceipt() {
  return {
    product_id: '',
    product_name: '',
    category: '',
    current_stock: '',
    unit_price: '',
    expiry_date: '',
    received_at: today(),
    supplier_id: '',
    supplier_name: '',
  }
}

// Label kecil pada kolom yang terisi otomatis
function AutoBadge() {
  return (
    <span
      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full bg-[#e3f1ea] px-2.5 py-0.5 text-[11px] font-bold text-[#17735b]"
      aria-hidden="true"
    >
      Otomatis
    </span>
  )
}

// Form pop-up untuk mencatat barang masuk
function ReceiptForm({
  products,
  suppliers,
  batchNumbers,
  initialMode,
  onClose,
  onSubmit,
  onSaved,
  onGoToSuppliers,
}) {
  const [form, setForm] = useState(newReceipt)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)
  const [productQuery, setProductQuery] = useState('')
  const [freshNumbers, setFreshNumbers] = useState([])

  useEffect(() => {
    let active = true

    getBarangMasuk()
      .then((rows) => {
        if (active) setFreshNumbers(rows.map((row) => row.batch_number))
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [])

  const isNewProduct = initialMode === 'new'

  const selectedProduct = products.find(
    (product) => String(product.product_id) === form.product_id
  )

  const set = (key) => (event) => {
    const value = event.target.value

    setForm((current) => {
      const updated = { ...current, [key]: value }

      if (key === 'supplier_id') {
        const supplier = suppliers.find(
          (item) => String(getSupplierId(item)) === value
        )

        updated.supplier_name = supplier?.name || ''
      }

      return updated
    })
  }


  const findProduct = (text) => {
    const keyword = text.trim().toLowerCase()
    if (!keyword) return null

    return (
      products.find((item) => item.label.toLowerCase() === keyword) ||
      products.find((item) => item.product_name.toLowerCase() === keyword) ||
      null
    )
  }

  const typeProduct = (event) => {
    const value = event.target.value
    const product = findProduct(value)

    setProductQuery(value)
    setMessage(null)
    setForm((current) => ({
      ...current,
      product_id: product ? String(product.product_id) : '',
      product_name: product?.product_name || '',
      category: product?.category || '',
      unit_price: product ? product.unit_price ?? '' : current.unit_price,
    }))
  }

  const productNotFound =
    !isNewProduct && productQuery.trim() !== '' && !selectedProduct

  const batchHead = batchHeadText(
    isNewProduct ? form.product_name : selectedProduct?.product_name,
    form.received_at
  )

  const knownNumbers = useMemo(
    () => [...(batchNumbers || []), ...freshNumbers],
    [batchNumbers, freshNumbers]
  )

  // Nomor batch dibuat otomatis: awalan + bulan + nomor urut berikutnya
  const batchNumber = useMemo(
    () => nextBatchNumber(batchHead, knownNumbers),
    [batchHead, knownNumbers]
  )

  const batchHelp = batchNumber
    ? isNewProduct
      ? 'Ikut berubah saat produk atau tanggal diganti.'
      : 'Dibuat otomatis dari produk, tanggal, dan nomor urut.'
    : batchHead
      ? 'Nomor urut untuk awalan dan bulan ini sudah penuh (maksimal 999).'
      : isNewProduct &&
          form.product_name.trim() &&
          !batchPrefix(form.product_name)
        ? 'Produk harus diawali huruf atau angka.'
        : !form.received_at
          ? 'Muncul setelah tanggal diisi.'
          : isNewProduct
            ? 'Muncul setelah produk diisi.'
            : 'Muncul setelah produk dipilih.'

  const submit = async (event) => {
    event.preventDefault()

    if (saving) return

    const product = isNewProduct ? null : selectedProduct
    const productName = (
      isNewProduct ? form.product_name : product?.product_name || ''
    ).trim()
    const category = (
      isNewProduct ? form.category : product?.category || ''
    ).trim()
    const stock = Number(form.current_stock)
    const price = Number(form.unit_price)
    const supplierId = form.supplier_id
      ? Number(form.supplier_id)
      : null

    if (!isNewProduct && !product) {
      setMessage(
        'Pilih produk dari daftar saran. Jika produknya belum ada, tutup form ini lalu klik “+ Produk baru”.'
      )
      return
    }

    if (!productName || !category) {
      setMessage('Produk dan kategori wajib diisi.')
      return
    }

    if (
      isNewProduct &&
      products.some(
        (item) =>
          item.product_name.trim().toLowerCase() === productName.toLowerCase()
      )
    ) {
      setMessage(
        'Produk dengan nama ini sudah terdaftar. Tutup form ini lalu pilih lewat “+ Produk terdaftar”.'
      )
      return
    }

    if (
      !form.current_stock ||
      !Number.isInteger(stock) ||
      stock < 1
    ) {
      setMessage('Jumlah harus berupa bilangan bulat minimal 1.')
      return
    }

    if (
      form.unit_price === '' ||
      !Number.isFinite(price) ||
      price < 0
    ) {
      setMessage('Harga satuan harus berupa angka nol atau lebih.')
      return
    }

    if (!form.received_at || !form.expiry_date) {
      setMessage('Tanggal dan kedaluwarsa wajib diisi.')
      return
    }

    if (!batchHead) {
      setMessage(
        'Batch belum bisa dibuat. Produk harus diawali huruf atau angka.'
      )
      return
    }

    if (form.received_at !== today()) {
      setMessage('Halaman sudah berganti hari. Tutup form ini lalu buka lagi.')
      return
    }

    if (form.expiry_date <= form.received_at) {
      setMessage('Kedaluwarsa harus setelah tanggal barang masuk.')
      return
    }

    if (!form.supplier_id || !Number.isInteger(supplierId)) {
      setMessage('Pilih supplier yang valid terlebih dahulu.')
      return
    }

    setSaving(true)
    setMessage(null)

    const buildReceipt = (number) => ({
      product_id: product?.product_id ?? null,
      product_name: productName,
      category,
      batch_number: number,
      current_stock: stock,
      unit_price: price,
      expiry_date: form.expiry_date,
      received_at: form.received_at,
      supplier_id: supplierId,
      supplier_name: form.supplier_name,
    })

    // Ambil data terbaru dari server lalu hitung nomor urut berikutnya.
    // `blocked` berisi nomor yang baru saja ditolak server.
    const pickBatchNumber = async (blocked = []) => {
      let fresh = []

      try {
        fresh = (await getBarangMasuk()).map((row) => row.batch_number)
      } catch {
        // Gagal memuat: pakai data yang sudah ada di halaman.
      }

      return nextBatchNumber(batchHead, [...knownNumbers, ...fresh, ...blocked])
    }

    try {
      let number = await pickBatchNumber()

      if (!number) {
        setMessage(
          'Nomor urut batch untuk awalan dan bulan ini sudah penuh (maksimal 999).'
        )
        setSaving(false)
        return
      }

      try {
        await onSubmit(buildReceipt(number))
      } catch (error) {
        if (!isDuplicateBatchError(error)) throw error

        // Ada batch lain yang baru masuk dengan nomor yang sama: coba sekali lagi.
        const retryNumber = await pickBatchNumber([number])
        if (!retryNumber) throw error

        number = retryNumber
        await onSubmit(buildReceipt(number))
      }

      onSaved(number)
      onClose()
    } catch (error) {
      setMessage(
        error.message ||
          'Barang masuk gagal dicatat. Periksa data lalu coba lagi.'
      )
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#102d3d]/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose()
      }}
    >
      <section
        className="my-auto w-full max-w-2xl rounded-2xl bg-white p-5 shadow-2xl sm:p-7"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-form-title"
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <div>
            <h3
              id="receipt-form-title"
              className="mb-1 text-lg font-bold text-[#19352e]"
            >
              {isNewProduct
                ? 'Barang masuk · Produk baru'
                : 'Barang masuk · Produk terdaftar'}
            </h3>
            <p className="text-xs text-[#788984]">
              {isNewProduct
                ? 'Untuk produk yang belum pernah tercatat. Isi produk dan kategorinya.'
                : 'Untuk produk yang sudah ada di daftar. Ketik atau pilih produknya.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="rounded-lg px-2 py-1 text-xl leading-none text-[#788984] hover:bg-[#f3f6f3] disabled:opacity-50"
            aria-label="Tutup form"
          >
            ×
          </button>
        </div>

        <form
          onSubmit={submit}
          className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2"
        >
          {!isNewProduct && (
            <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
              Produk *
              <input
                className={controlClass}
                type="text"
                list="receipt-product-options"
                value={productQuery}
                onChange={typeProduct}
                required
                autoComplete="off"
                disabled={!products.length}
                placeholder={
                  products.length
                    ? 'Ketik atau pilih produk'
                    : 'Belum ada produk terdaftar'
                }
              />
              <datalist id="receipt-product-options">
                {products.map((product) => (
                  <option key={String(product.product_id)} value={product.label}>
                    {product.category}
                  </option>
                ))}
              </datalist>

              {productNotFound && (
                <span className="mt-1 block font-normal text-[#a76b1e]">
                  Produk belum cocok dengan daftar. Pilih dari saran yang
                  muncul; jika produknya belum ada, tutup form ini lalu klik
                  “+ Produk baru”.
                </span>
              )}

              {!products.length && (
                <span className="mt-1 block font-normal text-[#788984]">
                  Belum ada produk terdaftar. Pilih “Produk baru” untuk
                  mencatat produk pertama.
                </span>
              )}
            </label>
          )}

          {isNewProduct && (
            <>
              <label className="text-xs font-semibold text-[#52685f]">
                Produk *
                <input
                  className={controlClass}
                  value={form.product_name}
                  onChange={set('product_name')}
                  required
                  maxLength={150}
                  placeholder="Contoh: Pakan hewan 1 kg"
                />
              </label>

              <label className="text-xs font-semibold text-[#52685f]">
                Kategori *
                <select
                  className={controlClass}
                  value={form.category}
                  onChange={set('category')}
                  required
                >
                  <option value="">Pilih kategori</option>
                  {CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {!isNewProduct && (
            <label className="text-xs font-semibold text-[#52685f]">
              Kategori
              <span className="relative mt-1 block">
                <input
                  className={`${lockedClass} ${
                    selectedProduct?.category ? 'pr-24' : ''
                  } text-[#52685f]`}
                  type="text"
                  value={selectedProduct?.category || ''}
                  readOnly
                  placeholder="Terisi otomatis setelah produk dipilih"
                  aria-label="Kategori produk terpilih"
                />
                {selectedProduct?.category && <AutoBadge />}
              </span>
            </label>
          )}

          <div className="text-xs font-semibold text-[#52685f]">
            <label htmlFor="receipt-batch-number">Batch</label>

            <span className="relative mt-1 block">
              <input
                id="receipt-batch-number"
                className={`${lockedClass} ${
                  batchNumber
                    ? 'pr-24 font-bold tracking-wide text-[#19352e]'
                    : 'text-[#52685f]'
                }`}
                type="text"
                value={batchNumber}
                readOnly
                placeholder="Dibuat otomatis"
                data-testid="batch-number"
              />
              {batchNumber && <AutoBadge />}
            </span>

            <span className="mt-1 block font-normal text-[#788984]">
              {batchHelp}
            </span>
          </div>

          <label className="text-xs font-semibold text-[#52685f]">
            Jumlah *
            <input
              className={controlClass}
              type="number"
              min="1"
              step="1"
              value={form.current_stock}
              onChange={set('current_stock')}
              required
              placeholder="Contoh: 24"
            />
          </label>

          <label className="text-xs font-semibold text-[#52685f]">
            Harga satuan *
            <input
              className={controlClass}
              type="number"
              min="0"
              step="1"
              value={form.unit_price}
              onChange={set('unit_price')}
              required
              placeholder="Dalam Rupiah, contoh: 25000"
            />
            {selectedProduct && form.unit_price !== '' && (
              <span className="mt-1 block font-normal text-[#788984]">
                Harga dari data produk terakhir. Sesuaikan jika berbeda.
              </span>
            )}
          </label>

          <label className="text-xs font-semibold text-[#52685f]">
            Tanggal
            <input
              className={`${lockedClass} mt-1 text-[#52685f]`}
              type="text"
              value={`Hari ini · ${fmtDate(form.received_at)}`}
              readOnly
              aria-label="Tanggal barang masuk"
            />
            <span className="mt-1 block font-normal text-[#788984]">
              Otomatis tanggal hari ini, tidak bisa diganti.
            </span>
          </label>

          <label className="text-xs font-semibold text-[#52685f]">
            Kedaluwarsa *
            <input
              className={controlClass}
              type="date"
              min={form.received_at}
              value={form.expiry_date}
              onChange={set('expiry_date')}
              required
            />
          </label>

          <div
            className={`text-xs font-semibold text-[#52685f] ${
              isNewProduct ? '' : 'sm:col-span-2'
            }`}
          >
            <label htmlFor="receipt-supplier">Supplier *</label>
            <select
              id="receipt-supplier"
              className={controlClass}
              value={form.supplier_id}
              onChange={set('supplier_id')}
              required
            >
              <option value="" disabled>
                Pilih supplier
              </option>

              {suppliers.map((supplier) => {
                const supplierId = getSupplierId(supplier)

                return (
                  <option
                    key={String(supplierId ?? supplier.name)}
                    value={String(supplierId ?? '')}
                    disabled={supplierId == null}
                  >
                    {supplier.name}
                  </option>
                )
              })}
            </select>

            {suppliers.length === 0 && (
              <span className="mt-1.5 flex flex-wrap items-center gap-1 font-normal text-[#788984]">
                Belum ada supplier di daftar.
                <button
                  type="button"
                  onClick={onGoToSuppliers}
                  className="font-semibold text-[#14799c] underline underline-offset-2 hover:text-[#105b7c]"
                >
                  Tambahkan di menu Supplier
                </button>
              </span>
            )}
          </div>

          {message && (
            <p
              className="rounded-lg bg-[#fbeae7] px-3 py-2.5 text-sm text-[#a43e32] sm:col-span-2"
              role="alert"
            >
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
              disabled={saving || (!isNewProduct && products.length === 0)}
              className="rounded-lg bg-[#104b6b] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#0b3c56] disabled:cursor-wait disabled:opacity-60"
            >
              {saving ? 'Mencatat barang…' : 'Catat barang masuk'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

// Form ubah barang masuk. Tanggal tidak bisa diganti; nomor batch dibuat ulang
// otomatis jika produk diganti ke nama dengan awalan berbeda.
function EditReceiptForm({ batch, products, suppliers, batchNumbers, onClose, onSave }) {
  const currentProduct = products.find(
    (product) => String(product.product_id) === String(batch.product_id)
  )
  const [productQuery, setProductQuery] = useState(
    currentProduct?.label || batch.product_name || ''
  )
  const [newCategory, setNewCategory] = useState(batch.category || '')
  const [stockText, setStockText] = useState(String(batch.initial_stock ?? ''))
  const [priceText, setPriceText] = useState(String(batch.unit_price ?? ''))
  const [expiry, setExpiry] = useState(batch.expiry_date || '')
  const [supplierId, setSupplierId] = useState(
    batch.supplier_id === null || batch.supplier_id === undefined ? '' : String(batch.supplier_id)
  )
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  const soldQuantity = Math.max(
    0,
    Number(batch.initial_stock || 0) - Number(batch.current_stock || 0)
  )

  const keyword = productQuery.trim().toLowerCase()
  const matchedProduct = keyword
    ? products.find((item) => item.label.toLowerCase() === keyword) ||
      products.find((item) => item.product_name.toLowerCase() === keyword) ||
      null
    : null
  const isNewName = Boolean(keyword) && !matchedProduct
  const productName = matchedProduct ? matchedProduct.product_name : productQuery.trim()
  const category = matchedProduct ? matchedProduct.category : newCategory

  const originalHead = batchHeadText(batch.product_name, batch.entry_date)
  const head = batchHeadText(productName, batch.entry_date)
  const otherNumbers = useMemo(
    () => batchNumbers.filter((value) => value !== batch.batch_number),
    [batchNumbers, batch.batch_number]
  )
  const batchNumber =
    head && head === originalHead
      ? batch.batch_number
      : nextBatchNumber(head, otherNumbers)
  const batchChanged = Boolean(batchNumber) && batchNumber !== batch.batch_number

  const submit = async (event) => {
    event.preventDefault()
    if (saving) return

    const stock = Number(stockText)
    const price = Number(priceText)

    if (!productName) {
      setMessage('Nama produk wajib diisi.')
      return
    }

    if (isNewName && !category) {
      setMessage('Pilih kategori untuk produk baru ini.')
      return
    }

    if (!batchNumber) {
      setMessage('Nomor batch belum bisa dibuat. Produk harus diawali huruf atau angka.')
      return
    }

    if (!stockText || !Number.isInteger(stock) || stock < 1) {
      setMessage('Jumlah harus berupa bilangan bulat minimal 1.')
      return
    }

    if (stock < soldQuantity) {
      setMessage(
        `Gagal mengubah. ${soldQuantity} unit dari batch ini sudah terjual, jadi jumlah tidak boleh kurang dari ${soldQuantity}.`
      )
      return
    }

    if (priceText === '' || !Number.isFinite(price) || price < 0) {
      setMessage('Harga satuan harus berupa angka nol atau lebih.')
      return
    }

    if (!expiry || expiry <= batch.entry_date) {
      setMessage('Kedaluwarsa harus setelah tanggal barang masuk.')
      return
    }

    if (!supplierId) {
      setMessage('Pilih supplier yang valid terlebih dahulu.')
      return
    }

    setSaving(true)
    setMessage(null)

    try {
      await onSave(batch.barang_masuk_id, {
        product_id: matchedProduct ? matchedProduct.product_id : null,
        product_name: productName,
        category,
        batch_number: batchNumber,
        current_stock: stock,
        unit_price: price,
        expiry_date: expiry,
        received_at: batch.entry_date,
        supplier_id: Number(supplierId),
      })
      onClose()
    } catch (error) {
      setMessage(error.message || 'Barang masuk gagal diubah. Coba lagi.')
      setSaving(false)
    }
  }

  return (
    <Dialog title="Ubah barang masuk" onClose={onClose} busy={saving} labelledBy="edit-receipt-title" wide>
      <form onSubmit={submit} className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2">
        <p className="-mt-2 text-xs text-[#788984] sm:col-span-2">
          Hanya bisa diubah hari ini, sampai pukul 23.59.
        </p>

        <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
          Produk *
          <input
            className={controlClass}
            type="text"
            list="edit-product-options"
            value={productQuery}
            onChange={(event) => {
              setProductQuery(event.target.value)
              setMessage(null)
            }}
            required
            autoComplete="off"
            maxLength={150}
          />
          <datalist id="edit-product-options">
            {products.map((product) => (
              <option key={String(product.product_id)} value={product.label}>
                {product.category}
              </option>
            ))}
          </datalist>
          {isNewName && (
            <span className="mt-1 block font-normal text-[#788984]">
              Nama ini belum terdaftar dan akan disimpan sebagai produk baru.
            </span>
          )}
        </label>

        {isNewName ? (
          <label className="text-xs font-semibold text-[#52685f]">
            Kategori *
            <select
              className={controlClass}
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              required
            >
              <option value="">Pilih kategori</option>
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label className="text-xs font-semibold text-[#52685f]">
            Kategori
            <span className="relative mt-1 block">
              <input
                className={`${lockedClass} ${category ? 'pr-24' : ''} text-[#52685f]`}
                type="text"
                value={category}
                readOnly
                aria-label="Kategori produk"
              />
              {category && <AutoBadge />}
            </span>
          </label>
        )}

        <div className="text-xs font-semibold text-[#52685f]">
          <label htmlFor="edit-batch-number">Batch</label>
          <span className="relative mt-1 block">
            <input
              id="edit-batch-number"
              className={`${lockedClass} pr-24 font-bold tracking-wide text-[#19352e]`}
              type="text"
              value={batchNumber}
              readOnly
            />
            {batchNumber && <AutoBadge />}
          </span>
          <span className="mt-1 block font-normal text-[#788984]">
            {batchChanged
              ? `Dibuat ulang karena produk diganti (sebelumnya ${batch.batch_number}).`
              : 'Ikut dibuat ulang jika produk diganti.'}
          </span>
        </div>

        <label className="text-xs font-semibold text-[#52685f]">
          Jumlah *
          <input
            className={controlClass}
            type="number"
            min="1"
            step="1"
            value={stockText}
            onChange={(event) => {
              setStockText(event.target.value)
              setMessage(null)
            }}
            required
          />
          {soldQuantity > 0 && (
            <span className="mt-1 block font-normal text-[#788984]">
              Minimal {soldQuantity} (sudah terjual).
            </span>
          )}
        </label>

        <label className="text-xs font-semibold text-[#52685f]">
          Harga satuan *
          <input
            className={controlClass}
            type="number"
            min="0"
            step="1"
            value={priceText}
            onChange={(event) => {
              setPriceText(event.target.value)
              setMessage(null)
            }}
            required
          />
        </label>

        <label className="text-xs font-semibold text-[#52685f]">
          Tanggal
          <input
            className={`${lockedClass} mt-1 text-[#52685f]`}
            type="text"
            value={batch.entry_date ? fmtDate(batch.entry_date) : '—'}
            readOnly
            aria-label="Tanggal barang masuk"
          />
          <span className="mt-1 block font-normal text-[#788984]">Tanggal tidak bisa diubah.</span>
        </label>

        <label className="text-xs font-semibold text-[#52685f]">
          Kedaluwarsa *
          <input
            className={controlClass}
            type="date"
            min={batch.entry_date}
            value={expiry}
            onChange={(event) => {
              setExpiry(event.target.value)
              setMessage(null)
            }}
            required
          />
        </label>

        <label className="text-xs font-semibold text-[#52685f] sm:col-span-2">
          Supplier *
          <select
            className={controlClass}
            value={supplierId}
            onChange={(event) => {
              setSupplierId(event.target.value)
              setMessage(null)
            }}
            required
          >
            <option value="" disabled>
              Pilih supplier
            </option>
            {suppliers.map((supplier) => {
              const id = getSupplierId(supplier)
              return (
                <option key={String(id ?? supplier.name)} value={String(id ?? '')} disabled={id == null}>
                  {supplier.name}
                </option>
              )
            })}
          </select>
        </label>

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

// Konfirmasi hapus barang masuk. Batch yang sudah terjual tidak bisa dihapus.
function DeleteReceiptDialog({ batch, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)
  const soldQuantity = Math.max(
    0,
    Number(batch.initial_stock || 0) - Number(batch.current_stock || 0)
  )
  const blocked = soldQuantity > 0

  const confirm = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      await onConfirm(batch.barang_masuk_id)
      onClose()
    } catch (error) {
      setMessage(error.message || 'Barang masuk gagal dihapus. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <Dialog title="Hapus barang masuk ini?" onClose={onClose} busy={busy} labelledBy="delete-receipt-title">
      <p className="text-sm text-[#52685f]">
        <b className="font-semibold text-[#19352e]">{batch.product_name}</b> ·{' '}
        {batch.batch_number || batch.batch_id} · {Number(batch.initial_stock || 0).toLocaleString('id-ID')} unit
      </p>

      {blocked ? (
        <p className="mt-4 rounded-lg bg-[#fbeae7] px-3 py-2.5 text-sm text-[#a43e32]" role="alert">
          Gagal menghapus. Batch ini sudah terjual {soldQuantity} unit, sehingga stok akan menjadi minus.
        </p>
      ) : (
        <p className="mt-3 text-xs leading-relaxed text-[#788984]">
          Batch ini tidak lagi dihitung sebagai stok. Data tetap tampil di riwayat dengan tanda merah, beserta nama
          yang menghapus dan waktunya.
        </p>
      )}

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
          {blocked ? 'Tutup' : 'Batal'}
        </button>
        {!blocked && (
          <button
            type="button"
            onClick={confirm}
            disabled={busy}
            className="rounded-lg bg-[#a43e32] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#8d3328] disabled:cursor-wait disabled:opacity-60"
          >
            {busy ? 'Menghapus…' : 'Hapus'}
          </button>
        )}
      </div>
    </Dialog>
  )
}

export default function BarangMasuk({
  data = [],
  suppliers = [],
  onSubmit,
  onUpdate,
  onDelete,
  onGoToSuppliers,
}) {
  const [formMode, setFormMode] = useState(null)
  const [editing, setEditing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [savedBatch, setSavedBatch] = useState('')

  useEffect(() => {
    if (!savedBatch) return undefined

    const timer = setTimeout(() => setSavedBatch(''), 8000)

    return () => clearTimeout(timer)
  }, [savedBatch])

  const batchNumbers = useMemo(
    () => data.map((batch) => batch.batch_number).filter(Boolean),
    [data]
  )

  const products = useMemo(() => {
    const unique = new Map()

    data.forEach((batch) => {
      if (
        batch.product_id != null &&
        !unique.has(String(batch.product_id))
      ) {
        unique.set(String(batch.product_id), {
          product_id: batch.product_id,
          product_name: batch.product_name || '',
          category: batch.category || '',
          unit_price: batch.unit_price ?? '',
        })
      }
    })

    const list = [...unique.values()].sort((a, b) =>
      a.product_name.localeCompare(b.product_name, 'id')
    )

    const nameCounts = new Map()
    list.forEach(({ product_name }) =>
      nameCounts.set(product_name, (nameCounts.get(product_name) || 0) + 1)
    )

    return list.map((product) => ({
      ...product,
      label:
        nameCounts.get(product.product_name) > 1
          ? `${product.product_name} · ${product.product_id}`
          : product.product_name,
    }))
  }, [data])

  const history = useMemo(() => {
    const keyword = query.trim().toLowerCase()

    return data
      .filter((batch) => {
        if (!keyword) return true

        return [
          batch.product_name,
          batch.category,
          batch.batch_number,
          batch.batch_id,
          batch.supplier_name,
        ].some((value) =>
          String(value || '').toLowerCase().includes(keyword)
        )
      })
      .sort(
        (a, b) =>
          String(b.entry_date || '').localeCompare(String(a.entry_date || '')) ||
          String(b.batch_id || '').localeCompare(String(a.batch_id || ''))
      )
  }, [data, query])

  const activeCount = history.filter((batch) => !batch.deleted).length
  const deletedCount = history.length - activeCount
  const totalUnits = history.reduce(
    (total, batch) =>
      batch.deleted ? total : total + Number(batch.initial_stock || 0),
    0
  )

  const visibleRows = history.slice(0, limit)

  const headings = [
    'Tanggal',
    'Produk',
    'Kategori',
    'Batch',
    'Jumlah',
    'Harga satuan',
    'Supplier',
    'Kedaluwarsa',
    'Aksi',
  ]

  const numericHeadings = ['Jumlah', 'Harga satuan', 'Aksi']

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">
            Barang Masuk
          </h2>
          <p className="mb-[22px] mt-[7px] text-sm text-[#788984]">
            Catat barang yang baru masuk lewat tombol di samping dan lihat
            riwayatnya.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-lg border border-[#104b6b] bg-white px-4 py-2.5 text-sm font-bold text-[#104b6b] hover:bg-[#f2f8fb]"
            onClick={() => setFormMode('new')}
          >
            + Produk baru
          </button>

          <button
            type="button"
            className="rounded-lg bg-[#104b6b] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0b3c56]"
            onClick={() => setFormMode('existing')}
          >
            + Produk terdaftar
          </button>
        </div>
      </div>

      {savedBatch && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-[#e7f3ec] px-3.5 py-2.5 text-sm text-[#1d6b52]"
        >
          Barang masuk tercatat dengan batch{' '}
          <b data-testid="saved-batch">{savedBatch}</b>.
        </p>
      )}

      <section className="rounded-[15px] border border-[#e7ece8] bg-white p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-bold">Riwayat barang masuk</h3>
            <p className="mt-1 text-xs text-[#788984]">
              {activeCount.toLocaleString('id-ID')} batch ·{' '}
              {totalUnits.toLocaleString('id-ID')} unit
              {deletedCount > 0 &&
                ` · ${deletedCount.toLocaleString('id-ID')} dihapus`}
            </p>
          </div>

          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE_SIZE)
            }}
            placeholder="Cari produk, batch, atau supplier"
            className="w-full rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2 text-sm text-[#19352e] outline-none focus:border-[#7eae96] sm:w-72"
            aria-label="Cari riwayat barang masuk"
          />
        </div>

        {history.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-[#788984]">
            {query.trim()
              ? 'Tidak ada barang masuk yang cocok dengan pencarian.'
              : 'Belum ada riwayat barang masuk. Klik tombol di atas untuk mencatat.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] table-fixed border-collapse">
              <colgroup>
                {[88, null, 128, 118, 64, 106, 110, 96, 96].map((width, index) => (
                  <col key={index} style={width ? { width: `${width}px` } : undefined} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {headings.map((heading) => (
                    <th
                      key={heading}
                      className={`whitespace-nowrap border-b border-[#e6ece7] px-2 py-2.5 text-[10px] font-bold uppercase tracking-[0.07em] text-[#809089] ${
                        numericHeadings.includes(heading)
                          ? 'text-center'
                          : 'text-left'
                      }`}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {visibleRows.map((batch) => {
                  const strike = batch.deleted ? deletedTextClass : ''
                  const cell = 'border-b border-[#edf0ed] px-2 py-3 text-xs'

                  return (
                    <tr
                      className={batch.deleted ? deletedRowClass : 'hover:bg-[#fafcf9]'}
                      key={batch.barang_masuk_id || batch.batch_id}
                      data-testid="riwayat-barang-masuk"
                    >
                      <td className={`${cell} whitespace-nowrap ${strike}`}>
                        {batch.entry_date ? fmtDate(batch.entry_date) : '—'}
                      </td>

                      <td className={cell}>
                        <b className={`block font-semibold text-[#19352e] ${strike}`}>
                          {batch.product_name}
                        </b>
                        {!batch.deleted && <StatusBadge row={batch} />}
                        <AuditNote row={batch} />
                      </td>

                      <td className={`${cell} whitespace-nowrap ${strike}`}>
                        {batch.category || '—'}
                      </td>

                      <td className={`${cell} whitespace-nowrap ${strike}`}>
                        {batch.batch_number || batch.batch_id}
                      </td>

                      <td className={`${cell} text-center ${strike}`}>
                        {Number(batch.initial_stock || 0).toLocaleString('id-ID')}
                      </td>

                      <td className={`${cell} text-center ${strike}`}>
                        {rp(batch.unit_price || 0)}
                      </td>

                      <td className={`${cell} ${strike}`}>
                        {batch.supplier_name || '—'}
                      </td>

                      <td className={`${cell} whitespace-nowrap ${strike}`}>
                        {batch.expiry_date ? fmtDate(batch.expiry_date) : '—'}
                      </td>

                      <td className={`${cell} text-center`}>
                        {batch.deleted ? (
                          <StatusBadge row={batch} />
                        ) : (
                          <RowActions
                            allowed={canChangeToday(batch, batch.entry_date)}
                            onEdit={() => setEditing(batch)}
                            onDelete={() => setDeleting(batch)}
                          />
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
              <p className="text-xs text-[#788984]">
                Menampilkan {visibleRows.length.toLocaleString('id-ID')} dari{' '}
                {history.length.toLocaleString('id-ID')} batch
              </p>

              {visibleRows.length < history.length && (
                <button
                  type="button"
                  onClick={() => setLimit((current) => current + PAGE_SIZE)}
                  className="rounded-lg border border-[#dfe7e1] px-3.5 py-2 text-xs font-semibold text-[#486158] hover:bg-[#f4f8f4]"
                >
                  Tampilkan lebih banyak
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {editing && (
        <EditReceiptForm
          batch={editing}
          products={products}
          suppliers={suppliers}
          batchNumbers={batchNumbers}
          onClose={() => setEditing(null)}
          onSave={onUpdate}
        />
      )}

      {deleting && (
        <DeleteReceiptDialog
          batch={deleting}
          onClose={() => setDeleting(null)}
          onConfirm={onDelete}
        />
      )}

      {formMode && (
        <ReceiptForm
          products={products}
          suppliers={suppliers}
          batchNumbers={batchNumbers}
          initialMode={formMode}
          onClose={() => setFormMode(null)}
          onSubmit={onSubmit}
          onSaved={setSavedBatch}
          onGoToSuppliers={() => {
            setFormMode(null)
            onGoToSuppliers?.()
          }}
        />
      )}
    </>
  )
}
