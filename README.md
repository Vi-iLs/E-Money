# E-Money — Catatan Keuangan

Aplikasi pencatatan keuangan pribadi berbasis HTML, CSS, dan Vanilla JavaScript. Tampilan utama memiliki tiga kolom: pilihan rekening dan ringkasan di kiri, neraca di tengah, serta chatbot di kanan.

## Cara menggunakan
- Pilih rekening di bagian atas: BCA Pribadi, BRI, atau Invest.
- Ketik transaksi melalui chat. Tidak ada formulir edit pada tabel.
- Setiap transaksi mencatat tanggal dan jam (WIB) dan ditampilkan pada baris neraca.
- Pintasan rekening: `bc` = BCA Pribadi, `br` = BRI, `in` = Invest. Mode khusus: `V` = Vivi dan `L` = Livin.
- Satu chat dapat berisi beberapa nominal bertanda secara berurutan, misalnya `bc +200-100-50+1000-70`. Setiap nilai menjadi transaksi terpisah dan diproses sesuai urutan.
- Saldo rekening dihitung otomatis dari saldo awal, transaksi, dan transfer.
- Pilihan **Vivi** adalah kalkulator catatan pribadi yang terpisah dari semua rekening bank. Nilai Mandiri dan Vivi tidak mengubah saldo BCA, BRI, maupun Invest.
- Pilihan **Livin** adalah buku catatan angka mandiri. Setiap nominal bertanda disimpan sebagai entri tersendiri, ditampilkan berdampingan, lalu dijumlahkan untuk rentang tanggal kalender yang dipilih.
- Ringkasan kiri menggabungkan transaksi pemasukan dan pengeluaran BCA Pribadi + BRI saja; Invest dan transfer tidak masuk ke total arus kas utama. Sisa saldo gabungan BCA + BRI ditampilkan terpisah.

## Contoh perintah chat
- `bc +220` — pemasukan Rp220.000 ke BCA Pribadi.
- `br -240` — pengeluaran Rp240.000 dari BRI.
- `in +220` — pemasukan Rp220.000 ke Invest.
- Ketik `V` untuk memilih mode Vivi, lalu `+340` untuk mencatat Mandiri +Rp455.000 dan Vivi +Rp230.000. Bisa juga langsung `V +340`.
- Rumus Vivi: input × 69; Mandiri = (hasil × 3%) − 250, dibulatkan ke atas ke kelipatan 5; Vivi = hasil × 1%, dibulatkan ke bawah ke kelipatan 5.
- `+340+100+200` saat tab Vivi dipilih memproses tiga hitungan secara berurutan.
- Tombol `Reset Vivi` hanya menghapus riwayat kalkulasi Vivi; rekening dan transaksi bank tidak berubah.
- Ketik `L` untuk memilih mode Livin, lalu `+200+500-800` untuk menyimpan tiga angka secara berurutan. Bisa juga langsung `L +200+500-800` tanpa memilih tab.
- Di Livin, kalender `Dari` dan `Sampai` memfilter tanggal catatan. Footer menampilkan total masuk, total keluar, dan hasil bersih untuk rentang tersebut.
- Tombol `Reset Livin` menghapus semua catatan Livin saja; tidak mengubah saldo rekening atau catatan Vivi.
- `bc +200-100-50+1000-70` — lima transaksi masuk/keluar secara berurutan.
- `pemasukan Gaji BCA +220` — catat pemasukan dengan keterangan Gaji.
- `pengeluaran Makan BRI -50` — catat pengeluaran dengan keterangan Makan.
- `transfer BCA ke BRI 300` — pindahkan Rp300.000 dari BCA ke BRI.
- `bc in -500` — pindahkan Rp500.000 dari BCA ke Invest (Invest menerima dana, BCA berkurang).
- `br in -500` — pindahkan Rp500.000 dari BRI ke Invest.
- `br ke bc -200` — pindahkan Rp200.000 dari BRI ke BCA.
- `bc in +500` — arah sebaliknya: Invest memindahkan Rp500.000 kembali ke BCA.
- Untuk format dua rekening, tanda minus berarti rekening pertama mengirim ke rekening kedua; tanda plus berarti rekening kedua mengirim kembali ke rekening pertama. Rangkaian beberapa nominal juga didukung, misalnya `bc in -500+100-50`.
- Transfer antar BCA/BRI tidak dihitung sebagai pemasukan atau pengeluaran baru. Perpindahan antara BCA/BRI dan Invest masuk/keluar dalam ringkasan gabungan BCA+BRI. Transfer hanya dicatat bila saldo sumber mencukupi.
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
- Snapshot menyimpan saldo penutupan setiap rekening serta ringkasan Invest (uang masuk, uang keluar, dan saldo akhir sebelum reset).
- Setelah snapshot tersimpan, saldo aktif setiap rekening Invest disesuaikan menjadi **Rp0**. Sisa saldo tidak dibawa ke periode berikutnya.
- Ringkasan periode lama tetap tersimpan di bagian **Ringkasan Invest** di panel kiri dan dapat ditinjau kembali.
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
