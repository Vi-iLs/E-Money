# E-Money — Pencatat

Aplikasi pencatatan lokal berbasis HTML, CSS, dan Vanilla JavaScript. Bagian aktif hanya **IN**, **V**, dan **L**. Aplikasi ini untuk membaca dan mencatat data pribadi, bukan untuk menghitung saldo rekening secara akuntansi.

## Bagian pencatatan

- **IN** — catatan pemasukan dan pengeluaran. Nominal positif berarti masuk; nominal negatif berarti keluar.
- **V** — kalkulator pencatatan terpisah dengan hasil Mandiri dan V.
- **L** — catatan angka mandiri. Setiap nominal bertanda disimpan sebagai entri tersendiri.

## Perintah chat

- `IN +220` — catat pemasukan Rp220.000.
- `IN -50` — catat pengeluaran Rp50.000.
- `+220-50+100` — saat bagian IN dipilih, simpan tiga catatan.
- `V +340` — simpan satu hitungan V.
- `V +340+100` — simpan dua hitungan V.
- `L +200-500+100` — simpan tiga catatan L.
- `01/12 IN +220` — catat IN pada tanggal 1 Desember tahun berjalan.
- `01/12 V +340` — catat V pada tanggal tersebut.
- `01/12/2026 L +200-500` — catat dua nilai L pada tanggal lengkap tersebut.

Tanggal di awal pesan memakai format `DD/MM` atau `DD/MM/YYYY`. Semua nominal dalam satu pesan memakai tanggal tersebut. Tanpa awalan tanggal, aplikasi memakai tanggal hari ini. Jam pencatatan memakai waktu input dalam WIB.

### Cek versi aplikasi

- Ketik `versi`, `cek versi`, atau `tanya versi` pada chatbot.
- Chatbot menampilkan versi yang sedang berjalan dan membandingkannya dengan `version.json` terbaru pada branch `main` di GitHub.
- Pemeriksaan memerlukan koneksi internet.

## Filter tanggal

- Filter **DARI** dan **SAMPAI** yang sama berlaku untuk IN, V, dan L.
- Rentang awal mencakup tanggal catatan paling lama hingga hari ini.
- Ringkasan hanya menjumlahkan data yang tanggalnya berada di dalam rentang yang dipilih.
- Untuk IN, pemasukan dan pengeluaran dihitung langsung dari catatan dalam rentang itu saja. Tidak ada saldo awal, saldo berjalan, atau pengambilan transaksi dari tanggal sebelumnya.
- Filter hanya menyaring tampilan dan ringkasan; filter tidak menghapus catatan.

## Koreksi dan penghapusan IN

- `koreksi transaksi terakhir nominal 250` — ubah nominal.
- `koreksi transaksi [ID] keterangan Belanja` — ubah keterangan.
- `koreksi transaksi [ID] tanggal 2026-12-01` — ubah tanggal.
- `hapus transaksi terakhir` — hapus catatan terakhir.

## Migrasi beta

Data uji BCA dan BRI, transaksi transfer yang melibatkan kedua rekening itu, arsip lama, saldo pembukaan, dan catatan reset periode telah dihapus dari data lokal. Catatan IN yang berupa pemasukan/pengeluaran langsung tetap dipertahankan. Catatan V dan L juga tetap dipertahankan.

## Penyimpanan

- Data disimpan di IndexedDB pada browser/perangkat ini.
- Tidak menggunakan Google Sheets, Apps Script, API AI, atau backend.
- Data tidak otomatis tersinkron antarperangkat.
- Gunakan tombol Backup secara berkala. Backup hanya menyimpan data aktif IN, V, L dan preferensi tampilan.

## Tampilan

Tema hitam polos dengan teks putih dan abu-abu. Pada ponsel, tampilan Data dan Input dipisahkan.
