# E-Money — Personal Finance

Aplikasi web pencatatan keuangan pribadi berbasis HTML, CSS, dan Vanilla JavaScript.

## Fitur versi pertama
- Dashboard saldo, pemasukan, pengeluaran, dan sisa piutang.
- Pencatatan pemasukan dan pengeluaran dengan kategori fleksibel.
- Rekening/dompet dengan saldo awal dan transfer antar rekening.
- Piutang dengan pembayaran sebagian dan pelunasan.
- Riwayat transaksi dan filter bulan/jenis/pencarian.
- Backup dan restore data JSON.
- IndexedDB untuk penyimpanan lokal browser.
- Service worker untuk penggunaan offline setelah kunjungan pertama.

## Jalankan
Bisa dibuka melalui static hosting HTTPS, misalnya GitHub Pages atau Cloudflare Pages. Untuk pengujian lokal, gunakan local server (bukan file://) agar IndexedDB dan Service Worker bekerja sesuai dukungan browser.

## Penyimpanan & privasi
Data disimpan di IndexedDB pada browser/perangkat yang digunakan. Tidak ada Google Sheets, Apps Script, database cloud, atau API pihak ketiga. Data tidak otomatis sinkron antarperangkat. Lakukan backup JSON secara berkala.

## Catatan perhitungan
- Saldo rekening = saldo awal + pemasukan - pengeluaran + transfer masuk - transfer keluar - pinjaman yang diberikan + pembayaran piutang yang diterima.
- Piutang adalah aset terpisah; nominal pinjaman tidak dihitung sebagai pengeluaran konsumtif.
- Pembayaran piutang menambah saldo rekening dan mengurangi sisa piutang, tetapi tidak dihitung sebagai pemasukan baru.
- Transfer antar rekening tidak dihitung sebagai pemasukan atau pengeluaran.
