# E-Money — Catatan Keuangan

Aplikasi pencatatan keuangan pribadi berbasis HTML, CSS, dan Vanilla JavaScript. Tampilan utama berupa satu layar chat dan neraca rekening tiga kolom.

## Cara menggunakan
- Pilih rekening di bagian atas: BCA Pribadi, BRI, atau Invest.
- Ketik transaksi melalui chat. Tidak ada formulir edit pada tabel.
- Kolom neraca menampilkan pemasukan, pengeluaran, dan sisa uang berjalan.
- Saldo rekening dihitung otomatis dari saldo awal, transaksi, dan transfer.

## Contoh perintah chat
- `BCA +220` — pemasukan Rp220.000 ke BCA.
- `BRI -240` — pengeluaran Rp240.000 dari BRI.
- `pemasukan Gaji BCA +220` — catat pemasukan dengan keterangan Gaji.
- `pengeluaran Makan BRI -50` — catat pengeluaran dengan keterangan Makan.
- `transfer BCA ke BRI 300` — pindahkan Rp300.000.
- `saldo BCA` — lihat saldo rekening.
- `saldo awal BCA 2500` — atur saldo awal Rp2.500.000.
- `rekening tambah Jago bank 0` — buat rekening.
- `rekening ubah BCA Pribadi menjadi BCA Utama` — ubah nama rekening.
- `koreksi transaksi terakhir nominal 250` — ubah nominal transaksi terakhir.
- `koreksi transaksi [ID] keterangan Belanja` — ubah keterangan.
- `koreksi transaksi [ID] rekening BRI` — pindahkan pencatatan transaksi.
- `koreksi transaksi [ID] tanggal 2026-12-08` — ubah tanggal.
- `hapus transaksi terakhir` — hapus transaksi terakhir.
- `laporan`, `arsip`, `bantuan`.

Nominal tanpa pemisah dianggap ribuan rupiah: `220` = Rp220.000. Format `220.000` juga dibaca Rp220.000.

## Penutupan buku
- Snapshot otomatis setiap Senin dan Kamis pukul **23.30 WIB (Asia/Jakarta)**.
- Snapshot menyimpan saldo setiap rekening dan laporan periode Invest.
- Pada penutupan, hanya periode laporan Invest yang dimulai ulang. Saldo uang Invest tidak dihapus; saldo akhir menjadi saldo awal periode berikutnya.
- Aplikasi statis ini tidak memiliki server scheduler. Aplikasi harus terbuka untuk menjalankan penutupan tepat pada waktunya. Jika terlewat karena aplikasi tertutup, snapshot yang terlewat diproses saat aplikasi dibuka kembali.

## Penyimpanan dan privasi
- Data disimpan di IndexedDB pada browser/perangkat ini.
- Tidak menggunakan Google Sheets, Apps Script, API AI eksternal, atau backend.
- Data tidak otomatis tersinkron antarperangkat. Hapus data situs/browser dapat menghapus pencatatan.
- Gunakan tombol Backup untuk mengunduh salinan JSON secara berkala.
- Perintah chat diproses secara lokal berdasarkan format yang didukung; ini bukan chatbot AI generatif.

## Catatan pembaruan
Pada migrasi dari versi sebelumnya, data piutang, transaksi pinjaman/pembayaran piutang, dan pesan chat terkait dihapus. Transaksi pemasukan, pengeluaran, transfer, saldo rekening, serta arsip penutupan buku dipertahankan dan dibersihkan dari kolom kategori/piutang.

## Menjalankan
Host file melalui HTTPS static hosting seperti GitHub Pages atau Cloudflare Pages. Untuk pengujian lokal gunakan local server, bukan `file://`.
