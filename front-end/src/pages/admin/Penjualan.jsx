import { useCallback, useEffect, useMemo, useState } from 'react'
import { getSales } from '../../api.js'
import { fmtDate, rp } from '../../util.js'
import { firstOfMonth, today } from './dates.js'
import { inputClass, panelClass, RowStatus } from './components.jsx'
import { AuditNote, deletedRowClass, deletedTextClass } from '../../components/Jejak.jsx'

const PAGE_SIZE = 50

// Halaman Penjualan (admin): hanya melihat riwayat beserta jejak perubahannya.
export default function AdminPenjualan() {
  const [sales, setSales] = useState([])
  const [state, setState] = useState('loading')
  const [from, setFrom] = useState(firstOfMonth)
  const [to, setTo] = useState(today)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)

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
  }, [load])

  const rows = useMemo(() => {
    const keyword = query.trim().toLowerCase()

    return sales.filter(
      (sale) =>
        sale.sold_at >= from &&
        sale.sold_at <= to &&
        (!keyword ||
          [sale.product_name, sale.category, sale.batch_number].some((value) =>
            String(value || '').toLowerCase().includes(keyword)
          ))
    )
  }, [sales, from, to, query])

  const activeRows = rows.filter((sale) => !sale.deleted)
  const deletedCount = rows.length - activeRows.length
  const totalUnits = activeRows.reduce((sum, sale) => sum + sale.quantity, 0)
  const totalRevenue = activeRows.reduce((sum, sale) => sum + sale.total, 0)
  const visibleRows = rows.slice(0, limit)

  const th = 'border-b border-[#e6ece7] px-2.5 py-2.5 text-[10px] font-bold uppercase text-[#809089]'

  return (
    <>
      <div className="mb-[22px]">
        <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">
          Penjualan
        </h2>
        <p className="mt-[7px] text-sm text-[#788984]">
          Periksa penjualan berdasarkan periode, termasuk data yang diubah atau dihapus karyawan.
        </p>
      </div>

      <section className={panelClass}>
        <div className="mb-4">
          <h3 className="text-[15px] font-bold">Riwayat penjualan</h3>
          <p className="mt-1 text-xs text-[#788984]">Pilih periode untuk melihat penjualan.</p>
        </div>

        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl bg-[#f6f8f6] p-3.5">
          <label className="text-xs font-semibold text-[#52685f]">
            Dari tanggal
            <input
              className={`${inputClass} min-w-[155px]`}
              type="date"
              value={from}
              max={to}
              onChange={(event) => {
                setFrom(event.target.value)
                setLimit(PAGE_SIZE)
              }}
            />
          </label>

          <label className="text-xs font-semibold text-[#52685f]">
            Sampai tanggal
            <input
              className={`${inputClass} min-w-[155px]`}
              type="date"
              value={to}
              min={from}
              max={today()}
              onChange={(event) => {
                setTo(event.target.value)
                setLimit(PAGE_SIZE)
              }}
            />
          </label>

          <label className="min-w-[200px] flex-1 text-xs font-semibold text-[#52685f]">
            Cari
            <input
              className={inputClass}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(PAGE_SIZE)
              }}
              placeholder="Cari produk atau batch"
              aria-label="Cari riwayat penjualan"
            />
          </label>

          {state === 'ok' && (
            <p className="w-full text-xs font-semibold text-[#52685f]">
              {activeRows.length} transaksi · {totalUnits.toLocaleString('id-ID')} unit · {rp(totalRevenue)}
              {deletedCount > 0 && ` · ${deletedCount} dihapus`}
            </p>
          )}
        </div>

        {state === 'loading' && (
          <p className="rounded-lg bg-[#f5f8f6] px-3 py-3 text-center text-sm text-[#788984]" role="status">
            Memuat riwayat penjualan…
          </p>
        )}

        {state === 'error' && (
          <div className="rounded-lg bg-[#fbeae7] px-3 py-3 text-center text-sm text-[#a43e32]" role="alert">
            Riwayat penjualan gagal dimuat.{' '}
            <button type="button" className="font-bold underline" onClick={load}>
              Muat ulang
            </button>
          </div>
        )}

        {state === 'ok' && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse">
              <thead className="border-y border-[#edf0ed] text-[#788984]">
                <tr>
                  <th className={`${th} text-left`}>Tanggal</th>
                  <th className={`${th} text-left`}>Produk</th>
                  <th className={`${th} text-left`}>Batch</th>
                  <th className={`${th} text-center`}>Jumlah</th>
                  <th className={`${th} text-center`}>Harga satuan</th>
                  <th className={`${th} text-center`}>Total</th>
                  <th className={`${th} text-left`}>Status</th>
                </tr>
              </thead>

              <tbody>
                {visibleRows.map((sale) => {
                  const strike = sale.deleted ? deletedTextClass : ''
                  const cell = 'border-b border-[#edf0ed] px-2.5 py-3 text-xs'

                  return (
                    <tr
                      key={sale.sale_id}
                      className={sale.deleted ? deletedRowClass : 'hover:bg-[#fafcf9]'}
                      data-testid="admin-penjualan"
                    >
                      <td className={`${cell} ${strike}`}>{fmtDate(sale.sold_at)}</td>
                      <td className={cell}>
                        <b className={`block font-semibold text-[#19352e] ${strike}`}>{sale.product_name}</b>
                        <small className={`text-[#788984] ${strike}`}>{sale.category}</small>
                        <AuditNote row={sale} showCreated />
                      </td>
                      <td className={`${cell} ${strike}`}>{sale.batch_number}</td>
                      <td className={`${cell} text-center ${strike}`}>{sale.quantity}</td>
                      <td className={`${cell} text-center ${strike}`}>{rp(sale.unit_price)}</td>
                      <td className={`${cell} text-center font-semibold ${strike}`}>{rp(sale.total)}</td>
                      <td className={cell}>
                        <RowStatus row={sale} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {rows.length === 0 && (
              <p className="py-8 text-center text-sm text-[#788984]">
                {query.trim()
                  ? 'Tidak ada penjualan yang cocok dengan pencarian.'
                  : 'Tidak ada penjualan pada periode ini.'}
              </p>
            )}

            {visibleRows.length < rows.length && (
              <div className="flex justify-end pt-4">
                <button
                  type="button"
                  onClick={() => setLimit((current) => current + PAGE_SIZE)}
                  className="rounded-lg border border-[#dfe7e1] px-3.5 py-2 text-xs font-semibold text-[#486158] hover:bg-[#f4f8f4]"
                >
                  Tampilkan lebih banyak
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  )
}
