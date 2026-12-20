import { fmtDate, rp } from '../util.js'

// Bagian bersama untuk riwayat barang masuk dan penjualan:
// aturan ubah/hapus di hari yang sama, label "Diubah"/"Dihapus", dan jejak perubahannya.

const pad = (number) => String(number).padStart(2, '0')

export function todayLocal() {
  const date = new Date()
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// Tanggal kalender lokal dari "YYYY-MM-DD" atau waktu ISO dari server.
export function localDateOf(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text

  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function fmtDateTime(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return fmtDate(text)

  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return ''

  return `${fmtDate(localDateOf(text))} ${pad(date.getHours())}.${pad(date.getMinutes())}`
}

// Data hanya bisa diubah atau dihapus pada hari data itu dicatat (sampai pukul 23.59).
export function canChangeToday(row, fallbackDate) {
  if (!row || row.deleted) return false
  return localDateOf(row.created_at || fallbackDate) === todayLocal()
}

const FIELD_LABELS = {
  product_name: 'Produk',
  category: 'Kategori',
  batch_number: 'Batch',
  batch: 'Batch',
  quantity: 'Jumlah',
  current_stock: 'Jumlah',
  initial_stock: 'Jumlah',
  unit_price: 'Harga satuan',
  total: 'Total',
  expiry_date: 'Kedaluwarsa',
  supplier: 'Supplier',
  supplier_name: 'Supplier',
}

function formatValue(field, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (field === 'unit_price' || field === 'total') return rp(value)
  if (field === 'expiry_date') return fmtDate(String(value).slice(0, 10))
  return String(value)
}

export function changeText(change) {
  const label = FIELD_LABELS[change.field] || change.field
  return `${label}: ${formatValue(change.field, change.old_value)} → ${formatValue(change.field, change.new_value)}`
}

export const deletedRowClass = 'bg-[#fdf0ee] hover:bg-[#fdf0ee]'
export const deletedTextClass = 'text-[#a43e32] line-through decoration-[#a43e32]/60'

export function StatusBadge({ row }) {
  if (row.deleted) {
    return (
      <span className="inline-block whitespace-nowrap rounded-full bg-[#a43e32] px-2.5 py-0.5 text-[11px] font-bold text-white">
        Dihapus
      </span>
    )
  }

  if (row.edits?.length) {
    return (
      <span className="inline-block whitespace-nowrap rounded-full bg-[#fff5df] px-2.5 py-0.5 text-[11px] font-bold text-[#8a641f]">
        Diubah{row.edits.length > 1 ? ` ${row.edits.length}x` : ''}
      </span>
    )
  }

  return null
}

// Catatan kecil di bawah nama produk: siapa yang mencatat, mengubah, dan menghapus.
export function AuditNote({ row, showCreated = false }) {
  const lines = []

  if (showCreated && (row.created_by_name || row.created_at)) {
    lines.push(
      <span key="created" className="block">
        Dicatat{row.created_by_name ? ` oleh ${row.created_by_name}` : ''}
        {row.created_at ? ` · ${fmtDateTime(row.created_at)}` : ''}
      </span>
    )
  }

  row.edits?.forEach((edit, index) => {
    lines.push(
      <span key={`edit-${index}`} className="block text-[#8a641f]">
        Diubah{edit.edited_by_name ? ` oleh ${edit.edited_by_name}` : ''}
        {edit.edited_at ? ` · ${fmtDateTime(edit.edited_at)}` : ''}
        {edit.changes.length > 0 && (
          <span className="block text-[#6f5a2c]">
            {edit.changes.map(changeText).join(' · ')}
          </span>
        )}
      </span>
    )
  })

  if (row.deleted) {
    lines.push(
      <span key="deleted" className="block font-semibold text-[#a43e32]">
        Dihapus{row.deleted_by_name ? ` oleh ${row.deleted_by_name}` : ''}
        {row.deleted_at ? ` · ${fmtDateTime(row.deleted_at)}` : ''}
      </span>
    )
  }

  if (!lines.length) return null

  return <span className="mt-1 block text-[11px] font-normal leading-relaxed text-[#788984]">{lines}</span>
}

// Kotak konfirmasi/pesan sederhana di tengah layar.
export function Dialog({ title, children, onClose, busy = false, labelledBy, wide = false }) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[#102d3d]/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        className={`my-auto w-full ${wide ? 'max-w-2xl' : 'max-w-lg'} rounded-2xl bg-white p-5 shadow-2xl sm:p-7`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <h3 id={labelledBy} className="text-lg font-bold text-[#19352e]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg px-2 py-1 text-xl leading-none text-[#788984] hover:bg-[#f3f6f3] disabled:opacity-50"
            aria-label="Tutup"
          >
            ×
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

export function RowActions({ allowed, onEdit, onDelete }) {
  if (!allowed) {
    return (
      <span className="whitespace-nowrap text-[11px] text-[#9aa7a1]" title="Data hanya bisa diubah pada hari dicatat">
        Terkunci
      </span>
    )
  }

  return (
    <span className="flex items-center justify-center gap-1">
      <button
        type="button"
        onClick={onEdit}
        title="Ubah"
        aria-label="Ubah"
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#14799c] hover:bg-[#e8f4f8]"
      >
        <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3z" />
          <path d="m13.5 6.5 3 3" />
        </svg>
      </button>
      <span className="text-[#d5ddd8]" aria-hidden="true">
        |
      </span>
      <button
        type="button"
        onClick={onDelete}
        title="Hapus"
        aria-label="Hapus"
        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#a43e32] hover:bg-[#fbeae7]"
      >
        <svg className="h-[17px] w-[17px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 7h16" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12" />
          <path d="M9 7V4h6v3" />
        </svg>
      </button>
    </span>
  )
}
