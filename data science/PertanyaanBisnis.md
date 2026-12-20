# Daftar Pertanyaan Bisnis
1. **Pertanyaan 1:** Produk apa yang paling cepat dan paling lambat terjual (unit per hari), dan kategori apa yang volume penjualannya terbesar, selama 1 Mei–24 November 2026? Produk mana yang masih tersimpan 90 hari atau lebih dengan penjualan kurang dari 10% stok awal per 25 November 2026? Hasilnya dipakai untuk menentukan produk yang ditambah, dikurangi, atau dipromosikan.
2. **Pertanyaan 2:** Per 25 November 2026, berapa unit stok yang sudah kedaluwarsa serta akan kedaluwarsa dalam 0–30 hari dan 31–60 hari, dan batch mana yang diperkirakan tidak habis sebelum kedaluwarsa? Hasilnya dipakai untuk menentukan batch yang dipisahkan dari rak dan yang diprioritaskan untuk dijual.
3. **Pertanyaan 3:** Per 25 November 2026, berapa nilai jual (Rp) stok yang sudah kedaluwarsa atau diperkirakan tidak terjual per kategori, dan 10 produk mana yang nilainya paling besar? Hasilnya dipakai untuk menentukan urutan prioritas penanganan dan pembatasan pembelian ulang.

# Contoh Perhitungan Metrik — Royal PetCare - (Hanya Contoh)

Tanggal acuan ilustrasi: **19 Desember 2026**.

## Data Ilustrasi (Batch A)

| Parameter | Nilai |
|---|---|
| Produk | Makanan Kering Kucing 1kg |
| Tanggal masuk (`entry_date`) | 1 September 2026 |
| Tanggal kedaluwarsa (`expiry_date`) | 8 Januari 2027 |
| Stok awal (`initial_stock`) | 100 unit |
| Terjual (`quantity_sold`) | 8 unit |
| Sisa stok (`current_stock`) | 92 unit |
| Harga jual (`unit_price`) | Rp50.000 |
| Total terjual produk di seluruh batch (172 hari) | 344 unit |

---

## Ringkasan Hasil

| Metrik | Rumus | Hasil Batch A |
|---|---|---|
| Sell-through | `quantity_sold / initial_stock × 100%` | **8%** |
| Unit per hari (peringkat) | `total_terjual_periode / jumlah_hari_periode` | **2 unit/hari** |
| Velocity (per batch) | `quantity_sold / hari_jual` | **0,073 unit/hari** |
| Nilai stok | `current_stock × unit_price` | **Rp4.600.000** |
| Dead stock | `umur_batch >= 90`, `current_stock > 0`, `sell-through < 10%` | **Ya** |
| Proyeksi sisa saat kedaluwarsa | `max(0, current_stock - (velocity × sisa_hari))` | **90,54 unit** (~91 unit) |
| Nilai stok berisiko | `nilai_kedaluwarsa + nilai_tidak_terjual` | **Rp4.527.000** |

---

## Rincian Perhitungan

### 1. Sell-through
- **Rumus:** `quantity_sold / initial_stock × 100%`
- **Hitung:** `8 / 100 × 100%` = **8%**
- **Interpretasi:** Baru 8% stok awal di Batch A yang berhasil terjual.

### 2. Unit per hari (peringkat produk)
- **Rumus:** `total_terjual_periode / jumlah_hari_periode`
- **Hitung:** `344 / 172` = **2 unit/hari**
- **Interpretasi:** Rata-rata produk ini terjual 2 unit per hari selama 172 hari terakhir.

### 3. Kecepatan jual per batch (velocity)
- **Rumus:** `quantity_sold / hari_jual`, dengan `hari_jual = max(1, min(tanggal_acuan, expiry_date) - entry_date)`
- **Langkah:**
  - `min(19 Des 2026, 8 Jan 2027)` = `19 Des 2026`
  - `hari_jual` = `19 Des 2026 - 1 Sep 2026` = **109 hari**
  - `velocity` = `8 / 109` = **0,073 unit/hari**
- **Interpretasi:** Laju penjualan khusus Batch A sangat lambat (~0,07 unit/hari).

### 4. Nilai stok
- **Rumus:** `current_stock × unit_price`
- **Hitung:** `92 × Rp50.000` = **Rp4.600.000**
- **Interpretasi:** Nilai jual sisa stok Batch A saat ini adalah Rp4,6 juta.

### 5. Dead stock / stok mengendap
- **Syarat:** `umur_batch >= 90 hari`, `current_stock > 0`, dan `sell-through < 10%`
- **Pemeriksaan:**
  - Umur batch: `109 hari` (>= 90 hari, terpenuhi)
  - Sisa stok: `92 unit` (> 0, terpenuhi)
  - Sell-through: `8%` (< 10%, terpenuhi)
- **Hasil:** Batch A **termasuk dead stock / stok mengendap**.

### 6. Proyeksi sisa stok saat kedaluwarsa
- **Rumus:** `max(0, current_stock - (velocity × sisa_hari))` jika `sisa_hari >= 0`, selain itu `0`
- **Langkah:**
  - `sisa_hari` = `8 Jan 2027 - 19 Des 2026` = **20 hari**
  - Perkiraan terjual sebelum kedaluwarsa = `0,073 × 20` = **1,46 unit**
  - Proyeksi sisa = `max(0, 92 - 1,46)` = **90,54 unit** (dibulatkan sekitar 91 unit)
- **Interpretasi:** Jika laju jual tidak berubah, sekitar 90–91 unit dari Batch A diperkirakan belum habis saat kedaluwarsa.

### 7. Nilai stok berisiko
- **Rumus:** `nilai_kedaluwarsa` (`sisa_hari < 0`) + `nilai_tidak_terjual` (`perkiraan_sisa × unit_price`), tidak dihitung ganda
- **Langkah:**
  - Karena `sisa_hari = 20` (belum kedaluwarsa), `nilai_kedaluwarsa` = **Rp0**
  - `nilai_tidak_terjual` = `90,54 × Rp50.000` = **Rp4.527.000**
  - Total nilai stok berisiko = `Rp0 + Rp4.527.000` = **Rp4.527.000**
- **Catatan:** Jika `expiry_date` sudah lewat (`sisa_hari < 0`), seluruh nilai stok masuk ke `nilai_kedaluwarsa` dan `nilai_tidak_terjual` menjadi `Rp0` agar tidak terhitung ganda.
