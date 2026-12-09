# E-Money — Pencatat

Aplikasi pencatatan lokal berbasis HTML, CSS, dan Vanilla JavaScript. Bagian aktif hanya **IN**, **V**, dan **L**. Tidak ada fitur pinjam-meminjam, transfer antar rekening, atau ringkasan gabungan rekening.

## Bagian pencatatan

- **IN** — catatan transaksi investasi. Nominal positif dicatat sebagai pemasukan dan nominal negatif sebagai pengeluaran.
- **V** — kalkulator pencatatan terpisah. Contoh `V +340` menghitung nilai Mandiri dan V menggunakan rumus yang sudah ditetapkan.
- **L** — catatan angka mandiri. Setiap nominal bertanda disimpan sebagai entri tersendiri.

## Perintah chat

- `IN +220` — catat pemasukan Rp220.000 ke IN.
- `IN -50` — catat pengeluaran Rp50.000 dari IN.
- `+220-50+100` — saat bagian IN dipilih, simpan tiga transaksi.
- `V +340` — simpan satu hitungan V.
- `V +340+100` — simpan dua hitungan V.
- `L +200-500+100` — simpan tiga catatan L.
- `01/12 IN +220` — catat transaksi IN pada tanggal 1 Desember tahun berjalan.
- `01/12 V +340` — catat hitungan V pada tanggal tersebut.
- `01/12/2026 L +200-500` — catat dua nilai L pada tanggal lengkap tersebut.

Tanggal di awal pesan menggunakan format `DD/MM` atau `DD/MM/YYYY`. Semua nominal dalam satu pesan memakai tanggal yang sama. Tanpa awalan tanggal, aplikasi memakai tanggal hari ini. Jam pencatatan memakai waktu saat input dalam WIB.

## Filter tanggal dan ringkasan

- Filter **DARI** dan **SAMPAI** yang sama berlaku pada IN, V, L, dan arsip penutupan IN.
- Rentang awal otomatis mencakup tanggal paling lama yang masih tersimpan hingga tanggal terbaru, sehingga catatan lama tidak tersembunyi secara default.
- Ringkasan di bawah tabel dihitung hanya dari catatan dalam rentang terpilih.
- Saldo berjalan IN tetap menghitung semua transaksi sebelum tanggal awal filter agar saldo per baris tidak keliru.
- V tetap menghitung total berjalan dari seluruh riwayat, tetapi hanya menampilkan baris dan ringkasan dalam rentang terpilih.
- Filter hanya menyaring tampilan berdasarkan tanggal; filter tidak menghapus catatan.

## Koreksi dan penghapusan IN

- `koreksi transaksi terakhir nominal 250` — ubah nominal.
- `koreksi transaksi [ID] keterangan Belanja` — ubah keterangan.
- `koreksi transaksi [ID] tanggal 2026-12-01` — ubah tanggal.
- `hapus transaksi terakhir` — hapus catatan terakhir.

## Penutupan IN

Saldo aktif IN tetap memiliki jadwal penutupan Senin dan Kamis pukul **23.30 WIB (Asia/Jakarta)**. Arsip penutupan IN mengikuti filter tanggal yang sama dan tetap dapat ditinjau.

## Migrasi data lama

BCA dan BRI dikeluarkan dari bagian aktif. Riwayat transaksi yang hanya terkait rekening lama dipindahkan ke **arsip cadangan** di dalam data aplikasi, bukan dihapus. Transfer lama yang melibatkan IN tetap berada dalam riwayat IN agar catatan dan saldo berjalannya tidak berubah. Riwayat chat lama juga disimpan dalam arsip cadangan. Tombol Backup menyertakan `archivedData`.

Logika pinjam-meminjam dan catatan piutang lama dibersihkan dari data aktif. Aplikasi tidak lagi menyediakan perintah untuk membuat rekening atau transfer antar rekening.

## Penyimpanan

- Data aktif disimpan di IndexedDB pada browser/perangkat ini.
- Tidak menggunakan Google Sheets, Apps Script, API AI, atau backend.
- Data tidak otomatis tersinkron antarperangkat.
- Gunakan tombol Backup secara berkala. Backup mencakup data aktif dan arsip data lama.

## Tampilan

Tema hitam polos dengan teks putih dan abu-abu. Pada ponsel, tampilan Data dan Input dipisahkan.
