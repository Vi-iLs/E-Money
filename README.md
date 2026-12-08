# E-Money — Personal Finance

Aplikasi web keuangan pribadi berbasis HTML, CSS, dan Vanilla JavaScript dengan penyimpanan lokal.

## Prinsip aplikasi
- Dashboard, transaksi, rekening, piutang, dan arsip bersifat baca saja.
- Perubahan data keuangan dilakukan melalui Chatbot Keuangan.
- Chatbot menggunakan command lokal yang diproses di browser; tidak ada API AI eksternal dan tidak ada data keuangan yang dikirim ke server.
- Data tersimpan di IndexedDB pada browser/perangkat ini.

## Contoh command
- `BCA +220` — pemasukan Rp220.000 ke rekening BCA Pribadi.
- `BRI -240` — pengeluaran Rp240.000 dari rekening BRI.
- `pemasukan Investasi BCA +220` — kategori Investasi, masuk BCA.
- `pengeluaran Makan BRI -50` — pengeluaran kategori Makanan.
- `piutang Andi BRI 500` — pinjaman Rp500.000 dari rekening BRI.
- `bayar piutang Andi BCA 100` — terima cicilan Rp100.000 ke BCA.
- `transfer BCA ke BRI 300` — transfer Rp300.000.
- `rekening tambah Jago bank 0` — tambah rekening.
- `kategori pemasukan tambah Bonus` — tambah kategori.
- `koreksi transaksi terakhir nominal 250` — koreksi nominal transaksi sederhana.
- `hapus transaksi terakhir` — hapus transaksi pemasukan/pengeluaran terakhir.
- `saldo BCA`, `saldo awal BCA 2500`, `laporan`, `arsip`, `bantuan`.
- `koreksi transaksi [ID] kategori Makanan`, `... keterangan Belanja`, `... rekening BRI`, atau `... tanggal 2026-12-08`.
- `koreksi piutang Andi nominal 550`, `koreksi piutang Andi jatuh tempo 2026-12-20`, `koreksi pembayaran piutang Andi nominal 80`.
- `rekening ubah BCA Pribadi menjadi BCA Utama`, `kategori ubah pemasukan Bonus menjadi Bonus Investasi`.

Nominal tanpa pemisah ditafsirkan dalam ribuan rupiah (contoh `220` = Rp220.000). Nominal dengan pemisah ribuan Indonesia seperti `220.000` dibaca sebagai Rp220.000.

## Jadwal pembukuan
- Senin dan Kamis pukul 23.00 WIB (Asia/Jakarta).
- Aplikasi menyimpan arsip bertanggal untuk saldo seluruh rekening dan ringkasan periode Invest.
- Hanya periode pembukuan rekening bertipe Invest yang dimulai ulang. Saldo uang sebenarnya tidak dihapus; saldo akhir menjadi saldo awal periode berikutnya.
- Karena aplikasi tidak memakai backend/server dan hanya menyimpan data di browser, jadwal dapat dieksekusi saat aplikasi sedang terbuka. Jika browser/perangkat tertutup saat waktu penutupan, aplikasi akan memproses jadwal yang terlewat saat dibuka kembali. Eksekusi tepat pukul 23.00 saat aplikasi tertutup tidak dapat dijamin oleh static HTML/PWA saja.

## Fitur
- Ringkasan saldo, arus kas dan pengeluaran per kategori.
- Daftar transaksi dengan filter tanggal, jenis, dan pencarian.
- Piutang dengan pembayaran sebagian/lunas.
- Rekening bank, tunai, e-wallet, dan Invest.
- Arsip penutupan buku dan detail laporan lama.
- Backup JSON yang berisi transaksi, kategori, rekening, chat, dan arsip.
- PWA dengan cache offline setelah kunjungan pertama.

## Menjalankan
Host file melalui HTTPS static hosting seperti GitHub Pages atau Cloudflare Pages. Untuk pengujian lokal gunakan local server, bukan `file://`.

## Catatan privasi dan backup
Tidak ada Google Sheets, Apps Script, database cloud, atau API eksternal. Data tidak otomatis sinkron antarperangkat. Browser clear-data, penghapusan data situs, atau kehilangan perangkat dapat menghapus data lokal. Unduh backup JSON secara berkala.
