import Suppliers from '../Suppliers.jsx'
export default function AdminSupplier({
  suppliers,
  supplierState,
  supplierError,
  onReload,
}) {
  return (
    <Suppliers
      title="Supplier"
      description="Lihat informasi supplier yang terdaftar."
      suppliers={suppliers}
      supplierState={supplierState}
      supplierError={supplierError}
      onReload={onReload}
      readOnly
    />
  )
}
