# Premiumking - Setup & Operasional Guide

Dokumentasi ini adalah **satu-satunya file markdown utama** untuk source code Premiumking.

## 1) Tentang Project

Premiumking adalah web app toko produk digital (akun premium) dengan fitur:

- katalog produk
- checkout + pembuatan order
- pembayaran QRIS (integrasi Pakasir)
- dashboard user (deposit, pembelian, akun)
- panel admin (produk, order, akun)
- database SQLite

## 2) Yang Harus Disiapkan

Sebelum menjalankan project ini, siapkan:

1. **Server/VPS atau hosting Node.js**
2. **Domain aktif** (contoh: `https://web.premiumking.cloud`)
3. **Node.js & npm** (disarankan Node 18+)
4. **Akun Pakasir** (untuk QRIS)
5. **(Opsional) Midtrans sandbox** bila masih pakai fitur lama Midtrans
6. **Akses admin project** untuk login dashboard

## 3) Konfigurasi Environment

Buat/atur file `.env` minimal seperti ini (isi dengan nilai milik Anda):

```env
PORT=3000
NODE_ENV=development

ADMIN_USERNAME=admin
ADMIN_PASSWORD=ganti_password_admin_kuat
WHATSAPP_NUMBER=6281366815408

MIDTRANS_API_URL=https://app.sandbox.midtrans.com/api
MIDTRANS_CLIENT_URL=https://app.sandbox.midtrans.com
MIDTRANS_SERVER_KEY=SB-Mid-server-xxxxxxxx
MIDTRANS_CLIENT_KEY=SB-Mid-client-xxxxxxxx

PAKASIR_API_KEY=isi_api_key_pakasir
PAKASIR_MERCHANT_ID=isi_project_slug_pakasir
PAKASIR_BASE_URL=https://app.pakasir.com
PUBLIC_BASE_URL=https://domain-kamu.com
PAKASIR_WEBHOOK_TOKEN=
```

### Catatan Penting

- `PUBLIC_BASE_URL` **harus domain publik** agar redirect/URL pembayaran benar.
- Jika ingin webhook lebih aman, isi `PAKASIR_WEBHOOK_TOKEN` lalu pakai URL webhook dengan token.
- Jangan commit `.env` ke repository publik.

## 4) Instalasi & Menjalankan Lokal

```bash
npm install
npm start
```

App akan berjalan di `http://localhost:3000` (atau sesuai `PORT`).

## 5) Menjalankan di Production (Domain)

1. Deploy source ke server Node.js.
2. Set environment variables production.
3. Jalankan proses Node (`npm start`) menggunakan process manager (contoh PM2).
4. Pasang reverse proxy + SSL (Nginx/Caddy/Cloudflare).
5. Pastikan domain mengarah ke server.

## 6) Integrasi QRIS Pakasir

### Endpoint yang dipakai app

- `POST /api/payment/qris` → membuat QRIS ke Pakasir
- `GET /api/payment/qris/status/:orderId` → sinkron status dari Pakasir
- `POST /api/webhooks/pakasir` → menerima callback webhook Pakasir

### Konfigurasi webhook Pakasir

Set webhook URL di dashboard Pakasir ke:

- tanpa token: `https://domain-kamu.com/api/webhooks/pakasir`
- dengan token: `https://domain-kamu.com/api/webhooks/pakasir?token=TOKEN_KAMU`

## 7) Alur Penggunaan Singkat

### Customer

1. pilih produk
2. checkout
3. pilih pembayaran QRIS
4. scan QR
5. status order otomatis berubah saat pembayaran sukses
6. akun tersedia di halaman akun saya

### Admin

1. login admin
2. kelola produk
3. kelola akun stok
4. monitor order dan status pembayaran

## 8) Checklist Go-Live

- [ ] domain aktif dan HTTPS aktif
- [ ] `PUBLIC_BASE_URL` sudah domain production
- [ ] API key Pakasir valid
- [ ] webhook Pakasir sudah terpasang
- [ ] test 1 transaksi QRIS sampai status `confirmed`
- [ ] password admin sudah kuat
- [ ] backup database SQLite rutin

## 9) Troubleshooting Cepat

### QRIS tidak muncul

- cek `PAKASIR_API_KEY` dan `PAKASIR_MERCHANT_ID`
- cek server bisa akses `https://app.pakasir.com`
- cek response endpoint `POST /api/payment/qris`

### Pembayaran sudah dibayar tapi status belum berubah

- cek webhook Pakasir mengarah ke URL benar
- cek endpoint `GET /api/payment/qris/status/:orderId`
- cek log server untuk error request ke Pakasir

### Redirect atau link pembayaran salah domain

- cek `PUBLIC_BASE_URL`
- restart aplikasi setelah update `.env`

## 10) Struktur Penting Project

- `server.js` → backend utama + endpoint API
- `db/init.js` → inisialisasi database SQLite
- `views/` → halaman HTML
- `public/` → CSS/JS frontend
- `.env` → konfigurasi environment

## 11) Keamanan Minimal yang Wajib

- ganti `ADMIN_PASSWORD` default
- jangan expose `.env`
- batasi akses admin panel
- aktifkan HTTPS
- lakukan backup database berkala

---

Jika ingin onboarding tim lebih cepat, gunakan file `tutorking.txt` sebagai panduan langkah-praktis harian.
