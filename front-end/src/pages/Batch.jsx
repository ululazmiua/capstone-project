
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { dtxt, fmtDate } from '../util.js'
import { usePrediksiPrioritas } from '../prediksiAi.js'

const selectClass =
  'min-w-0 flex-1 rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-[#19352e] outline-none focus:border-[#7eae96] sm:flex-none'

const cellClass = 'border-b border-[#edf0ed] px-2 py-3 align-middle text-xs'
const numericHeadings = ['Stok awal', 'Terjual', 'Stok saat ini']

function AiPill({ priority }) {
  if (!priority) {
    return (
      <span className="inline-flex whitespace-nowrap rounded-full bg-[#edf1ed] px-2.5 py-[5px] text-[11px] font-bold leading-tight text-[#52685f]">
        Bukan prioritas
      </span>
    )
  }

  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#fdecea] px-2.5 py-[5px] text-[11px] font-bold leading-tight text-[#c2412f]">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5" />
        <path d="M12 16.5h.01" />
      </svg>
      Prioritas Dijual
    </span>
  )
}

function SaranPopover({ saran, onClose }) {
  const ref = useRef(null)

  useEffect(() => {
    function handleDown(event) {
      if (
        ref.current &&
        !ref.current.contains(event.target) &&
        !event.target.closest('[data-saran-button]')
      ) {
        onClose()
      }
    }

    function handleKey(event) {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('mousedown', handleDown)
    document.addEventListener('keydown', handleKey)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)

    return () => {
      document.removeEventListener('mousedown', handleDown)
      document.removeEventListener('keydown', handleKey)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const width = 288
  const left = Math.max(
    12,
    Math.min(saran.rect.right - width + 40, window.innerWidth - width - 12)
  )
  const below = saran.rect.bottom + 8
  const top =
    below + 140 > window.innerHeight
      ? Math.max(12, saran.rect.top - 148)
      : below

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Saran tindakan"
      className="fixed z-50 rounded-xl border border-[#e2e8e4] bg-white p-4 text-left shadow-[0_10px_30px_rgba(25,53,46,0.14)]"
      style={{ top, left, width }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup saran"
        className="absolute right-3 top-3 text-[#788984] hover:text-[#19352e]"
      >
        ×
      </button>

      <p className="mb-1 pr-6 text-xs font-bold text-[#19352e]">
        Saran Tindakan:
      </p>

      {saran.loading ? (
        <p className="text-xs text-[#788984]">
          Sedang memproses rekomendasi AI...
        </p>
      ) : (
        <>
          <p className="mb-1 text-xs font-semibold text-[#1f78b4]">
            {saran.action}
          </p>
          <p className="text-xs leading-relaxed text-[#3f544c]">
            {saran.reason}
          </p>
        </>
      )}
    </div>
  )
}

const BATAS_STOK_MENIPIS = 30

export default function Batch({ data = [] }) {
  const [q, setQ] = useState('')
  const [st, setSt] = useState('all')
  const [cat, setCat] = useState('all')
  const [ai, setAi] = useState('all')
  const [low, setLow] = useState(false)
  const [limit, setLimit] = useState(30)
  const [saran, setSaran] = useState(null)

  const closeSaran = useCallback(() => setSaran(null), [])

  const { state: aiState, byBatch, reload: reloadAi } =
    usePrediksiPrioritas()

  const cats = useMemo(
    () => [...new Set(data.map((b) => b.category).filter(Boolean))].sort(),
    [data]
  )

  const lowStock = useMemo(() => {
    const totals = new Map()
    for (const b of data) {
      if (b.status === 'KADALUARSA') continue
      const key = b.product_id ?? b.product_name
      totals.set(key, (totals.get(key) || 0) + Number(b.current_stock || 0))
    }
    return new Set(
      [...totals].filter(([, total]) => total > 0 && total <= BATAS_STOK_MENIPIS).map(([key]) => key)
    )
  }, [data])

  const isLow = useCallback(
    (b) =>
      b.status !== 'KADALUARSA' && Number(b.current_stock) > 0 && lowStock.has(b.product_id ?? b.product_name),
    [lowStock]
  )

  const rows = useMemo(
    () =>
      data
        .filter((b) => st === 'all' || b.status === st)
        .filter((b) => cat === 'all' || b.category === cat)
        .filter((b) => !low || isLow(b))
        .filter((b) => {
          if (ai === 'all') return true

          const result = byBatch.get(String(b.batch_id))

          if (!result) return false

          return ai === 'prioritas'
            ? result.priority_sale_flag
            : !result.priority_sale_flag
        })
        .filter(
          (b) =>
            String(b.product_name ?? '').toLowerCase().includes(q.toLowerCase()) ||
            String(b.batch_number ?? '').toLowerCase().includes(q.toLowerCase())
        )
        .sort(
          (a, b) =>
            Number(a.days_until_expiry ?? 0) -
            Number(b.days_until_expiry ?? 0)
        ),
    [data, q, st, cat, ai, low, isLow, byBatch]
  )

  const showSaranKedaluwarsa = (event, batchId, result) => {
    if (saran?.id === batchId) {
      setSaran(null)
      return
    }

    setSaran({
      id: batchId,
      loading: false,
      action: result.tindakan_label,
      reason: result.alasan || '',
      rect: event.currentTarget.getBoundingClientRect(),
    })
  }

  const handleLihatSaran = async (event, batchId) => {
    if (saran?.id === batchId) {
      setSaran(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()

    setSaran({
      id: batchId,
      loading: true,
      action: '',
      reason: '',
      rect,
    })

    try {
      const response = await axios.post(
        `${(import.meta.env.VITE_API_URL || 'http://127.0.0.1:5000').replace(/\/$/, '')}/api/prediksi/${encodeURIComponent(batchId)}/rekomendasi`,
        {},
        { timeout: 150000 }
      )

      const result = response.data?.data

      if (!response.data?.success || !result) {
        throw new Error(
          response.data?.message || 'Rekomendasi tidak berhasil diperoleh.'
        )
      }

      const action =
        result.tindakan_label ||
        result.recommendation ||
        result.tindakan ||
        'Rekomendasi belum tersedia'

      const actionText =
        result.tindakan === 'diskon' && result.diskon_persen
          ? `${action} ${result.diskon_persen}%`
          : action

      setSaran((current) => {
        if (current?.id !== batchId) return current

        return {
          ...current,
          loading: false,
          action: actionText,
          reason:
            result.alasan ||
            result.reason ||
            'Tidak ada penjelasan tambahan dari AI.',
        }
      })
    } catch (error) {
      console.error('Gagal mengambil rekomendasi:', error.response?.data || error)

      setSaran((current) => {
        if (current?.id !== batchId) return current

        return {
          ...current,
          loading: false,
          action: 'Rekomendasi gagal dimuat',
          reason:
            error.response?.data?.message ||
            error.message ||
            'Terjadi kesalahan saat menghubungi server AI.',
        }
      })
    }
  }

  const resetLimit = () => setLimit(30)

  return (
    <>
      <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">
        Stok &amp; Batch
      </h2>

      <p className="mb-[22px] mt-[7px] text-sm text-[#788984]">
        Diurutkan dari yang paling dekat kedaluwarsa
      </p>

      <div className="mb-3.5 flex flex-wrap gap-2">
        <input
          className="w-full min-w-0 rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-[#19352e] outline-none transition placeholder:text-[#9aa7a1] focus:border-[#7eae96] focus:shadow-[0_0_0_3px_rgba(23,115,91,0.1)] sm:w-[300px]"
          type="search"
          placeholder="Cari produk atau batch"
          aria-label="Cari produk atau batch"
          value={q}
          onChange={(event) => {
            setQ(event.target.value)
            resetLimit()
          }}
        />

        <select
          className={selectClass}
          aria-label="Filter masa kedaluwarsa"
          value={st}
          onChange={(event) => {
            setSt(event.target.value)
            resetLimit()
          }}
        >
          <option value="all">Semua masa simpan</option>
          <option value="KADALUARSA">Kedaluwarsa</option>
          <option value="KRITIS">Kritis (≤ 30 hari)</option>
          <option value="WASPADA">Waspada (31–90 hari)</option>
          <option value="AMAN">Aman</option>
        </select>

        <select
          className={selectClass}
          aria-label="Filter kategori"
          value={cat}
          onChange={(event) => {
            setCat(event.target.value)
            resetLimit()
          }}
        >
          <option value="all">Semua kategori</option>
          {cats.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>

        <select
          className={selectClass}
          aria-label="Filter prioritas"
          value={ai}
          onChange={(event) => {
            setAi(event.target.value)
            resetLimit()
          }}
        >
          <option value="all">Semua prioritas</option>
          <option value="prioritas">Prioritas</option>
          <option value="bukan">Bukan prioritas</option>
        </select>

        <button
          type="button"
          aria-pressed={low}
          onClick={() => {
            setLow((value) => !value)
            resetLimit()
          }}
          className={`w-full whitespace-nowrap rounded-[10px] border px-3.5 py-2.5 text-sm font-semibold transition sm:w-auto ${
            low ? 'border-[#e0a63a] bg-[#fff4dc] text-[#8a5a00]' : 'border-[#dfe7e1] bg-white text-[#52685f] hover:border-[#e0a63a]'
          }`}
        >
          Stok menipis ({lowStock.size})
        </button>
      </div>

      {aiState === 'error' && (
        <div className="mb-3 rounded-lg bg-[#fbeae7] px-3 py-3 text-sm text-[#a43e32]" role="alert">
          Status prioritas dari model AI belum bisa ditampilkan.{' '}
          <button
            type="button"
            className="font-bold underline"
            onClick={reloadAi}
          >
            Coba lagi
          </button>
        </div>
      )}

      <div className="mb-3 overflow-x-auto rounded-[15px] border border-[#e7ece8] bg-white px-3.5 pb-3.5 pt-2 shadow-[0_4px_16px_rgba(29,56,44,0.025)]">
        {rows.length === 0 ? (
          <p className="px-5 py-7 text-center text-[#788984]">
            Tidak ada batch yang cocok. Ubah kata kunci atau filter.
          </p>
        ) : (
          <table className="w-full min-w-[1040px] table-fixed border-collapse">
            <colgroup>
              <col />
              {[105, 115, 75, 70, 95, 95, 100, 128, 98].map((lebar, i) => (
                <col key={i} style={{ width: `${lebar}px` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                {[
                  'Produk',
                  'Kategori',
                  'Batch',
                  'Stok awal',
                  'Terjual',
                  'Stok saat ini',
                  'Kedaluwarsa',
                  'Sisa hari',
                  'Status',
                  'Rekomendasi',
                ].map((heading) => (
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
              {rows.slice(0, limit).map((b) => {
                const result = byBatch.get(String(b.batch_id))
                const expired =
                  b.status === 'KADALUARSA' ||
                  Number(b.days_until_expiry) < 0

                return (
                  <tr className="hover:bg-[#fafcf9]" key={b.batch_id}>
                    <td className={cellClass}>
                      <b className="text-xs font-semibold">
                        {b.product_name}
                      </b>
                    </td>

                    <td className={`${cellClass} whitespace-nowrap`}>{b.category}</td>
                    <td className={`${cellClass} whitespace-nowrap`}>
                      {b.batch_number}
                    </td>
                    <td className={`${cellClass} text-center`}>
                      {b.initial_stock}
                    </td>
                    <td className={`${cellClass} text-center`}>
                      {b.quantity_sold}
                    </td>
                    <td className={`${cellClass} text-center`}>
                      {b.current_stock}
                    </td>
                    <td className={`${cellClass} whitespace-nowrap`}>
                      {fmtDate(b.expiry_date)}
                    </td>
                    <td className={`${cellClass} whitespace-nowrap`}>
                      {dtxt(b.days_until_expiry)}
                    </td>

                    <td className={cellClass}>
                      {result ? (
                        <AiPill priority={result.priority_sale_flag} />
                      ) : (
                        <span className="text-[#9aa7a1]">
                          {aiState === 'loading' ? '…' : '–'}
                        </span>
                      )}
                    </td>

                    <td className={cellClass}>
                      {result && (!expired || result.tindakan_label) ? (
                        <button
                          type="button"
                          data-saran-button
                          aria-expanded={saran?.id === b.batch_id}
                          disabled={saran?.id === b.batch_id && saran.loading}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#1f78b4] px-2.5 py-[5px] text-[11px] font-semibold text-white hover:bg-[#19689c] disabled:opacity-60"
                          onClick={(event) =>
                            expired
                              ? showSaranKedaluwarsa(event, b.batch_id, result)
                              : handleLihatSaran(event, b.batch_id)
                          }
                        >
                          {saran?.id === b.batch_id && saran.loading
                            ? 'Memproses...'
                            : 'Lihat Saran'}
                        </button>
                      ) : (
                        <span className="text-[#9aa7a1]">–</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {rows.length > limit && (
          <p className="my-4 text-center">
            <button
              type="button"
              className="rounded-lg border border-[#dfe7e1] bg-white px-3.5 py-2.5 font-bold text-[#486158] hover:border-[#b9d2c2] hover:bg-[#f4f8f4]"
              onClick={() => setLimit((current) => current + 30)}
            >
              Tampilkan 30 lagi
            </button>
          </p>
        )}
      </div>

      {saran && (
        <SaranPopover saran={saran} onClose={closeSaran} />
      )}
    </>
  )
}
