import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getSales } from '../api.js'
import {
  PERIODS,
  buildStockSummary,
  formatNumber,
  formatRupiahShort,
  niceScale,
  periodRange,
  productRanking,
  salesSeries,
  todayText,
} from '../dashboardData.js'

const selectClass =
  'min-w-0 rounded-[10px] border border-[#dfe7e1] bg-white px-3 py-2.5 text-[#19352e] outline-none focus:border-[#7eae96]'

const panelClass =
  'min-w-0 rounded-[15px] border border-[#e7ece8] bg-white p-4 shadow-[0_4px_16px_rgba(29,56,44,0.025)] sm:p-5'

const headingClass = 'text-[15px] font-bold tracking-[-0.015em] text-[#19352e]'

const MODES = [
  ['harian', 'Harian'],
  ['mingguan', 'Mingguan'],
  ['bulanan', 'Bulanan'],
]

const TONES = {
  red: 'bg-[#fbeae7] text-[#a43e32]',
  orange: 'bg-[#ffedd5] text-[#b4440c]',
  amber: 'bg-[#fff2dc] text-[#8f5a14]',
  blue: 'bg-[#e4f1f7] text-[#104b6b]',
}

function StatCard({ title, value, unit, note, tone }) {
  return (
    <div className={`rounded-[15px] px-4 py-4 ${TONES[tone]}`}>
      <p className="text-xs font-bold">{title}</p>
      <p className="mt-2 text-[26px] font-bold leading-none tracking-[-0.03em]">
        {value}
        {unit && <span className="ml-1 text-xs font-semibold">{unit}</span>}
      </p>
      <p className="mt-2 text-xs opacity-80">{note}</p>
    </div>
  )
}

function useWidth(ref) {
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element) return undefined

    const update = () => setWidth(element.clientWidth)
    update()

    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  return width
}

// Grafik garis: sumbu X = waktu, sumbu Y = unit terjual (mulai dari 0).
function LineChart({ points, label }) {
  const box = useRef(null)
  const width = useWidth(box)
  const [hover, setHover] = useState(null)

  const height = 250
  const pad = { top: 14, right: 24, bottom: 30, left: 44 }
  const w = Math.max(width, 280)
  const innerW = w - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom

  const peak = Math.max(0, ...points.map((point) => point.value))
  const { max, step } = niceScale(peak)
  const ticks = []
  for (let v = 0; v <= max; v += step) ticks.push(v)

  const x = (index) =>
    pad.left + (points.length > 1 ? (innerW * index) / (points.length - 1) : innerW / 2)
  const y = (value) => pad.top + innerH - (value / max) * innerH

  const line = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`)
    .join(' ')
  const area = points.length
    ? `${line} L${x(points.length - 1).toFixed(1)} ${y(0)} L${x(0).toFixed(1)} ${y(0)} Z`
    : ''
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 44))))

  const onMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = (event.clientX - rect.left - pad.left) / innerW
    const index = Math.round(ratio * (points.length - 1))
    setHover(Math.min(points.length - 1, Math.max(0, index)))
  }

  const active = hover !== null ? points[hover] : null

  return (
    <div ref={box} className="relative" role="img" aria-label={label}>
      {width > 0 && (
        <svg
          width={w}
          height={height}
          className="block"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={pad.left} x2={w - pad.right} y1={y(tick)} y2={y(tick)} stroke="#edf0ed" />
              <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" fontSize="11" fill="#788984">
                {formatNumber(tick)}
              </text>
            </g>
          ))}
          <path d={area} fill="#e4f1f7" opacity="0.7" />
          <path d={line} fill="none" stroke="#104b6b" strokeWidth="2" strokeLinejoin="round" />
          {points.length <= 40 &&
            points.map((point, index) => (
              <circle key={point.key} cx={x(index)} cy={y(point.value)} r="3" fill="#104b6b" />
            ))}
          {points.map((point, index) =>
            index % labelEvery === 0 ? (
              <text
                key={point.key}
                x={x(index)}
                y={height - 9}
                textAnchor="middle"
                fontSize="11"
                fill="#788984"
              >
                {point.label}
              </text>
            ) : null
          )}
          {active && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={y(0)} stroke="#b9d2c2" strokeDasharray="3 3" />
              <circle cx={x(hover)} cy={y(active.value)} r="5" fill="#fff" stroke="#104b6b" strokeWidth="2" />
            </g>
          )}
        </svg>
      )}
      {active && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-[#e7ece8] bg-white px-2.5 py-1.5 text-xs shadow-[0_4px_16px_rgba(29,56,44,0.12)]"
          style={{ left: Math.min(Math.max(x(hover) - 62, 0), Math.max(0, w - 136)) }}
        >
          <p className="font-bold text-[#19352e]">{active.full}</p>
          <p className="text-[#52685f]">{formatNumber(active.value)} unit terjual</p>
        </div>
      )}
    </div>
  )
}

// Bar chart horizontal: nama di kiri, batang di tengah, angka di ujung batang.
function HBars({ items, color }) {
  const peak = Math.max(0, ...items.map((item) => item.value))

  return (
    <ul className="flex flex-1 flex-col justify-around gap-3">
      {items.map((item) => (
        <li
          key={item.key}
          title={item.tip}
          className="grid grid-cols-1 gap-1 sm:grid-cols-[minmax(0,44%)_minmax(0,1fr)] sm:items-center sm:gap-3"
        >
          <span className="truncate text-xs font-semibold text-[#19352e]">{item.label}</span>
          <span className="flex items-center gap-2">
            <span
              className="h-5 flex-none rounded-md"
              style={{
                width: `${peak > 0 && item.value > 0 ? Math.max(1.5, (item.value / peak) * 62) : 0}%`,
                background: color,
              }}
            />
            <span className="whitespace-nowrap text-xs font-bold text-[#486158]">{item.text}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

const emptyClass = 'rounded-lg bg-[#f5f8f6] px-3 py-6 text-center text-sm text-[#788984]'

export default function Dashboard({ data = [], state = 'ok' }) {
  const today = useMemo(() => todayText(), [])
  const [category, setCategory] = useState('all')
  const [period, setPeriod] = useState('6m')
  const [mode, setMode] = useState('bulanan')
  const [sales, setSales] = useState([])
  const [salesState, setSalesState] = useState('loading')

  useEffect(() => {
    let active = true

    getSales()
      .then((rows) => {
        if (!active) return
        setSales(rows.filter((sale) => !sale.deleted))
        setSalesState('ok')
      })
      .catch(() => {
        if (active) setSalesState('error')
      })

    return () => {
      active = false
    }
  }, [])

  const categories = useMemo(
    () => [...new Set(data.map((batch) => batch.category).filter(Boolean))].sort(),
    [data]
  )

  const stock = useMemo(() => buildStockSummary(data, today, category), [data, today, category])
  const range = useMemo(() => periodRange(period, today, sales), [period, today, sales])
  const series = useMemo(() => salesSeries(sales, range, mode, category), [sales, range, mode, category])
  const ranking = useMemo(() => productRanking(sales, range, category, 5), [sales, range, category])
  const periodLabel = PERIODS.find((item) => item.value === period)?.label || ''
  const totalSold = series.reduce((total, point) => total + point.value, 0)

  const heading = (
    <div>
      <h2 className="text-[22px] font-bold leading-tight tracking-[-0.04em] sm:text-[28px]">
        Dashboard
      </h2>
      <p className="mt-[7px] text-sm text-[#788984]">
        Pantau stok yang perlu diperhatikan dan ringkasan penjualan.
      </p>
    </div>
  )

  if (state === 'loading' && data.length === 0) {
    return (
      <>
        {heading}
        <p className={`${emptyClass} mt-5`} role="status">Memuat data…</p>
      </>
    )
  }

  if (state === 'error') {
    return (
      <>
        {heading}
        <p className={`${emptyClass} mt-5`} role="alert">
          Data stok gagal dimuat. Pastikan server berjalan, lalu muat ulang halaman.
        </p>
      </>
    )
  }

  const { cards } = stock
  const salesMessage =
    salesState === 'loading'
      ? 'Memuat data penjualan…'
      : salesState === 'error'
        ? 'Data penjualan gagal dimuat. Muat ulang halaman untuk mencoba lagi.'
        : ''

  return (
    <>
      <div className="mb-[22px] flex flex-wrap items-start justify-between gap-3">
        {heading}
        <div className="flex flex-wrap gap-2">
          <select
            className={selectClass}
            aria-label="Filter kategori"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="all">Semua kategori</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            aria-label="Filter periode"
            value={period}
            onChange={(event) => setPeriod(event.target.value)}
          >
            {PERIODS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 min-[520px]:grid-cols-2 xl:grid-cols-4">
        <StatCard
          tone="red"
          title="Sudah kedaluwarsa"
          value={formatNumber(cards.expired.stock)}
          unit="unit"
          note={`${formatNumber(cards.expired.batches)} batch · ${formatRupiahShort(cards.expired.value)}`}
        />
        <StatCard
          tone="orange"
          title="Kedaluwarsa 0-30 hari"
          value={formatNumber(cards.within30.stock)}
          unit="unit"
          note={`${formatNumber(cards.within30.batches)} batch`}
        />
        <StatCard
          tone="amber"
          title="Kedaluwarsa 31-60 hari"
          value={formatNumber(cards.within60.stock)}
          unit="unit"
          note={`${formatNumber(cards.within60.batches)} batch`}
        />
        <StatCard
          tone="blue"
          title="Nilai stok berisiko"
          value={formatRupiahShort(cards.risk.value)}
          note={`Diperkirakan tidak habis: ${formatNumber(Math.round(cards.risk.expectedLeft))} unit`}
        />
      </div>

      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <section className={panelClass} aria-label="Ringkasan penjualan">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={headingClass}>Ringkasan penjualan</h3>
              <p className="mt-0.5 text-xs text-[#788984]">{periodLabel}</p>
            </div>
            <div
              className="inline-flex rounded-[10px] border border-[#dfe7e1] bg-[#f5f8f6] p-0.5"
              role="group"
              aria-label="Pengelompokan penjualan"
            >
              {MODES.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    mode === value
                      ? 'bg-white text-[#104b6b] shadow-sm'
                      : 'text-[#788984] hover:text-[#104b6b]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {salesMessage ? (
            <p className={emptyClass} role="status">{salesMessage}</p>
          ) : totalSold === 0 ? (
            <p className={emptyClass}>Belum ada penjualan pada periode ini.</p>
          ) : (
            <LineChart
              points={series}
              label={`Grafik unit terjual, ${periodLabel}, ${mode}`}
            />
          )}
        </section>

        <section className={`${panelClass} flex flex-col`} aria-label="Peringkat produk">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={headingClass}>Peringkat produk</h3>
              <p className="mt-0.5 text-xs text-[#788984]">{periodLabel}, unit terjual per hari</p>
            </div>
            <span className="rounded-lg bg-[#e4f1f7] px-3 py-1.5 text-xs font-bold text-[#104b6b]">
              Terlaris
            </span>
          </div>
          {salesMessage ? (
            <p className={emptyClass} role="status">{salesMessage}</p>
          ) : ranking.length === 0 ? (
            <p className={emptyClass}>Belum ada penjualan pada periode ini.</p>
          ) : (
            <HBars
              color="#17735b"
              items={ranking.map((item) => ({
                key: item.key,
                label: item.name,
                value: item.perDay,
                text: `${formatNumber(item.perDay, 2)}/hari`,
                tip: `${item.name}: ${formatNumber(item.total)} unit dalam ${formatNumber(range.days)} hari`,
              }))}
            />
          )}
        </section>
      </div>

      <div className="mb-5 grid gap-4 xl:grid-cols-2">
        <section className={panelClass} aria-label="Perlu diperhatikan">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={headingClass}>Perlu diperhatikan</h3>
              <p className="mt-0.5 text-xs text-[#788984]">Batch yang kedaluwarsa dalam 30 hari</p>
            </div>
            <Link
              to="../stok-batch"
              className="text-xs font-bold text-[#104b6b] hover:underline"
            >
              Lihat semua
            </Link>
          </div>
          {stock.attention.length === 0 ? (
            <p className={emptyClass}>Tidak ada batch yang kedaluwarsa dalam 30 hari.</p>
          ) : (
            <div className="sm:overflow-x-auto">
              <table className="block w-full border-collapse sm:table sm:min-w-[400px]">
                <thead className="hidden sm:table-header-group">
                  <tr>
                    {['Produk', 'Batch', 'Stok', 'Kedaluwarsa'].map((heading) => (
                      <th
                        key={heading}
                        className={`border-b border-[#e6ece7] px-2 py-2.5 text-[10px] font-bold uppercase tracking-[0.07em] text-[#809089] ${
                          heading === 'Stok' ? 'text-center' : 'text-left'
                        }`}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {stock.attention.map((row) => (
                    <tr
                      key={row.batch_id ?? row.batch_number}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-b border-[#edf0ed] py-3 last:border-b-0 hover:bg-[#fafcf9] sm:table-row sm:border-b-0"
                    >
                      <td className="col-start-1 row-start-1 min-w-0 text-xs sm:table-cell sm:border-b sm:border-[#edf0ed] sm:px-2 sm:py-3 sm:align-middle">
                        <b className="text-xs font-semibold">{row.product_name}</b>
                      </td>
                      <td className="col-start-1 row-start-2 whitespace-nowrap text-[11px] text-[#788984] sm:table-cell sm:border-b sm:border-[#edf0ed] sm:px-2 sm:py-3 sm:align-middle sm:text-xs sm:text-inherit">
                        {row.batch_number}
                      </td>
                      <td className="col-start-2 row-start-2 text-right text-[11px] text-[#788984] before:content-['Stok_'] sm:table-cell sm:border-b sm:border-[#edf0ed] sm:px-2 sm:py-3 sm:text-center sm:align-middle sm:text-xs sm:text-inherit sm:before:content-['']">
                        {formatNumber(row.current_stock)}
                      </td>
                      <td className="col-start-2 row-start-1 justify-self-end text-xs sm:table-cell sm:border-b sm:border-[#edf0ed] sm:px-2 sm:py-3 sm:align-middle">
                        <span className="inline-flex whitespace-nowrap rounded-full bg-[#ffedd5] px-2.5 py-[5px] text-[11px] font-bold leading-tight text-[#b4440c]">
                          {row.sisa_hari === 0 ? 'Hari ini' : `${row.sisa_hari} hari`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {stock.attentionTotal > stock.attention.length && (
            <p className="mt-3 text-xs text-[#788984]">
              Menampilkan {stock.attention.length} dari {formatNumber(stock.attentionTotal)} batch.
            </p>
          )}
        </section>

        <section className={`${panelClass} flex flex-col`} aria-label="Nilai berisiko per kategori">
          <div className="mb-3">
            <h3 className={headingClass}>Nilai berisiko per kategori</h3>
            <p className="mt-0.5 text-xs text-[#788984]">Stok kedaluwarsa dan stok yang diperkirakan tidak terjual</p>
          </div>
          {stock.riskByCategory.length === 0 ? (
            <p className={emptyClass}>Belum ada data stok.</p>
          ) : (
            <HBars
              color="#c55342"
              items={stock.riskByCategory.map((item) => ({
                key: item.name,
                label: item.name,
                value: item.value,
                text: formatRupiahShort(item.value),
                tip: `${item.name}: Rp${formatNumber(Math.round(item.value))}`,
              }))}
            />
          )}
          <p className="mt-4 text-xs text-[#788984]">Berdasarkan harga jual</p>
        </section>
      </div>
    </>
  )
}
