# Cek Proxy DM Digital

Portal self-service untuk customer yang membeli proxy lewat Shopee. Customer cukup memasukkan **nomor pesanan Shopee** untuk:

- melihat masa aktif dan tombol perpanjang (Shopee / WhatsApp),
- mengecek sisa bandwidth,
- melihat, copy, dan download daftar proxy (3 format),
- mengganti IP (replace) sesuai kuota,
- mengelola IP whitelist.

Selain paket **statis** (1 pesanan = 1 akun), aplikasi ini juga melayani paket **rotating**: customer mendapat satu kunci API untuk menarik proxy acak dari pool akun yang ditandai admin. Lihat [Produk rotating](#produk-rotating-api).

Aplikasi ini **tidak menjual apa pun** dan tidak ada pembayaran. Admin mengelola pool akun Webshare dan pesanan di `/admin`.

**Stack:** Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 · Supabase Postgres · Deploy di Netlify.

## Dua bahasa (Indonesia & Inggris)

Situs berbahasa **Indonesia di alamat utama** dan **Inggris di bawah `/en`** — mis. `/harga` dan `/en/harga`. Tombol ID/EN di header dan footer mempertahankan halaman yang sedang dibuka.

- **Teks ada di [`lib/kamus/id.ts`](lib/kamus/id.ts)**, yang sekaligus jadi sumber bentuk tipenya. [`en.ts`](lib/kamus/en.ts) diketik terhadapnya, jadi kunci yang hilang atau salah tulis **menggagalkan build** — bukan muncul sebagai teks kosong di layar pembeli.
- **Kamus hanya boleh berisi string.** Isinya dioper ke komponen client, dan fungsi tidak bisa menyeberangi batas server→client. Angka yang berubah-ubah ditulis sebagai `{placeholder}` lalu diisi `isiVar()`.
- **Komponen server** memanggil `await kamus()` tanpa props, lewat `next/root-params`. **Komponen client** memakai `useKamus()`. Komponen yang dipakai keduanya (mis. `Brand.tsx`) tidak boleh menyentuh kamus sama sekali.
- **Server action tidak bisa memanggil `kamus()`.** `lang()` hanya hidup di komponen server, sedangkan action berjalan di luar render halaman. Jadi setiap formulir yang memanggil aksi akun memasang [`<InputBahasa />`](components/customer/InputBahasa.tsx) — satu kolom tersembunyi `bahasa` — dan action-nya membaca itu lewat `kamusForm(formData)`. Kalau kolomnya lupa dipasang, yang terjadi cuma kembali ke bahasa bawaan, bukan error.
- **Pesan validasi zod disimpan sebagai KUNCI berawalan `@`**, bukan kalimat jadi (mis. `{ error: "@waSalah" }`). Skema dibuat sekali saat modul dimuat, jadi tidak mungkin tahu bahasa siapa yang akan memakainya; penerjemahannya terjadi di `firstIssue(k, error)` saat pesannya hendak ditampilkan.
- **Setiap tautan internal harus lewat `jalur(bahasa, path)`.** Tanpa itu, `href="/account"` dari halaman `/en` melompat balik ke versi Indonesia.
- Pembagian alamat ditangani [`proxy.ts`](proxy.ts) di akar proyek (Next 16 mengganti nama `middleware.js` jadi `proxy.js`): permintaan tanpa awalan ditulis ulang ke `/id/...` secara internal.
- **Panel admin sengaja tetap berbahasa Inggris** dan berada di luar segmen `[lang]`; hanya pemilik yang memakainya.
- **Artikel blog** tetap berbahasa Inggris di kedua versi — menerjemahkannya pekerjaan menulis konten, bukan kode.

Menambah bahasa ketiga: tambahkan kodenya di `BAHASA` ([`lib/i18n.ts`](lib/i18n.ts)) dan buat berkas kamusnya; build akan menuntun kunci mana saja yang kurang.

---

## Daftar isi

1. [Coba cepat di komputer sendiri (tanpa Supabase)](#1-coba-cepat-di-komputer-sendiri-tanpa-supabase)
2. [Siapkan Supabase](#2-siapkan-supabase)
3. [Deploy ke Netlify](#3-deploy-ke-netlify)
4. [Beralih ke mode produksi (API Webshare asli)](#4-beralih-ke-mode-produksi-api-webshare-asli)
5. [Cara pakai panel admin](#5-cara-pakai-panel-admin)
6. [Environment variables](#6-environment-variables)
7. [Catatan teknis](#7-catatan-teknis)
8. [Masalah umum](#8-masalah-umum)

---

## 1. Coba cepat di komputer sendiri (tanpa Supabase)

Yang dibutuhkan: [Node.js](https://nodejs.org) versi 20 atau lebih baru.

```bash
npm install
cp .env.example .env.local      # Windows: copy .env.example .env.local
```

Buka `.env.local`, lalu:

- **kosongkan** `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY`,
- isi `ADMIN_PASSWORD` (bebas),
- biarkan `WEBSHARE_TEST_MODE=true`.

```bash
npm run dev
```

Buka http://localhost:3000.

Dengan `WEBSHARE_TEST_MODE=true` dan Supabase dikosongkan, aplikasi memakai **database sementara di memori** yang sudah berisi data contoh. Data akan hilang setiap kali server di-restart.

| Coba ini | Hasil |
| --- | --- |
| Nomor pesanan `DEMOAKTIF001` | Pesanan aktif 30 hari, 150 proxy (ada paginasi), bandwidth kuning 84% |
| Nomor pesanan `DEMOEXPIRE002` | Expired 2 hari lagi (banner kuning), bandwidth merah 97%, kuota replace habis |
| `http://localhost:3000/admin` | Login dengan `ADMIN_PASSWORD` |

### API key khusus mode test

Di mode test, API key tidak dikirim ke Webshare. Beberapa pola API key memicu perilaku tertentu:

| API key | Perilaku |
| --- | --- |
| `mock-key-1`, `mock-key-2`, `mock-key-3` | Akun contoh dari seed |
| mengandung `invalid` | Ditolak saat validasi |
| mengandung `nobw` | Data bandwidth gagal ("Data bandwidth sedang tidak tersedia") |
| mengandung `slowreplace` | Replace butuh 40 detik, sehingga statusnya "masih diproses" |
| mengandung `failreplace` | Replace selalu gagal (kuota dikembalikan) |
| key lain (min. 6 karakter) | Akun valid, 10 proxy, bandwidth unlimited |

---

## 2. Siapkan Supabase

1. Daftar/login di https://supabase.com, lalu klik **New project**. Pilih region **Southeast Asia (Singapore)** agar dekat dengan Indonesia. Simpan password database-nya.
2. Setelah project jadi, buka menu **SQL Editor**, lalu klik **New query**.
3. Buka file [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql), salin seluruh isinya, tempel ke SQL Editor, lalu klik **Run**. Pastikan hasilnya "Success".
   Lakukan hal yang sama untuk [`0002_plan_info.sql`](supabase/migrations/0002_plan_info.sql) (kolom jenis proxy), [`0003_rotating.sql`](supabase/migrations/0003_rotating.sql) (produk rotating), [`0004_customer_accounts.sql`](supabase/migrations/0004_customer_accounts.sql) (akun customer, kode klaim, log WhatsApp), dan — kalau checkout mandiri dipakai — [`0005_invoices.sql`](supabase/migrations/0005_invoices.sql) (invoice), [`0006_rotating_invoice.sql`](supabase/migrations/0006_rotating_invoice.sql) (paket rotating lewat checkout), [`0007_tanpa_pgcrypto.sql`](supabase/migrations/0007_tanpa_pgcrypto.sql) (wajib — tanpa ini pembuatan invoice gagal), dan [`0008_lokasi_invoice.sql`](supabase/migrations/0008_lokasi_invoice.sql) (lokasi yang diminta customer). Semua file aman dijalankan ulang dan tidak mengubah data lama.
4. *(Opsional, hanya untuk uji coba)* Jalankan juga [`supabase/seed.sql`](supabase/seed.sql) dengan cara yang sama. Data ini hanya bekerja jika `WEBSHARE_TEST_MODE=true`. **Jangan jalankan di database produksi.**
5. Buka **Project Settings → API** (atau **API Keys**), lalu salin dua nilai berikut:
   - **Project URL** untuk `SUPABASE_URL`
   - **service_role key** (atau **Secret key** `sb_secret_...`) untuk `SUPABASE_SERVICE_ROLE_KEY`

> ⚠️ Service role key memberi akses penuh ke database. Jangan pernah membagikannya atau menaruhnya di kode. Aplikasi ini hanya memakainya di server.

Semua tabel memakai Row Level Security tanpa policy, jadi kunci publik (`anon`) tidak bisa membaca data apa pun.

---

## 3. Deploy ke Netlify

1. Upload proyek ini ke repository GitHub (bisa private).
2. Login ke https://app.netlify.com dengan akun GitHub, klik **Add new project → Import an existing project**, lalu pilih repository tersebut.
3. Netlify mendeteksi Next.js sendiri dan memasang adapter-nya. Pengaturan build sudah terkunci di [`netlify.toml`](netlify.toml) (`next build`, publish `.next`, Node 22), jadi tidak ada yang perlu diubah di layar ini.
4. Buka **Environment variables → Add a variable** dan isi:

   | Nama | Nilai |
   | --- | --- |
   | `SUPABASE_URL` | Project URL dari Supabase |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key |
   | `ADMIN_PASSWORD` | password admin yang kuat |
   | `SESSION_SECRET` | string acak minimal 32 karakter (lihat di bawah) |
   | `WEBSHARE_TEST_MODE` | `true` untuk uji coba dulu, `false` untuk produksi |

   Cara membuat `SESSION_SECRET`:
   - di terminal: `openssl rand -hex 32`
   - atau di Node: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`

   Isi semuanya dengan scope **All scopes / Same value for all deploy contexts**, kecuali Anda memang ingin nilai berbeda di Deploy Preview.

5. Klik **Deploy**. Setelah selesai, buka `https://nama-proyek.netlify.app`.
6. *(Opsional)* Hubungkan domain sendiri di **Domain management** — lihat bagian berikutnya.

Setiap perubahan environment variable baru berlaku setelah **deploy ulang** (menu **Deploys**, lalu **Trigger deploy → Deploy site**).

> **Perhatikan kuota.** Paket gratis Netlify memakai sistem kredit: **300 kredit/bulan, batas keras**. Satu deploy produksi memakan **15 kredit**, jadi kira-kira **20 deploy produksi per bulan** sebelum sisa kredit terpakai untuk bandwidth dan request. Kalau kredit habis, **seluruh project di akun itu dipause** dan pengunjung melihat halaman *Site not available* — bukan sekadar melambat. Deploy Preview dan branch deploy tidak memakan kredit, jadi pakai itu untuk uji coba dan simpan deploy produksi untuk perubahan yang benar-benar dirilis. Kalau mulai mepet, paket **Personal ($9/bulan, 1.000 kredit)** sudah cukup dan masih di bawah Vercel Pro.

### Memasang domain sendiri

1. Beli domain, lalu tambahkan di **Netlify → Domain management → Add a domain**. Ikuti instruksi DNS yang ditampilkan (ganti nameserver ke Netlify DNS, atau tambah record A/ALIAS + CNAME). Sertifikat HTTPS (Let's Encrypt) dibuat otomatis.
2. Set env `SITE_URL` ke domain itu, mis. `https://dmproxy.xyz`, lalu **Redeploy**. Ini membuat judul dan gambar preview link memakai domain baru.
3. Alamat `*.netlify.app` tetap hidup dan tidak otomatis mengalihkan. Kalau ingin dialihkan, isi env `LEGACY_HOST` dengan alamat lama (mis. `namaproject.netlify.app`, atau alamat Vercel lama selama domainnya masih mengarah ke sini); semua kunjungan ke alamat lama diarahkan ke `SITE_URL` dengan path yang sama.
   Redirect-nya **sementara (307)**. Setelah yakin lancar, ubah `permanent: false` → `true` di [`next.config.ts`](next.config.ts) agar browser menyimpannya.
4. Endpoint rotating mengikuti alamat yang sedang dibuka customer, jadi halaman pesanan otomatis menampilkan `https://domain-baru/api/rotating?key=…` tanpa perubahan kode.
5. Untuk memberi tahu customer, isi env `PENGUMUMAN` (dan opsional `PENGUMUMAN_SAMPAI`) — lihat bagian berikutnya.

### Pita pengumuman untuk customer

Isi env `PENGUMUMAN` dengan satu kalimat, lalu redeploy. Pita biru muda akan muncul di halaman depan dan semua halaman pesanan.

```
PENGUMUMAN=Alamat baru layanan: dmproxy.xyz — simpan link ini ya.
PENGUMUMAN_SAMPAI=2026-12-31
```

- Customer bisa menutup pita; pilihan itu diingat di browser mereka.
- Mengganti teksnya membuat pita muncul lagi, walau sebelumnya sudah ditutup.
- Lewat 23:59 WIB tanggal `PENGUMUMAN_SAMPAI`, pita hilang sendiri tanpa perlu deploy ulang. Kosongkan `PENGUMUMAN` untuk mematikannya kapan saja.

---

## 4. Beralih ke mode produksi (API Webshare asli)

1. Jika sebelumnya menjalankan `seed.sql`, hapus data contoh lewat SQL Editor:
   ```sql
   delete from orders where shopee_order_no in ('DEMOAKTIF001', 'DEMOEXPIRE002');
   delete from webshare_accounts where api_key like 'mock-key-%';
   ```
2. Di Netlify, ubah `WEBSHARE_TEST_MODE` menjadi `false`, lalu deploy ulang.
3. Masukkan akun Webshare asli di **/admin → Pool Akun**. API key ada di dashboard Webshare, menu **API Keys**.

---

## 5. Cara pakai panel admin

Buka `/admin` dan login dengan `ADMIN_PASSWORD`.

**Alur harian:**

1. **Pool Akun → Tambah akun**: isi label dan API key. Saat disimpan, key divalidasi ke Webshare dan email serta plan-nya ditampilkan. Untuk banyak akun sekaligus, gunakan **Bulk import** (satu API key per baris, maksimal 30 per import).
2. **Pesanan → Tambah pesanan**: isi nomor pesanan Shopee, pilih akun yang *available*, tanggal expired (ada tombol +7 / +30 hari), dan kuota replace.
3. Kirim link `https://domain-anda/pesanan/NOMORPESANAN` ke customer lewat chat Shopee, atau minta customer membuka halaman utama dan memasukkan nomor pesanannya.

**Kelola pesanan** (klik nomor pesanan atau tombol *Kelola*):

- **Edit**: nomor pesanan, nama, tanggal expired, kuota replace, dan replace terpakai, plus tombol reset ke 0.
- **Perpanjang**: atur tanggal kedaluwarsa ke waktu tombol **Extend** ditekan ditambah durasi yang dipilih. Anda bisa sekaligus mengganti nomor pesanan Shopee. Nomor lama dicatat di kolom catatan. Gunakan **Copy extension message** untuk menyalin tanggal baru dan tautan pesanan. Jalankan migrasi `0010_admin_extend_from_now.sql` untuk memakai tombol ini di Supabase.
- **Lepas akun**: akun kembali *available*. Sebelum dipakai customer lain, disarankan menghapus IP whitelist dan mengganti password proxy di dashboard Webshare.
- **Nonaktifkan**: customer tidak bisa membuka halaman pesanan.
- **Log replace**: semua percobaan replace beserta error teknisnya (hanya terlihat oleh admin).

**Jenis proxy (datacenter / residential / ISP)** diambil otomatis dari plan Webshare saat API key divalidasi, lalu disimpan di database. Jenisnya tampil di kolom **Jenis** pada Pool Akun, di rekap **Jenis proxy di pool** pada Dashboard, di halaman Semua Proxy (kolom + filter), dan sebagai label di halaman customer. Untuk akun lama yang ditambahkan sebelum fitur ini ada, klik **Sinkronkan info plan** di halaman Pool Akun, atau **Cek ulang API key** pada satu akun.

**Semua Proxy** menggabungkan seluruh proxy dari semua akun di pool dalam satu tabel: IP, port, username, password, negara, status valid, akun asal, dan nomor pesanan pemakainya. Ada pencarian, filter akun/negara/status, serta tombol Copy, Download .txt, dan Download .csv lengkap.

**Dashboard** menampilkan jumlah akun available, pesanan aktif, ringkasan pool rotating, dan daftar pesanan yang akan expired dalam 3 hari untuk di-follow-up di Shopee.

### Produk rotating (API)

Paket rotating memakai **pool gabungan**: sisa bandwidth dari akun-akun yang sudah dipakai customer statis bisa dijual lagi sebagai proxy rotating, tanpa server tambahan.

1. **Pool Akun → kolom Pool rotating**: aktifkan akun yang boleh menyumbang proxy. Akun otomatis masuk pool ketika sisa periode langganan Webshare di bawah 7 hari dan masih memiliki sisa bandwidth (termasuk memenuhi cadangan bandwidth `rotating_reserve_gb` bila diisi lewat **Edit**). Contoh: akun 250 GB dengan cadangan 200 GB berhenti menyumbang setelah pemakaian mencapai 50 GB. Kosongkan cadangan jika akun boleh dipakai sampai mendekati limitnya.
2. **Pesanan → Tambah pesanan rotating (pool)**: isi nomor pesanan Shopee, tanggal expired, dan **batas permintaan per menit**. Pesanan rotating tidak menempel ke satu akun, jadi tidak perlu memilih akun.
3. Setelah tersimpan, kunci API (`dmr_...`) langsung tampil. Kirim link `https://domain-anda/pesanan/NOMORPESANAN` ke customer — halaman itu berisi kunci, alamat endpoint, contoh `curl`, dan daftar parameter.
4. Di halaman **Kelola pesanan** rotating ada kartu **Akses rotating**: salin kunci/endpoint, ubah batas per menit, atau **Ganti kunci API** kalau kuncinya bocor (kunci lama langsung berhenti bekerja).

Batas paket rotating = **masa aktif + jumlah permintaan per menit**. Saat pesanan expired atau dinonaktifkan, kunci API langsung ditolak.

#### Paket Rotating dengan batas bandwidth

Di **Orders → Add rotating order → Bandwidth limit**, pilih pool **Datacenter**, **Residential**, atau **Mix (Datacenter + Residential)**, isi batas GB, dan tentukan durasinya dalam hari. Durasi dimulai saat pesanan dibuat. Gateway memilih akun sumber setiap kali pelanggan membuka koneksi baru, dari pool yang dipilih dengan sisa periode Webshare di bawah 7 hari dan bandwidth masih tersedia. Trafik unggah dan unduh mengurangi satu saldo bandwidth untuk pesanan tersebut. Batasnya berlaku meskipun pelanggan memakai beberapa koneksi atau akun sumber yang berbeda. Bandwidth akun sumber dipakai saat ada trafik.

Untuk menjalankan gateway secara lokal, set `ROTATING_GATEWAY_URL=http://localhost:3128`, buat `ROTATING_GATEWAY_SECRET` acak minimal 32 karakter, lalu cocokkan `ROTATING_GATEWAY_APP_URL` dengan URL Next.js lokal. Jalankan `npm run rotating:gateway` bersama Next.js. Untuk menguji trafik dengan mode demo, arahkan `ROTATING_GATEWAY_TEST_UPSTREAM_PORT` ke server proxy uji di loopback.

Untuk produksi, jalankan migrasi `0010_admin_extend_from_now.sql`, `0011_metered_rotating.sql`, dan `0012_rotating_pool_mix.sql` sebelum merilis kode. Layanan gateway dapat dibangun dengan `deploy/rotating-gateway/Dockerfile`. Isi sertifikat lengkap dan kunci TLS di `ROTATING_GATEWAY_TLS_CERT_PEM` dan `ROTATING_GATEWAY_TLS_KEY_PEM`, atau gunakan dua variabel path berkas di `.env.example`. Di Railway, arahkan TCP Proxy ke port internal gateway dan isi `ROTATING_GATEWAY_URL` dengan URL HTTPS dan port publiknya. Port gateway yang sama otomatis menerima koneksi proxy `https://` (TLS) maupun `http://` biasa agar kompatibel dengan berbagai tool dan browser antidetect. Mode default username `dmproxy` / `dmproxy-SG` merotasi IP setiap koneksi; untuk **sticky session** (IP tetap sama selama nama session sama), gunakan `dmproxy-session-<id>` atau `dmproxy-SG-session-<id>` (atau parameter `?session=<id>` pada `/api/rotating`). Next.js dan gateway harus memakai secret yang sama. Untuk paket berkuota, `format=json` mengembalikan alamat gateway dan skema untuk koneksi proxy. Gateway memilih akun sumber saat koneksi baru dibuka.

Gateway mengambil saldo paket dalam blok hingga 2 MB dan mengembalikan bagian yang belum terpakai saat koneksi ditutup. Jika proses gateway mati mendadak, sisa blok pada koneksi yang sedang aktif bisa tetap tercatat sebagai pemakaian.

#### Dijual sendiri lewat checkout

Sejak migrasi [`0006_rotating_invoice.sql`](supabase/migrations/0006_rotating_invoice.sql), paket rotating bisa dibeli customer sendiri — tidak perlu dibuatkan admin. Harganya **per durasi**, bukan per bandwidth:

| | 7 hari | 14 hari | 30 hari |
| --- | --- | --- | --- |
| Datacenter Rotating | Rp38.000 | Rp61.000 | Rp95.000 |
| Residential Rotating | Rp76.000 | Rp118.000 | Rp171.000 |

Ubah angkanya di `PAKET_ROTATING` ([`lib/pricing.ts`](lib/pricing.ts)) — halaman harga, halaman beli, dan invoice ikut menyesuaikan.

Saat invoice rotating disetujui, pesanannya dibuat **tanpa mengklaim akun Webshare**: tidak ada dropdown akun di panel admin, dan `api_key` dibangkitkan database dalam transaksi yang sama.

> ### ⚠️ Kenapa dijual per durasi, dan apa risikonya
>
> Pemakaian bandwidth tiap customer rotating **tidak bisa diukur**. Endpoint `/api/rotating` hanya menyerahkan daftar `ip:port:user:pass`; setelah itu customer menyambung **langsung** ke Webshare, jadi trafiknya tidak pernah lewat server ini.
>
> Artinya `rate_per_minute` **bukan pengaman bandwidth** — itu hanya membatasi seberapa sering daftar proxy diambil. Satu customer bisa mengambil satu proxy sekali, lalu mendorong ratusan GB lewat proxy itu tanpa memanggil API lagi.
>
> Tiga hal yang menahan kerusakan, dan semuanya perlu Anda urus sendiri:
>
> 1. **Isi `rotating_reserve_gb` di setiap akun yang diikutkan ke pool.** Jangan ada yang kosong — ini satu-satunya rem otomatis, dan yang melindungi kuota customer statis.
> 2. **Batasi jumlah pesanan rotating aktif** sesuai sisa pool. Patokan: anggap satu customer memakai 50 GB per 30 hari, jadi sisa pool 1.000 GB ≈ maksimal 20 pesanan aktif.
> 3. **Batas wajar `ROTATING_FAIR_USE_GB`** (bawaan 100 GB/30 hari) ditampilkan di daftar harga dan FAQ. Angkanya tidak ditegakkan kode mana pun — gunanya memberi dasar untuk menghubungi customer sebelum menonaktifkan pesanannya dari panel admin.
>
> Harga 7 hari sengaja 40% dari harga 30 hari (bukan 23%) supaya durasi pendek tidak jadi celah murah untuk menguras pool lalu pergi.

**Cara pakai untuk customer:**

```
GET https://domain-anda/api/rotating?key=dmr_xxx&count=5&country=US&format=ip:port:user:pass
```

| Parameter | Isi | Keterangan |
| --- | --- | --- |
| `key` | `dmr_...` | Wajib. Bisa juga dikirim sebagai header `x-api-key` atau `Authorization: Bearer`. |
| `count` | 1–50 | Jumlah proxy sekali ambil. Default 1. |
| `country` | `US`, `SG`, `ID`, … | Opsional. Kosongkan untuk acak dari semua negara. |
| `format` | `ip:port:user:pass`, `user:pass@ip:port`, `ip:port`, `json` | Default `ip:port:user:pass`. |

Endpoint `GET /api/rotating/info?key=dmr_xxx` mengembalikan ukuran pool, daftar negara beserta jumlahnya, batas per menit, dan tanggal expired.

---

## Akun customer

Customer membuat akun sendiri dengan **nomor WhatsApp + password**, lalu mengklaim tiap pesanan memakai **kode klaim** yang Anda buat di panel admin. Setelah itu semua pesanannya tampil di satu halaman (`/akun`) — tidak perlu lagi menyimpan banyak link.

**Alur Anda sebagai admin:**

1. Buat pesanan seperti biasa, dan isi **Nomor WhatsApp pembeli** di formulirnya (kolom baru). Nomor ini dipakai untuk mengirim kode klaim dan pengingat expired.
2. Buka **Kelola pesanan** → kartu **Akun customer & kode klaim** → **Buat kode klaim**.
3. Klik **Kirim ke +62…** untuk membuka WhatsApp dengan pesan siap kirim (berisi kode dan link pendaftaran).
4. Customer mendaftar di `/akun/daftar`, lalu memasukkan kode di `/akun/klaim`.

Catatan penting:

- Kode berlaku **7 hari**, **sekali pakai**, dan hangus begitu dipakai. Kode baru bisa dibuat kapan saja (kode lama langsung mati).
- Kalau pesanan salah diklaim, pakai **Lepas dari akun** lalu buat kode baru.
- Halaman **Customer** di panel admin memuat daftar akun, tombol **Reset password** (menghasilkan password sementara untuk dikirim lewat chat), **Blokir**, dan tombol **Buat kode klaim massal** untuk menyiapkan kode semua pesanan lama sekaligus.
- Belum ada layanan email, jadi lupa password ditangani admin lewat tombol reset itu.

### Mewajibkan akun untuk pesanan baru

Cek pesanan lewat nomor di halaman utama **tidak pernah dimatikan**. Yang bisa diatur hanyalah: sejak kapan **pesanan baru** wajib dibuka lewat akun.

Yang dibandingkan adalah **tanggal pesanan dibuat**, bukan tanggal hari ini. Jadi:

- Pesanan yang dibuat **sebelum** `CUSTOMER_LOGIN_REQUIRED_FROM` **selamanya** bisa dibuka cukup dengan nomornya. Customer lama tidak pernah kehilangan akses, berapa lama pun waktu berjalan. Mereka tetap melihat ajakan membuat akun, tapi nadanya ajakan — bukan tenggat.
- Pesanan yang dibuat **sejak** tanggal itu wajib lewat akun: pengunjung tanpa akun dialihkan ke halaman masuk; yang sudah masuk tapi pesanannya belum diklaim diarahkan ke halaman klaim; pesanan milik akun lain ditolak dengan pesan jelas. Aturan yang sama berlaku untuk semua API `/api/orders/*`, jadi tidak ada pintu belakang.
- Kosong = belum berlaku untuk siapa pun; semua pesanan bisa dibuka dengan nomor.

Karena pesanan lama tidak terdampak, tanggalnya aman diisi kapan saja — tidak perlu masa transisi atau pengumuman.

---

## Follow-up WhatsApp (manual)

Panel admin punya halaman **Follow Up** yang mengumpulkan pesanan yang perlu dihubungi hari itu:

- pesanan yang **akan expired** dalam 3 hari,
- pesanan yang **baru lewat** masa aktif (sampai 7 hari ke belakang),
- pesanan yang **kode klaimnya belum dipakai**.

Tiap baris punya tombol **Chat** yang membuka WhatsApp dengan pesan siap kirim (nomor pesanan, tanggal expired, link dashboard), tombol **Salin pesan**, dan tombol **Tandai sudah** supaya customer yang sama tidak dihubungi dua kali untuk alasan yang sama. Riwayatnya tercatat di halaman yang sama.

Pengiriman sengaja **tidak diotomatiskan**: gateway WhatsApp tidak resmi berisiko membuat nomor diblokir, sedangkan memakai nomor pengirim terpisah membuat balasan customer masuk ke nomor yang tidak dibaca. Dengan cara manual, pesan terkirim dari nomor CS yang sudah dikenal customer dan balasannya tetap di satu tempat.

Nomor tujuan diambil dari akun customer (kalau pesanan sudah diklaim) atau dari kolom **Nomor WhatsApp pembeli** di form pesanan. Pesanan tanpa nomor ditandai jelas di daftar.

---

## Checkout mandiri (invoice & pembayaran manual)

> **Bawaannya mati.** Selama `CHECKOUT_ENABLED` belum `true`, situs berjalan seperti sebelumnya: tombol **Order** di daftar harga membuka WhatsApp dengan paket yang sudah terisi, `/account/buy` dan `/account/invoice/...` mengembalikan 404, menu **Invoices** tidak muncul di panel admin, dan **tidak ada satu pun kueri ke tabel `invoices`**. Jadi kode ini aman dipasang lebih dulu, sebelum migrasi 0005 dijalankan.
>
> Menyalakannya: jalankan migrasi 0005 di Supabase → isi `CHECKOUT_ENABLED=true` (plus env Discord) → **deploy ulang**, karena halaman harga dirender saat build.

Kalau sudah aktif, customer yang sudah masuk bisa membeli sendiri lewat **/account/buy** tanpa menunggu balasan chat.

### Lokasi wajib dipilih

Sejak migrasi [`0008_lokasi_invoice.sql`](supabase/migrations/0008_lokasi_invoice.sql), customer **wajib memilih negara** sebelum invoice bisa dibuat — tombolnya terkunci sampai pilihannya sah. Sebelumnya negara hanya bisa dititipkan di kolom catatan bebas dan sering kosong, jadi admin harus bertanya lewat chat dulu.

- **Paket statis:** jumlah IP per negara harus pas dengan jumlah IP paket (mis. 10 IP → `US:6,KR:4`).
- **Paket rotating:** cukup centang negara yang disukai; negara sebenarnya tetap dipilih per panggilan API.
- **Random** selalu tersedia kalau customer tidak punya preferensi.
- **Perpanjangan** tidak ditanya lokasi — pesanannya sudah ada beserta negaranya.

Daftar negaranya ada di `NEGARA_TERSEDIA` ([`lib/locations.ts`](lib/locations.ts)) — tambah atau kurangi sesuai stok yang benar-benar bisa Anda sediakan. Pilihannya tampil di halaman invoice admin pada baris **Location requested**, dan ikut tersalin ke catatan pesanan saat invoice disetujui.

**Alurnya:**

1. Customer memilih paket (atau memperpanjang pesanan yang sudah ada) dan metode bayar manual: QRIS, BCA, atau BRI. (Ada juga jalur gateway — lihat [Pembayaran otomatis (Tripay)](#pembayaran-otomatis-tripay).)
2. Sistem membuat invoice `INV-YYYYMMDD-XXXX` dengan **nominal unik**: harga paket + 3 digit acak (1-999). Nominal itu dijamin unik di antara invoice yang masih berjalan oleh *index* di database, bukan oleh kode aplikasi.
3. Customer transfer **persis** sampai 3 digit terakhir, lalu menekan **I've sent the payment**. Invoice pindah ke status *menunggu verifikasi* dan Discord dikabari.
4. Admin mencocokkan nominal itu di mutasi bank, lalu menekan **Payment received - activate** di `/admin/invoice`.

**Yang penting diketahui:**

- **Tidak ada auto-approve di jalur manual.** Tombol di sisi customer hanya mencatat pengakuan; uang tetap dicek manusia. Teks di halaman customer menjanjikan *konfirmasi diterima 1-3 menit* dan *aktif dalam 0-2 jam*, bukan verifikasi otomatis. Hanya pembayaran lewat gateway yang bisa dikonfirmasi tanpa manusia, dan itu pun karena yang menyatakannya Tripay, bukan customer.
- **Harga tidak pernah datang dari form.** Form hanya mengirim SKU paket; harga, jumlah IP, dan bandwidth dibaca ulang dari [`lib/pricing.ts`](lib/pricing.ts) di server.
- **Persetujuan berjalan dalam satu transaksi** (`approve_invoice`): akun diklaim dari pool, pesanan dibuat sudah menempel ke akun customer, dan invoice ditandai lunas. Kalau akunnya ternyata sudah dipakai admin lain, seluruhnya dibatalkan - tidak ada pesanan yatim.
- Invoice hangus setelah **24 jam**, maksimal **3 invoice berjalan** per customer. Penyapuan dilakukan sambil lalu saat halaman invoice dibuka (maksimal sekali per menit), jadi tidak perlu cron.
- Invoice yang sudah kedaluwarsa **tetap bisa disetujui admin** - kadang transferannya memang masuk terlambat.
- Nomor rekening hanya dirender di halaman invoice milik customer yang bersangkutan, dan hilang begitu customer menyatakan sudah bayar (supaya tidak transfer dua kali).

**Sebelum fitur ini dipakai di produksi:** jalankan migrasi [`supabase/migrations/0005_invoices.sql`](supabase/migrations/0005_invoices.sql) di Supabase, lalu isi `DISCORD_WEBHOOK_URL` dan `DISCORD_MENTION_ID` di Netlify.

Ganti gambar QRIS dengan menimpa `public/qris.png`, dan nomor rekening lewat env `BANK_BCA` / `BANK_BRI` (format `nomor|atas nama`).

---

## Pembayaran otomatis (Tripay)

> **Bawaannya mati.** Selama `TRIPAY_API_KEY`, `TRIPAY_PRIVATE_KEY`, dan `TRIPAY_MERCHANT_CODE` belum terisi lengkap, tidak ada satu pun permintaan ke Tripay, pilihan **Bayar otomatis** tidak muncul di checkout, dan `/api/tripay/callback` membalas 404. Checkout manual berjalan persis seperti sebelumnya.

Checkout manual dan gateway hidup berdampingan. Customer memilih sendiri di halaman beli:

| | Transfer manual (QRIS/BCA/BRI) | Bayar otomatis (Tripay) |
| --- | --- | --- |
| Konfirmasi pembayaran | Anda cocokkan di mutasi bank | Gateway, dalam hitungan detik |
| Nominal unik 3 digit | Ya — itu cara mencocokkannya | Ada, tapi tidak dipakai untuk mencocokkan |
| Biaya layanan | Tidak ada | Ditanggung customer, ditampilkan sebelum bayar |
| Pesanan aktif | 0–2 jam | Otomatis, kalau syaratnya terpenuhi |

### Menyalakannya

1. Jalankan migrasi [`supabase/migrations/0009_tripay.sql`](supabase/migrations/0009_tripay.sql) di Supabase.
2. Isi `TRIPAY_API_KEY`, `TRIPAY_PRIVATE_KEY`, `TRIPAY_MERCHANT_CODE` di Netlify. Mulai dengan `TRIPAY_MODE=sandbox`.
3. Daftarkan URL callback di dashboard Tripay: `https://dmproxy.xyz/api/tripay/callback`
4. Deploy ulang, lalu uji beli satu paket termurah.
5. Setelah yakin, ganti `TRIPAY_MODE=production`.

Daftar channel (QRIS, VA bank, e-wallet) **diambil dari API Tripay**, bukan dikeraskan di kode — menyalakan atau mematikan channel cukup dilakukan di dashboard Tripay, tanpa deploy ulang. Kalau Tripay sedang bermasalah, daftarnya kosong dan checkout manual tetap jalan.

### Pemenuhan otomatis

`AUTO_FULFIL_ENABLED=true` membuat pesanan dibuat sendiri begitu pembayaran terkonfirmasi, tanpa Anda sentuh. Tiga jalur bisa otomatis:

- **Perpanjangan** — hanya menggeser tanggal, tidak menyentuh pool akun.
- **Paket rotating** — tidak mengklaim akun sama sekali.
- **Paket statis dengan lokasi "Acak"** — sistem memilih akun yang cocok dari pool.

Satu jalur **tidak pernah otomatis, dan ini disengaja**: paket statis dengan negara pilihan sendiri (mis. `US:6,KR:4`). Proxy-nya perlu disiapkan manual di Webshare, jadi memaksakannya otomatis berarti mengirim negara yang salah. Invoice seperti itu berhenti di *menunggu verifikasi* dengan pembayaran yang sudah tercatat masuk, dan Discord mengirim pesan ber-mention — satu-satunya notifikasi yang memanggil Anda, karena uang customer sudah di tangan dan dia sedang menunggu. Halaman invoice admin menandainya dengan spanduk kuning.

Halaman beli jujur soal ini: begitu customer memilih negara tertentu lewat jalur otomatis, muncul keterangan bahwa pesanannya tidak akan instan.

**Biarkan `false` dulu** untuk beberapa transaksi pertama. Pembayaran tetap tercatat lunas dan Discord tetap mengabari; yang berbeda hanya pesanannya Anda buat sendiri lewat `/admin/invoice`, jadi hasil pencocokan akunnya bisa diperiksa sebelum dilepas berjalan sendiri.

### Stok: jangan menjual yang tidak bisa dikirim

Sebelum ini, checkout tidak pernah memeriksa apakah ada akun yang sanggup melayani paket yang dibeli. Selama persetujuan masih manual itu cuma merepotkan — Anda melihatnya dan bisa mengurus. Dengan pembayaran gateway, artinya uang masuk tanpa ada yang bisa diserahkan, tengah malam, tanpa seorang pun tahu.

Sekarang paket yang tidak ada stoknya tampil **Stok habis** dan tombol belinya hilang. Aturan pencocokannya ada di [`lib/stok-match.ts`](lib/stok-match.ts), dan sengaja berbeda di dua tempat:

- **Gerbang checkout** longgar — akun yang info plan-nya belum tersinkron (`proxy_count` masih kosong karena API key-nya belum pernah divalidasi) dianggap mungkin cocok. Kalau sebaliknya, satu akun yang lupa disinkron membuat **seluruh katalog tampak habis** dan penjualan berhenti tanpa sebab yang terlihat.
- **Pemenuhan otomatis** ketat — akun yang spesifikasinya belum diketahui tidak pernah dipilih. Di sini salah berarti mengirim akun yang kurang IP atau kurang kuota ke customer yang sudah membayar, tanpa ada manusia yang sempat memeriksanya.

Akun yang dipilih otomatis selalu yang **paling mepet**: akun 1000 IP tidak dipakai untuk pesanan 50 IP selama masih ada akun 50 IP, supaya akun besar tetap tersedia untuk pesanan yang hanya bisa dilayani olehnya.

### Keamanan callback

`/api/tripay/callback` adalah satu-satunya pintu yang bisa menandai invoice lunas tanpa ada manusia menekan apa pun, jadi urutannya tidak boleh dibalik:

1. **Signature diverifikasi atas body mentah** sebelum apa pun dibaca — HMAC-SHA256 dengan private key, dibandingkan memakai `timingSafeEqual`. Harus body mentah: body yang sudah di-`JSON.parse` lalu di-`stringify` ulang menghasilkan hash berbeda walau isinya sama.
2. Hanya status `PAID` yang diproses.
3. Penandaan lunas dilakukan di dalam SQL (`mark_invoice_paid_tripay`) dan **idempoten** — Tripay memang mengirim ulang callback, dan callback kedua tidak menggeser apa pun.
4. Satu reference Tripay hanya boleh menempel di satu invoice (*index* unik), dan callback yang membawa reference milik invoice lain ditolak.
5. Pesanan ganda mustahil: `approve_invoice` menolak invoice yang sudah disetujui, jadi callback yang datang setelah Anda menyetujuinya manual tidak membuat pesanan kedua.

Callback yang tidak bisa diproses dibalas `200` dengan `success: true` — bukan error — supaya Tripay tidak mengulang-ulang callback untuk pembayaran yang sebenarnya sudah tercatat dengan selamat.

> **`TRIPAY_PRIVATE_KEY` adalah rahasia.** Dengan key itu siapa pun bisa memalsukan callback dan menandai invoice lunas tanpa membayar sepeser pun. Simpan hanya sebagai environment variable di Netlify.

---

## 6. Environment variables

| Nama | Wajib | Keterangan |
| --- | --- | --- |
| `SUPABASE_URL` | Ya (produksi) | URL project Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Ya (produksi) | Service role / secret key. **Hanya server.** |
| `ADMIN_PASSWORD` | Ya | Password login `/admin`. Mengganti password otomatis mengeluarkan semua sesi admin. |
| `SESSION_SECRET` | Ya (produksi) | Kunci tanda tangan cookie sesi, minimal 32 karakter |
| `WEBSHARE_TEST_MODE` | Tidak | `true` = data proxy palsu. Jika `true` dan Supabase kosong, memakai DB memori. |
| `SITE_URL` | Tidak | Alamat publik aplikasi, mis. `https://dmproxy.xyz`. Dipakai untuk kartu preview link. Default `https://dmproxy.xyz`. |
| `LEGACY_HOST` | Tidak | Alamat lama yang dialihkan ke `SITE_URL`, mis. `namaproject.netlify.app`. Kosong = tidak ada redirect. |
| `PENGUMUMAN` | Tidak | Teks pita pengumuman di halaman customer. Kosong = pita tidak tampil. |
| `PENGUMUMAN_SAMPAI` | Tidak | `YYYY-MM-DD`. Lewat 23:59 WIB tanggal itu, pita pengumuman hilang sendiri. |
| `CHECKOUT_ENABLED` | Tidak | `true` = checkout mandiri aktif. Kosong/`false` = pembelian lewat WhatsApp, tabel `invoices` tidak disentuh. Butuh deploy ulang. |
| `DISCORD_WEBHOOK_URL` | Tidak | Webhook kabar invoice. **Rahasia.** Kosong = notifikasi Discord mati. |
| `DISCORD_MENTION_ID` | Tidak | ID Discord yang di-mention saat ada invoice perlu dicek (17-20 digit). |
| `BANK_BCA` / `BANK_BRI` | Tidak | Rekening tujuan, format `nomor|atas nama`. Kosong = nilai bawaan di `lib/payment.ts`. |
| `QRIS_NAMA` / `QRIS_IMAGE` | Tidak | Nama di QRIS dan letak gambarnya. Bawaan: `/qris.png`. |
| `TRUSTED_PROXY_HOPS` | Ya di Railway | Jumlah proxy tepercaya di depan aplikasi: Railway `1`, Cloudflare proxied + Railway `2`, Netlify/Vercel kosongkan. Salah isi membuat rate limit bisa dilewati **atau** fitur whitelist mengisikan IP keliru ke pelanggan. |
| `CUSTOMER_LOGIN_REQUIRED_FROM` | Tidak | `YYYY-MM-DD`. Pesanan yang **dibuat** sejak tanggal itu wajib dibuka lewat akun. Pesanan lama selamanya bisa dibuka dengan nomor pesanan. Kosong = belum berlaku. |
| `TRIPAY_API_KEY` | Tidak | Kunci API Tripay. Wajib bertiga dengan dua di bawah — salah satu kosong = gateway mati total. |
| `TRIPAY_PRIVATE_KEY` | Tidak | **RAHASIA.** Dipakai memverifikasi signature callback; yang memilikinya bisa memalsukan pembayaran. |
| `TRIPAY_MERCHANT_CODE` | Tidak | Kode merchant Tripay. |
| `TRIPAY_MODE` | Tidak | `production` = uang sungguhan. Nilai lain atau kosong = sandbox. |
| `AUTO_FULFIL_ENABLED` | Tidak | `true` = pesanan dibuat sendiri setelah pembayaran gateway terkonfirmasi. Kosong/`false` = tercatat lunas, pesanan tetap Anda buat lewat `/admin/invoice`. |

`DATABASE_URL` tidak diperlukan karena aplikasi terhubung ke Supabase lewat `SUPABASE_URL` + service role key.

---

## 7. Catatan teknis

### Keamanan

- Semua panggilan ke Webshare terjadi di server (Route Handlers / Server Actions). Modul yang memegang API key ditandai `server-only`, sehingga build akan gagal jika modul itu tidak sengaja di-import dari komponen browser.
- API key tidak pernah dikirim ke browser, termasuk di panel admin (hanya ditampilkan tersamar, misalnya `abcd…wxyz`).
- Pesan error untuk customer selalu bersih: tanpa kata "Webshare", tanpa URL API, dan tanpa pesan mentah dari upstream. Detail teknis hanya ada di log server dan log replace admin.
- Sesi admin berupa cookie `httpOnly` yang ditandatangani HMAC-SHA256.
- **Rate limit per IP** disimpan di tabel `rate_limits`, sehingga berlaku di semua instance serverless:
  | Aksi | Batas |
  | --- | --- |
  | Pencarian nomor pesanan + setiap nomor yang tidak ditemukan | 10 / menit |
  | Replace IP | 5 / menit |
  | Tambah/hapus IP whitelist | 10 / menit |
  | Semua API customer | 90 / menit |
  | API rotating dengan kunci salah | 90 / menit (anti coba-coba kunci) |
  | API rotating dengan kunci benar | sesuai batas per menit pesanan tersebut |
  | Login admin | 5 / 5 menit |
- Tidak ada daftar atau auto-suggest nomor pesanan di sisi customer. Halaman `/pesanan/*` dan `/admin` diberi `noindex`.

### Integrasi Webshare ([`lib/webshare.ts`](lib/webshare.ts))

Semua endpoint diakhiri `/` dan memakai header `Authorization: Token <API_KEY>`.

| Fitur | Endpoint |
| --- | --- |
| Validasi key / plan | `GET /api/v2/subscription/plan/` (object tunggal atau `{results}`; diambil yang `status == "active"`) |
| Email akun | `GET /api/v2/profile/` |
| Daftar proxy | `GET /api/v2/proxy/list/?mode=direct&page=1&page_size=100`, mengikuti `next` |
| Replace IP | `POST /api/v3/proxy/replace/` lalu poll `GET /api/v3/proxy/replace/{id}/` tiap 2 detik (maks. ±25 detik) |
| Negara replace | `GET /api/v2/proxy/config/` → `available_countries` (tanpa `ZZ` & nilai 0, cache 1 jam). Jika tidak tersedia, fallback ke `GET /api/v3/proxy/list/stats/` sesuai dokumentasi terbaru. |
| IP whitelist | `GET`/`POST /api/v2/proxy/ipauthorization/`, `DELETE /api/v2/proxy/ipauthorization/{id}/` |
| Bandwidth | lihat di bawah |

**Bandwidth** (sudah diverifikasi terhadap https://apidocs.webshare.io):

- *Limit*: `bandwidth_limit` dari plan aktif, dalam GB. Nilai `0` berarti Unlimited.
- *Periode*: `start_date` – `end_date` dari `GET /api/v2/subscription/`. Field periode tidak ada di objek plan.
- *Pemakaian*: `GET /api/v2/stats/aggregate/?timestamp__gte=…&timestamp__lte=…`, field `bandwidth_total` dalam **bytes**.
  - Batasan docs: `timestamp__gte` maksimal 90 hari ke belakang, dan `timestamp__lte` tidak boleh melewati `end_date`. Keduanya di-clamp otomatis.
- Bytes dikonversi ke GB desimal (1 GB = 10⁹ bytes). Jika angkanya berbeda dengan dashboard Webshare, ubah konstanta `BYTES_PER_GB` di `lib/webshare.ts`.
- Jika gagal, customer melihat "Data bandwidth sedang tidak tersedia". Tidak ada fallback diam-diam ke 0. Hasil di-cache 5 menit per akun.

**Alur replace IP** ([`lib/services/replace.ts`](lib/services/replace.ts)):

1. Pastikan IP ada di daftar proxy pesanan dan negara tujuan tersedia.
2. `replace_used` dinaikkan **secara atomik** sekaligus memasang kunci proses per pesanan (fungsi SQL `try_start_replace`). Ini mencegah double click dan race condition.
3. Buat replacement v3, lalu poll hingga `completed` / `failed` / error.
4. Hasil:
   - **Berhasil**: log `success`, cache daftar proxy dihapus, dan browser memuat ulang daftar.
   - **Gagal**: kuota di-rollback dan log `failed` (dengan error mentah untuk admin).
   - **Belum selesai dalam 25 detik**: log `pending` dan kuota tetap terpakai sementara. Saat halaman customer dibuka lagi, status dicek ulang (rekonsiliasi). Jika ternyata gagal, kuota dikembalikan.
5. Route replace memakai `maxDuration = 60` detik.

### Pool rotating ([`lib/services/rotating.ts`](lib/services/rotating.ts))

- Pool dibangun dari akun dengan `rotating_enabled = true` dan status bukan `disabled`, maksimal 3 akun diproses bersamaan. Akun hanya menyumbang ketika sisa masa aktif kurang dari 7 hari sebelum `end_date` periode langganan Webshare dan tidak sedang `throttled`. Akun dilewati jika tanggal gagal dibaca atau periodenya sudah berakhir, termasuk saat pool masih ada di cache.
- Pemakaian bandwidth **selalu dicek** untuk semua tipe pesanan rotating. Akun dikeluarkan dari pool bila sudah mencapai limit bandwidth (dengan buffer kecil maks. 0,5 GB / 1% bila tanpa cadangan), bila `terpakai >= limit - cadangan` (`rotating_reserve_gb`), atau bila data bandwidth-nya gagal dibaca (tidak ada asumsi diam-diam bahwa pemakaiannya 0).
- Hanya proxy berstatus `valid` yang masuk pool. Hasilnya di-cache 60 detik, dan cache langsung dibuang saat admin mengubah akun atau menyalakan/mematikan keikutsertaan pool.
- Kunci API dibuat acak 128-bit (`dmr_` + 32 hex, lihat [`lib/api-key.ts`](lib/api-key.ts)) dan disimpan unik di tabel `orders`. Pesanan rotating tidak memakai `account_id` maupun kuota replace.
- Validasi akses ada di [`lib/services/rotating-access.ts`](lib/services/rotating-access.ts): format kunci → pesanan rotating → aktif → belum expired → batas permintaan per menit (tabel `rate_limits`, kunci `rotating:<order_id>`, jadi batasnya berlaku lintas instance serverless).
- Semua balasan API rotating memakai `cache-control: no-store`.

### Aturan masa aktif

- **Sisa hari ≤ 3**: banner kuning dengan tombol perpanjang.
- **Sudah expired**: banner merah. Replace dan whitelist dinonaktifkan, daftar proxy diburamkan dan password disamarkan dari server.
- **Expired lebih dari 7 hari**: halaman tidak bisa dibuka, dengan pesan ramah dan ajakan order lagi.

### Struktur folder

```
app/
  page.tsx                     halaman utama (cari nomor pesanan)
  pesanan/[no]/page.tsx        detail pesanan customer
  api/pesanan/[no]/…           API customer (bandwidth, proxies, countries, replace, whitelist)
  api/rotating/                API rotating (ambil proxy acak) + /info
  akun/                        daftar, masuk, klaim, dan dashboard akun customer
  api/my-ip/                   deteksi IP pengunjung dari header request
  admin/login/                 login admin
  admin/(panel)/…              dashboard, pool akun, pesanan
  admin/actions.ts             server actions admin (validasi zod)
components/                    UI (customer/, admin/, ui.tsx, icons.tsx)
lib/
  webshare.ts                  klien API Webshare (+ webshare-mock.ts untuk mode test)
  db/                          repository Supabase & memori
  services/                    logika pesanan, cache data proxy, replace, pool rotating
  api-key.ts                   pembuatan & pola kunci API rotating + kode klaim
  customer-session.ts          sesi akun customer (cookie bertanda tangan)
  password.ts                  hashing password (scrypt bawaan Node)
  wa-number.ts                 normalisasi nomor WhatsApp (08xx/+62 → 62…)
  rate-limit.ts, session.ts, cache.ts, …
supabase/
  migrations/0001_init.sql     skema + fungsi atomik
  migrations/0002_plan_info.sql info plan (jenis proxy)
  migrations/0003_rotating.sql pool rotating + pesanan rotating
  migrations/0004_customer_accounts.sql  akun customer, kode klaim, log WhatsApp
  seed.sql                     data contoh mode test
```

---

## 8. Masalah umum

| Gejala | Solusi |
| --- | --- |
| `Database belum dikonfigurasi` | Isi `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY`, lalu Redeploy. |
| Error `relation "orders" does not exist` | Migrasi SQL belum dijalankan (lihat langkah 2). |
| Tidak bisa login admin | Cek `ADMIN_PASSWORD` di Netlify, lalu deploy ulang. Setelah 5 kali salah, tunggu 5 menit. |
| Error `SESSION_SECRET` | Isi dengan minimal 32 karakter acak. |
| "API key ditolak" saat tambah akun | Pastikan `WEBSHARE_TEST_MODE=false` dan API key benar serta punya plan aktif. |
| Bandwidth "tidak tersedia" | Lihat log di Netlify (**Logs → Functions**). Akun mungkin tanpa langganan aktif. Pesan teknisnya terlihat di kolom bandwidth panel admin (arahkan kursor). |
| Customer IPv6 tidak bisa "Gunakan IP saya" | Whitelist hanya menerima IPv4. Customer perlu mengisi IPv4 secara manual. |
