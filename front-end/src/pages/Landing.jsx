import logo from '../../Logo.jpg'

// Ikon garis 24x24 (gaya sama dengan ikon menu di dalam aplikasi).
const ICONS = {
  dashboard: 'M4 6h6v6H4z M14 6h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  barangMasuk: 'M12 5v14 M5 12h14 M4 4h16v16H4z',
  penjualan: 'M4 19V5 M4 19h17 M8 15l4-4 3 2 6-7',
  stok: 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z M12 12l8-4.5 M12 12v9 M12 12 4 7.5',
  supplier: 'M3 20h18 M5 20V8l7-5 7 5v12 M9 20v-6h6v6 M8 9h.01 M16 9h.01',
  karyawan:
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  chatbot: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  login: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4 M10 17l5-5-5-5 M15 12H3',
  check: 'M20 6 9 17l-5-5',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
}

function Icon({ name, className = 'h-5 w-5' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  )
}

const FEATURES = [
  {
    icon: 'dashboard',
    title: 'Dashboard',
    text: 'Pantau kondisi toko dalam satu halaman.',
  },
  {
    icon: 'penjualan',
    title: 'Penjualan',
    text: 'Catat barang yang terjual per batch agar stok berkurang otomatis. Batch yang disarankan sudah terpilih sendiri.',
  },
  {
    icon: 'stok',
    title: 'Stok & Batch',
    text: 'Lihat semua batch beserta sisa stok, tanggal kedaluwarsa, dan status prioritas dari analisis AI, lalu cari atau saring sesuai kebutuhan.',
  },
  {
    icon: 'barangMasuk',
    title: 'Barang Masuk',
    text: 'Catat barang yang baru masuk lengkap dengan batch, jumlah, harga satuan, supplier, dan kedaluwarsa.',
  },
  {
    icon: 'supplier',
    title: 'Supplier',
    text: 'Simpan data supplier (email, telepon, dan alamat) supaya mudah dipilih saat mencatat barang masuk.',
  },
  {
    icon: 'karyawan',
    title: 'Kelola Karyawan',
    text: 'Admin menyetujui pendaftaran karyawan baru dan mengatur akses akun dalam satu tempat.',
  },
  {
    icon: 'chatbot',
    title: 'Chatbot',
    text: 'Asisten percakapan untuk membantu pekerjaan harian di toko.',
  },
]

// Status batch yang tampil di halaman Stok & Batch (sama dengan kolom "Status").
const PRIORITY_STATUSES = [
  {
    label: 'Prioritas',
    rule: 'Disarankan dijual lebih dulu',
    cls: 'bg-[#fff2dc] text-[#a76b1e]',
  },
  {
    label: 'Bukan prioritas',
    rule: 'Belum perlu didahulukan',
    cls: 'bg-[#edf1ed] text-[#52685f]',
  },
  {
    label: '–',
    rule: 'Tidak dianalisis (batch kedaluwarsa atau stok habis)',
    cls: 'bg-[#f3f6f3] text-[#788984]',
  },
]

// Contoh baris untuk kartu di bagian atas (data ilustrasi, bukan data toko).
const EXAMPLE_ROWS = [
  { name: 'Pakan Kucing Salmon 1 kg', stock: 14, days: 'Lewat 20 hari', status: '–', note: 'Tidak diprediksi' },
  { name: 'Pasir Kucing Lavender 5 L', stock: 31, days: '17 hari lagi', status: 'Prioritas', note: 'Akurasi 91%' },
  { name: 'Snack Kucing Tuna', stock: 40, days: '75 hari lagi', status: 'Prioritas', note: 'Akurasi 78%' },
  { name: 'Kalung Anti Kutu Kucing', stock: 50, days: '730 hari lagi', status: 'Bukan prioritas', note: 'Akurasi 96%' },
]

const GUIDE_STAFF = [
  { icon: 'user', title: 'Daftar akun', text: 'Klik Daftar, lalu isi nama lengkap, username, email, dan password.' },
  { icon: 'clock', title: 'Tunggu persetujuan', text: 'Akun aktif setelah disetujui oleh Admin toko.' },
  { icon: 'login', title: 'Masuk', text: 'Masuk memakai email atau username dan password kamu.' },
  { icon: 'dashboard', title: 'Dashboard', text: 'Pantau kondisi toko dalam satu halaman.' },
  { icon: 'penjualan', title: 'Penjualan', text: 'Catat barang yang terjual: pilih produk dan batch (batch yang disarankan sudah terpilih), isi jumlah, lalu simpan. Riwayat penjualan tampil di bawahnya.' },
  { icon: 'stok', title: 'Stok & Batch', text: 'Lihat semua batch beserta stok, tanggal kedaluwarsa, sisa hari, status prioritas, dan akurasi. Cari atau saring sesuai kebutuhan.' },
  { icon: 'barangMasuk', title: 'Barang Masuk', text: 'Pilih produk, lalu isi jumlah, harga satuan, tanggal, kedaluwarsa, dan supplier. Batch dibuat otomatis.' },
  { icon: 'supplier', title: 'Supplier', text: 'Simpan data supplier (email, telepon, dan alamat) agar mudah dipilih saat mencatat barang masuk.' },
]

const GUIDE_ADMIN = [
  { icon: 'login', title: 'Masuk sebagai Admin', text: 'Gunakan akun admin yang sudah disediakan.' },
  { icon: 'dashboard', title: 'Dashboard', text: 'Pantau kondisi toko dalam satu halaman.' },
  { icon: 'stok', title: 'Stok & Batch', text: 'Pantau semua batch beserta stok, tanggal kedaluwarsa, status prioritas, dan akurasi.' },
  { icon: 'barangMasuk', title: 'Barang Masuk', text: 'Periksa riwayat barang masuk per periode (isi Dari tanggal dan Sampai tanggal).' },
  { icon: 'supplier', title: 'Supplier', text: 'Lihat data supplier yang dicatat karyawan.' },
  { icon: 'karyawan', title: 'Kelola Karyawan', text: 'Setujui atau tolak pendaftaran karyawan baru, dan atur akses akunnya.' },
]

function scrollToId(id) {
  const el = document.getElementById(id)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function Logo() {
  return (
    <span className="flex items-center gap-3">
      <span
        className="relative h-11 w-11 flex-none overflow-hidden rounded-[13px] border border-[#e7ece8] bg-white"
        aria-hidden="true"
      >
        <img
          src={logo}
          alt=""
          className="absolute left-[-19px] top-[-13px] w-[80px] max-w-none"
        />
      </span>
      <span className="text-lg font-bold tracking-[-0.03em] text-[#104b6b]">Royal PetCare</span>
    </span>
  )
}

function GuideColumn({ title, subtitle, steps }) {
  return (
    <div className="rounded-[20px] border border-[#e7ece8] bg-white p-6 shadow-[0_4px_16px_rgba(16,75,107,0.04)]">
      <h3 className="text-lg font-extrabold tracking-[-0.03em] text-[#19352e]">{title}</h3>
      <p className="mt-1 text-sm text-[#788984]">{subtitle}</p>
      <ol className="mt-5 space-y-4">
        {steps.map((step, index) => (
          <li key={step.title} className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-[#e4f1f7] text-[#104b6b]">
              <Icon name={step.icon} />
            </span>
            <div>
              <p className="text-sm font-bold text-[#19352e]">
                <span className="mr-1.5 text-[#104b6b]">{index + 1}.</span>
                {step.title}
              </p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-[#52685f]">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

export default function Landing({ onLogin, onRegister }) {
  return (
    <div className="min-h-screen bg-[#f5f7f4] text-[#19352e]">
      {/* BAR ATAS */}
      <header className="sticky top-0 z-20 border-b border-[#e7ece8] bg-[#f5f7f4]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-3 px-5 py-3">
          <Logo />
          <nav className="flex items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={() => scrollToId('fitur')}
              className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-[#52685f] hover:text-[#104b6b] sm:block"
            >
              Fitur
            </button>
            <button
              type="button"
              onClick={() => scrollToId('panduan')}
              className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-[#52685f] hover:text-[#104b6b] sm:block"
            >
              Panduan
            </button>
            <button
              type="button"
              onClick={onRegister}
              className="rounded-xl border border-[#dfe7e1] bg-white px-4 py-2 text-sm font-bold text-[#104b6b] transition hover:border-[#104b6b]"
            >
              Daftar
            </button>
            <button
              type="button"
              onClick={onLogin}
              className="rounded-xl bg-[#104b6b] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#0b3c56]"
            >
              Masuk
            </button>
          </nav>
        </div>
      </header>

      <main>
        {/* HERO */}
        <section className="mx-auto grid max-w-[1100px] items-center gap-10 px-5 pb-14 pt-12 md:grid-cols-[1.1fr_0.9fr] md:pt-16">
          <div>
            <span className="text-[11px] font-bold tracking-[0.14em] text-[#17735b]">
              INVENTORY WORKSPACE
            </span>
            <h1 className="mt-3 text-[34px] font-extrabold leading-[1.1] tracking-[-0.04em] text-[#19352e] sm:text-5xl">
              Stok terpantau, kedaluwarsa tak lagi terlewat.
            </h1>
            <p className="mt-4 max-w-[520px] text-[15px] leading-relaxed text-[#52685f]">
              Royal PetCare membantu toko mencatat barang masuk dan penjualan per batch,
              lalu memantau tanggal kedaluwarsa agar produk berisiko bisa dijual atau
              ditarik sebelum terlambat.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onLogin}
                className="inline-flex items-center gap-2 rounded-xl bg-[#104b6b] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#0b3c56]"
              >
                Masuk <Icon name="arrow" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollToId('panduan')}
                className="rounded-xl border border-[#dfe7e1] bg-white px-6 py-3 text-sm font-bold text-[#104b6b] transition hover:border-[#104b6b]"
              >
                Lihat panduan
              </button>
            </div>
          </div>

          {/* CONTOH TAMPILAN STATUS */}
          <div
            className="rounded-[22px] border border-[#e7ece8] bg-white p-5 shadow-[0_8px_30px_rgba(16,75,107,0.08)]"
            aria-label="Contoh tampilan pantauan stok"
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold">Pantauan stok</p>
              <span className="rounded-full bg-[#f3f6f3] px-2.5 py-1 text-[10px] font-bold text-[#788984]">
                CONTOH TAMPILAN
              </span>
            </div>
            <div className="mt-3 divide-y divide-[#eef2ef]">
              {EXAMPLE_ROWS.map(({ name, stock, days, status, note }) => {
                const style = PRIORITY_STATUSES.find((s) => s.label === status).cls
                return (
                  <div key={name} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <p className="text-[13px] font-bold">{name}</p>
                      <p className="text-xs text-[#788984]">
                        stok {stock} · {days}
                      </p>
                    </div>
                    <div className="flex flex-none flex-col items-end gap-1">
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${style}`}>
                        {status}
                      </span>
                      <span className="text-[11px] text-[#788984]">{note}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* MASALAH */}
        <section className="border-y border-[#e7ece8] bg-white">
          <div className="mx-auto max-w-[1100px] px-5 py-12">
            <div className="max-w-[720px]">
              <span className="text-[11px] font-bold tracking-[0.14em] text-[#17735b]">
                KENAPA ADA
              </span>
              <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.03em] sm:text-3xl">
                Dari catatan manual ke satu tempat yang rapi
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#52685f]">
                Selama ini pemantauan stok makanan dan vitamin hewan dilakukan manual,
                tanpa catatan batch dan tanggal kedaluwarsa yang terstruktur. Akibatnya,
                produk berisiko kedaluwarsa bisa terlewat sebelum sempat terjual. Aplikasi
                ini mengumpulkan semuanya dan memberi tanda jelas pada produk yang perlu
                perhatian.
              </p>
            </div>
          </div>
        </section>

        {/* FITUR */}
        <section id="fitur" className="mx-auto max-w-[1100px] scroll-mt-20 px-5 py-14">
          <span className="text-[11px] font-bold tracking-[0.14em] text-[#17735b]">FITUR</span>
          <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.03em] sm:text-3xl">
            Yang bisa kamu lakukan
          </h2>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div
                key={f.title}
                className="rounded-[18px] border border-[#e7ece8] bg-white p-5 shadow-[0_4px_16px_rgba(16,75,107,0.04)]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e4f1f7] text-[#104b6b]">
                  <Icon name={f.icon} className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-bold tracking-[-0.015em]">{f.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-[#52685f]">{f.text}</p>
              </div>
            ))}
          </div>

          {/* ARTI STATUS BATCH */}
          <div className="mt-8 rounded-[18px] border border-[#e7ece8] bg-white p-5">
            <div className="flex items-center gap-2">
              <Icon name="shield" className="h-5 w-5 text-[#104b6b]" />
              <h3 className="text-base font-bold">Arti status batch</h3>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-[#52685f]">
              Di halaman Stok &amp; Batch, setiap batch diberi status dari analisis AI untuk
              membantu menentukan batch mana yang sebaiknya dijual lebih dulu.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PRIORITY_STATUSES.map((s) => (
                <div key={s.label} className="flex items-center gap-3">
                  <span
                    className={`flex-none whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold ${s.cls}`}
                  >
                    {s.label}
                  </span>
                  <span className="text-xs text-[#52685f]">{s.rule}</span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs text-[#788984]">
              Akurasi adalah tingkat keyakinan model terhadap status prioritas batch tersebut,
              bukan kepastian bahwa produk akan terjual.
            </p>
          </div>
        </section>

        {/* PANDUAN */}
        <section id="panduan" className="scroll-mt-20 border-t border-[#e7ece8] bg-[#eef3f0]">
          <div className="mx-auto max-w-[1100px] px-5 py-14">
            <span className="text-[11px] font-bold tracking-[0.14em] text-[#17735b]">
              PANDUAN PENGGUNAAN
            </span>
            <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.03em] sm:text-3xl">
              Mulai dalam beberapa langkah
            </h2>
            <p className="mt-2 text-[15px] text-[#52685f]">
              Pilih panduan sesuai peranmu di toko.
            </p>
            <div className="mt-7 grid gap-5 lg:grid-cols-2">
              <GuideColumn
                title="Untuk Karyawan"
                subtitle="Mencatat stok dan penjualan sehari-hari."
                steps={GUIDE_STAFF}
              />
              <GuideColumn
                title="Untuk Admin"
                subtitle="Mengelola akun dan memantau data toko."
                steps={GUIDE_ADMIN}
              />
            </div>
          </div>
        </section>

        {/* PENUTUP */}
        <section className="mx-auto max-w-[1100px] px-5 py-14">
          <div className="flex flex-col items-start justify-between gap-5 rounded-[24px] bg-[#104b6b] p-8 text-[#f4fbfe] sm:flex-row sm:items-center">
            <div>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em]">Siap mulai?</h2>
              <p className="mt-1.5 text-sm text-[#cde3ec]">
                Masuk dengan akunmu, atau daftar jika kamu karyawan baru.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={onLogin}
                className="rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#104b6b] transition hover:bg-[#e4f1f7]"
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={onRegister}
                className="rounded-xl border border-[#4d8aa5] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#0b3c56]"
              >
                Daftar
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#e7ece8] py-6 text-center text-xs text-[#788984]">
        Royal PetCare · Satu ruang kerja untuk operasional toko.
      </footer>
    </div>
  )
}
