import { useMemo, useState } from 'react'
import { rp, dtxt, fmtDate } from '../util.js'
import { usePrediksiPrioritas } from '../prediksiAi.js'

const selectClass =
  'min-w-0 flex-1 rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-[#19352e] outline-none focus:border-[#7eae96] sm:flex-none'

const cellClass = 'border-b border-[#edf0ed] px-2 py-3 align-middle text-xs'

// Kolom angka ditampilkan rata tengah
const numericHeadings = ['Stok awal', 'Terjual', 'Stok saat ini', 'Akurasi']

function AiPill({ priority }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-[5px] text-[11px] font-bold leading-tight ${
        priority ? 'bg-[#fff2dc] text-[#a76b1e]' : 'bg-[#edf1ed] text-[#52685f]'
      }`}
    >
      {priority ? 'Prioritas' : 'Bukan prioritas'}
    </span>
  )
}

export default function Batch({ data = [] }) {
  const [q, setQ] = useState('')
  const [st, setSt] = useState('all')
  const [cat, setCat] = useState('all')
  const [ai, setAi] = useState('all')
  const [limit, setLimit] = useState(30)
  const { state: aiState, byBatch } = usePrediksiPrioritas(data)

  const cats = useMemo(
    () => [...new Set(data.map((b) => b.category).filter(Boolean))].sort(),
    [data]
  )

  const rows = useMemo(
    () =>
      data
        .filter((b) => st === 'all' || b.status === st)
        .filter((b) => cat === 'all' || b.category === cat)
        .filter((b) => {
          if (ai === 'all') return true
          const result = byBatch.get(String(b.batch_id))
          if (!result) return false
          return ai === 'prioritas' ? result.priority_sale_flag : !result.priority_sale_flag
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
    [data, q, st, cat, ai, byBatch]
  )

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
          <option value="all">Semua kedaluwarsa</option>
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
      </div>

      <div className="mb-3 overflow-x-auto rounded-[15px] border border-[#e7ece8] bg-white px-3.5 pb-3.5 pt-2 shadow-[0_4px_16px_rgba(29,56,44,0.025)]">
        {rows.length === 0 ? (
          <p className="px-5 py-7 text-center text-[#788984]">
            Tidak ada batch yang cocok. Ubah kata kunci atau filter.
          </p>
        ) : (
          <table className="w-full min-w-[900px] border-collapse">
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
                  'Akurasi',
                ].map((heading) => (
                  <th
                    key={heading}
                    className={`border-b border-[#e6ece7] px-2 py-2.5 text-[10px] font-bold uppercase tracking-[0.07em] text-[#809089] ${
                      numericHeadings.includes(heading) ? 'text-center' : 'text-left'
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

                return (
                  <tr className="hover:bg-[#fafcf9]" key={b.batch_id}>
                    <td className={cellClass}>
                      <b className="text-xs font-semibold">{b.product_name}</b>
                    </td>
                    <td className={cellClass}>{b.category}</td>
                    <td className={cellClass}>{b.batch_number}</td>
                    <td className={`${cellClass} text-center`}>{b.initial_stock}</td>
                    <td className={`${cellClass} text-center`}>{b.quantity_sold}</td>
                    <td className={`${cellClass} text-center`}>{b.current_stock}</td>
                    <td className={`${cellClass} whitespace-nowrap`}>{fmtDate(b.expiry_date)}</td>
                    <td className={`${cellClass} whitespace-nowrap`}>{dtxt(b.days_until_expiry)}</td>
                    <td className={cellClass}>
                      {result ? (
                        <AiPill priority={result.priority_sale_flag} />
                      ) : (
                        <span className="text-[#9aa7a1]">{aiState === 'loading' ? '…' : '–'}</span>
                      )}
                    </td>
                    <td className={`${cellClass} text-center font-semibold`}>
                      {result ? `${Math.round(Number(result.probability) * 100)}%` : <span className="font-normal text-[#9aa7a1]">–</span>}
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

      <p className="mb-5 text-xs text-[#788984]">
        Akurasi adalah tingkat keyakinan model terhadap status prioritas batch tersebut, bukan
        kepastian bahwa produk akan terjual. Batch yang sudah kedaluwarsa atau stoknya habis
        tidak diprediksi (ditandai –).
      </p>
    </>
  )
}
