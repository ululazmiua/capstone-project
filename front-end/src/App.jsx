import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import {
  createBatch,
  createSale,
  createSupplier,
  deleteBarangMasuk,
  deleteSale,
  deleteSupplier,
  getBatches,
  getKaryawan,
  getSuppliers,
  updateBarangMasuk,
  updateSale,
  updateSupplier,
} from './api.js'
import Batch from './pages/Batch.jsx'
import BarangMasuk from './pages/BarangMasuk.jsx'
import Penjualan from './pages/Penjualan.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Suppliers from './pages/Suppliers.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register'
import Landing from './pages/Landing.jsx'
import AdminBarangMasuk from './pages/admin/BarangMasuk.jsx'
import AdminPenjualan from './pages/admin/Penjualan.jsx'
import AdminSupplier from './pages/admin/Supplier.jsx'
import AdminKaryawan from './pages/admin/Karyawan.jsx'
import ProtectedRoute from './routes/ProtectedRoute.jsx'
import DashboardLayout from './layouts/DashboardLayout.jsx'

const SESSION_KEY = 'petcare_auth_session'

const KARYAWAN_MENU = [
  ['dashboard', 'Dashboard', 'M4 6h6v6H4z M14 6h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z'],
  ['penjualan', 'Penjualan', 'M4 19V5 M4 19h17 M8 15l4-4 3 2 6-7'],
  ['stok-batch', 'Stok & Batch', 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z M12 12l8-4.5 M12 12v9 M12 12 4 7.5'],
  ['barang-masuk', 'Barang Masuk', 'M12 5v14 M5 12h14 M4 4h16v16H4z'],
  ['supplier', 'Supplier', 'M3 20h18 M5 20V8l7-5 7 5v12 M9 20v-6h6v6 M8 9h.01 M16 9h.01'],
]

const ADMIN_MENU = [
  ['dashboard', 'Dashboard', 'M4 6h6v6H4z M14 6h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z'],
  ['penjualan', 'Penjualan', 'M4 19V5 M4 19h17 M8 15l4-4 3 2 6-7'],
  ['stok-batch', 'Stok & Batch', 'M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z M12 12l8-4.5 M12 12v9 M12 12 4 7.5'],
  ['barang-masuk', 'Barang Masuk', 'M12 5v14 M5 12h14 M4 4h16v16H4z'],
  ['supplier', 'Supplier', 'M3 20h18 M5 20V8l7-5 7 5v12 M9 20v-6h6v6 M8 9h.01 M16 9h.01'],
  ['karyawan', 'Kelola Karyawan', 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75'],
]

function loadSavedSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    const session = raw ? JSON.parse(raw) : null
    // Abaikan sesi lama yang role-nya bukan 'admin' atau 'karyawan'.
    return session && (session.role === 'admin' || session.role === 'karyawan') ? session : null
  } catch {
    return null
  }
}

export default function App() {
  const navigate = useNavigate()
  const [authUser, setAuthUser] = useState(loadSavedSession)

  const [data, setData] = useState([])
  const [suppliers, setSuppliers] = useState([])
  const [state, setState] = useState('loading')
  const [supplierState, setSupplierState] = useState('loading')
  const [supplierError, setSupplierError] = useState('')
  const [toast, setToast] = useState('')
  const [pendingCount, setPendingCount] = useState(0)

  const handleLoginSuccess = useCallback(
    (account) => {
      const normalizedRole = account?.role === 'admin' ? 'admin' : 'karyawan'
      const sessionData = {
        ...account,
        role: normalizedRole,
      }
      setAuthUser(sessionData)
      try {
        localStorage.setItem(SESSION_KEY, JSON.stringify(sessionData))
      } catch {
        // abaikan jika storage penuh
      }
      navigate(normalizedRole === 'admin' ? '/admin' : '/karyawan', { replace: true })
    },
    [navigate]
  )

  const handleLogout = useCallback(() => {
    setAuthUser(null)
    try {
      localStorage.removeItem(SESSION_KEY)
    } catch {
      // abaikan
    }
    navigate('/login', { replace: true })
  }, [navigate])

  const load = useCallback(() => {
    setState('loading')
    getBatches()
      .then((batches) => {
        setData(batches)
        setState('ok')
      })
      .catch(() => setState('error'))

    setSupplierState('loading')
    setSupplierError('')
    getSuppliers()
      .then((supplierList) => {
        setSuppliers(supplierList)
        setSupplierState('ok')
      })
      .catch((error) => {
        setSupplierError(error.message || 'Data supplier gagal dimuat.')
        setSupplierState('error')
      })
  }, [])

  useEffect(() => {
    if (authUser) {
      load()
    }
  }, [authUser, load])

  // Jumlah pendaftaran karyawan yang menunggu persetujuan, untuk lencana menu admin.
  useEffect(() => {
    if (authUser?.role !== 'admin') {
      setPendingCount(0)
      return undefined
    }

    let active = true
    const refresh = () => {
      getKaryawan()
        .then((list) => {
          if (active) {
            setPendingCount(list.filter((account) => account.status === 'pending').length)
          }
        })
        .catch(() => {})
    }

    refresh()
    const timer = setInterval(refresh, 30000)

    return () => {
      active = false
      clearInterval(timer)
    }
  }, [authUser])

  const say = (m) => {
    setToast(m)
    setTimeout(() => setToast(''), 2200)
  }

  const supplierNameOf = (supplierId) => {
    if (supplierId === null || supplierId === undefined || supplierId === '') {
      return ''
    }

    return suppliers.find(
      (item) => String(item.id ?? item.supplier_id) === String(supplierId)
    )?.name || ''
  }

  // Nama supplier pada batch selalu mengikuti data supplier terbaru. Jika supplier
  // sudah dihapus, nama yang tersimpan di batch tetap dipakai.
  const batchesView = useMemo(
    () =>
      data.map((batch) => {
        if (batch.supplier_id === null || batch.supplier_id === undefined || batch.supplier_id === '') {
          return batch
        }

        const supplier = suppliers.find(
          (item) => String(item.id ?? item.supplier_id) === String(batch.supplier_id)
        )

        return supplier && supplier.name !== batch.supplier_name
          ? { ...batch, supplier_name: supplier.name }
          : batch
      }),
    [data, suppliers]
  )

  // Batch yang sudah dihapus tetap ada di riwayat, tetapi tidak dihitung sebagai stok.
  const activeBatches = useMemo(
    () => batchesView.filter((batch) => !batch.deleted),
    [batchesView]
  )

  const receiveGoods = async (receipt) => {
    const receiptWithSupplier = {
      ...receipt,
      supplier_name: supplierNameOf(receipt.supplier_id),
    }
    const saved = await createBatch(receiptWithSupplier)
    setData((current) => [{ quantity_sold: 0, ...saved }, ...current])
    say('Barang masuk berhasil dicatat.')
  }

  const recordSale = async (sale) => {
    await createSale(sale)
    setData((current) =>
      current.map((batch) =>
        batch.batch_id === sale.batch_id
          ? {
              ...batch,
              current_stock: batch.current_stock - sale.quantity,
              quantity_sold: Number(batch.quantity_sold || 0) + sale.quantity,
            }
          : batch
      )
    )
    say('Penjualan berhasil dicatat dan stok diperbarui.')
  }

  // Setelah mengubah atau menghapus, data dimuat ulang agar stok dan jejaknya sesuai server.
  const refreshBatches = async () => {
    try {
      setData(await getBatches())
      setState('ok')
    } catch {
      setState('error')
    }
  }

  const editBarangMasuk = async (barangMasukId, receipt) => {
    await updateBarangMasuk(barangMasukId, receipt)
    await refreshBatches()
    say('Perubahan barang masuk berhasil disimpan.')
  }

  const removeBarangMasuk = async (barangMasukId) => {
    await deleteBarangMasuk(barangMasukId)
    await refreshBatches()
    say('Barang masuk berhasil dihapus.')
  }

  const editSale = async (saleId, sale) => {
    await updateSale(saleId, sale)
    await refreshBatches()
    say('Perubahan penjualan berhasil disimpan.')
  }

  const removeSale = async (saleId) => {
    await deleteSale(saleId)
    await refreshBatches()
    say('Penjualan berhasil dihapus dan stok dikembalikan.')
  }

  const saveSupplier = async (supplier, existing) => {
    const supplierId = existing?.id ?? existing?.supplier_id
    const saved = existing
      ? await updateSupplier(supplierId, supplier)
      : await createSupplier(supplier)

    setSuppliers((current) =>
      existing
        ? current.map((item) =>
            String(item.id ?? item.supplier_id) === String(supplierId) ? saved : item
          )
        : [...current, saved]
    )

    setSupplierState('ok')
    setSupplierError('')
    say(existing ? 'Perubahan supplier berhasil disimpan.' : 'Supplier berhasil ditambahkan.')
  }

  const removeSupplier = async (supplier) => {
    const supplierId = supplier.id ?? supplier.supplier_id
    await deleteSupplier(supplierId)

    setSuppliers((current) =>
      current.filter((item) => String(item.id ?? item.supplier_id) !== String(supplierId))
    )

    say('Supplier berhasil dihapus.')
  }

  const reloadSuppliers = () => {
    setSupplierState('loading')
    setSupplierError('')
    getSuppliers()
      .then((supplierList) => {
        setSuppliers(supplierList)
        setSupplierState('ok')
      })
      .catch((error) => {
        setSupplierError(error.message || 'Data supplier gagal dimuat.')
        setSupplierState('error')
      })
  }

  return (
    <>
      <Routes>
        <Route
          path="/"
          element={
            authUser ? (
              <Navigate to={authUser.role === 'admin' ? '/admin' : '/karyawan'} replace />
            ) : (
              <Landing
                onLogin={() => navigate('/login')}
                onRegister={() => navigate('/register')}
              />
            )
          }
        />
        <Route
          path="/login"
          element={
            authUser ? (
              <Navigate to={authUser.role === 'admin' ? '/admin' : '/karyawan'} replace />
            ) : (
              <Login
                onLogin={handleLoginSuccess}
                onRegisterClick={() => navigate('/register')}
              />
            )
          }
        />
        <Route
          path="/register"
          element={
            <Register
              onBackToLogin={() => navigate('/login')}
            />
          }
        />
        <Route
          path="/admin"
          element={<ProtectedRoute user={authUser} role="admin" />}
        >
          <Route
            element={
              <DashboardLayout
                role="admin"
                user={authUser}
                menu={ADMIN_MENU}
                badges={{ karyawan: pendingCount }}
                onLogout={handleLogout}
                state={state}
                onReload={load}
              />
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard data={activeBatches} state={state} />} />
            <Route path="penjualan" element={<AdminPenjualan />} />
            <Route path="stok-batch" element={<Batch data={activeBatches} />} />
            <Route path="barang-masuk" element={<AdminBarangMasuk data={batchesView} />} />
            <Route
              path="supplier"
              element={
                <AdminSupplier
                  suppliers={suppliers}
                  supplierState={supplierState}
                  supplierError={supplierError}
                  onReload={reloadSuppliers}
                />
              }
            />
            <Route path="karyawan" element={<AdminKaryawan onPendingChange={setPendingCount} />} />
            <Route path="*" element={<Navigate to="dashboard" replace />} />
          </Route>
        </Route>
        <Route
          path="/karyawan"
          element={<ProtectedRoute user={authUser} role="karyawan" />}
        >
          <Route
            element={
              <DashboardLayout
                role="karyawan"
                user={authUser}
                menu={KARYAWAN_MENU}
                onLogout={handleLogout}
                state={state}
                onReload={load}
              />
            }
          >
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard data={activeBatches} state={state} />} />
            <Route
              path="penjualan"
              element={
                <Penjualan
                  data={batchesView}
                  onRecordSale={recordSale}
                  onUpdateSale={editSale}
                  onDeleteSale={removeSale}
                />
              }
            />
            <Route path="stok-batch" element={<Batch data={activeBatches} />} />
            <Route
              path="barang-masuk"
              element={
                <BarangMasuk
                  data={batchesView}
                  suppliers={suppliers}
                  onSubmit={receiveGoods}
                  onUpdate={editBarangMasuk}
                  onDelete={removeBarangMasuk}
                  onGoToSuppliers={() => navigate('/karyawan/supplier')}
                />
              }
            />
            <Route
              path="supplier"
              element={
                <Suppliers
                  suppliers={suppliers}
                  onSave={saveSupplier}
                  onDelete={removeSupplier}
                  supplierState={supplierState}
                  supplierError={supplierError}
                  onReload={reloadSuppliers}
                />
              }
            />
            <Route path="*" element={<Navigate to="dashboard" replace />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
      {toast && (
        <div
          className="fixed bottom-6 left-1/2 z-20 max-w-[90vw] -translate-x-1/2 rounded-xl border border-white/10 bg-[#104b6b] px-[18px] py-3 text-[13px] font-semibold text-[#f4fbfe] shadow-xl"
          role="status"
        >
          {toast}
        </div>
      )}
    </>
  )
}