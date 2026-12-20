import { useMemo, useState } from 'react'
import { fmtDate, rp } from '../../util.js'
import { firstOfMonth, today } from './dates.js'
import { inputClass, panelClass, RowStatus } from './components.jsx'
import { AuditNote, deletedRowClass, deletedTextClass } from '../../components/Jejak.jsx'

const PAGE_SIZE = 50

// Halaman Barang Masuk (admin): hanya melihat riwayat beserta jejak perubahannya.
export default function AdminBarangMasuk({ data = [] }) {
  const safeData = useMemo(() => (Array.isArray(data) ? data : []), [data])

  const [receiptFrom, setReceiptFrom] = useState(firstOfMonth)
  const [receiptTo, setReceiptTo] = useState(today)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)

  const periodReceiptBatches = useMemo(() => {
    const keyword = query.trim().toLowerCase()

    return safeData
      .filter(
        (batch) =>
          batch.entry_date >= receiptFrom &&
          batch.entry_date <= receiptTo &&
          (!keyword ||
            [batch.product_name, batch.category, batch.batch_number, batch.supplier_name].some((value) =>
              String(value || '').toLowerCase().includes(keyword)
            ))
      )
      .sort(
        (a, b) =>
          b.entry_date.localeCompare(a.entry_date) ||
          Number(b.barang_masuk_id || 0) - Number(a.barang_masuk_id || 0)
      )
  }, [safeData, receiptFrom, receiptTo, query])

  const activeBatches = periodReceiptBatches.filter((batch) => !batch.deleted)
  const deletedCount = periodReceiptBatches.length - activeBatches.length
  const periodReceivedUnits = activeBatches.reduce(
    (total, batch) => total + Number(batch.initial_stock || 0),
    0
  )
  const visibleRows = periodReceiptBatches.slice(0, limit)

  const th = 'whitespace-nowrap border-b border-[#e6ece7] px-2 py-2.5 text-[10px] font-bold uppercase tracking-[0.07em] text-[#809089]'

  return (
    <>
      <div className="mb-[22px]">
        <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">
          Barang Masuk
        </h2>
        <p className="mt-[7px] text-sm text-[#788984]">
          Periksa barang masuk berdasarkan periode, termasuk data yang diubah atau dihapus karyawan.
        </p>
      </div>

      <section className={panelClass}>
        <div className="mb-4">
          <h3 className="text-[15px] font-bold">
            Riwayat barang masuk
          </h3>
          <p className="mt-1 text-xs text-[#788984]">
            Pilih periode untuk melihat barang masuk.
          </p>
        </div>

        <div className="mb-5 flex flex-wrap items-end gap-3 rounded-xl bg-[#f6f8f6] p-3.5">
          <label className="text-xs font-semibold text-[#52685f]">
            Dari tanggal
            <input
              className={`${inputClass} min-w-[155px]`}
              type="date"
              value={receiptFrom}
              max={receiptTo}
              onChange={(event) => {
                setReceiptFrom(event.target.value)
                setLimit(PAGE_SIZE)
              }}
            />
          </label>

          <label className="text-xs font-semibold text-[#52685f]">
            Sampai tanggal
            <input
              className={`${inputClass} min-w-[155px]`}
              type="date"
              value={receiptTo}
              min={receiptFrom}
              max={today()}
              onChange={(event) => {
                setReceiptTo(event.target.value)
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
              placeholder="Cari produk, batch, atau supplier"
              aria-label="Cari riwayat barang masuk"
            />
          </label>

          <p className="w-full text-xs font-semibold text-[#52685f]">
            {activeBatches.length} batch ·{' '}
            {periodReceivedUnits.toLocaleString('id-ID')} unit
            {deletedCount > 0 && ` · ${deletedCount} dihapus`}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] table-fixed border-collapse">
            <colgroup>
              {[88, null, 128, 118, 64, 108, 120, 96, 84].map((width, index) => (
                <col key={index} style={width ? { width: `${width}px` } : undefined} />
              ))}
            </colgroup>
            <thead className="border-y border-[#edf0ed] text-[#788984]">
              <tr>
                <th className={`${th} text-left`}>Tanggal</th>
                <th className={`${th} text-left`}>Produk</th>
                <th className={`${th} text-left`}>Kategori</th>
                <th className={`${th} text-left`}>Batch</th>
                <th className={`${th} text-center`}>Jumlah</th>
                <th className={`${th} text-center`}>Harga satuan</th>
                <th className={`${th} text-left`}>Supplier</th>
                <th className={`${th} text-left`}>Kedaluwarsa</th>
                <th className={`${th} text-left`}>Status</th>
              </tr>
            </thead>

            <tbody>
              {visibleRows.map((batch) => {
                const strike = batch.deleted ? deletedTextClass : ''
                const cell = 'border-b border-[#edf0ed] px-2 py-3 text-xs'

                return (
                  <tr
                    key={batch.barang_masuk_id || batch.batch_id}
                    className={batch.deleted ? deletedRowClass : 'hover:bg-[#fafcf9]'}
                    data-testid="admin-barang-masuk"
                  >
                    <td className={`${cell} whitespace-nowrap ${strike}`}>
                      {batch.entry_date ? fmtDate(batch.entry_date) : '—'}
                    </td>
                    <td className={cell}>
                      <b className={`block font-semibold text-[#19352e] ${strike}`}>
                        {batch.product_name}
                      </b>
                      <AuditNote row={batch} showCreated />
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
                    <td className={cell}>
                      <RowStatus row={batch} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {periodReceiptBatches.length === 0 && (
            <p className="py-8 text-center text-sm text-[#788984]">
              {query.trim()
                ? 'Tidak ada barang masuk yang cocok dengan pencarian.'
                : 'Tidak ada data barang masuk pada periode ini.'}
            </p>
          )}

          {visibleRows.length < periodReceiptBatches.length && (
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
      </section>
    </>
  )
}
