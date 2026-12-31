/**
 * ============================================================
 *  APLIKASI GUDANG BAZNAS — Pencatatan Persediaan Barang
 *  Backend Google Apps Script (database: Google Sheets)
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan (lihat APP_CREDIT di Code.gs).
 * ============================================================
 *  Langkah pertama:
 *   1. Isi SPREADSHEET_ID di bawah.
 *   2. Jalankan fungsi setup() sekali dari editor (buat sheet yang belum ada,
 *      pengaturan default, dan akun admin pertama — lihat Execution log).
 *   3. Deploy > New deployment > Web app.
 */

/* ===================== KONFIGURASI ===================== */
const SPREADSHEET_ID = '1JrYIyAO3QMq1Me5S2BmIbzOxrqLjtku1uhIsnZODrO0';
const APP_NAME = 'BARDANG BAZNAS RI';
// Versi kode. Naikkan setiap menerbitkan pembaruan untuk BAZNAS daerah (lihat Pembaruan.gs).
const BARDANG_VERSI = '2026.12.31';
// Identitas pengembang: ditampilkan di aplikasi dan diperiksa setiap kali aplikasi dipakai.
const APP_CREDIT = 'Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026';
const APP_CREDIT_SIG = 'b17b094dbeb0148e7e33fc996ce941ca8361b6cb39730afe62cd4a13aba1c537';
function creditValid_() { return hash_('', APP_CREDIT) === APP_CREDIT_SIG; }
const SESSION_TTL = 6 * 60 * 60;          // detik (maks. 6 jam untuk CacheService)
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const ROLES = ['Admin', 'Petugas', 'Viewer'];
const CAN_WRITE = ['Admin', 'Petugas'];
const CAN_DELETE = ['Admin'];
const PUBLIC_DASHBOARD = true;             // true = dashboard bisa dilihat tanpa login

const SH = {
  MASTER: 'MASTER_BARANG',
  MASUK: 'BARANG_MASUK',
  KELUAR: 'BARANG_KELUAR',
  TITIPAN: 'BARANG_TITIPAN',
  PERSEDIAAN: 'DAFTAR_PERSEDIAAN',
  STOK: 'STOK',
  USERS: 'USERS',
  SETTING: 'PENGATURAN',
  LOG: 'LOG',
  ARSIP: 'ARSIP_LAPORAN',
  QC: 'QC_BARANG'
};
const ARSIP_HEADERS = ['ID', 'Periode', 'Nama File', 'URL', 'File ID', 'Ukuran (KB)', 'Keterangan', 'Diunggah Oleh', 'Diunggah Pada'];
const ARSIP_FOLDER_NAME = 'Arsip Laporan Persediaan';
const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

const META = [
  { key: 'createdBy', label: 'Dibuat Oleh' },
  { key: 'createdAt', label: 'Dibuat Pada' },
  { key: 'updatedBy', label: 'Diubah Oleh' },
  { key: 'updatedAt', label: 'Diubah Pada' }
];

const USER_HEADERS = ['Username', 'Nama', 'Role', 'Aktif', 'Salt', 'Password Hash', 'Dibuat Pada'];
const STOK_HEADERS = ['No. BAST/PPD', 'Nama Barang', 'Kategori', 'Satuan', 'Lokasi Penyimpanan',
  'Total Masuk', 'Total Keluar', 'Stok', 'Stok Minimum', 'Status',
  'Asal Barang', 'Sumber/Donatur', 'Jumlah Transaksi Masuk', 'Jumlah Transaksi Keluar', 'Tanggal Masuk Pertama',
  'Tanggal Masuk Terakhir', 'Tanggal Keluar Terakhir', 'Total Pasca-Appraisal', 'Diperbarui', 'Kode Barcode'];

/**
 * Skema modul. Label = judul kolom di sheet.
 * type: text | suggest | number | date | select | textarea | file | kode
 * virtual: tidak disimpan di sheet modul ini (dipakai untuk daftar barang baru).
 * display: nama yang tampil di aplikasi bila berbeda dari judul kolom sheet.
 * section: judul kelompok di form (muncul sebelum kolom ini).
 * noDefault: kolom tanggal yang tidak otomatis diisi tanggal hari ini.
 * alias: nilai lama di sheet yang dibaca sebagai nilai baru.
 * hidden: tidak tampil di form; nilainya dipertahankan saat data diubah.
 * formOnly: tidak tampil di form aplikasi; hanya diisi dari Google Form (nilai lama dipertahankan saat diubah di aplikasi).
 *           Dipakai untuk penanda respons Google Form (agar satu jawaban tidak pernah tercatat dua kali).
 * bastno: nomor BAST otomatis <kode>/<urut>/<bulan romawi>/<tahun>, dibuat server saat disimpan.
 * listLabel: judul kolom di daftar bila berbeda dari judul di form.
 * pane: kotak tempat kolom ini tampil di form (kiri = masuk, kanan = keluar):
 *       masuk/keluar = Barang masuk/keluar, rmasuk/rkeluar = Rincian barang, pmasuk/pkeluar = Pemilik barang.
 * suggestFrom: daftar saran (datalist) diambil dari kolom lain, mis. satuanKeluar memakai saran 'satuan'.
 * blankZero: angka 0 ditampilkan kosong di form.
 * listAfter: di daftar, kolom ini ditampilkan tepat setelah kolom dengan key tersebut.
 * oldLabel: judul kolom lama di sheet; otomatis diganti ke judul baru (data tetap terbaca).
 * gudang: isian staf gudang, diberi warna berbeda di form dan di daftar.
 * yearFromDate + formatKey (bastno): nomor dibuat server saat pertama disimpan mengikuti format di Pengaturan
 *       (mis. BA-DURT/{no}/FPB/{bulan}/{tahun}), urut per tahun dari kolom dateKey. Nomor yang sudah ada tidak berubah.
 * Kolom baru otomatis ditambahkan ke sheet saat data pertama disimpan.
 */
// Asal barang: menentukan tanda sumber di label barcode & BAST (Penyedia / Muzaki / Donatur / Titipan)
const ASAL_BARANG = ['Pengadaan (Penyedia)', 'Pengumpulan (Muzaki)', 'Pengumpulan (Donatur)', 'Titipan (Penitip)'];

const MODULES = {
  master: {
    sheet: SH.MASTER, title: 'Master Barang', noun: 'barang', dated: false, stock: true,
    desc: 'Daftar jenis barang per No. BAST/PPD. Stok dihitung otomatis dari transaksi.',
    fields: [
      { key: 'kode', label: 'No. BAST/PPD', type: 'text', required: true, list: true, lockOnEdit: true },
      // Kode barcode dibuat server sekali saja (lihat QC.gs) dan tidak bisa diubah
      { key: 'barcode', label: 'Kode Barcode', type: 'text', auto: true, list: true,
        hint: 'Dibuat otomatis saat disimpan (mis. BRD260021) dan tidak berubah. Cetak labelnya di menu Label Barcode.' },
      { key: 'labelCetak', label: 'Label Dicetak', type: 'text', hidden: true },
      { key: 'nama', label: 'Nama Barang', type: 'text', required: true, list: true },
      { key: 'kategori', label: 'Kategori', type: 'suggest', list: true },
      { key: 'satuan', label: 'Satuan', type: 'suggest', required: true, list: true },
      { key: 'isiPaket', label: 'Isi Paket', type: 'textarea', wide: true, list: true,
        hint: 'Khusus barang berupa paket: tulis isinya satu jenis per baris, mis. "Beras 5 kg — 1 karung". Isi ini ikut tercetak di BAST, Surat Perintah, label, dan pilihan Google Form, jadi pengambil cukup memilih paketnya.' },
      { key: 'lokasi', label: 'Lokasi Penyimpanan', type: 'suggest', list: true },
      { key: 'stokMin', label: 'Stok Minimum', type: 'number', min: 0, hint: 'Batas peringatan stok menipis. Isi 0 bila tidak dipakai.' },
      // Asal-usul barang (diisi otomatis dari Barang Masuk pertama; untuk laporan & audit)
      { key: 'tanggalMasuk', label: 'Tanggal Masuk Pertama', type: 'date', noDefault: true, list: true, section: 'Asal-usul barang (otomatis dari Barang Masuk)' },
      { key: 'asal', label: 'Asal Barang', type: 'select', options: ASAL_BARANG, list: true },
      { key: 'sumber', label: 'Sumber/Donatur', type: 'suggest', list: true },
      { key: 'divisi', label: 'Divisi/Unit Kerja', type: 'suggest' },
      { key: 'direktorat', label: 'Direktorat/Biro', type: 'suggest' },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', list: true, wide: true }
    ]
  },
  masuk: {
    sheet: SH.MASUK, title: 'Barang Masuk', noun: 'barang masuk', dated: true, stock: true,
    desc: 'Penerimaan barang dari donatur atau sumber lain, lengkap dengan BAST.',
    fields: [
      { key: 'tanggal', label: 'Tanggal', type: 'date', required: true, list: true },
      { key: 'noBast', label: 'No. BAST/FPB', type: 'bastno', dateKey: 'tanggal', formatKey: 'NO_MASUK_FORMAT', yearFromDate: true, list: true },
      { key: 'kode', label: 'No. BAST/PPD', display: 'No. BAST ke Penyedia/Muzaki', type: 'kode', mode: 'masuk', required: true, list: true },
      // PDF BAST dari penyedia/muzaki: diunggah dari Google Form atau dari aplikasi (terpisah dari Lampiran BAST gudang)
      { key: 'lampiranDasar', label: 'Lampiran BAST Penyedia/Muzaki', display: 'Lampiran PDF BAST ke Penyedia/Muzaki',
        listLabel: 'PDF BAST Penyedia/Muzaki', type: 'file', list: true },
      { key: 'nama', label: 'Nama Barang', type: 'text', required: true, list: true },
      { key: 'satuan', label: 'Satuan', type: 'suggest', required: true, list: true },
      { key: 'isiPaket', label: 'Isi Paket', type: 'textarea', wide: true,
        hint: 'Bila barang berupa paket: satu jenis per baris, mis. "Beras 5 kg — 1 karung". Kosongkan bila bukan paket. Untuk barang yang sudah terdaftar, isi mengikuti Master Barang.' },
      { key: 'kategori', label: 'Kategori', type: 'suggest', virtual: true, newItemOnly: true },
      { key: 'lokasi', label: 'Lokasi Penyimpanan', type: 'suggest', virtual: true, newItemOnly: true },
      { key: 'sumber', label: 'Sumber/Donatur', type: 'suggest', required: true, list: true,
        hint: 'Nama penyedia (perusahaan/PT), nama muzaki/donatur perorangan, atau nama instansi penitip. Tercetak di label barcode dan BAST.' },
      { key: 'asal', label: 'Asal Barang', type: 'select', options: ASAL_BARANG,
        hint: 'Menentukan Dokumen Dasar yang dicentang di BAST dan tanda sumber di label barcode. Titipan: isi Nama PIC dengan nama orang yang menitipkan.' },
      { key: 'qty', label: 'Jumlah Pra-Appraisal', oldLabel: 'Qty', type: 'number', required: true, min: 1, list: true },
      { key: 'kondisi', label: 'Kondisi Diterima', type: 'suggest', list: true },
      // QC: tanggal kedaluwarsa & batch dari kemasan (kosong = tidak ada tanggal kedaluwarsa)
      { key: 'exp', label: 'Tanggal Kedaluwarsa', type: 'date', noDefault: true, list: true, listAfter: 'qty',
        hint: 'Lihat di kemasan. Kosongkan bila barang tidak punya tanggal kedaluwarsa (mis. pakaian, peralatan).' },
      { key: 'batch', label: 'No. Batch/Lot', type: 'text', hint: 'Dari kemasan, bila ada.' },
      // Divisi & Direktorat: diisi dari Google Form (daftar sama dengan Barang Keluar). Judul kolom sheet lama tetap.
      { key: 'divisi', label: 'Divisi Pengumpulan', display: 'Divisi/Unit Kerja', listLabel: 'Divisi/Unit Kerja', type: 'suggest', list: true },
      { key: 'direktorat', label: 'Direktorat/Biro', type: 'suggest', list: true },
      { key: 'pic', label: 'Nama PIC', type: 'suggest', list: true, hint: 'Pihak yang menyerahkan barang (PIHAK PERTAMA di BAST).' },
      { key: 'picJabatan', label: 'NIA/Jabatan PIC', type: 'suggest' },
      { key: 'picTelp', label: 'Telepon PIC', display: 'Nomor WhatsApp PIC', type: 'text', hint: 'Nomor yang bisa dihubungi petugas gudang.' },
      { key: 'lampiran', label: 'Lampiran BAST', listLabel: 'Lampiran PDF', type: 'file', list: true },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', wide: true },
      { key: 'emailPengisi', label: 'Email Pengisi Form', type: 'text', section: 'Data pengisi Google Form', hint: 'Email pengisi Google Form. PDF dikirim ke alamat ini; bisa diperbaiki lalu pakai tombol Kirim ulang PDF.' },
      { key: 'formResp', label: 'ID Respons Form', type: 'text', formOnly: true },
      // Hasil appraisal: diisi staf gudang setelah barang diperiksa. Stok tetap dihitung dari Jumlah Pra-Appraisal.
      { key: 'qtyAppraisal', label: 'Jumlah Pasca-Appraisal', oldLabel: 'Jumlah Setelah Appraisal', type: 'number', min: 0, blankZero: true,
        list: true, listAfter: 'qty', gudang: true, section: 'Hasil appraisal (diisi staf gudang)', hint: 'Kosongkan bila appraisal belum dilakukan.' },
      { key: 'tanggalAppraisal', label: 'Tanggal Appraisal', type: 'date', noDefault: true, list: true, listAfter: 'qtyAppraisal', gudang: true },
      // Serah terima fisik di gudang: isian dari Google Form belum masuk stok sampai staf gudang mengonfirmasi
      { key: 'serah', label: 'Status Serah Terima', type: 'select', options: ['Menunggu Diserahkan', 'Sudah Diterima Gudang', 'Dibatalkan'],
        list: true, gudang: true, section: 'Serah terima di gudang (diisi staf gudang)',
        hint: 'Kosong = sudah diterima (dicatat langsung petugas). Isian Google Form berstatus Menunggu Diserahkan dan BELUM masuk stok sampai dikonfirmasi.' },
      { key: 'tanggalSerah', label: 'Tanggal Serah Terima', type: 'date', noDefault: true, gudang: true },
      { key: 'batasSerah', label: 'Batas Serah Terima', type: 'date', hidden: true },
      { key: 'petugasSerah', label: 'Dikonfirmasi Oleh', type: 'text', hidden: true },
      // Diisi otomatis saat PDF BAST disimpan (tidak tampil di form)
      { key: 'pdfBast', label: 'PDF BAST', type: 'text', hidden: true }
    ]
  },
  keluar: {
    sheet: SH.KELUAR, title: 'Barang Keluar', noun: 'barang keluar', dated: true, stock: true,
    desc: 'Penyaluran barang. Qty tidak bisa melebihi stok yang tersedia.',
    fields: [
      { key: 'tanggal', label: 'Tanggal', type: 'date', required: true, list: true },
      // Judul kolom sheet tetap "No. BAST/FPB" agar nomor lama (diketik manual) tetap terbaca dan tidak diubah
      // legacyFormat: nomor lama (dengan FPB / tanpa kode) ikut dihitung agar nomor urut tetap lanjut (tidak mulai lagi dari 001)
      { key: 'noFpb', label: 'No. BAST/FPB', display: 'No. BAST Keluar', type: 'bastno', dateKey: 'tanggal', formatKey: 'NO_KELUAR_FORMAT',
        legacyFormat: ['BA-DURT/{no}/FPB/{bulan}/{tahun}', 'BA-DURT/{no}/{bulan}/{tahun}'], yearFromDate: true, list: true },
      // No. Surat Perintah Pengambilan Barang: diisi user di Google Form (wajib), tercetak di PDF Surat Perintah
      { key: 'noSppb', label: 'No. Surat Perintah', display: 'No. Surat Perintah Pengambilan Barang', type: 'text', list: true,
        hint: 'Diisi user lewat Google Form. Tercetak di Surat Perintah dan di Dokumen Dasar BAST.' },
      { key: 'kode', label: 'No. BAST/PPD', display: 'No. BAST ke Penyedia/Muzaki', type: 'kode', mode: 'keluar', required: true, list: true },
      { key: 'nama', label: 'Nama Barang', type: 'text', auto: true, list: true },
      { key: 'satuan', label: 'Satuan', type: 'text', auto: true, list: true },
      { key: 'qty', label: 'Qty', type: 'number', required: true, min: 1, list: true },
      { key: 'kondisi', label: 'Kondisi Saat Keluar', type: 'select', options: ['Baik', 'Rusak', 'Sebagian Rusak'] },
      { key: 'pemohon', label: 'Divisi/Pemohon', type: 'suggest', required: true, list: true },
      { key: 'tujuan', label: 'Disalurkan Kepada', type: 'suggest', list: true },
      // Lampiran diunggah langsung dari kolom Lampiran BAST di daftar (tidak tampil di form)
      { key: 'lampiran', label: 'Lampiran BAST', listLabel: 'Lampiran PDF', type: 'file', list: true, hidden: true },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', wide: true },
      { key: 'pic', label: 'Nama PIC Pengambil', type: 'suggest', list: true, section: 'Pengambil barang (PIHAK KEDUA di BAST)' },
      { key: 'picNia', label: 'NIA PIC Pengambil', type: 'text' },
      { key: 'picJabatan', label: 'Jabatan PIC Pengambil', type: 'suggest' },
      // Data Surat Perintah Pengambilan Barang: diisi user di Google Form; admin bisa memperbaikinya di aplikasi.
      { key: 'picTelp', label: 'Telepon PIC Pengambil', type: 'text' },
      { key: 'sppbTanggal', label: 'Tanggal Surat Perintah', type: 'date', noDefault: true, section: 'Surat Perintah Pengambilan Barang' },
      { key: 'sppbNama', label: 'Pemberi Perintah', display: 'Nama Direktur/Kepala Biro', type: 'suggest' },
      { key: 'sppbBiro', label: 'Direktorat/Biro Pemberi Perintah', display: 'Direktorat/Biro', type: 'suggest', hint: 'Tercetak sebagai "Direktur/Kepala Biro …".' },
      { key: 'keperluan', label: 'Keperluan', type: 'textarea' },
      { key: 'emailPengisi', label: 'Email Pengisi Form', type: 'text', section: 'Data pengisi Google Form', hint: 'Email pengisi Google Form. PDF dikirim ke alamat ini; bisa diperbaiki lalu pakai tombol Kirim ulang PDF.' },
      { key: 'formResp', label: 'ID Respons Form', type: 'text', formOnly: true },
      // Serah terima fisik: stok sudah dipesan (berkurang) selama menunggu; bila lewat batas, dibatalkan otomatis & stok kembali
      { key: 'serah', label: 'Status Serah Terima', type: 'select', options: ['Menunggu Diambil', 'Sudah Diambil', 'Dibatalkan'],
        list: true, gudang: true, section: 'Serah terima di gudang (diisi staf gudang)',
        hint: 'Kosong = sudah diambil (dicatat langsung petugas). Isian Google Form berstatus Menunggu Diambil; bila tidak diambil sampai batas waktu, dibatalkan otomatis dan stok kembali.' },
      { key: 'tanggalSerah', label: 'Tanggal Serah Terima', type: 'date', noDefault: true, gudang: true },
      { key: 'batasSerah', label: 'Batas Serah Terima', type: 'date', hidden: true },
      { key: 'petugasSerah', label: 'Dikonfirmasi Oleh', type: 'text', hidden: true },
      // Diisi otomatis saat PDF disimpan (tidak tampil di form)
      { key: 'pdfBast', label: 'PDF BAST', type: 'text', hidden: true },
      { key: 'pdfSppb', label: 'PDF Surat Perintah', type: 'text', hidden: true },
      // Pengambilan URGENT (dicatat Admin dari Kasir): bukti ACC Direktur lewat WhatsApp wajib;
      // BAST boleh ditandatangani menyusul, lalu pindaiannya diunggah di kolom Lampiran PDF (Lampiran BAST).
      { key: 'urgent', label: 'Urgent', type: 'text', hidden: true, list: true, listAfter: 'noFpb' },
      { key: 'accUrgent', label: 'ACC Urgent Oleh', type: 'text', hidden: true },
      { key: 'alasanUrgent', label: 'Alasan Urgent', type: 'text', hidden: true },
      { key: 'buktiUrgent', label: 'Bukti ACC Urgent', listLabel: 'Bukti ACC (WA)', type: 'file', hidden: true, list: true, listAfter: 'urgent' }
    ]
  },
  titipan: {
    sheet: SH.TITIPAN, title: 'Barang Non-Persediaan', noun: 'barang non-persediaan', dated: true, stock: false,
    desc: 'Barang yang disimpan sementara di gudang dan tidak masuk stok persediaan. BAST serah terima bisa dicetak dari tombol cetak di tiap baris.',
    fields: [
      // Kolom lama memakai judul sheet yang sama (Tanggal, No. Titipan, Status) agar data lama tetap terbaca.
      { key: 'tanggal', label: 'Tanggal', display: 'Tanggal Masuk', type: 'date', required: true, list: true, pane: 'masuk' },
      { key: 'noBast', label: 'No. BAST Masuk', type: 'bastno', dateKey: 'tanggal', list: true, pane: 'masuk' },
      { key: 'rencanaKeluar', label: 'Rencana Tanggal Keluar', display: 'Tanggal Akan Dikeluarkan', type: 'date', noDefault: true, list: true, pane: 'masuk' },
      { key: 'statusBarang', label: 'Status Barang', type: 'select', options: ['Barang Titipan', 'Transit/Sementara', 'Kebutuhan Kegiatan', 'Langsung Diserahkan', 'Lainnya'], alias: { 'Dititipkan': 'Barang Titipan' }, required: true, list: true, pane: 'masuk', hint: 'Pilih Lainnya lalu jelaskan di Keterangan bila tidak ada yang cocok.' },
      { key: 'nama', label: 'Nama Barang', type: 'text', required: true, list: true, pane: 'rmasuk' },
      { key: 'jumlah', label: 'Jumlah', type: 'number', required: true, min: 0, list: true, pane: 'rmasuk' },
      { key: 'satuan', label: 'Satuan', type: 'suggest', required: true, pane: 'rmasuk' },
      { key: 'lokasi', label: 'Lokasi', display: 'Lokasi Penyimpanan', type: 'suggest', pane: 'rmasuk' },
      { key: 'kondisi', label: 'Kondisi', display: 'Kondisi', type: 'select', options: ['Baik', 'Rusak', 'Sebagian Rusak'], pane: 'rmasuk' },
      { key: 'pemilik', label: 'Pemilik/Divisi', display: 'Unit Kerja/Pemilik', type: 'suggest', required: true, list: true, pane: 'pmasuk' },
      { key: 'direktorat', label: 'Direktorat/Biro Pemilik', display: 'Direktorat/Biro', type: 'suggest', list: true, listAfter: 'pemilik', pane: 'pmasuk' },
      { key: 'picNama', label: 'Nama PIC Pemilik', display: 'Nama PIC/User', listLabel: 'Nama PIC Masuk', type: 'suggest', list: true, pane: 'pmasuk' }, // judul kolom sheet tetap agar data lama terbaca
      { key: 'picJabatan', label: 'NIA/Jabatan PIC', type: 'suggest', pane: 'pmasuk' },
      { key: 'status', label: 'Status', display: 'Posisi Barang', type: 'select', options: ['Di Gudang', 'Dikembalikan', 'Digunakan'], alias: { 'Dititipkan': 'Di Gudang' }, required: true, list: true, pane: 'keluar', hint: 'Biarkan Di Gudang selama barang belum keluar.' },
      // Lampiran diunggah langsung dari kolom Lampiran Dokumen di daftar (tidak tampil di form)
      { key: 'lampiran', label: 'Lampiran Dokumen', listLabel: 'Lampiran PDF', type: 'file', list: true, hidden: true },
      { key: 'tanggalKeluar', label: 'Tanggal Keluar', type: 'date', noDefault: true, list: true, listAfter: 'tanggal', pane: 'keluar', hint: 'Kosongkan bila barang belum keluar. No. BAST Keluar dibuat otomatis dari tanggal ini.' },
      { key: 'noBastKeluar', label: 'No. BAST Keluar', type: 'bastno', dateKey: 'tanggalKeluar', autoYear: true, list: true, listAfter: 'noBast', pane: 'keluar' },
      // No. Surat Perintah Pengambilan Barang: diisi user di Google Form (wajib), tercetak di PDF Surat Perintah
      { key: 'noSppb', label: 'No. Surat Perintah', display: 'No. Surat Perintah Pengambilan Barang', type: 'text',
        list: true, listAfter: 'noBastKeluar', pane: 'keluar', hint: 'Diisi user lewat Google Form saat pengambilan barang.' },
      // Rincian & pemilik barang keluar: format sama dengan barang masuk, diisi sendiri
      { key: 'namaKeluar', label: 'Nama Barang Keluar', display: 'Nama Barang', type: 'text', pane: 'rkeluar' },
      { key: 'jumlahKeluar', label: 'Jumlah Keluar', display: 'Jumlah', type: 'number', min: 0, blankZero: true, pane: 'rkeluar' },
      { key: 'satuanKeluar', label: 'Satuan Keluar', display: 'Satuan', type: 'suggest', suggestFrom: 'satuan', pane: 'rkeluar' },
      { key: 'lokasiKeluar', label: 'Lokasi Keluar', display: 'Lokasi Penyimpanan', type: 'suggest', suggestFrom: 'lokasi', pane: 'rkeluar' },
      { key: 'kondisiKeluar', label: 'Kondisi Saat Keluar', display: 'Kondisi', type: 'select', options: ['Baik', 'Rusak', 'Sebagian Rusak'], pane: 'rkeluar' },
      { key: 'pemilikKeluar', label: 'Unit Kerja/Pemilik Keluar', display: 'Unit Kerja/Pemilik', type: 'suggest', suggestFrom: 'pemilik', pane: 'pkeluar' },
      { key: 'picNamaKeluar', label: 'Nama PIC/User Keluar', display: 'Nama PIC/User', listLabel: 'Nama PIC Keluar', type: 'suggest', suggestFrom: 'picNama', list: true, listAfter: 'picNama', pane: 'pkeluar' },
      { key: 'picJabatanKeluar', label: 'NIA/Jabatan PIC Keluar', display: 'Jabatan PIC', type: 'suggest', suggestFrom: 'picJabatan', pane: 'pkeluar' },
      // Data Surat Perintah Pengambilan Barang (barang keluar): diisi dari Google Form; admin bisa memperbaikinya di aplikasi.
      { key: 'picNiaKeluar', label: 'NIA PIC Keluar', display: 'NIA PIC', type: 'text', pane: 'pkeluar' },
      { key: 'picTelpKeluar', label: 'Telepon PIC Keluar', display: 'Nomor Telepon', type: 'text', pane: 'pkeluar' },
      { key: 'sppbTanggal', label: 'Tanggal Surat Perintah', type: 'date', noDefault: true, pane: 'keluar' },
      { key: 'sppbNama', label: 'Pemberi Perintah', display: 'Nama Direktur/Kepala Biro', type: 'suggest', pane: 'keluar' },
      { key: 'sppbBiro', label: 'Direktorat/Biro Pemberi Perintah', display: 'Direktorat/Biro Pemberi Perintah', type: 'suggest', pane: 'keluar' },
      { key: 'keperluan', label: 'Keperluan', type: 'textarea', pane: 'keluar' },
      { key: 'emailPengisi', label: 'Email Pengisi Form', display: 'Email Pengisi Form (masuk)', type: 'text', pane: 'pmasuk', hint: 'Email pengisi Google Form. PDF dikirim ke alamat ini; bisa diperbaiki lalu pakai tombol Kirim ulang PDF.' },
      { key: 'emailPengisiKeluar', label: 'Email Pengisi Form Keluar', display: 'Email Pengisi Form (keluar)', type: 'text', pane: 'pkeluar', hint: 'Email pengisi Google Form. PDF dikirim ke alamat ini; bisa diperbaiki lalu pakai tombol Kirim ulang PDF.' },
      { key: 'formResp', label: 'ID Respons Form', type: 'text', formOnly: true },
      { key: 'formRespKeluar', label: 'ID Respons Form Keluar', type: 'text', formOnly: true },
      // Diisi otomatis saat PDF BAST disimpan dari layar Cetak BAST (tidak tampil di form)
      { key: 'pdfMasuk', label: 'PDF BAST Masuk', type: 'text', hidden: true },
      { key: 'pdfKeluar', label: 'PDF BAST Keluar', type: 'text', hidden: true },
      { key: 'pdfSppb', label: 'PDF Surat Perintah', type: 'text', hidden: true },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', wide: true }
    ]
  },
  qc: {
    sheet: SH.QC, title: 'QC Barang', noun: 'catatan QC', dated: true, stock: false,
    desc: 'Pemeriksaan mutu barang: kedaluwarsa, kemasan, label, dan kondisi penyimpanan. Hasil QC terakhir menentukan status barang (Tidak Lulus = karantina, tidak bisa disalurkan).',
    fields: [
      { key: 'tanggal', label: 'Tanggal', display: 'Tanggal QC', type: 'date', required: true, list: true },
      { key: 'jenisQC', label: 'Jenis QC', type: 'select', options: ['Penerimaan Barang', 'Pemeriksaan Berkala', 'Sebelum Dikeluarkan', 'Stock Opname'], required: true, list: true },
      { key: 'kode', label: 'No. BAST/PPD', display: 'Barang (scan barcode atau pilih No. BAST/PPD)', listLabel: 'No. BAST/PPD', type: 'kode', mode: 'qc', required: true, list: true },
      { key: 'barcode', label: 'Kode Barcode', type: 'text', auto: true, list: true },
      { key: 'nama', label: 'Nama Barang', type: 'text', auto: true, list: true },
      { key: 'satuan', label: 'Satuan', type: 'text', auto: true },
      { key: 'batch', label: 'No. Batch/Lot', type: 'text' },
      { key: 'exp', label: 'Tanggal Kedaluwarsa', type: 'date', noDefault: true, list: true, hint: 'Sesuai kemasan. Kosongkan bila tidak ada.' },
      { key: 'qty', label: 'Jumlah Diperiksa', type: 'number', required: true, min: 0, list: true },
      { key: 'rusak', label: 'Jumlah Rusak/Tidak Layak', type: 'number', min: 0, blankZero: true, list: true },
      { key: 'kemasan', label: 'Kondisi Kemasan', type: 'select', options: ['Utuh', 'Penyok', 'Sobek', 'Basah/Lembap', 'Bocor'], required: true, section: 'Kemasan & label' },
      { key: 'fisik', label: 'Fisik Isi (bau, warna, jamur)', type: 'select', options: ['Normal', 'Berubah', 'Tidak Diperiksa'], required: true },
      { key: 'cekLabel', label: 'Label & tanggal kedaluwarsa terbaca', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekIzin', label: 'Izin edar BPOM/PIRT ada', type: 'select', options: ['Ya', 'Tidak', 'Tidak Berlaku'], required: true },
      { key: 'cekHalal', label: 'Logo halal ada (pangan)', type: 'select', options: ['Ya', 'Tidak', 'Tidak Berlaku'], required: true },
      { key: 'cekBast', label: 'Sesuai BAST (nama & jumlah)', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'suhu', label: 'Suhu Ruang (°C)', type: 'number', blankZero: true, section: 'Penyimpanan', hint: 'Batas umum gudang kering: maksimal 30 °C.' },
      { key: 'rh', label: 'Kelembapan (%)', type: 'number', min: 0, blankZero: true, hint: 'Batas umum: maksimal 75%.' },
      { key: 'cekPalet', label: 'Di atas palet, tidak menempel lantai/dinding', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekHama', label: 'Bebas hama (tikus, kecoa, rayap)', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekKimia', label: 'Terpisah dari bahan kimia/pembersih', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekFefo', label: 'Disusun FEFO (kedaluwarsa terdekat di depan)', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekTumpuk', label: 'Tumpukan sesuai batas kemasan', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'cekLabelBc', label: 'Label barcode terpasang', type: 'select', options: ['Ya', 'Tidak'], required: true },
      { key: 'hasil', label: 'Hasil QC', type: 'select', options: ['Lulus', 'Lulus Bersyarat', 'Tidak Lulus (Karantina)'], required: true, list: true, gudang: true, section: 'Hasil QC',
        hint: 'Tidak Lulus = barang dikarantina dan tidak bisa disalurkan sampai ada QC baru yang Lulus.' },
      { key: 'tindakan', label: 'Tindakan', type: 'select', options: ['Tidak Ada', 'Distribusi Segera', 'Karantina / Pisahkan', 'Retur ke Penyedia', 'Usulan Pemusnahan (BA)'], required: true, list: true, gudang: true },
      { key: 'lampiran', label: 'Foto Bukti', listLabel: 'Foto', type: 'file', list: true },
      { key: 'pemeriksa', label: 'Pemeriksa', type: 'suggest', list: true, hint: 'Kosong = nama akun yang menyimpan.' },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', wide: true }
    ]
  },
  persediaan: {
    sheet: SH.PERSEDIAAN, title: 'Daftar Persediaan', noun: 'barang', dated: false, stock: false,
    desc: 'Daftar persediaan: barang dari Barang Masuk tercatat otomatis. Stok Sistem selalu mengikuti transaksi; isi Jumlah Fisik dan Tanggal Cek Fisik saat stock opname untuk melihat selisih.',
    fields: [
      { key: 'kode', label: 'No. BAST/PPD', display: 'No. BAST ke Penyedia/Muzaki', type: 'text', list: true,
        hint: 'Terisi otomatis untuk barang dari Barang Masuk. Stok Sistem dihitung dari nomor ini.' },
      { key: 'nama', label: 'Nama Barang', type: 'text', required: true, list: true },
      { key: 'tanggalMasuk', label: 'Tanggal Masuk Terakhir', type: 'date', noDefault: true, auto: true, list: true },
      { key: 'stokSistem', label: 'Stok Sistem', type: 'number', auto: true, list: true, hint: 'Otomatis: total Barang Masuk dikurangi Barang Keluar.' },
      { key: 'jumlah', label: 'Jumlah', display: 'Jumlah Fisik', listLabel: 'Jumlah Fisik', type: 'number', required: true, min: 0, list: true,
        hint: 'Hasil hitung fisik di gudang. Untuk barang baru diisi sama dengan Stok Sistem sampai dicek.' },
      { key: 'stokCek', label: 'Stok Sistem saat Cek', type: 'number', auto: true, hint: 'Otomatis: stok sistem per Tanggal Cek Fisik (transaksi sesudah tanggal cek tidak dihitung).' },
      { key: 'selisih', label: 'Selisih', type: 'number', auto: true, list: true, hint: 'Otomatis: Jumlah Fisik − Stok Sistem saat Cek (dihitung bila Tanggal Cek Fisik diisi).' },
      { key: 'satuan', label: 'Satuan', type: 'suggest', required: true, list: true },
      { key: 'lokasi', label: 'Lokasi', type: 'suggest', list: true },
      { key: 'kondisi', label: 'Kondisi', type: 'suggest', list: true },
      { key: 'exp', label: 'Exp. Date', type: 'text', list: true, hint: 'Isi "-" bila tidak ada tanggal kedaluwarsa.' },
      { key: 'tanggalCek', label: 'Tanggal Cek Fisik', type: 'date', noDefault: true, list: true, hint: 'Isi saat Jumlah Fisik sudah dihitung. Kosong = belum dicek.' },
      { key: 'keterangan', label: 'Keterangan', type: 'textarea', wide: true }
    ]
  }
};

const SETTING_DEFAULTS = {
  INSTANSI: 'BAZNAS RI',
  BAST_PREFIX: 'BA-DURT',
  // Kode jenis dokumen di nomor BAST (agar nomor tiap jenis tidak pernah sama):
  //   BM = Barang Masuk, BK = Barang Keluar, NPM = Non-Persediaan Masuk, NPK = Non-Persediaan Keluar
  KODE_NP_MASUK: 'NPM',
  KODE_NP_KELUAR: 'NPK',
  // Google Form hanya menerima email kantor (pisahkan dengan koma bila lebih dari satu domain). Kosong = semua email.
  DOMAIN_EMAIL: 'baznas.go.id',
  // Penerima pemberitahuan bila isian form ditolak / email PDF gagal. Kosong = pemilik skrip.
  EMAIL_ADMIN: '',
  // Format nomor otomatis: {no} = nomor urut 3 digit, {bulan} = bulan romawi, {tahun} = tahun
  NO_KELUAR_FORMAT: 'BA-DURT/{no}/BK/{bulan}/{tahun}',   // No. BAST barang keluar (BK; No. Surat Perintah diisi user)
  NO_MASUK_FORMAT: 'BA-DURT/{no}/BM/{bulan}/{tahun}',    // No. BAST/FPB barang masuk
  // Google Dokumen template (dari file Word form resmi) untuk PDF yang dikirim ke email / disimpan ke Drive
  TEMPLATE_BAST_ID: '1D4EsrNm70Bbs_hofhpcqsDgrlgnlkyozl3q6-LzS3ZE',  // v2: dengan baris Status Barang
  TEMPLATE_SPPB_ID: '1JRurDzbOQEpeCKnt0m5VaFi5xMsxYEA2nRUDZWyENA8',
  FOLDER_LAMPIRAN_ID: '',
  TTD1_LABEL: 'Dibuat', TTD1_NAMA: 'M Akbar Sidiq', TTD1_JABATAN: 'Staf URT',
  TTD2_LABEL: 'Diperiksa', TTD2_NAMA: 'Atika Astuti', TTD2_JABATAN: 'Kabag URT & Manajemen Aset',
  TTD3_LABEL: 'Diketahui', TTD3_NAMA: 'Tito Kurniawan', TTD3_JABATAN: 'K. BUPR',
  // Suara adzan (link/ID file MP3 di Google Drive). Bawaan: "Adzan BARDANG.mp3" (adzan imam Malaysia).
  ADZAN_FILE_ID: '1l7B60xwkR3MV2yxm_l3muRuODfxh5BzF',
  ADZAN_SUBUH_FILE_ID: '',
  // Notifikasi ke admin setiap ada pengisi yang selesai mengisi Google Form (email + Telegram bila diatur, lihat SerahTerima.gs).
  // Token bot Telegram disimpan terpisah di Script Properties, tidak di sheet. Penerima email = EMAIL_ADMIN (kosong = pemilik skrip).
  NOTIF_AKTIF: 'Ya',                 // Ya / Tidak
  // Serah terima fisik di gudang (OPSIONAL). Tidak = isian Google Form langsung tercatat & masuk stok tanpa konfirmasi.
  SERAH_AKTIF: 'Tidak',              // Ya = isian form menunggu konfirmasi staf gudang & dibatalkan otomatis bila lewat batas
  SERAH_BATAS_HARI: '3',             // batas datang ke gudang, dalam hari kerja (Senin–Jumat)
  SERAH_WAJIB_SCAN: 'Ya',            // Ya = konfirmasi serah terima wajib ada pindaian BAST bertanda tangan
  // QC barang (lihat QC.gs). Angka dalam hari.
  QC_EXP_KRITIS: '30',               // kedaluwarsa <= 30 hari lagi = Kritis (segera distribusikan)
  QC_EXP_WASPADA: '90',              // kedaluwarsa <= 90 hari lagi = Waspada
  QC_SIMPAN_LAMA: '60',              // disimpan >= 60 hari = Lama Disimpan
  QC_SIMPAN_MAKS: '90',              // disimpan >= 90 hari = Terlalu Lama (segera distribusikan)
  QC_INTERVAL_HARI: '30',            // QC berkala setiap 30 hari
  QC_NOTIF_AKTIF: 'Ya',              // info harian "segera distribusikan" lewat email/Telegram
  QC_EMAIL_INFO: ''                  // email divisi penyalur (@baznas.go.id, pisahkan koma) yang ikut menerima info harian
};

/* ===================== SERAH TERIMA FISIK ===================== */
const SERAH = {
  masuk: { tunggu: 'Menunggu Diserahkan', ok: 'Sudah Diterima Gudang', batal: 'Dibatalkan' },
  keluar: { tunggu: 'Menunggu Diambil', ok: 'Sudah Diambil', batal: 'Dibatalkan' }
};

/**
 * Apakah transaksi ikut dihitung di stok & laporan?
 *  - Barang masuk: hanya bila sudah diterima gudang (kosong = data lama/dicatat petugas = sudah diterima).
 *  - Barang keluar: selama belum dibatalkan (yang menunggu diambil sudah "memesan" stok agar tidak diambil orang lain).
 */
function dihitung_(mod, r) {
  const s = String((r && r.serah) || '');
  if (s === 'Dibatalkan') return false;
  if (mod === 'masuk' && s === SERAH.masuk.tunggu) return false;
  return true;
}

/** Transaksi masuk/keluar yang sah untuk perhitungan stok & laporan. */
/** Apakah alur serah terima (menunggu konfirmasi gudang) dinyalakan di Pengaturan? Bawaan: tidak. */
function serahAktif_() {
  return String(getSettings_().SERAH_AKTIF || '').toLowerCase() === 'ya';
}

function trx_(mod) {
  const k = '_trx_' + mod;
  if (!MEMO_[k]) MEMO_[k] = readAll_(mod).filter(function (r) { return dihitung_(mod, r); });
  return MEMO_[k];
}

/* ===================== PENGUNCI FORMAT (agar data & nomor tidak pernah berubah) ===================== */
/**
 * Pengaturan berikut menentukan bentuk nomor BAST dan siapa yang boleh mengisi form.
 * Setelah dipakai, nilainya DIKUNCI: tidak bisa diubah dari aplikasi (termasuk oleh Admin).
 * Bila memang perlu diubah: jalankan bukaKunciFormat() dari editor (terbuka 30 menit), ubah, selesai.
 */
const FORMAT_TERKUNCI = ['BAST_PREFIX', 'KODE_NP_MASUK', 'KODE_NP_KELUAR', 'NO_KELUAR_FORMAT', 'NO_MASUK_FORMAT', 'DOMAIN_EMAIL'];
/** BARDANG daerah yang dikelola pusat: pengaturan berisi file Google Drive milik akun pusat, hanya diatur pusat. */
const KUNCI_DAERAH = ['FOLDER_LAMPIRAN_ID', 'ADZAN_FILE_ID', 'ADZAN_SUBUH_FILE_ID'];
/** Template dokumen daerah: hanya template pusat atau salinan di folder daerahnya sendiri (DaerahPusat.gs). */
const TEMPLATE_KEYS = ['TEMPLATE_BAST_ID', 'TEMPLATE_SPPB_ID'];
/** Satu-satunya domain email yang boleh mengisi Google Form dan menerima PDF. Tidak bisa diubah dari aplikasi. */
const DOMAIN_KANTOR = 'baznas.go.id';
// Akun Admin di BARDANG PUSAT hanya bisa dibuka lewat kode verifikasi yang dikirim ke email ini
const ADMIN_PUSAT_EMAIL = 'muhammad.sidiq@baznas.go.id';
/**
 * Link pembungkus GitHub (kamera langsung) untuk aplikasi ini. Pusat = link biasa.
 * Daerah = link yang sama + ?app=<ID deployment daerah>, dibuat otomatis dari link /exec daerah itu sendiri,
 * jadi pusat tidak perlu mendaftarkan apa pun di GitHub.
 */
const PEMBUNGKUS_URL = 'https://muhammadsidiq-max.github.io/bardang-baznas-ri/bardang-app/';
function linkKamera_() {
  if (bardangPusat_()) return PEMBUNGKUS_URL;
  try {
    const m = String(ScriptApp.getService().getUrl() || '').match(/\/s\/(AKfyc[\w-]{20,120})\/exec/);
    return m ? PEMBUNGKUS_URL + '?app=' + m[1] : '';
  } catch (e) { return ''; }
}
/** true = ini BARDANG pusat (DB_GUDANG_BAZNAS). false = salinan BAZNAS daerah. */
function bardangPusat_() { return idSs_() === SPREADSHEET_ID; }
const ZONA_WAKTU = 'Asia/Jakarta';

function formatTerbuka_() {
  const v = Number(PropertiesService.getScriptProperties().getProperty('FORMAT_BUKA_SAMPAI') || 0);
  return v > Date.now();
}

/** Jalankan dari editor bila format nomor memang harus diubah. Kunci terbuka 30 menit lalu tertutup sendiri. */
function bukaKunciFormat() {
  PropertiesService.getScriptProperties().setProperty('FORMAT_BUKA_SAMPAI', String(Date.now() + 30 * 60 * 1000));
  log_({ username: 'editor' }, 'BUKA KUNCI FORMAT', 'pengaturan', '30 menit');
  Logger.log('Kunci format dibuka selama 30 menit. Ubah di menu Pengaturan aplikasi, lalu kunci tertutup otomatis.');
}

/** Tutup kunci format sekarang juga. */
function kunciFormat() {
  PropertiesService.getScriptProperties().deleteProperty('FORMAT_BUKA_SAMPAI');
  Logger.log('Format nomor & domain email dikunci.');
}

/**
 * Periksa zona waktu skrip & spreadsheet. Keduanya harus Asia/Jakarta agar tanggal tidak bergeser.
 * Tidak mengubah apa pun (mengubah zona waktu spreadsheet lama bisa menggeser tanggal yang sudah ada).
 */
function cekZonaWaktu_() {
  const out = [];
  const skrip = Session.getScriptTimeZone();
  let sheet = '';
  try { sheet = ss_().getSpreadsheetTimeZone(); } catch (e) { /* abaikan */ }
  if (skrip !== ZONA_WAKTU && skrip !== 'Asia/Bangkok') out.push('Zona waktu skrip = ' + skrip + ' (seharusnya ' + ZONA_WAKTU + '). Ubah di Project Settings → Time zone.');
  if (sheet && sheet !== ZONA_WAKTU) out.push('Zona waktu spreadsheet = ' + sheet + ' (seharusnya ' + ZONA_WAKTU + '). JANGAN diubah manual: jalankan fungsi perbaikiZonaWaktuSpreadsheet dari editor Apps Script.');
  return out;
}

/**
 * Jalankan SEKALI dari editor (pilih perbaikiZonaWaktuSpreadsheet lalu Run) SETELAH zona waktu skrip diubah ke Jakarta.
 * Mengganti zona waktu spreadsheet ke Asia/Jakarta TANPA menggeser tanggal yang sudah tersimpan:
 *  1. membuat cadangan data,
 *  2. membaca semua sel tanggal (sebagai waktu sebenarnya),
 *  3. mengganti zona waktu spreadsheet,
 *  4. menulis ulang sel tanggal itu, sehingga tanggal di sheet & di aplikasi tetap sama dan benar.
 * Sel teks/angka tidak disentuh. Aman dijalankan lagi (bila sudah Jakarta, tidak ada yang diubah).
 */
function perbaikiZonaWaktuSpreadsheet() {
  const skrip = Session.getScriptTimeZone();
  if (skrip !== ZONA_WAKTU && skrip !== 'Asia/Bangkok') {
    throw new Error('Ubah dulu zona waktu skrip ke (GMT+07:00) Jakarta di Project Settings, lalu jalankan lagi. Sekarang: ' + skrip);
  }
  const ss = ss_();
  const lama = ss.getSpreadsheetTimeZone();
  if (lama === ZONA_WAKTU) { Logger.log('Zona waktu spreadsheet sudah ' + ZONA_WAKTU + '. Tidak ada yang diubah.'); return; }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    if (typeof cadangkanData === 'function') Logger.log('Cadangan dibuat: ' + cadangkanData());
    // 1. Kumpulkan semua sel bertipe tanggal (nilai Date = waktu sebenarnya, tidak terpengaruh zona waktu)
    const kumpulan = [];
    ss.getSheets().forEach(function (sh) {
      const n = sh.getLastRow(), c = sh.getLastColumn();
      if (n < 1 || c < 1) return;
      const v = sh.getRange(1, 1, n, c).getValues();
      const sel = [];
      v.forEach(function (row, i) { row.forEach(function (x, j) { if (x instanceof Date && !isNaN(x.getTime())) sel.push([i + 1, j + 1, x]); }); });
      if (sel.length) kumpulan.push({ sh: sh, sel: sel });
    });
    // 2. Ganti zona waktu spreadsheet
    ss.setSpreadsheetTimeZone(ZONA_WAKTU);
    SpreadsheetApp.flush();
    // 3. Tulis ulang waktu yang sama → tampil benar dalam WIB
    let jumlah = 0;
    kumpulan.forEach(function (k) {
      k.sel.forEach(function (s) { k.sh.getRange(s[0], s[1]).setValue(s[2]); jumlah++; });
    });
    SpreadsheetApp.flush();
    invalidate_();
    refreshStokSheet_();
    log_({ username: 'editor' }, 'ZONA WAKTU', 'spreadsheet', lama + ' → ' + ZONA_WAKTU + ', ' + jumlah + ' sel tanggal ditulis ulang');
    Logger.log('Selesai. Zona waktu spreadsheet: ' + lama + ' → ' + ZONA_WAKTU + '. ' + jumlah + ' sel tanggal ditulis ulang (nilainya tetap).');
  } finally { lock.releaseLock(); }
}

/** Ambil ID file Google Drive dari isian (boleh ID saja atau link lengkap). */
function idDrive_(v) {
  v = String(v || '').trim();
  const m = v.match(/\/d\/([\w-]{20,})/) || v.match(/[?&]id=([\w-]{20,})/) || v.match(/^([\w-]{20,})$/);
  return m ? m[1] : '';
}

/** Data audio adzan untuk diputar di browser (dibaca dari Google Drive milik pemilik skrip). */
function adzanAudio_(jenis) {
  const st = getSettings_();
  // Urutan: adzan Subuh khusus (bila ada) → isian Pengaturan → file bawaan → cari file "Adzan BARDANG.mp3" di Drive
  const calon = [jenis === 'subuh' ? st.ADZAN_SUBUH_FILE_ID : '', st.ADZAN_FILE_ID, SETTING_DEFAULTS.ADZAN_FILE_ID]
    .map(idDrive_).filter(String);
  let file = null;
  for (let i = 0; i < calon.length && !file; i++) { try { file = DriveApp.getFileById(calon[i]); } catch (e) { /* coba berikutnya */ } }
  if (!file) { const it = DriveApp.getFilesByName('Adzan BARDANG.mp3'); if (it.hasNext()) file = it.next(); }
  if (!file) return null;
  const blob = file.getBlob();
  const bytes = blob.getBytes();
  if (bytes.length > 9 * 1024 * 1024) throw new Error('File adzan terlalu besar (maksimal 9 MB). Gunakan MP3 yang lebih kecil.');
  const mime = String(blob.getContentType() || '');
  return { mime: /^audio\//.test(mime) ? mime : 'audio/mpeg', data: Utilities.base64Encode(bytes) };
}

/**
 * Daftar pilihan untuk Google Form (pilihan klik) dan saran pencarian di form aplikasi.
 * Divisi/Unit Kerja dan Direktorat/Biro mengikuti Struktur Organisasi BAZNAS RI periode 2026–2031.
 * "Lainnya"/"Other" di Google Form = pilihan Other bawaan (pengisi mengetik sendiri).
 */
const PILIHAN = {
  satuan: ['Pcs', 'Unit', 'Paket', 'Set', 'Dus', 'Box', 'Strip', 'Botol', 'Pouch', 'Karung', 'Kg', 'Liter', 'Karton', 'Rim', 'Pack', 'Pasang', 'Lembar',
    'Buah', 'Kotak', 'Ikat', 'Lusin', 'Kodi', 'Bal', 'Sak', 'Galon', 'Kaleng', 'Tabung', 'Roll', 'Meter', 'Gram', 'Ons', 'Ton', 'Sachet', 'Bungkus', 'Tube', 'Pail'],
  keperluan: ['Kebutuhan Operasional', 'Kegiatan BAZNAS', 'Penyaluran Bantuan', 'Bantuan Kemanusiaan', 'Kegiatan Kebencanaan',
    'Kebutuhan Divisi', 'Barang Titipan', 'Pengadaan Barang'],
  jabatan: ['Staf', 'Senior Staf', 'Kadiv/Kabag', 'Direktur'],
  lokasi: ['Gudang Ruko Matraman', 'Gedung Pusat'],
  // Kategori awal; kategori yang sudah ada di Master Barang ikut ditambahkan otomatis (lihat pilihan_)
  kategori: ['Sembako', 'Makanan & Minuman', 'Pakaian & Tekstil', 'Perlengkapan Ibadah', 'Perlengkapan Sekolah',
    'Kesehatan & Obat-obatan', 'Perlengkapan Kebersihan', 'Alat Tulis Kantor', 'Elektronik', 'Perlengkapan Kebencanaan'],
  direktorat: [
    // Sekretaris Utama
    'Biro Media dan Komunikasi Publik', 'Biro Hukum dan Kelembagaan', 'Biro Kerja Sama dan Protokoler',
    // Deputi I
    'Direktorat Pengumpulan Badan Negara', 'Direktorat Pengumpulan Badan Swasta', 'Direktorat Pengumpulan Profesi dan Perorangan',
    'Direktorat Layanan Muzaki', 'Direktorat Infak, Sedekah, dan Dana Sosial Keagamaan Lainnya',
    // Deputi II
    'Direktorat Pendistribusian', 'Direktorat Pendayagunaan', 'Direktorat Pemberdayaan',
    // Deputi III
    'Direktorat Keuangan', 'Direktorat SDM', 'Direktorat Digitalisasi dan IT', 'Direktorat Logistik, Umum, dan Kerumahtanggaan',
    // Deputi IV
    'Direktorat Riset, Kajian, dan Pengembangan', 'Direktorat Perencanaan dan Inovasi',
    // Deputi V
    'Direktorat Kepatuhan, Manajemen Risiko, dan Monev', 'Direktorat Audit',
    // Deputi VI
    'Direktorat Pembinaan BAZNAS Daerah', 'Direktorat Pelaporan dan Koordinasi',
    // BAZNAS Institute & Satgas
    'Lembaga Sertifikasi Profesi', 'Pusat Pendidikan dan Pelatihan / Pusat Pengembangan Sumber Daya Manusia',
    'Satuan Tugas Khusus Mobilisasi ZIS & DSKL'
  ],
  divisi: [
    // Sekretaris Utama
    'Sekretariat Utama', 'Fungsional Tenaga Ahli',
    'Bagian Hubungan Masyarakat', 'Bagian Corporate Communication',
    'Bagian Peraturan dan Produk Hukum', 'Bagian Pendampingan dan Advokasi Hukum', 'Bagian Arsip dan PPID',
    'Bagian Kerja Sama K/L, NGO, dan Yayasan', 'Bagian Kerja Sama Internasional dan World Zakat Forum', 'Bagian Protokoler',
    'Bagian Perencanaan dan Informasi', 'Bagian Keuangan APBN', 'Kelompok Jabatan Fungsional',
    'Satuan Tugas Khusus Mobilisasi ZIS & DSKL',
    // Sekretariat & unit pendukung deputi
    'Sekretariat Deputi I', 'Digitalisasi dan Pusat Data Deputi I', 'Marketing Komunikasi Deputi I',
    'Sekretariat Deputi II', 'Digitalisasi dan Pusat Data Deputi II', 'Laporan dan Dampak Program Deputi II',
    'Sekretariat Deputi III', 'Sekretariat Deputi IV', 'Sekretariat Deputi V', 'Sekretariat Deputi VI',
    // Deputi I
    'Divisi Kementerian dan Lembaga Non-Kementerian', 'Divisi BUMN',
    'Divisi Lembaga Tinggi Negara, Komisi Negara, Alat Negara, dan Lembaga Lainnya', 'Divisi Pengumpulan Luar Negeri dan Mitra Internasional',
    'Divisi Usaha Pertanian, Peternakan, dan Perikanan', 'Divisi Usaha Jasa dan Perdagangan',
    'Divisi Usaha Tambang, Galian, Emas, Perak, dan Logam Mulia', 'Divisi Usaha Jasa Keuangan dan Perbankan',
    'Divisi Profesi Kesehatan, Akuntan, Profesi Hukum, Lawyer, dan Engineering', 'Divisi Profesi Media, Seni dan Kreatif, dan Umum',
    'Divisi Ritel', 'Divisi Digital',
    'Divisi Data Optimasi (Service Development)', 'Divisi Layanan Muzaki Perorangan dan Prioritas', 'Divisi Layanan Muzaki Korporasi', 'Divisi Promosi',
    'Divisi Qurban, Dam, dan Aqiqah', 'Divisi Infak, Sedekah, Hibah, dan Umum', 'Divisi CSR (Infak Terikat)', 'Divisi Waris, Wasiat, Kafarat, dan Fidyah',
    // Deputi II
    'Divisi Penanganan Fakir Miskin dan Siaga Dhuafa', 'Divisi Penanganan Ghorimin, Riqab, dan Ibnu Sabil', 'Divisi Penanganan Bencana dan Kemanusiaan',
    'Divisi Usaha Pertanian dan Perikanan', 'Divisi Perdagangan dan Umum', 'Divisi Microfinance', 'Divisi Usaha Peternakan, Qurban, Dam, dan Aqiqah',
    'Divisi Pendidikan dan Vokasional', 'Divisi Kesehatan', 'Divisi Dakwah, Muallaf, dan Sabilillah',
    // Deputi III
    'Divisi Keuangan Operasional', 'Divisi Keuangan Umum', 'Divisi Keuangan Khusus', 'Divisi Manajemen Kas dan Analisa Keuangan',
    'Divisi Akuntansi dan Pelaporan', 'Divisi Pajak',
    'Divisi Perencanaan dan Strategi SDM', 'Divisi Manajemen Talenta SDM', 'Divisi Layanan SDM',
    'Divisi Pengembangan dan Manajemen Kinerja SDM', 'Divisi Performance dan Disiplin SDM',
    'Divisi Inovasi Digitalisasi, dan Pengembangan Teknologi', 'Divisi Keamanan Siber dan Infrastruktur IT', 'Divisi Data Analisis',
    'Divisi Pengembangan Teknologi BAZNAS Daerah',
    'Divisi Logistik Reguler', 'Divisi Logistik Khusus', 'Divisi Umum dan Kerumahtanggaan',
    // Deputi IV
    'Divisi / Grup Riset Kajian Pengembangan Muzaki', 'Divisi / Grup Riset Kajian Pengembangan Mustahik',
    'Divisi / Grup Riset Kajian Zakat Perekonomian Nasional, dan Internasional',
    'Divisi Perencanaan dan Inovasi ZIS DSKL BAZNAS', 'Divisi Perencanaan dan Inovasi ZIS DSKL Nasional',
    // Deputi V
    'Divisi Monev dan Manajemen Risiko', 'Divisi Kepatuhan, Sistem, Prosedur dan Mutu', 'Fungsional Audit Umum', 'Fungsional Audit Khusus',
    // Deputi VI
    'Divisi Pembinaan Wilayah 1', 'Divisi Pembinaan Wilayah 2', 'Divisi Pembinaan Wilayah 3', 'Divisi Pembinaan Wilayah 4',
    'Divisi Pembinaan Wilayah 5', 'Divisi Pembinaan Wilayah 6', 'Divisi Pelaporan Nasional', 'Divisi Koordinasi LAZ',
    // BAZNAS Institute
    'Lembaga Sertifikasi Profesi', 'Pusat Pendidikan dan Pelatihan / Pusat Pengembangan Sumber Daya Manusia'
  ]
};

/** Daftar pilihan; divisi & direktorat diurutkan abjad agar mudah dicari di dropdown. */
function pilihan_(nama) {
  let base = PILIHAN[nama] || [];
  if (nama === 'kategori') {
    try { base = base.concat(readAll_('master').map(function (r) { return r.kategori; }).filter(String)); } catch (e) { /* sheet belum ada */ }
  }
  const list = base.filter(function (v, i, a) { return a.indexOf(v) === i; });
  // Diurutkan abjad agar di Google Form bisa melompat dengan mengetik huruf awal saat daftar terbuka
  return ['divisi', 'direktorat', 'satuan', 'kategori'].indexOf(nama) >= 0 ? list.slice().sort(function (a, b) { return a.localeCompare(b, 'id'); }) : list;
}

/** "Direktorat Keuangan" → "Keuangan", karena dokumen mencetak "Direktur/Kepala Biro <nama>". */
function biroSingkat_(v) {
  return String(v || '').trim().replace(/^(Direktorat|Biro)\s+/i, '');
}

/** Gabungkan NIA dan Jabatan PIC dari Google Form menjadi "NIA / Jabatan" (NIA "-" diabaikan). */
function niaJabatan_(nia, jabatan) {
  return [nia, jabatan].map(function (x) { return String(x || '').trim(); })
    .filter(function (x) { return x && x !== '-'; }).join(' / ');
}

/* ===================== WEB APP ===================== */
function doGet(e) {
  const t = HtmlService.createTemplateFromFile('Index');
  // Parameter link (?formulir=…&d=…) diteruskan ke halaman: formulir tanpa login & BARDANG daerah (Formulir.gs, DaerahPusat.gs)
  const prm = {};
  const asal = (e && e.parameter) || {};
  ['formulir', 'd'].forEach(function (k) { if (asal[k]) prm[k] = String(asal[k]).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40); });
  t.param = JSON.stringify(prm).replace(/</g, '\\u003c');
  return t.evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    // ALLOWALL: agar bisa dibuka di dalam aplikasi BARDANG yang dipasang di HP/laptop (PWA/APK)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/** Satu pintu untuk semua panggilan dari client. */
function api(token, action, p) {
  p = p || {};
  try {
    if (!creditValid_()) throw new Error('Aplikasi tidak dapat dijalankan karena identitas pengembang telah diubah. Hubungi pengembang aplikasi.');
    // BARDANG daerah yang dikelola pusat (DaerahPusat.gs): halaman tanpa login memakai link ?d=<kode daerah>
    kembaliPusat_(); // setiap panggilan mulai dari pusat
    const kodeLink = String(p.__d || '').trim();
    delete p.__d;
    if (kodeLink && typeof pakaiDaerah_ === 'function') pakaiDaerah_(kodeLink);
    // Login selalu mulai dari pusat: akun daerah dikenali dari username-nya
    if (action === 'login') { kembaliPusat_(); return ok_(login_(p.username, p.password, p.perangkat)); }
    if (action === 'loginOtp') { kembaliPusat_(); return ok_(loginOtp_(p.tiket, p.kode, !!p.ingat)); }
    // Link formulir untuk halaman depan & login (tanpa login): Google Form pusat, atau Formulir BARDANG (Formulir.gs)
    if (action === 'publicForms') return ok_(linkFormPublikSemua_());
    // Suara adzan untuk halaman depan (tanpa login)
    if (action === 'adzanAudio') return ok_(adzanAudio_(p.jenis === 'subuh' ? 'subuh' : 'umum'));
    // Serah terima mandiri dengan barcode BAST + PIN dari email (tanpa login). Petugas yang login tidak perlu PIN.
    if (action === 'mandiriInfo' || action === 'mandiriSelesai') {
      wajibQC_();
      let u = null;
      if (token) { try { u = auth_(token); } catch (e) { u = null; } }
      // Akun dari pusat/daerah lain diperlakukan sebagai pengunjung (wajib PIN), tidak bisa melewati PIN di gudang lain
      if (u && String(u.daerah || '') !== daerahAktif_()) u = null;
      return ok_(action === 'mandiriInfo' ? mandiriInfo_(u, p) : mandiriSelesai_(u, p));
    }
    // Formulir BARDANG tanpa login (Formulir.gs)
    if (typeof apiPublikTambahan_ === 'function') {
      const pub = apiPublikTambahan_(action, p);
      if (pub) return ok_(pub.data);
    }
    // Rincian QC satu barang untuk dashboard publik (tanpa login, hanya lihat)
    if (action === 'publicQcDetail') {
      if (!PUBLIC_DASHBOARD) throw new Error('PUBLIC_DISABLED');
      wajibQC_();
      return ok_(qcDetail_(p.kode, true));
    }
    if (action === 'publicDashboard') {
      if (!PUBLIC_DASHBOARD) throw new Error('PUBLIC_DISABLED');
      return ok_({ dashboard: getDashboard_(), instansi: getSettings_().INSTANSI, credit: APP_CREDIT, linkKamera: linkKamera_(), linkApps: urlAplikasi_() });
    }
    const user = auth_(token);
    // Akun daerah bekerja di spreadsheet daerahnya sendiri; akun pusat selalu di spreadsheet pusat
    if (user.daerah) {
      try { pakaiDaerah_(user.daerah); }
      catch (eD) { CacheService.getScriptCache().remove('sess_' + token); throw new Error('SESSION_EXPIRED'); }
    } else kembaliPusat_();
    const daerah = daerahAktif_();
    const tanpaGoogleForm = function () {
      throw new Error('BARDANG daerah memakai Formulir BARDANG (tanpa Google Form). Link formulir ada di menu Isian Formulir.');
    };
    switch (action) {
      case 'bootstrap':
        if (typeof pastikanBarcode_ === 'function') { try { pastikanBarcode_(); } catch (e) { /* dicoba lagi lain kali */ } }
        return ok_({ user: Object.assign({}, user, { pusat: !daerah && bardangPusat_(),
          // Masih memakai password sementara dari pusat → aplikasi meminta ganti password
          wajibGantiPassword: !!(daerah && typeof pwSementara_ === 'function' && (pwSementara_(daerah) || {}).u === user.username) }), credit: APP_CREDIT, schema: publicSchema_(), refs: getRefs_(), settings: getSettings_(),
        formUrl: !daerah && typeof googleFormUrl_ === 'function' ? googleFormUrl_() : '', linkKamera: linkKamera_(), linkApps: urlAplikasi_() });
      case 'refs': return ok_(getRefs_());
      // Barcode, scan barang keluar, label, dan QC (QC.gs)
      case 'qcInfo': wajibQC_(); return ok_(qcPublik_());
      case 'qcDetail': wajibQC_(); return ok_(qcDetail_(p.kode, false));
      case 'scanKeluar': need_(user, CAN_WRITE); wajibQC_(); return ok_(scanKeluar_(user, p));
      case 'masukBanyak': need_(user, CAN_WRITE); wajibQC_(); return ok_(masukBanyak_(user, p));
      // Serah terima: daftar menunggu / mandiri belum dicek, dan tandai sudah dicek (petugas)
      case 'serahDaftar': need_(user, CAN_WRITE); wajibQC_(); return ok_(serahDaftar_());
      case 'serahCek': need_(user, CAN_WRITE); wajibQC_(); return ok_(serahCek_(user, p));
      case 'labelData': wajibQC_(); return ok_(labelData_());
      case 'labelTandai': need_(user, CAN_WRITE); wajibQC_(); return ok_(labelTandai_(user, p));
      case 'labelHapus': need_(user, ['Admin']); wajibQC_(); return ok_(labelHapus_(user, p));
      case 'kartuPengambil': need_(user, ['Admin']); wajibQC_(); return ok_(kartuPengambilUnduh_(p));
      case 'ujiQC': need_(user, ['Admin']); wajibQC_(); return ok_(kirimInfoQC_(true));
      case 'list': return ok_(listModule_(p.module));
      case 'save': need_(user, CAN_WRITE); return ok_(saveRecord_(user, p.module, p.record || {}));
      case 'delete': need_(user, CAN_DELETE); return ok_(deleteRecord_(user, p.module, p.id));
      case 'dashboard': return ok_(getDashboard_());
      case 'stok': return ok_(computeStock_().list);
      case 'kartu': return ok_(getKartuStok_(p.kode));
      case 'rekap': return ok_(getRekap_(p.year, p.month));
      case 'upload': need_(user, CAN_WRITE); return ok_(uploadFile_(p));
      case 'bastPdf': need_(user, CAN_WRITE); return ok_(saveBastPdf_(user, p));
      case 'dokPdf': return ok_(dokPdf_(user, p));
      case 'kirimUlangEmail':
        need_(user, CAN_WRITE);
        if (typeof kirimUlangEmail_ !== 'function') throw new Error('File FormProses.gs belum ditambahkan ke proyek Apps Script.');
        return ok_(kirimUlangEmail_(user, p));
      case 'formPersediaanInfo': if (daerah) tanpaGoogleForm(); return ok_({
        url: typeof fpUrl_ === 'function' ? fpUrl_() : '', siap: typeof buatFormPersediaan_ === 'function',
        versiLama: typeof FP_VERSI !== 'undefined' && !!fpUrl_() && PropertiesService.getScriptProperties().getProperty(FP_PROP + '_VER') !== FP_VERSI
      });
      case 'buatFormPersediaan':
        need_(user, ['Admin']);
        if (daerah) tanpaGoogleForm();
        if (typeof buatFormPersediaan_ !== 'function') throw new Error('File FormPersediaan.gs belum ditambahkan ke proyek Apps Script.');
        try { return ok_(buatFormPersediaan_()); }
        catch (e) { throw new Error('Google Form belum bisa dibuat dari aplikasi (' + e.message + '). Jalankan fungsi buatFormPersediaan sekali dari editor Apps Script untuk memberi izin.'); }
      case 'titipanLampiran': need_(user, CAN_WRITE); return ok_(setTitipanLampiran_(user, p));
      case 'setLampiran': need_(user, CAN_WRITE); return ok_(setLampiran_(user, p));
      case 'arsipList': return ok_(listArsip_());
      case 'arsipUpload': need_(user, CAN_WRITE); return ok_(uploadArsip_(user, p));
      case 'arsipDelete': need_(user, CAN_DELETE); return ok_(deleteArsip_(user, p.id));
      case 'formInfo': if (daerah) tanpaGoogleForm(); return ok_({
        url: typeof googleFormUrl_ === 'function' ? googleFormUrl_() : '', siap: typeof buatGoogleForm_ === 'function',
        versiLama: typeof FORM_VERSI !== 'undefined' && !!googleFormUrl_() && PropertiesService.getScriptProperties().getProperty('GFORM_TITIPAN_ID_VER') !== FORM_VERSI
      });
      case 'buatForm':
        need_(user, ['Admin']);
        if (daerah) tanpaGoogleForm();
        if (typeof buatGoogleForm_ !== 'function') throw new Error('File FormGoogle.gs belum ditambahkan ke proyek Apps Script.');
        try { return ok_(buatGoogleForm_()); }
        catch (e) { throw new Error('Google Form belum bisa dibuat dari aplikasi (' + e.message + '). Jalankan fungsi buatGoogleForm sekali dari editor Apps Script untuk memberi izin.'); }
      // Pemantauan & perbaikan cepat PDF Google Form (Admin)
      case 'statusPdf':
        need_(user, ['Admin']);
        // Daerah: PDF dikirim langsung saat isian Formulir BARDANG disetujui (lihat menu Isian Formulir)
        if (daerah) return ok_({ hit: { ok: 0, menunggu: 0, gagal: 0, ditolak: 0, tanpaEmail: 0 }, masalah: [], trigger: [],
          kuota: MailApp.getRemainingDailyQuota(), domain: domainEmail_(), zona: [] });
        if (typeof statusPdf_ !== 'function') throw new Error('File FormProses.gs belum ditambahkan ke proyek Apps Script.');
        return ok_(statusPdf_());
      case 'ulangPdfGagal':
        need_(user, ['Admin']);
        if (daerah) throw new Error('Untuk BARDANG daerah, kirim ulang PDF dari menu Isian Formulir (tombol Kirim ulang PDF).');
        if (typeof ulangPdfGagal_ !== 'function') throw new Error('File FormProses.gs belum ditambahkan ke proyek Apps Script.');
        return ok_(ulangPdfGagal_(user));
      case 'changePassword': return ok_(changePassword_(user, p.oldPassword, p.newPassword));
      case 'users': need_(user, ['Admin']); return ok_(listUsers_());
      case 'saveUser': need_(user, ['Admin']); return ok_(saveUser_(user, p.user || {}));
      case 'deleteUser': need_(user, ['Admin']); return ok_(deleteUser_(user, p.username));
      case 'pembaruan':
        need_(user, ['Admin']);
        // Daerah yang dikelola pusat memakai kode pusat: selalu versi terbaru, tidak perlu menempel kode
        if (daerah) return ok_({ versi: BARDANG_VERSI, pusat: false, ada: false, terbaru: BARDANG_VERSI, tanggal: '', catatan: [], file: [] });
        if (typeof infoPembaruan_ !== 'function') throw new Error('File Pembaruan.gs belum ditambahkan ke proyek Apps Script.');
        return ok_(infoPembaruan_(!!p.paksa));
      case 'settings': return ok_(Object.assign({}, getSettings_(), {
        DOMAIN_EMAIL: bardangPusat_() ? DOMAIN_KANTOR : domainEmail_().join(', '), _pusat: bardangPusat_(),
        // Admin daerah boleh mengubah kode/format nomor sendiri (diperiksa agar tidak bertabrakan, lihat cekFormatNomor_)
        _kunci: !formatTerbuka_() && !daerah, _zona: cekZonaWaktu_(),
        _waToken: !daerah && !!PropertiesService.getScriptProperties().getProperty('TG_TOKEN'), // token tidak pernah dikirim ke browser
        _tgChat: !daerah && !!PropertiesService.getScriptProperties().getProperty('TG_CHAT_ID'),
        _daerah: daerah
      }));
      case 'ujiWa':
        need_(user, ['Admin']);
        if (typeof ujiWhatsApp_ !== 'function') throw new Error('File SerahTerima.gs belum ditambahkan ke proyek Apps Script.');
        return ok_(ujiWhatsApp_(user));
      case 'saveSettings': need_(user, ['Admin']); return ok_(saveSettings_(user, p.settings || {}));
      case 'logout': CacheService.getScriptCache().remove('sess_' + token); return ok_(true);
      default: {
        // Isian Formulir & Daerah (Formulir.gs, DaerahPusat.gs)
        const tambahan = typeof apiTambahan_ === 'function' ? apiTambahan_(user, action, p) : null;
        if (tambahan) return ok_(tambahan.data);
        throw new Error('Aksi tidak dikenal: ' + action);
      }
    }
  } catch (e) {
    return { ok: false, error: e && e.message ? e.message : String(e) };
  }
}

function ok_(data) { return { ok: true, data: data }; }

/** Aksi tambahan dari file lain: Isian Formulir (Formulir.gs) dan Daerah (DaerahPusat.gs). null = bukan aksi mereka. */
function apiTambahan_(user, action, p) {
  if (typeof apiIsian_ === 'function') { const r = apiIsian_(user, action, p); if (r) return r; }
  if (typeof apiDaerah_ === 'function') { const r = apiDaerah_(user, action, p); if (r) return r; }
  return null;
}

/** Fitur barcode & QC butuh file QC.gs di proyek Apps Script. */
function wajibQC_() {
  if (typeof statusQC_ !== 'function') throw new Error('File QC.gs belum ditambahkan ke proyek Apps Script.');
}

/* ===================== BARANG KELUAR URGENT ===================== */
/**
 * BAST keluar urgent yang belum lengkap: bukti ACC belum diunggah, atau pindaian BAST bertanda tangan
 * (kolom Lampiran BAST) belum ada. Satu baris per No. BAST. rows = data Barang Keluar (boleh dari trx_).
 */
function urgentBelumLengkap_(rows) {
  const out = [], sudah = {};
  (rows || []).forEach(function (r) {
    if (String(r.urgent || '') !== 'Ya' || r.serah === 'Dibatalkan') return;
    const no = r.noFpb || r.id;
    if (sudah[no]) return;
    const grup = r.noFpb ? rows.filter(function (x) { return x.noFpb === r.noFpb && x.serah !== 'Dibatalkan'; }) : [r];
    const ada = function (k) { return grup.map(function (x) { return x[k]; }).filter(function (u) { return /^https:\/\//.test(String(u || '')); })[0] || ''; };
    const bukti = ada('buktiUrgent'), bast = ada('lampiran');
    sudah[no] = true;
    if (bukti && bast) return;
    out.push({
      id: grup[0].id, nomor: r.noFpb || '', kode: typeof kodeAmbil_ === 'function' ? kodeAmbil_(r.noFpb) : '',
      tanggal: r.tanggal || '', pemohon: r.pemohon || '', pic: r.pic || '', acc: r.accUrgent || '', alasan: r.alasanUrgent || '',
      bukti: bukti, bast: bast, dicatat: r.createdBy || '',
      items: grup.map(function (x) { return { nama: x.nama, qty: x.qty, satuan: x.satuan }; })
    });
  });
  return out.sort(function (a, b) { return (a.tanggal || '').localeCompare(b.tanggal || ''); });
}

/* ===================== AUTENTIKASI ===================== */
function login_(username, password, perangkat) {
  username = String(username || '').trim().toLowerCase();
  if (!username || !password) throw new Error('Username dan password wajib diisi.');
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + username;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Terlalu banyak percobaan gagal. Coba lagi dalam 10 menit.');

  let u = readUsers_().find(function (x) { return x.username === username; });
  // Bukan akun pusat: mungkin akun BARDANG daerah (DaerahPusat.gs) → buka spreadsheet daerahnya
  if (!u && typeof cariAkunDaerah_ === 'function') {
    const kode = cariAkunDaerah_(username);
    if (kode) { pakaiDaerah_(kode); u = readUsers_().find(function (x) { return x.username === username; }); }
  }
  if (!u || !u.aktif || !cekPassword_(u, password)) {
    cache.put(failKey, String(fails + 1), 600);
    throw new Error('Username atau password salah.');
  }
  cache.remove(failKey);
  // Password lama (SHA-256 sekali) otomatis ditingkatkan ke hash berulang saat login berhasil
  if (!/^v2\$/.test(u.hash)) {
    try { const s2 = Utilities.getUuid(); sheet_(SH.USERS).getRange(u._row, 5, 1, 2).setValues([[s2, hashPassword_(s2, password)]]); } catch (e) { /* coba lagi saat login berikutnya */ }
  }
  // Admin di BARDANG PUSAT: wajib kode verifikasi ke email pemilik (kecuali perangkat yang sudah diingat)
  if (u.role === 'Admin' && bardangPusat_() && !perangkatAdminSah_(perangkat)) return kirimOtpAdmin_(u);
  return buatSesi_(u);
}

function buatSesi_(u) {
  const session = { username: u.username, nama: u.nama, role: u.role };
  if (daerahAktif_()) session.daerah = daerahAktif_(); // akun BARDANG daerah: semua data dari spreadsheet daerahnya
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('sess_' + token, JSON.stringify(session), SESSION_TTL);
  log_(session, 'LOGIN', 'users', '');
  return { token: token, user: session };
}

/* ---------- Verifikasi email untuk Admin pusat ---------- */
const OTP_TTL = 10 * 60;               // kode berlaku 10 menit
const PERANGKAT_HARI = 30;             // "ingat perangkat ini" berlaku 30 hari
const PERANGKAT_PROP = 'ADMIN_PERANGKAT';

function sha_(teks) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(teks), Utilities.Charset.UTF_8)); }

function samarkanEmail_(e) {
  const p = String(e).split('@');
  return p[0].slice(0, 3) + '•••@' + (p[1] || '');
}

function kirimOtpAdmin_(u) {
  const cache = CacheService.getScriptCache();
  // Maksimal 5 kode per 15 menit (mencegah email dibanjiri)
  const kirimKey = 'otpkirim_' + u.username;
  const nKirim = Number(cache.get(kirimKey) || 0);
  if (nKirim >= 5) throw new Error('Terlalu banyak permintaan kode. Coba lagi 15 menit lagi.');
  cache.put(kirimKey, String(nKirim + 1), 900);
  const kode = String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000);
  const tiket = Utilities.getUuid();
  cache.put('otp_' + tiket, JSON.stringify({ username: u.username, h: sha_(tiket + '|' + kode), salah: 0 }), OTP_TTL);
  MailApp.sendEmail({
    to: ADMIN_PUSAT_EMAIL,
    subject: 'Kode masuk Admin ' + APP_NAME + ': ' + kode,
    body: 'Kode verifikasi untuk masuk sebagai Admin ' + APP_NAME + ' (akun ' + u.username + '):\n\n' + kode +
      '\n\nBerlaku 10 menit. Jangan berikan kode ini kepada siapa pun.\n' +
      'Bila Anda tidak sedang masuk ke aplikasi, abaikan email ini dan segera ganti password akun Admin.'
  });
  log_({ username: u.username }, 'KODE ADMIN DIKIRIM', 'users', samarkanEmail_(ADMIN_PUSAT_EMAIL));
  return { otp: true, tiket: tiket, email: samarkanEmail_(ADMIN_PUSAT_EMAIL) };
}

function loginOtp_(tiket, kode, ingat) {
  tiket = String(tiket || '');
  kode = String(kode || '').replace(/\D/g, '');
  if (!tiket) throw new Error('Sesi verifikasi tidak ditemukan. Masuk ulang dengan username dan password.');
  const cache = CacheService.getScriptCache();
  const raw = cache.get('otp_' + tiket);
  if (!raw) throw new Error('Kode sudah kedaluwarsa. Masuk ulang dengan username dan password untuk meminta kode baru.');
  const o = JSON.parse(raw);
  if (o.salah >= 5) { cache.remove('otp_' + tiket); throw new Error('Terlalu banyak kode salah. Masuk ulang untuk meminta kode baru.'); }
  if (!samaAman_(sha_(tiket + '|' + kode), o.h)) {
    o.salah++;
    cache.put('otp_' + tiket, JSON.stringify(o), OTP_TTL);
    throw new Error('Kode salah. Periksa email ' + samarkanEmail_(ADMIN_PUSAT_EMAIL) + '.');
  }
  cache.remove('otp_' + tiket);
  const u = readUsers_().find(function (x) { return x.username === o.username; });
  if (!u || !u.aktif) throw new Error('Akun tidak aktif.');
  const hasil = buatSesi_(u);
  if (ingat) hasil.perangkat = ingatPerangkatAdmin_();
  return hasil;
}

/** Simpan sidik perangkat (hash) yang boleh masuk Admin tanpa kode selama 30 hari. Token asli hanya di perangkat. */
function ingatPerangkatAdmin_() {
  const token = Utilities.getUuid() + Utilities.getUuid();
  const props = PropertiesService.getScriptProperties();
  let list = [];
  try { list = JSON.parse(props.getProperty(PERANGKAT_PROP) || '[]'); } catch (e) { list = []; }
  const now = Date.now();
  list = list.filter(function (x) { return x && x.exp > now; }).slice(-9);
  list.push({ h: sha_(token), exp: now + PERANGKAT_HARI * 86400000 });
  props.setProperty(PERANGKAT_PROP, JSON.stringify(list));
  return token;
}

function perangkatAdminSah_(token) {
  // Darurat (email kode tidak masuk): pemilik menjalankan izinkanAdminTanpaKode30Menit() dari editor Apps Script
  const sampai = Number(PropertiesService.getScriptProperties().getProperty('ADMIN_TANPA_KODE_SAMPAI') || 0);
  if (sampai > Date.now()) return true;
  token = String(token || '');
  if (token.length < 40) return false;
  let list = [];
  try { list = JSON.parse(PropertiesService.getScriptProperties().getProperty(PERANGKAT_PROP) || '[]'); } catch (e) { return false; }
  const h = sha_(token), now = Date.now();
  return list.some(function (x) { return x && x.exp > now && samaAman_(x.h, h); });
}

/** Darurat: bila email kode tidak masuk, jalankan dari editor Apps Script (hanya pemilik yang bisa). Berlaku 30 menit. */
function izinkanAdminTanpaKode30Menit() {
  PropertiesService.getScriptProperties().setProperty('ADMIN_TANPA_KODE_SAMPAI', String(Date.now() + 30 * 60000));
  Logger.log('Selama 30 menit Admin bisa masuk tanpa kode email. Setelah itu kembali wajib kode.');
}

/** Jalankan dari editor bila HP/laptop admin hilang: semua perangkat yang diingat harus memakai kode lagi. */
function lupakanSemuaPerangkatAdmin() {
  PropertiesService.getScriptProperties().deleteProperty(PERANGKAT_PROP);
  Logger.log('Semua perangkat Admin dilupakan. Login Admin berikutnya wajib kode dari email ' + ADMIN_PUSAT_EMAIL + '.');
}

function auth_(token) {
  if (!token) throw new Error('SESSION_EXPIRED');
  const cache = CacheService.getScriptCache();
  let raw = cache.get('sess_' + token);
  if (!raw) throw new Error('SESSION_EXPIRED');
  let sesi;
  try { sesi = JSON.parse(raw); } catch (e) { cache.remove('sess_' + token); throw new Error('SESSION_EXPIRED'); }
  // Akun yang dihapus / dinonaktifkan admin langsung keluar dari aplikasi
  if (cache.get('blok_' + sesi.username)) { cache.remove('sess_' + token); throw new Error('SESSION_EXPIRED'); }
  // Sesi terikat ke tempat akunnya (pusat atau satu daerah). Akun daerah yang dihapus / dipindah tidak bisa memakai sesi lama.
  if (typeof cariAkunDaerah_ === 'function') {
    let milik = null;
    try { milik = cariAkunDaerah_(sesi.username); } catch (e) { milik = null; }
    if (milik !== null && String(milik || '') !== String(sesi.daerah || '')) { cache.remove('sess_' + token); throw new Error('SESSION_EXPIRED'); }
  }
  // Role/nama yang diubah admin langsung berlaku tanpa harus login ulang
  const akun = cache.get('akun_' + sesi.username);
  if (akun) {
    try {
      const a = JSON.parse(akun);
      if (ROLES.indexOf(a.role) >= 0 && (a.role !== sesi.role || a.nama !== sesi.nama)) { sesi.role = a.role; sesi.nama = a.nama; raw = JSON.stringify(sesi); }
    } catch (e) { /* abaikan */ }
  }
  cache.put('sess_' + token, raw, SESSION_TTL); // sliding expiration
  return sesi;
}

/* ---------- Password: hash berulang (HMAC-SHA256) + perbandingan waktu-tetap ---------- */
const PW_ITER = 1000;

function hex_(bytes) {
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

/** Format tersimpan: v2$<iterasi>$<hex>. Jauh lebih lambat ditebak daripada SHA-256 sekali. */
function hashPassword_(salt, pw, iter) {
  iter = iter || PW_ITER;
  const key = Utilities.newBlob(String(salt)).getBytes();
  let b = Utilities.computeHmacSha256Signature(Utilities.newBlob(String(pw)).getBytes(), key);
  for (let i = 1; i < iter; i++) b = Utilities.computeHmacSha256Signature(b, key);
  return 'v2$' + iter + '$' + hex_(b);
}

function samaAman_(a, b) {
  a = String(a); b = String(b);
  let beda = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) beda |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return beda === 0;
}

/** Cocokkan password dengan hash tersimpan (format baru v2 atau format lama SHA-256). */
function cekPassword_(u, pw) {
  if (!u || !u.hash || !pw) return false;
  if (/^v2\$/.test(u.hash)) return samaAman_(hashPassword_(u.salt, pw, Number(u.hash.split('$')[1]) || PW_ITER), u.hash);
  return samaAman_(hash_(u.salt, pw), u.hash);
}

function need_(user, roles) {
  if (roles.indexOf(user.role) < 0) throw new Error('Anda tidak memiliki akses untuk tindakan ini.');
}

function hash_(salt, pw) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + pw, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

function readUsers_() {
  const sh = sheet_(SH.USERS);
  const v = sh.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    if (!String(r[0]).trim()) continue;
    out.push({
      _row: i + 1, username: String(r[0]).trim().toLowerCase(), nama: String(r[1]), role: String(r[2]) || 'Viewer',
      aktif: r[3] === true || String(r[3]).toUpperCase() === 'TRUE', salt: String(r[4]), hash: String(r[5])
    });
  }
  return out;
}

function listUsers_() {
  return readUsers_().map(function (u) { return { username: u.username, nama: u.nama, role: u.role, aktif: u.aktif }; });
}

function saveUser_(admin, u) {
  const username = String(u.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username 3–30 karakter: huruf kecil, angka, titik, strip, garis bawah.');
  if (!String(u.nama || '').trim()) throw new Error('Nama wajib diisi.');
  if (ROLES.indexOf(u.role) < 0) throw new Error('Role tidak valid.');
  const aktif = u.aktif !== false;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const sh = sheet_(SH.USERS);
    const users = readUsers_();
    const ex = users.find(function (x) { return x.username === username; });
    if (u.isNew && ex) throw new Error('Username sudah dipakai.');
    // Username berlaku di semua BARDANG (pusat & daerah yang dikelola pusat), karena login memakai satu halaman
    if (u.isNew && typeof usernameDipakai_ === 'function' && usernameDipakai_(username)) throw new Error('Username sudah dipakai di BARDANG pusat atau daerah lain. Pilih username lain.');
    if (!u.isNew && !ex) throw new Error('Pengguna tidak ditemukan.');
    if (ex && username === admin.username && (u.role !== 'Admin' || !aktif)) {
      throw new Error('Anda tidak bisa menonaktifkan atau menurunkan role akun sendiri.');
    }
    let salt = ex ? ex.salt : '', h = ex ? ex.hash : '';
    if (u.password) {
      cekKekuatanPassword_(u.password, username);
      salt = Utilities.getUuid();
      h = hashPassword_(salt, u.password);
    } else if (!ex) {
      throw new Error('Password wajib diisi untuk pengguna baru.');
    }
    const row = [username, String(u.nama).trim(), u.role, aktif, salt, h, ex ? sh.getRange(ex._row, 7).getValue() : new Date()];
    if (ex) sh.getRange(ex._row, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    if (!ex && daerahAktif_() && typeof catatAkunDaerah_ === 'function') catatAkunDaerah_(username, daerahAktif_());
    const cache = CacheService.getScriptCache();
    if (aktif) cache.remove('blok_' + username); else cache.put('blok_' + username, '1', SESSION_TTL);
    cache.put('akun_' + username, JSON.stringify({ role: u.role, nama: String(u.nama).trim() }), SESSION_TTL); // berlaku di sesi yang sedang terbuka
    log_(admin, ex ? 'UBAH' : 'TAMBAH', 'users', username + ' (' + u.role + ')' + (u.password && ex ? ' — password direset' : ''));
    if (u.password && ex && daerahAktif_() && typeof lupakanPwSementara_ === 'function') lupakanPwSementara_(daerahAktif_(), username);
    return true;
  } finally { lock.releaseLock(); }
}

/** Hapus pengguna (Admin). Tidak bisa menghapus akun sendiri atau Admin aktif terakhir. */
function deleteUser_(admin, username) {
  username = String(username || '').trim().toLowerCase();
  if (!username) throw new Error('Pengguna tidak dikenal.');
  if (username === admin.username) throw new Error('Anda tidak bisa menghapus akun sendiri.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const users = readUsers_();
    const ex = users.find(function (x) { return x.username === username; });
    if (!ex) throw new Error('Pengguna tidak ditemukan (mungkin sudah dihapus).');
    const adminAktif = users.filter(function (x) { return x.role === 'Admin' && x.aktif && x.username !== username; });
    if (ex.role === 'Admin' && !adminAktif.length) throw new Error('Tidak bisa menghapus Admin aktif terakhir.');
    sheet_(SH.USERS).deleteRow(ex._row);
    if (daerahAktif_() && typeof hapusAkunDaerah_ === 'function') hapusAkunDaerah_(username);
    CacheService.getScriptCache().put('blok_' + username, '1', SESSION_TTL); // sesi yang sedang terbuka ikut berakhir
    log_(admin, 'HAPUS', 'users', username + ' (' + ex.role + ')');
    return true;
  } finally { lock.releaseLock(); }
}

function changePassword_(user, oldPw, newPw) {
  cekKekuatanPassword_(newPw, user.username);
  const cache = CacheService.getScriptCache();
  const failKey = 'failpw_' + user.username;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Terlalu banyak percobaan password lama yang salah. Coba lagi dalam 10 menit.');
  const u = readUsers_().find(function (x) { return x.username === user.username; });
  if (!u || !cekPassword_(u, oldPw || '')) { cache.put(failKey, String(fails + 1), 600); throw new Error('Password lama salah.'); }
  cache.remove(failKey);
  if (oldPw === newPw) throw new Error('Password baru harus berbeda dari password lama.');
  const salt = Utilities.getUuid();
  sheet_(SH.USERS).getRange(u._row, 5, 1, 2).setValues([[salt, hashPassword_(salt, newPw)]]);
  log_(user, 'GANTI PASSWORD', 'users', '');
  // Admin daerah mengganti password sementara dari pusat: pusat tidak menyimpan password itu lagi
  if (daerahAktif_() && typeof lupakanPwSementara_ === 'function') lupakanPwSementara_(daerahAktif_(), user.username);
  return true;
}

/** Password minimal 8 karakter, berisi huruf dan angka, tidak sama dengan username, dan bukan password umum. */
function cekKekuatanPassword_(pw, username) {
  pw = String(pw || '');
  if (pw.length < 8) throw new Error('Password minimal 8 karakter.');
  if (pw.length > 100) throw new Error('Password maksimal 100 karakter.');
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) throw new Error('Password harus berisi huruf dan angka.');
  const kecil = pw.toLowerCase();
  if (username && kecil.indexOf(String(username).toLowerCase()) >= 0) throw new Error('Password tidak boleh memuat username.');
  if (['baznas123', 'password1', 'admin1234', '12345678a', 'gudang123', 'bardang123'].indexOf(kecil) >= 0) throw new Error('Password terlalu mudah ditebak.');
}

/* ===================== UTILITAS SHEET ===================== */
let SS_ = null;
let MEMO_ = {};

/**
 * ID spreadsheet data yang dipakai proyek ini.
 *  - BARDANG pusat: selalu konstanta SPREADSHEET_ID (walaupun proyek menempel di spreadsheet lain).
 *  - Salinan BAZNAS daerah: spreadsheet tempelannya sendiri, HANYA bila spreadsheet itu bertanda template BARDANG
 *    atau sudah terkunci ke proyek ini (hasil pasangBardangBaru).
 * Dengan begitu salinan daerah TIDAK PERNAH membuka spreadsheet pusat, dan pusat tidak pernah membuka spreadsheet lain.
 */
let ID_SS_ = '';
/*
 * BARDANG DAERAH YANG DIKELOLA PUSAT (lihat DaerahPusat.gs)
 * Satu proyek & satu link aplikasi, tetapi setiap daerah memakai spreadsheet datanya sendiri.
 * Spreadsheet aktif dipilih per panggilan: dari akun yang login (akun daerah) atau dari link ?d=<kode> (halaman tanpa login).
 */
let ID_DAERAH_ = '', KODE_DAERAH_ = '';
/** Kode daerah yang sedang dibuka pada panggilan ini ('' = pusat). */
function daerahAktif_() { return KODE_DAERAH_; }
/** Pindah ke spreadsheet daerah (kode + ID spreadsheet), atau kembali ke pusat bila kode kosong. Memo data ikut dikosongkan. */
function aturTenant_(kode, ssId) {
  KODE_DAERAH_ = kode ? String(kode) : '';
  ID_DAERAH_ = kode ? String(ssId || '') : '';
  SS_ = null;
  MEMO_ = {};
}
function kembaliPusat_() { if (KODE_DAERAH_ || ID_DAERAH_) aturTenant_('', ''); }

/* ---------- PENGAMAN PEMISAHAN DATA PUSAT ↔ DAERAH ---------- */
/** Penanda tersembunyi di setiap spreadsheet data daerah: nilainya kode daerah pemiliknya. Pusat TIDAK PERNAH punya penanda ini. */
const PENANDA_DAERAH = 'BARDANG_DAERAH';

/**
 * Dipanggil setiap kali spreadsheet data dibuka (ss_), sebelum data apa pun dibaca atau ditulis:
 *  - panggilan pusat hanya boleh membuka spreadsheet pusat (tanpa penanda daerah);
 *  - panggilan daerah hanya boleh membuka spreadsheet yang penandanya = kode daerah itu, dan tidak pernah spreadsheet pusat.
 * Bila tidak cocok, panggilan dihentikan sebelum ada data yang tersentuh.
 */
function jagaPemisahan_(ss) {
  let penanda = '';
  ss.getDeveloperMetadata().forEach(function (m) { if (m.getKey() === PENANDA_DAERAH && !penanda) penanda = String(m.getValue() || ''); });
  if (KODE_DAERAH_) {
    if (ss.getId() === SPREADSHEET_ID) pelanggaran_('data daerah ' + KODE_DAERAH_ + ' diarahkan ke spreadsheet PUSAT');
    if (!penanda) {
      // Daerah yang dibuat sebelum pengaman ini: penanda dipasang sekali di spreadsheet miliknya
      ss.addDeveloperMetadata(PENANDA_DAERAH, KODE_DAERAH_, SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
    } else if (penanda !== KODE_DAERAH_) {
      pelanggaran_('data daerah ' + KODE_DAERAH_ + ' diarahkan ke spreadsheet milik daerah ' + penanda);
    }
  } else if (penanda) {
    pelanggaran_('panggilan pusat diarahkan ke spreadsheet milik daerah ' + penanda);
  }
}

/** Hentikan panggilan dan catat di log eksekusi (Apps Script → Executions). Tidak menulis ke sheet mana pun. */
function pelanggaran_(teks) {
  console.error('PENGAMAN BARDANG: ' + teks);
  SS_ = null;
  MEMO_ = {};
  throw new Error('Pengaman data BARDANG menghentikan proses ini (' + teks + '). Tidak ada data yang diubah. Hubungi Admin BARDANG pusat.');
}
/** true hanya di proyek BARDANG pusat (bukan salinan daerah buatan "Buat salinan"), apa pun daerah yang sedang dibuka. */
function pusatInduk_() {
  const simpan = ID_DAERAH_;
  ID_DAERAH_ = '';
  try { return idSs_() === SPREADSHEET_ID; } finally { ID_DAERAH_ = simpan; }
}
/** Link aplikasi; untuk daerah ditambah ?d=<kode> agar halaman tanpa login (formulir, serah terima) membuka gudang yang benar. */
function urlAplikasi_() {
  let u = '';
  try { u = ScriptApp.getService().getUrl() || ''; } catch (e) { u = ''; }
  return u && KODE_DAERAH_ ? u + '?d=' + encodeURIComponent(KODE_DAERAH_) : u;
}
/** Link formulir tanpa login: Google Form pusat (bila sudah dibuat), selain itu Formulir BARDANG (Formulir.gs). */
function linkFormPublikSemua_() {
  let links = [];
  if (!KODE_DAERAH_ && typeof linkFormPublik_ === 'function') { try { links = linkFormPublik_() || []; } catch (e) { links = []; } }
  if (!links.length && typeof linkFormulirWeb_ === 'function') links = linkFormulirWeb_();
  return links;
}

function idSs_() {
  if (ID_DAERAH_) return ID_DAERAH_;
  if (ID_SS_) return ID_SS_;
  let id = SPREADSHEET_ID;
  try {
    const a = SpreadsheetApp.getActiveSpreadsheet();
    if (a && a.getId() !== SPREADSHEET_ID) {
      const saya = ScriptApp.getScriptId();
      const milikSalinan = a.getDeveloperMetadata().some(function (m) {
        return m.getKey() === PENANDA_TEMPLATE || (m.getKey() === KUNCI_SKRIP && m.getValue() === saya);
      });
      if (milikSalinan) id = a.getId();
    }
  } catch (e) { /* proyek berdiri sendiri */ }
  ID_SS_ = id;
  return ID_SS_;
}

function ss_() {
  if (!SS_) {
    const id = idSs_();
    if (id.indexOf('ISI_') === 0) throw new Error('SPREADSHEET_ID belum diisi di Code.gs.');
    const ss = SpreadsheetApp.openById(id);
    jagaSkripResmi_(ss);
    jagaPemisahan_(ss);
    SS_ = ss;
  }
  return SS_;
}

/* ===================== KUNCI: SATU SPREADSHEET ↔ SATU PROYEK SKRIP ===================== */
/*
 * Spreadsheet data BARDANG menyimpan ID proyek Apps Script resminya (penanda tersembunyi di spreadsheet).
 * Proyek lain — salinan skrip, proyek baru yang ditempeli kode ini, atau skrip yang ikut tersalin bersama
 * salinan spreadsheet — DITOLAK saat mencoba membuka data, jadi tidak bisa mengubah apa pun.
 * Penanda dipasang oleh pasangOtomatis() atau kunciSpreadsheetKeSkripIni() yang dijalankan dari proyek resmi.
 */
const KUNCI_SKRIP = 'BARDANG_SCRIPT_ID';

function penandaSkrip_(ss) {
  const md = ss.createDeveloperMetadataFinder().withKey(KUNCI_SKRIP).find();
  return md.length ? md[0] : null;
}

const PENANDA_TEMPLATE = 'BARDANG_TEMPLATE'; // ada di spreadsheet template BAZNAS daerah yang belum dipasang

function jagaSkripResmi_(ss) {
  // Satu panggilan baca semua penanda dokumen (tidak memperlambat aplikasi)
  let kunci = null, template = false;
  ss.getDeveloperMetadata().forEach(function (m) {
    const k = m.getKey();
    if (k === KUNCI_SKRIP && !kunci) kunci = m.getValue();
    else if (k === PENANDA_TEMPLATE) template = true;
  });
  if (template) {
    throw new Error('Ini salinan BARDANG yang belum dipasang. Pemilik salinan: buka Ekstensi → Apps Script, ' +
      'pilih fungsi pasangBardangBaru lalu Run (sekali saja).');
  }
  if (kunci && kunci !== ScriptApp.getScriptId()) {
    if (ss.getId() !== SPREADSHEET_ID) {
      throw new Error('Spreadsheet ini masih membawa kunci dari BARDANG asalnya. Pemilik salinan: buka Ekstensi → Apps Script, ' +
        'pilih fungsi pasangBardangBaru lalu Run (sekali saja).');
    }
    throw new Error('Spreadsheet data BARDANG hanya boleh dipakai oleh proyek Apps Script resminya. ' +
      'Proyek ini (ID ' + ScriptApp.getScriptId() + ') bukan proyek resmi, jadi tidak diizinkan membaca atau mengubah data.');
  }
}

/** Pasang penanda: spreadsheet data hanya untuk proyek ini. Aman dijalankan berulang. */
function pasangKunciSkrip_() {
  const ss = SpreadsheetApp.openById(idSs_());
  const md = penandaSkrip_(ss), id = ScriptApp.getScriptId();
  if (md && md.getValue() === id) return 'sudah terkunci ke proyek ini (' + id + ')';
  if (md) throw new Error('Spreadsheet sudah terkunci ke proyek lain (' + md.getValue() + '). Bila proyek ini memang pengganti resminya, jalankan pindahkanSkripResmi().');
  ss.addDeveloperMetadata(KUNCI_SKRIP, id, SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
  return 'dikunci ke proyek ini (' + id + ')';
}

/** Jalankan SEKALI dari editor proyek resmi (proyek yang memiliki link /exec aplikasi). */
function kunciSpreadsheetKeSkripIni() { Logger.log('Kunci spreadsheet: ' + pasangKunciSkrip_()); }

/**
 * HANYA bila proyek resmi memang dipindah ke proyek baru: jalankan dari proyek BARU oleh pemilik spreadsheet.
 * Proyek lama langsung tidak bisa memakai data lagi.
 */
function pindahkanSkripResmi() {
  const ss = SpreadsheetApp.openById(idSs_());
  let pemilik = '';
  try { pemilik = String(ss.getOwner().getEmail() || '').toLowerCase(); } catch (e) { /* drive bersama */ }
  const saya = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  if (pemilik && saya !== pemilik) throw new Error('Hanya pemilik spreadsheet (' + pemilik + ') yang boleh memindahkan proyek resmi.');
  ss.createDeveloperMetadataFinder().withKey(KUNCI_SKRIP).find().forEach(function (m) { m.remove(); });
  ss.addDeveloperMetadata(KUNCI_SKRIP, ScriptApp.getScriptId(), SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
  Logger.log('Proyek resmi sekarang: ' + ScriptApp.getScriptId());
}

function sheet_(name) {
  let sh = ss_().getSheetByName(name);
  if (!sh && name === SH.QC) sh = buatSheetQCDasar_(); // dibuat otomatis saat pertama dipakai (tanpa perlu setup())
  if (!sh) throw new Error('Sheet "' + name + '" tidak ditemukan. Jalankan setup() dari editor.');
  return sh;
}

/** Buat sheet QC_BARANG beserta judul kolomnya. Aman bila dua pengguna membuatnya bersamaan. */
function buatSheetQCDasar_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SH.QC);
  if (sh) return sh;
  try { sh = ss.insertSheet(SH.QC); }
  catch (e) { sh = ss.getSheetByName(SH.QC); if (sh) return sh; throw e; }
  const head = headersOf_(MODULES.qc);
  sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#E3EFE8');
  sh.setFrozenRows(1);
  return sh;
}

function invalidate_() { MEMO_ = {}; }

function tz_() { return Session.getScriptTimeZone() || 'Asia/Jakarta'; }
function pad_(n) { return String(n).padStart(2, '0'); }

function headersOf_(m) {
  return ['ID'].concat(
    m.fields.filter(function (f) { return !f.virtual; }).map(function (f) { return f.label; }),
    META.map(function (x) { return x.label; })
  );
}

const MONTH_IDX_ = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };

/** Ubah nilai sel menjadi 'yyyy-MM-dd'. Mendukung Date, 'dd/mm/yyyy', dan '15 Februari 2026'. */
function toISO_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  const s = String(v || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad_(m[2]) + '-' + pad_(m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (m) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (m) {
    const mi = MONTH_IDX_[m[2].slice(0, 3).toLowerCase()];
    if (mi) return m[3] + '-' + pad_(mi) + '-' + pad_(m[1]);
  }
  return '';
}

function toDate_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : '';
}

function fmtDT_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd HH:mm'); }

function norm_(f, v) {
  if (f.type === 'number') { const n = Number(v); return isNaN(n) ? 0 : n; }
  if (f.type === 'date') return toISO_(v);
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'dd/MM/yyyy');
  const s = v == null ? '' : String(v).trim();
  return f.alias && f.alias[s] ? f.alias[s] : s;
}

/** Cegah teks terbaca sebagai rumus di Sheets. */
function safe_(v) {
  const s = v == null ? '' : String(v);
  // = + @ tab CR selalu; "-" hanya bila diikuti teks lain (tanda "-" sendiri dipakai untuk Exp. Date kosong)
  return /^(?:[=+@\t\r]|-(?=.))/.test(s) ? "'" + s : s;
}

function readAll_(mod) {
  if (MEMO_[mod]) return MEMO_[mod];
  const m = MODULES[mod];
  if (!m) throw new Error('Modul tidak dikenal: ' + mod);
  const values = sheet_(m.sheet).getDataRange().getValues();
  const out = [];
  if (values.length > 1) {
    const ix = {};
    values[0].forEach(function (h, i) { ix[String(h).trim()] = i; });
    if (ix.ID == null) throw new Error('Kolom ID tidak ada di sheet ' + m.sheet + '. Jalankan setup().');
    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      const id = String(row[ix.ID]).trim();
      if (!id) continue;
      const o = { id: id, _row: r + 1 };
      m.fields.forEach(function (f) {
        if (f.virtual) return;
        const c = ix[f.label] != null ? ix[f.label] : (f.oldLabel && ix[f.oldLabel] != null ? ix[f.oldLabel] : null);
        o[f.key] = norm_(f, c != null ? row[c] : '');
      });
      META.forEach(function (x) {
        const v = ix[x.label] != null ? row[ix[x.label]] : '';
        o[x.key] = v instanceof Date ? fmtDT_(v) : String(v || '');
      });
      out.push(o);
    }
  }
  MEMO_[mod] = out;
  return out;
}

/** Ganti judul kolom lama (oldLabel) ke judul baru di baris 1; isi kolom tidak diubah. Mengembalikan judul kolom. */
function gantiJudulLama_(m, sh) {
  const last = sh.getLastColumn();
  const head = last ? sh.getRange(1, 1, 1, last).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  m.fields.forEach(function (f) {
    if (!f.oldLabel || head.indexOf(f.label) >= 0) return;
    const i = head.indexOf(f.oldLabel);
    if (i < 0) return;
    sh.getRange(1, i + 1).setValue(f.label);
    head[i] = f.label;
  });
  return head;
}

/** Tambahkan kolom modul yang belum ada ke sheet (tidak perlu menjalankan setup()). Mengembalikan judul kolom. */
function ensureHead_(m, sh) {
  let head = gantiJudulLama_(m, sh);
  const missing = m.fields.filter(function (f) { return !f.virtual && head.indexOf(f.label) < 0; }).map(function (f) { return f.label; });
  if (missing.length) {
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]).setFontWeight('bold').setBackground('#E3EFE8');
    head = head.concat(missing);
  }
  return head;
}

function writeRecord_(mod, rec, user, existing) {
  const m = MODULES[mod];
  const sh = sheet_(m.sheet);
  const head = ensureHead_(m, sh);
  const val = { ID: rec.id };
  m.fields.forEach(function (f) {
    if (f.virtual) return;
    let v = rec[f.key];
    if (f.type === 'date') v = v ? toDate_(v) : '';
    else if (f.type === 'number') v = Number(v) || 0;
    else v = safe_(v);
    val[f.label] = v;
  });
  const now = new Date();
  if (existing) { val['Diubah Oleh'] = user.username; val['Diubah Pada'] = now; }
  else { val['Dibuat Oleh'] = user.username; val['Dibuat Pada'] = now; }

  const row = existing
    ? sh.getRange(existing._row, 1, 1, head.length).getValues()[0]
    : head.map(function () { return ''; });
  head.forEach(function (h, i) { if (Object.prototype.hasOwnProperty.call(val, h)) row[i] = val[h]; });
  if (existing) sh.getRange(existing._row, 1, 1, head.length).setValues([row]);
  else sh.appendRow(row);
  invalidate_();
}

/* ===================== CRUD ===================== */
function listModule_(mod) {
  return readAll_(mod).map(function (r) {
    const o = Object.assign({}, r);
    delete o._row;
    return o;
  });
}

function validate_(m, input) {
  const out = {};
  m.fields.forEach(function (fld) {
    const f = Object.assign({}, fld, { label: fld.display || fld.label }); // nama tampilan untuk pesan error
    let v = input[f.key];
    if (v == null) v = '';
    if (typeof v === 'string') v = v.trim();
    if (f.type === 'number') {
      if (v === '') {
        if (f.required) throw new Error(f.label + ' wajib diisi.');
        v = 0;
      }
      v = Number(String(v).replace(',', '.'));
      if (isNaN(v)) throw new Error(f.label + ' harus berupa angka.');
      if (f.min != null && v < f.min) throw new Error(f.label + ' minimal ' + f.min + '.');
    } else if (f.type === 'date') {
      if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error('Format ' + f.label + ' tidak valid.');
      if (f.required && !v) throw new Error(f.label + ' wajib diisi.');
    } else {
      v = String(v);
      if (f.required && !f.auto && !v) throw new Error(f.label + ' wajib diisi.');
      if (f.options && v && f.options.indexOf(v) < 0) throw new Error(f.label + ' tidak valid.');
      if (v.length > 2000) v = v.slice(0, 2000);
    }
    out[f.key] = v;
  });
  return out;
}

/**
 * No. BAST/PPD untuk jenis barang ke-n dari satu dokumen donatur: jenis pertama memakai nomor donatur,
 * berikutnya nomor + " #2", " #3", … Nomor yang sudah dipakai barang lain dilewati; nama sama = barang yang sama.
 */
function kodeJenisKe_(dasar, n, nama, dipakai) {
  dasar = String(dasar || '').trim();
  if (!dasar) throw new Error('No. BAST ke Penyedia/Muzaki wajib diisi.');
  nama = String(nama || '').trim().toLowerCase();
  dipakai = dipakai || {};
  for (let i = Math.max(1, n); i < n + 500; i++) {
    const k = i === 1 ? dasar : dasar + ' #' + i;
    if (dipakai[k.toLowerCase()]) continue;
    const mi = findMaster_(k);
    if (!mi || String(mi.nama).trim().toLowerCase() === nama) return k;
  }
  throw new Error('Nomor barang untuk ' + dasar + ' tidak bisa dibuat.');
}

/** Isi paket (satu jenis per baris) menjadi "Isi paket: a; b; c" di awal Keterangan, agar tercetak di BAST & Surat Perintah. */
function tambahIsiPaket_(ket, isi) {
  const daftar = String(isi || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(String);
  ket = String(ket || '');
  if (!daftar.length || /^Isi paket:/i.test(ket)) return ket;
  return ('Isi paket: ' + daftar.join('; ') + (ket ? '\n' + ket : '')).slice(0, 2000);
}

function findMaster_(kode) {
  const k = String(kode || '').trim().toLowerCase();
  return readAll_('master').find(function (r) { return r.kode.toLowerCase() === k; }) || null;
}

const HOOKS = {
  master: function (rec, ex) {
    // Kode barcode: dibuat server sekali, tidak pernah diubah dari form
    const bcLama = ex && typeof barcodeSah_ === 'function' && barcodeSah_(ex.barcode) ? ex.barcode : '';
    rec.barcode = bcLama || (typeof barcodeBaru_ === 'function' ? barcodeBaru_(rec.tanggalMasuk || '') : (ex ? ex.barcode : ''));
    if (ex) { rec.kode = ex.kode; return; } // kode tidak boleh diubah setelah dibuat
    if (findMaster_(rec.kode)) throw new Error('No. BAST/PPD "' + rec.kode + '" sudah terdaftar.');
  },

  masuk: function (rec, ex, user, input) {
    if (rec.tanggalAppraisal && rec.tanggal && rec.tanggalAppraisal < rec.tanggal) {
      throw new Error('Tanggal Appraisal tidak boleh sebelum Tanggal barang masuk.');
    }
    aturSerah_('masuk', rec, ex, user, input || {});
    const mi = findMaster_(rec.kode);
    if (mi) {
      rec.kode = mi.kode; rec.nama = mi.nama; rec.satuan = mi.satuan; // ikuti Master Barang
      if (mi.isiPaket && !String(rec.isiPaket || '').trim()) rec.isiPaket = mi.isiPaket;
    } else {
      // Kode baru: daftarkan otomatis ke Master Barang
      writeRecord_('master', {
        id: Utilities.getUuid(), kode: rec.kode, nama: rec.nama, kategori: rec.kategori || '',
        satuan: rec.satuan, lokasi: rec.lokasi || '', stokMin: 0, keterangan: 'Didaftarkan otomatis dari Barang Masuk',
        tanggalMasuk: rec.tanggal || '', asal: rec.asal || '', sumber: rec.sumber || '', divisi: rec.divisi || '', direktorat: rec.direktorat || '',
        isiPaket: rec.isiPaket || '',
        barcode: typeof barcodeBaru_ === 'function' ? barcodeBaru_(rec.tanggal || '') : '', labelCetak: ''
      }, user, null);
      log_(user, 'TAMBAH', 'master', rec.kode + ' — ' + rec.nama + ' (otomatis dari barang masuk)');
    }
    if (ex) {
      const st = computeStock_().map[ex.kode];
      const after = (st ? st.stok : 0) - (dihitung_('masuk', ex) ? ex.qty : 0) + (ex.kode === rec.kode && dihitung_('masuk', rec) ? rec.qty : 0);
      if (after < 0) {
        throw new Error('Perubahan ditolak: stok ' + ex.kode + ' akan menjadi minus (' + after + ') karena sebagian barang sudah keluar.');
      }
    }
    if (mi) lengkapiMaster_(mi, rec, user);
    if (!ex) rec.keterangan = tambahIsiPaket_(rec.keterangan, rec.isiPaket);
  },

  // Daftar Persediaan: Stok Sistem & Tanggal Masuk mengikuti transaksi; Selisih = Jumlah Fisik − Stok Sistem (bila sudah dicek)
  persediaan: function (rec) {
    const s = rec.kode ? computeStock_().map[findMaster_(rec.kode) ? findMaster_(rec.kode).kode : rec.kode] : null;
    if (s) { rec.kode = s.kode; rec.stokSistem = s.stok; rec.tanggalMasuk = s.masukTerakhir || rec.tanggalMasuk; }
    hitungSelisih_(rec);
  },

  qc: function (rec, ex, user) {
    const mi = (typeof cariScan_ === 'function' ? cariScan_(rec.kode) : null) || findMaster_(rec.kode);
    if (!mi) throw new Error('Barang "' + rec.kode + '" tidak ada di Master Barang. Scan barcode atau pilih dari daftar.');
    rec.kode = mi.kode; rec.nama = mi.nama; rec.satuan = mi.satuan; rec.barcode = mi.barcode || '';
    if (Number(rec.rusak) > Number(rec.qty)) throw new Error('Jumlah rusak tidak boleh lebih dari jumlah diperiksa.');
    if (rec.tanggal && rec.tanggal > Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd')) throw new Error('Tanggal QC tidak boleh sesudah hari ini.');
    if (rec.exp && rec.tanggal && rec.exp < rec.tanggal && rec.hasil !== 'Tidak Lulus (Karantina)') {
      throw new Error('Barang sudah kedaluwarsa (' + rec.exp + '): pilih Hasil QC "Tidak Lulus (Karantina)".');
    }
    if (!String(rec.pemeriksa || '').trim()) rec.pemeriksa = user ? (user.nama || user.username || '') : '';
  },

  titipan: function (rec, ex, user, input) {
    if (rec.rencanaKeluar && rec.rencanaKeluar < rec.tanggal) throw new Error('Tanggal Akan Dikeluarkan tidak boleh sebelum Tanggal Masuk.');
    if (rec.tanggalKeluar && rec.tanggalKeluar < rec.tanggal) throw new Error('Tanggal Keluar tidak boleh sebelum Tanggal Masuk.');
    if (rec.status !== 'Di Gudang' && !rec.tanggalKeluar) throw new Error('Isi Tanggal Keluar karena posisi barang ' + rec.status + '.');
    if (rec.tanggalKeluar && rec.status === 'Di Gudang') throw new Error('Tanggal Keluar sudah diisi: pilih Posisi Barang selain Di Gudang.');
    // Satuan barang keluar otomatis mengikuti satuan saat barang masuk
    if (rec.tanggalKeluar && !rec.satuanKeluar) rec.satuanKeluar = rec.satuan;

    // Nomor BAST otomatis: nomor yang sudah ada tidak diubah; yang belum ada dibuat sekarang
    const prefix = getSettings_().BAST_PREFIX || 'BA-DURT';
    // Urutan terpisah: BAST masuk 001, 002, … dan BAST keluar 001, 002, … (mulai lagi setiap tahun)
    const others = readAll_('titipan').filter(function (r) { return !ex || r.id !== ex.id; });
    const usedMasuk = others.map(function (r) { return r.noBast; });
    const tahun = function (k) {
      const y = Number(input[k + '__tahun']);
      return y >= 1000 && y <= 9999 ? y : Number(Utilities.formatDate(new Date(), tz_(), 'yyyy'));
    };
    rec.noBast = ex && ex.noBast ? ex.noBast : nextBastNo_(usedMasuk, prefix, rec.tanggal, tahun('noBast'));
    // No. BAST Keluar diatur ulang oleh urutkanBastKeluar_() setelah data tersimpan (urut menurut Tanggal Keluar)
    rec.noBastKeluar = ex ? ex.noBastKeluar : '';
  },

  keluar: function (rec, ex, user, input) {
    const mi = (typeof cariScan_ === 'function' ? cariScan_(rec.kode) : null) || findMaster_(rec.kode);
    if (!mi) throw new Error('No. BAST ke Penyedia/Muzaki "' + rec.kode + '" tidak ada di Master Barang.');
    rec.kode = mi.kode; rec.nama = mi.nama; rec.satuan = mi.satuan;
    if (!ex) rec.keterangan = tambahIsiPaket_(rec.keterangan, mi.isiPaket); // isi paket ikut tercetak di BAST & Surat Perintah
    aturSerah_('keluar', rec, ex, user, input || {});
    // Barang kedaluwarsa / karantina tidak boleh disalurkan (kecuali retur / pemusnahan)
    if (typeof cekKeluarQC_ === 'function' && dihitung_('keluar', rec)) cekKeluarQC_(rec, ex);
    const st = computeStock_().map[mi.kode];
    let avail = st ? st.stok : 0;
    if (ex && ex.kode === mi.kode && dihitung_('keluar', ex)) avail += ex.qty;
    if (dihitung_('keluar', rec) && rec.qty > avail) {
      throw new Error('Qty melebihi stok. Sisa stok ' + mi.nama + ': ' + avail + ' ' + mi.satuan + '.');
    }
  }
};

/**
 * Atur kolom serah terima saat data disimpan.
 *  - Data baru tanpa status (dicatat langsung petugas di aplikasi) = sudah diserahkan.
 *  - Data dari Google Form = menunggu, dengan batas waktu (input.__batasSerah).
 *  - Konfirmasi (menunggu → sudah) wajib ada pindaian BAST bertanda tangan bila Pengaturan SERAH_WAJIB_SCAN = Ya.
 */
function aturSerah_(mod, rec, ex, user, input) {
  const S = SERAH[mod];
  const lama = ex ? String(ex.serah || '') : '';
  if (!rec.serah) rec.serah = ex && lama ? lama : S.ok;
  if (!ex) rec.batasSerah = rec.serah === S.tunggu ? toISO_(input.__batasSerah || '') : '';
  if (rec.serah === lama && ex) return; // status tidak berubah
  if (rec.serah === S.ok) {
    if (ex && lama === S.tunggu && String(getSettings_().SERAH_WAJIB_SCAN || '').toLowerCase() === 'ya' && !/^https:\/\//.test(String(rec.lampiran || ''))) {
      throw new Error('Unggah dulu pindaian BAST yang sudah ditandatangani kedua pihak di kolom "Lampiran PDF" pada daftar, lalu ubah Status Serah Terima. ' +
        'Ini bukti bahwa ' + (mod === 'masuk' ? 'barang benar-benar diterima gudang.' : 'barang benar-benar diambil di gudang.'));
    }
    if (!ex) { if (!rec.tanggalSerah) rec.tanggalSerah = rec.tanggal || ''; return; } // dicatat langsung petugas
    if (!lama) return; // data lama tanpa status: cukup ditandai sudah, tanggal tidak dikarang
    if (!rec.tanggalSerah) rec.tanggalSerah = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
    rec.petugasSerah = user ? user.username : '';
  } else if (rec.serah === S.batal) {
    if (ex) rec.petugasSerah = user ? user.username : '';
  } else {
    rec.tanggalSerah = '';
    rec.petugasSerah = '';
  }
}

/**
 * Satu No. BAST/FPB bisa berisi beberapa barang: konfirmasi atau pembatalan satu baris ikut berlaku
 * untuk baris lain dengan nomor & status lama yang sama. (Arah yang menambah pemakaian stok tidak disalin.)
 */
function sinkronSerahGrup_(user, mod, rec, ex) {
  const S = SERAH[mod];
  if (!ex || rec.serah === ex.serah || (rec.serah !== S.ok && rec.serah !== S.batal)) return;
  const key = mod === 'masuk' ? 'noBast' : 'noFpb';
  if (!rec[key]) return;
  const m = MODULES[mod];
  ensureHead_(m, sheet_(m.sheet));
  const lain = readAll_(mod).filter(function (r) { return r.id !== rec.id && r[key] === rec[key] && String(r.serah || '') === String(ex.serah || ''); });
  // Membatalkan barang masuk yang sudah diterima tidak disalin (bisa membuat stok minus); ubah per baris.
  if (mod === 'masuk' && rec.serah === S.batal && ex.serah !== S.tunggu) return;
  lain.forEach(function (r) {
    const o = { 'Status Serah Terima': rec.serah, 'Dikonfirmasi Oleh': user ? user.username : '' };
    if (rec.serah === S.ok) o['Tanggal Serah Terima'] = toDate_(rec.tanggalSerah) || new Date();
    putRow_(m.sheet, r._row, o);
  });
  if (lain.length) { invalidate_(); log_(user, 'SERAH TERIMA', mod, rec[key] + ' → ' + rec.serah + ' (' + (lain.length + 1) + ' barang)'); }
}

/** Isian kolom tersembunyi dari kode server (bukan dari browser). Diset sementara oleh fungsi server, lalu dikosongkan. */
let ISIAN_SERVER_ = null;

function saveRecord_(user, mod, input) {
  if (!creditValid_()) throw new Error('Aplikasi tidak dapat dijalankan karena identitas pengembang telah diubah.');
  const m = MODULES[mod];
  if (!m) throw new Error('Modul tidak dikenal.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const existing = input.id ? readAll_(mod).find(function (r) { return r.id === String(input.id); }) : null;
    if (input.id && !existing) throw new Error('Data tidak ditemukan (mungkin sudah dihapus pengguna lain).');
    const rec = validate_(m, input);
    rec.id = existing ? existing.id : Utilities.getUuid();
    m.fields.forEach(function (f) {
      if (f.hidden) rec[f.key] = existing ? existing[f.key] : '';
      // Kolom tersembunyi yang diisi oleh kode server sendiri (mis. data urgent dari Kasir) — tidak bisa dari browser
      if (f.hidden && ISIAN_SERVER_ && ISIAN_SERVER_.mod === mod && Object.prototype.hasOwnProperty.call(ISIAN_SERVER_.isi, f.key)) rec[f.key] = String(ISIAN_SERVER_.isi[f.key]);
      // formOnly: nilai dari Google Form; bila tidak dikirim (disimpan dari aplikasi) pakai nilai lama
      if (f.formOnly && !Object.prototype.hasOwnProperty.call(input, f.key)) rec[f.key] = existing ? existing[f.key] : '';
    });
    if (HOOKS[mod]) HOOKS[mod](rec, existing, user, input);
    m.fields.forEach(function (f) { if (f.type === 'bastno' && f.yearFromDate) nomorOtomatis_(mod, f, rec, existing, input); });
    writeRecord_(mod, rec, user, existing);
    if (mod === 'masuk' || mod === 'keluar') sinkronSerahGrup_(user, mod, rec, existing);
    if (mod === 'titipan') urutkanBastKeluar_(user, [rec.tanggalKeluar, existing && existing.tanggalKeluar]);
    if (mod === 'titipan') formSync_();
    log_(user, existing ? 'UBAH' : 'TAMBAH', mod, summary_(rec));
    if (m.stock) { refreshStokSheet_(); formSyncPersediaan_(); }
    if (mod === 'qc') formSyncPersediaan_(); // status karantina / prioritas ikut ke pilihan Google Form
    if (mod === 'masuk' || mod === 'keluar') sinkronPersediaan_(user, [rec.kode, existing && existing.kode], mod === 'masuk');
    return { id: rec.id };
  } finally {
    lock.releaseLock();
  }
}

function deleteRecord_(user, mod, id) {
  const m = MODULES[mod];
  if (!m) throw new Error('Modul tidak dikenal.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const ex = readAll_(mod).find(function (r) { return r.id === String(id); });
    if (!ex) throw new Error('Data tidak ditemukan.');
    if (mod === 'master') {
      const used = readAll_('masuk').concat(readAll_('keluar')).some(function (r) { return r.kode === ex.kode; });
      if (used) throw new Error('Barang ini sudah punya transaksi. Hapus transaksinya dulu bila memang perlu.');
    }
    if (mod === 'masuk') {
      const st = computeStock_().map[ex.kode];
      if (st && dihitung_('masuk', ex) && st.stok - ex.qty < 0) throw new Error('Tidak bisa dihapus: barang dari BAST ini sudah ada yang keluar.');
    }
    sheet_(m.sheet).deleteRow(ex._row);
    invalidate_();
    if (mod === 'titipan' && ex.tanggalKeluar) urutkanBastKeluar_(user, [ex.tanggalKeluar]);
    if (mod === 'titipan') formSync_();
    log_(user, 'HAPUS', mod, summary_(ex));
    if (m.stock) { refreshStokSheet_(); formSyncPersediaan_(); }
    if (mod === 'qc') formSyncPersediaan_();
    if (mod === 'masuk' || mod === 'keluar') sinkronPersediaan_(user, [ex.kode], false);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/** Perbarui daftar pilihan barang keluar di Google Form (bila FormGoogle.gs terpasang). Gagal = diabaikan. */
function formSync_() {
  if (typeof perbaruiPilihanForm_ !== 'function' || daerahAktif_()) return; // daerah tidak memakai Google Form pusat
  try { invalidate_(); perbaruiPilihanForm_(); } catch (e) { /* form belum dibuat / belum diberi izin */ }
}

/** Perbarui daftar pilihan barang di Google Form persediaan (bila FormPersediaan.gs terpasang). Gagal = diabaikan. */
function formSyncPersediaan_() {
  if (typeof perbaruiPilihanPersediaan_ !== 'function' || daerahAktif_()) return; // daerah tidak memakai Google Form pusat
  try { invalidate_(); perbaruiPilihanPersediaan_(); } catch (e) { /* form belum dibuat / belum diberi izin */ }
}

/** Pola pencocokan nomor dari format, mis. BA-DURT/{no}/FPB/{bulan}/{tahun}. */
function nomorPola_(fmt) {
  const esc = function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  const order = [];
  const src = String(fmt).split(/(\{no\}|\{bulan\}|\{tahun\})/).map(function (part) {
    if (part === '{no}') { order.push('no'); return '(\\d+)'; }
    if (part === '{bulan}') { order.push('bulan'); return '([IVX]+)'; }
    if (part === '{tahun}') { order.push('tahun'); return '(\\d{4})'; }
    return esc(part);
  }).join('');
  return { re: new RegExp('^' + src + '$'), order: order };
}

/** Nomor berikutnya dari format: urut per tahun (bila format memuat {tahun}), mulai 001. */
function nomorBerikut_(fmt, used, iso, alts) {
  fmt = String(fmt || '').trim();
  if (fmt.indexOf('{no}') < 0) throw new Error('Format nomor "' + fmt + '" harus memuat {no}. Perbaiki di Pengaturan.');
  const year = Number(String(iso).slice(0, 4));
  // alts: format lama (mis. dengan FPB) yang nomornya ikut dihitung agar urutan tetap lanjut
  const polas = [fmt].concat(alts || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).map(nomorPola_);
  let max = 0;
  used.forEach(function (n) {
    polas.forEach(function (pola) {
      const m = String(n || '').trim().match(pola.re);
      if (!m) return;
      const v = {};
      pola.order.forEach(function (k, i) { v[k] = m[i + 1]; });
      if (v.tahun && Number(v.tahun) !== year) return;
      max = Math.max(max, Number(v.no));
    });
  });
  return fmt.replace('{no}', String(max + 1).padStart(3, '0'))
    .replace('{bulan}', ROMAWI_[Number(String(iso).slice(5, 7)) - 1])
    .replace('{tahun}', String(year));
}

/**
 * No. BAST/FPB otomatis barang masuk/keluar mengikuti format di Pengaturan.
 * Nomor yang sudah ada (termasuk nomor lama yang diketik manual) tidak diubah.
 * input[key + '__pakai'] = pakai nomor yang sudah ada (beberapa barang dalam satu BAST, mis. dari Google Form).
 */
function nomorOtomatis_(mod, f, rec, ex, input) {
  if (ex && ex[f.key]) { rec[f.key] = ex[f.key]; return; }
  const fmtUtama = String(getSettings_()[f.formatKey] || SETTING_DEFAULTS[f.formatKey]).trim();
  // Barang keluar keperluan pribadi (Formulir Pengambilan Diwakilkan): kode BKP, nomor urut tetap satu urutan dengan BK
  // sehingga tidak pernah ada nomor / kode serah terima yang sama.
  const fmtPribadi = f.formatKey === 'NO_KELUAR_FORMAT' && typeof formatBastPribadi_ === 'function' ? formatBastPribadi_(fmtUtama) : '';
  const pribadi = !!fmtPribadi && typeof bastPribadi_ === 'function' && bastPribadi_(input);
  const fmt = pribadi ? fmtPribadi : fmtUtama;
  const pakai = String(input[f.key + '__pakai'] || '').trim();
  if (pakai) {
    if (!nomorPola_(fmtUtama).re.test(pakai) && !(fmtPribadi && nomorPola_(fmtPribadi).re.test(pakai))) throw new Error('Nomor ' + pakai + ' tidak sesuai format.');
    rec[f.key] = pakai;
    return;
  }
  const iso = rec[f.dateKey] || Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  rec[f.key] = nomorBerikut_(fmt, readAll_(mod).map(function (r) { return r[f.key]; }), iso, [fmtUtama, fmtPribadi].concat(f.legacyFormat || []));
}

/**
 * Jalankan SEKALI dari editor (pilih isiNomorBastPersediaan lalu Run) untuk memberi No. BAST/FPB
 * ke data Barang Masuk dan Barang Keluar lama yang belum punya nomor (urut menurut tanggal).
 */
function isiNomorBastPersediaan() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  const hasil = [];
  try {
    ['masuk', 'keluar'].forEach(function (mod) {
      invalidate_();
      const m = MODULES[mod];
      const f = m.fields.filter(function (x) { return x.key === (mod === 'masuk' ? 'noBast' : 'noFpb'); })[0];
      const sh = sheet_(m.sheet);
      const col = ensureHead_(m, sh).indexOf(f.label) + 1;
      const fmt = String(getSettings_()[f.formatKey] || SETTING_DEFAULTS[f.formatKey]).trim();
      const rows = readAll_(mod);
      const used = rows.map(function (r) { return r[f.key]; });
      rows.filter(function (r) { return !r[f.key] && r[f.dateKey]; })
        .sort(function (a, b) { return a[f.dateKey].localeCompare(b[f.dateKey]) || (a.createdAt || '').localeCompare(b.createdAt || '') || a._row - b._row; })
        .forEach(function (r) {
          const no = nomorBerikut_(fmt, used, r[f.dateKey], [].concat(f.legacyFormat || []));
          used.push(no);
          sh.getRange(r._row, col).setValue(no);
          hasil.push(m.title + ' — ' + r.nama + ' (' + r[f.dateKey] + '): ' + no);
        });
    });
    invalidate_();
  } finally { lock.releaseLock(); }
  Logger.log(hasil.length ? 'Nomor yang dibuat:\n' + hasil.join('\n') : 'Semua data sudah punya No. BAST/FPB.');
}

function summary_(r) {
  return [r.kode, r.nama, r.qty != null ? 'qty ' + r.qty : (r.jumlah != null ? 'jumlah ' + r.jumlah : '')]
    .filter(function (x) { return x !== '' && x != null; }).join(' — ');
}

function log_(user, aksi, modul, detail) {
  try { sheet_(SH.LOG).appendRow([new Date(), user ? user.username : '-', aksi, modul, safe_(detail)]); } catch (e) { /* log opsional */ }
}

/* ===================== MASTER & DAFTAR PERSEDIAAN OTOMATIS ===================== */
/** Stok sistem satu barang per tanggal tertentu (transaksi sampai dengan tanggal itu). */
function stokPada_(kode, iso) {
  let n = 0;
  trx_('masuk').forEach(function (r) { if (r.kode === kode && r.tanggal && r.tanggal <= iso) n += r.qty; });
  trx_('keluar').forEach(function (r) { if (r.kode === kode && r.tanggal && r.tanggal <= iso) n -= r.qty; });
  return n;
}

/** Selisih stock opname: Jumlah Fisik − stok sistem per Tanggal Cek Fisik (tidak terpengaruh transaksi sesudahnya). */
function hitungSelisih_(rec) {
  if (rec.kode && rec.tanggalCek) {
    rec.stokCek = stokPada_(rec.kode, rec.tanggalCek);
    rec.selisih = Number(rec.jumlah) - rec.stokCek;
  } else { rec.stokCek = 0; rec.selisih = 0; }
}

/** Lengkapi kolom Master Barang yang masih kosong dari data Barang Masuk (data yang sudah terisi tidak ditimpa). */
function lengkapiMaster_(mi, rec, user) {
  const isi = {};
  ['kategori', 'lokasi', 'asal', 'sumber', 'divisi', 'direktorat', 'isiPaket'].forEach(function (k) {
    if (!mi[k] && rec[k]) isi[k] = rec[k];
  });
  if (rec.tanggal && (!mi.tanggalMasuk || rec.tanggal < mi.tanggalMasuk)) isi.tanggalMasuk = rec.tanggal;
  if (typeof barcodeSah_ === 'function' && !barcodeSah_(mi.barcode)) isi.barcode = barcodeBaru_(mi.tanggalMasuk || rec.tanggal || '');
  if (!Object.keys(isi).length) return;
  writeRecord_('master', Object.assign({}, mi, isi), user, mi);
  log_(user, 'UBAH', 'master', mi.kode + ' — dilengkapi otomatis dari barang masuk (' + Object.keys(isi).join(', ') + ')');
}

/**
 * Perbarui Daftar Persediaan untuk No. BAST/PPD tertentu: Stok Sistem, Tanggal Masuk Terakhir, dan Selisih.
 * buatBaru = true (dari Barang Masuk): barang yang belum ada di daftar ditambahkan otomatis.
 * Gagal = dicatat di LOG; transaksi tetap tersimpan.
 */
function sinkronPersediaan_(user, kodes, buatBaru) {
  try {
    const m = MODULES.persediaan;
    ensureHead_(m, sheet_(m.sheet));
    invalidate_();
    const st = computeStock_().map;
    const masuk = readAll_('masuk');
    const rows = readAll_('persediaan');
    kodes.filter(function (k, i, a) { return k && a.indexOf(k) === i; }).forEach(function (kode) {
      const s = st[kode];
      if (!s) return;
      const sama = rows.filter(function (r) { return String(r.kode).toLowerCase() === String(kode).toLowerCase(); });
      if (sama.length) {
        sama.forEach(function (ex) {
          const rec = Object.assign({}, ex, { kode: s.kode, stokSistem: s.stok, tanggalMasuk: s.masukTerakhir || ex.tanggalMasuk });
          if (!rec.nama) rec.nama = s.nama;
          if (!rec.satuan) rec.satuan = s.satuan;
          // Belum pernah dicek dan Jumlah Fisik masih sama dengan Stok Sistem (baris otomatis): Jumlah Fisik ikut Stok Sistem
          if (!ex.tanggalCek && Number(ex.jumlah) === Number(ex.stokSistem)) rec.jumlah = s.stok;
          hitungSelisih_(rec);
          if (['stokSistem', 'tanggalMasuk', 'selisih', 'stokCek', 'jumlah', 'nama', 'satuan', 'kode'].every(function (k) { return rec[k] === ex[k]; })) return;
          writeRecord_('persediaan', rec, user, ex);
        });
        return;
      }
      if (!buatBaru) return;
      const akhir = masuk.filter(function (r) { return r.kode === s.kode; })
        .sort(function (a, b) { return (b.tanggal || '').localeCompare(a.tanggal || '') || (b.createdAt || '').localeCompare(a.createdAt || ''); })[0] || {};
      writeRecord_('persediaan', {
        id: Utilities.getUuid(), kode: s.kode, nama: s.nama, tanggalMasuk: s.masukTerakhir, stokSistem: s.stok,
        jumlah: s.stok, stokCek: 0, selisih: 0, satuan: s.satuan, lokasi: s.lokasi, kondisi: akhir.kondisi || '', exp: '-', tanggalCek: '',
        keterangan: 'Ditambahkan otomatis dari Barang Masuk' + (akhir.noBast ? ' ' + akhir.noBast : '') + '. Jumlah Fisik belum dicek.'
      }, user, null);
      log_(user, 'TAMBAH', 'persediaan', s.kode + ' — ' + s.nama + ' (otomatis dari barang masuk)');
    });
    invalidate_();
  } catch (e) {
    log_(user, 'GAGAL SINKRON', 'persediaan', kodes.join(', ') + ' — ' + (e && e.message ? e.message : e));
  }
}

/**
 * Jalankan SEKALI dari editor (pilih lengkapiDataGudang lalu Run) setelah memasang versi ini:
 *  - Master Barang: kolom asal-usul yang kosong (Tanggal Masuk Pertama, Asal, Sumber, Divisi, Direktorat, Kategori, Lokasi)
 *    diisi dari Barang Masuk yang sudah ada.
 *  - Daftar Persediaan: baris lama tanpa No. BAST/PPD dicocokkan ke Master Barang lewat nama barang (bila namanya
 *    persis sama dan hanya ada satu), lalu semua barang yang masih ada stoknya dimasukkan ke daftar dengan Stok Sistem.
 *  - Sheet STOK disusun ulang dengan kolom baru.
 * Hasilnya ada di Execution log. Aman dijalankan lebih dari sekali.
 */
function lengkapiDataGudang() {
  const user = { username: 'editor' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  const hasil = [];
  try {
    ensureHead_(MODULES.master, sheet_(SH.MASTER));
    ensureHead_(MODULES.persediaan, sheet_(SH.PERSEDIAAN));
    invalidate_();
    const masuk = readAll_('masuk').slice().sort(function (a, b) { return (a.tanggal || '9').localeCompare(b.tanggal || '9'); });
    readAll_('master').forEach(function (mi) {
      const pertama = masuk.filter(function (r) { return r.kode === mi.kode; })[0];
      if (!pertama) return;
      const isi = {};
      ['kategori', 'lokasi', 'asal', 'sumber', 'divisi', 'direktorat'].forEach(function (k) { if (!mi[k] && pertama[k]) isi[k] = pertama[k]; });
      if (!mi.tanggalMasuk && pertama.tanggal) isi.tanggalMasuk = pertama.tanggal;
      if (!Object.keys(isi).length) return;
      writeRecord_('master', Object.assign({}, mi, isi), user, mi);
      hasil.push('Master ' + mi.kode + ': diisi ' + Object.keys(isi).join(', '));
    });
    invalidate_();
    const master = readAll_('master');
    readAll_('persediaan').forEach(function (p) {
      if (p.kode) return;
      const cocok = master.filter(function (mi) { return String(mi.nama).trim().toLowerCase() === String(p.nama).trim().toLowerCase(); });
      if (cocok.length !== 1) { hasil.push('Persediaan "' + p.nama + '": tidak dicocokkan (' + (cocok.length ? 'nama ganda' : 'tidak ada di master') + '), isi No. BAST/PPD manual bila perlu'); return; }
      writeRecord_('persediaan', Object.assign({}, p, { kode: cocok[0].kode }), user, p);
      hasil.push('Persediaan "' + p.nama + '": dicocokkan ke ' + cocok[0].kode);
    });
    invalidate_();
    sinkronPersediaan_(user, computeStock_().list.filter(function (s) { return s.terdaftar && s.stok > 0; }).map(function (s) { return s.kode; }), true);
    sinkronPersediaan_(user, computeStock_().list.map(function (s) { return s.kode; }), false);
    refreshStokSheet_();
    hasil.push('Daftar Persediaan & sheet STOK diperbarui.');
  } finally { lock.releaseLock(); }
  Logger.log(hasil.join('\n'));
}

/* ===================== STOK & LAPORAN ===================== */
function computeStock_() {
  if (MEMO_._stock) return MEMO_._stock;
  const map = {}, order = [];
  function ensure(kode, src) {
    if (!map[kode]) {
      map[kode] = {
        kode: kode, nama: src.nama || '', kategori: src.kategori || '', satuan: src.satuan || '',
        lokasi: src.lokasi || '', stokMin: Number(src.stokMin) || 0, keterangan: src.keterangan || '',
        barcode: src.barcode || '', labelCetak: src.labelCetak || '', isiPaket: src.isiPaket || '',
        masuk: 0, keluar: 0, trxMasuk: 0, trxKeluar: 0, terakhir: '', terdaftar: false,
        asal: src.asal || '', sumber: src.sumber || '', masukPertama: src.tanggalMasuk || '', masukTerakhir: '', keluarTerakhir: '', appraisal: 0
      };
      order.push(kode);
    }
    return map[kode];
  }
  readAll_('master').forEach(function (r) { const s = ensure(r.kode, r); s.terdaftar = true; s.barcode = r.barcode || ''; s.labelCetak = r.labelCetak || ''; s.isiPaket = r.isiPaket || ''; });
  trx_('masuk').forEach(function (r) {
    const s = ensure(r.kode, r); s.masuk += r.qty; s.trxMasuk++;
    if (r.tanggal > s.terakhir) s.terakhir = r.tanggal;
    if (r.tanggal > s.masukTerakhir) s.masukTerakhir = r.tanggal;
    if (r.tanggal && (!s.masukPertama || r.tanggal < s.masukPertama)) s.masukPertama = r.tanggal;
    if (!s.asal && r.asal) s.asal = r.asal;
    if (!s.sumber && r.sumber) s.sumber = r.sumber;
    s.appraisal += Number(r.qtyAppraisal) || 0;
  });
  trx_('keluar').forEach(function (r) {
    const s = ensure(r.kode, r); s.keluar += r.qty; s.trxKeluar++;
    if (r.tanggal > s.terakhir) s.terakhir = r.tanggal;
    if (r.tanggal > s.keluarTerakhir) s.keluarTerakhir = r.tanggal;
  });
  const list = order.map(function (k) {
    const s = map[k];
    s.stok = s.masuk - s.keluar;
    s.status = s.stok <= 0 ? 'Habis' : (s.stokMin > 0 && s.stok <= s.stokMin ? 'Menipis' : 'Tersedia');
    return s;
  });
  MEMO_._stock = { map: map, list: list };
  return MEMO_._stock;
}

function refreshStokSheet_() {
  const sh = ss_().getSheetByName(SH.STOK);
  if (!sh) return;
  const now = new Date();
  const rows = computeStock_().list.map(function (s) {
    return [s.kode, s.nama, s.kategori, s.satuan, s.lokasi, s.masuk, s.keluar, s.stok, s.stokMin, s.status,
      s.asal, s.sumber, s.trxMasuk, s.trxKeluar, toDate_(s.masukPertama), toDate_(s.masukTerakhir), toDate_(s.keluarTerakhir), s.appraisal || '', now, s.barcode || ''];
  });
  sh.clearContents();
  sh.getRange(1, 1, 1, STOK_HEADERS.length).setValues([STOK_HEADERS]).setFontWeight('bold').setBackground('#E3EFE8');
  sh.setFrozenRows(1);
  if (rows.length) sh.getRange(2, 1, rows.length, STOK_HEADERS.length).setValues(rows);
}

function getRefs_() {
  const suggest = {};
  const keys = ['sumber', 'satuan', 'kategori', 'lokasi', 'kondisi', 'divisi', 'pic', 'pemohon', 'tujuan', 'pemilik', 'kode', 'picNama', 'picJabatan', 'sppbNama', 'sppbBiro', 'direktorat', 'pemeriksa'];
  keys.forEach(function (k) { suggest[k] = {}; });
  Object.keys(MODULES).forEach(function (mod) {
    readAll_(mod).forEach(function (r) {
      keys.forEach(function (k) { if (r[k]) suggest[k][r[k]] = true; });
    });
  });
  // Daftar baku (satuan, lokasi, jabatan, divisi/unit kerja) ikut jadi saran pencarian di form aplikasi
  [['satuan', 'satuan'], ['lokasi', 'lokasi'], ['jabatan', 'picJabatan'], ['divisi', 'pemohon'], ['divisi', 'pemilik'], ['divisi', 'divisi'], ['direktorat', 'direktorat'], ['kategori', 'kategori']]
    .forEach(function (x) { pilihan_(x[0]).forEach(function (v) { suggest[x[1]][v] = true; }); });
  Object.keys(suggest).forEach(function (k) {
    suggest[k] = Object.keys(suggest[k]).sort(function (a, b) { return a.localeCompare(b, 'id'); });
  });
  let qc = null;
  try { qc = typeof statusQC_ === 'function' ? statusQC_().map : null; } catch (e) { qc = null; }
  const items = computeStock_().list.filter(function (s) { return s.terdaftar; }).map(function (s) {
    const q = qc && qc[s.kode];
    return { kode: s.kode, nama: s.nama, satuan: s.satuan, kategori: s.kategori, lokasi: s.lokasi, stok: s.stok, barcode: s.barcode || '',
      exp: q ? q.exp : '', sisa: q ? q.sisa : null, umur: q ? q.umur : null, lvl: q ? q.lvl : 0, teks: q ? q.teks : '', why: q ? q.why : '',
      blokir: q ? q.blokir : false, masuk: s.masukPertama || '', isiPaket: s.isiPaket || '',
      asal: s.asal || '', sumber: s.sumber || '', pic: q ? q.pic || '' : '' };
  });
  return { items: items, suggest: suggest };
}

function yearsOf_(rows) {
  const y = {};
  rows.forEach(function (r) { if (r.tanggal) y[r.tanggal.slice(0, 4)] = true; });
  const list = Object.keys(y).map(Number).sort(function (a, b) { return b - a; });
  return list.length ? list : [new Date().getFullYear()];
}

function monthly_(masuk, keluar, year) {
  const out = [];
  for (let i = 0; i < 12; i++) out.push({ bulan: i + 1, masuk: 0, keluar: 0, trxMasuk: 0, trxKeluar: 0 });
  const y = String(year);
  masuk.forEach(function (r) {
    if (r.tanggal.slice(0, 4) !== y) return;
    const o = out[Number(r.tanggal.slice(5, 7)) - 1]; o.masuk += r.qty; o.trxMasuk++;
  });
  keluar.forEach(function (r) {
    if (r.tanggal.slice(0, 4) !== y) return;
    const o = out[Number(r.tanggal.slice(5, 7)) - 1]; o.keluar += r.qty; o.trxKeluar++;
  });
  return out;
}

/**
 * Pergerakan barang (persediaan) untuk dashboard:
 *  harian  = 30 hari terakhir (WIB), bulanan = 12 bulan untuk tiap tahun, tahunan = semua tahun.
 */
function periodeGerak_(masuk, keluar, years) {
  const tz = tz_();
  const hariIni = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const base = toDate_(hariIni);
  const harian = [], ix = {};
  for (let i = 29; i >= 0; i--) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
    const o = { tanggal: Utilities.formatDate(d, tz, 'yyyy-MM-dd'), masuk: 0, keluar: 0, trxMasuk: 0, trxKeluar: 0 };
    ix[o.tanggal] = o; harian.push(o);
  }
  const thn = {};
  const tambah = function (r, arah) {
    if (!r.tanggal) return;
    const q = Number(r.qty) || 0;
    const h = ix[r.tanggal];
    const y = r.tanggal.slice(0, 4);
    const t = thn[y] = thn[y] || { tahun: Number(y), masuk: 0, keluar: 0, trxMasuk: 0, trxKeluar: 0 };
    if (arah === 'masuk') { t.masuk += q; t.trxMasuk++; if (h) { h.masuk += q; h.trxMasuk++; } }
    else { t.keluar += q; t.trxKeluar++; if (h) { h.keluar += q; h.trxKeluar++; } }
  };
  masuk.forEach(function (r) { tambah(r, 'masuk'); });
  keluar.forEach(function (r) { tambah(r, 'keluar'); });
  const tahunIni = Number(hariIni.slice(0, 4));
  if (!thn[tahunIni]) thn[tahunIni] = { tahun: tahunIni, masuk: 0, keluar: 0, trxMasuk: 0, trxKeluar: 0 };
  const daftarTahun = Object.keys(thn).map(Number).sort(function (a, b) { return a - b; });
  const bulanan = {};
  daftarTahun.slice(-6).forEach(function (y) { bulanan[y] = monthly_(masuk, keluar, y); });
  return {
    hariIni: hariIni, harian: harian, bulanan: bulanan,
    tahunan: daftarTahun.map(function (y) { return thn[y]; }),
    tahun: daftarTahun.slice(-6).reverse()
  };
}

function getDashboard_() {
  const st = computeStock_();
  const masuk = trx_('masuk'), keluar = trx_('keluar'), titipan = readAll_('titipan');
  const menunggu = function (mod) { return readAll_(mod).filter(function (r) { return r.serah === SERAH[mod].tunggu; }).length; };
  const years = yearsOf_(masuk.concat(keluar));
  const year = years[0];
  const recent = masuk.map(function (r) {
    return { jenis: 'masuk', tanggal: r.tanggal, kode: r.kode, nama: r.nama, qty: r.qty, satuan: r.satuan, pihak: r.sumber, t: r.createdAt };
  }).concat(keluar.map(function (r) {
    return { jenis: 'keluar', tanggal: r.tanggal, kode: r.kode, nama: r.nama, qty: r.qty, satuan: r.satuan, pihak: r.tujuan || r.pemohon, t: r.createdAt };
  })).sort(function (a, b) {
    return (b.tanggal || '').localeCompare(a.tanggal || '') || (b.t || '').localeCompare(a.t || '');
  }).slice(0, 8);

  const lokasi = {};
  st.list.forEach(function (s) {
    if (s.stok <= 0) return;
    const k = s.lokasi || 'Belum ditentukan';
    lokasi[k] = (lokasi[k] || 0) + 1;
  });

  const count = function (status) { return st.list.filter(function (s) { return s.status === status; }).length; };
  let qc = null;
  try { qc = typeof qcPublik_ === 'function' ? qcPublik_() : null; }
  catch (e) { qc = null; log_({ username: 'sistem' }, 'GAGAL QC', 'dashboard', e && e.message ? e.message : e); }
  return {
    year: year,
    qc: qc,
    kpi: {
      jenis: st.list.length,
      tersedia: count('Tersedia'), menipis: count('Menipis'), habis: count('Habis'),
      trxMasuk: masuk.length, trxKeluar: keluar.length,
      titipanAktif: titipan.filter(function (t) { return t.status === 'Di Gudang'; }).length,
      tanpaTanggal: masuk.concat(keluar).filter(function (r) { return !r.tanggal; }).length,
      menungguMasuk: menunggu('masuk'), menungguKeluar: menunggu('keluar'),
      mandiriCek: typeof jumlahMandiriBelumCek_ === 'function' ? jumlahMandiriBelumCek_() : 0,
      urgentTunggu: urgentBelumLengkap_(keluar).length
    },
    monthly: monthly_(masuk, keluar, year),
    periode: periodeGerak_(masuk, keluar, years),
    recent: recent,
    perhatian: st.list.filter(function (s) { return s.status === 'Menipis'; }).slice(0, 8),
    terbanyak: st.list.filter(function (s) { return s.stok > 0; })
      .sort(function (a, b) { return (b.stok / Math.max(b.masuk, 1)) - (a.stok / Math.max(a.masuk, 1)); }).slice(0, 6),
    lokasi: Object.keys(lokasi).map(function (k) { return { lokasi: k, jenis: lokasi[k] }; })
  };
}

function getRekap_(year, month) {
  const masuk = trx_('masuk'), keluar = trx_('keluar');
  const years = yearsOf_(masuk.concat(keluar));
  year = Number(year) || years[0];
  month = Number(month) || 0;
  const res = {
    years: years, year: year, month: month, monthly: monthly_(masuk, keluar, year), items: null,
    tanpaTanggal: masuk.concat(keluar).filter(function (r) { return !r.tanggal; }).length
  };
  if (month) {
    const start = year + '-' + pad_(month) + '-01', end = year + '-' + pad_(month) + '-31';
    res.items = computeStock_().list.map(function (s) {
      let awal = 0, mIn = 0, mOut = 0;
      masuk.forEach(function (r) {
        if (r.kode !== s.kode) return;
        if (r.tanggal < start) awal += r.qty; else if (r.tanggal <= end) mIn += r.qty;
      });
      keluar.forEach(function (r) {
        if (r.kode !== s.kode) return;
        if (r.tanggal < start) awal -= r.qty; else if (r.tanggal <= end) mOut += r.qty;
      });
      return { kode: s.kode, nama: s.nama, satuan: s.satuan, awal: awal, masuk: mIn, keluar: mOut, akhir: awal + mIn - mOut };
    }).filter(function (x) { return x.awal || x.masuk || x.keluar; });
  }
  return res;
}

function getKartuStok_(kode) {
  const st = computeStock_().map[kode];
  if (!st) throw new Error('Barang tidak ditemukan.');
  const moves = trx_('masuk').filter(function (r) { return r.kode === kode; }).map(function (r) {
    return { tanggal: r.tanggal, jenis: 'Masuk', pihak: r.sumber, dok: r.noBast || r.kode, masuk: r.qty, keluar: 0, ket: r.keterangan, t: r.createdAt };
  }).concat(trx_('keluar').filter(function (r) { return r.kode === kode; }).map(function (r) {
    return { tanggal: r.tanggal, jenis: 'Keluar', pihak: [r.pemohon, r.tujuan].filter(String).join(' / '), dok: r.noFpb, masuk: 0, keluar: r.qty, ket: r.keterangan, t: r.createdAt };
  })).sort(function (a, b) {
    const ta = a.tanggal || '9999', tb = b.tanggal || '9999';
    return ta.localeCompare(tb) || (a.jenis === 'Masuk' ? -1 : 1) || (a.t || '').localeCompare(b.t || '');
  });
  let saldo = 0;
  moves.forEach(function (m) { saldo += m.masuk - m.keluar; m.saldo = saldo; delete m.t; });
  return { item: st, moves: moves };
}

/* ===================== LAMPIRAN ===================== */
function uploadFile_(p) {
  if (!p.data || !p.name) throw new Error('File tidak valid.');
  const bytes = Utilities.base64Decode(p.data);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Ukuran file maksimal 10 MB.');
  const name = String(p.name).replace(/[\\\/:*?"<>|]/g, '_').slice(0, 150);
  // Hanya dokumen & gambar (sama dengan pilihan file di aplikasi)
  const ext = (name.match(/\.([A-Za-z0-9]+)$/) || ['', ''])[1].toLowerCase();
  if (['pdf', 'jpg', 'jpeg', 'png', 'heic', 'webp', 'doc', 'docx', 'xls', 'xlsx'].indexOf(ext) < 0) {
    throw new Error('Jenis file tidak diizinkan. Unggah PDF, gambar (JPG/PNG), Word, atau Excel.');
  }
  if (ext === 'pdf' && (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70)) {
    throw new Error('File PDF rusak atau bukan PDF asli.');
  }
  const file = lampiranFolder_().createFile(Utilities.newBlob(bytes, p.mime || 'application/octet-stream', name));
  try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain bisa melarang */ }
  return { url: file.getUrl(), name: file.getName() };
}

const ROMAWI_ = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/** Nomor BAST non-persediaan: <prefix>/<urut 3 digit>/<kode>/<bulan romawi>/<tahun>, mis. BA-DURT/001/NPM/XI/2026. */
function nomorNP_(prefix, no, kode, bulan, year) {
  return prefix + '/' + String(no).padStart(3, '0') + (kode ? '/' + kode : '') + '/' + ROMAWI_[bulan - 1] + '/' + year;
}

/** Kode jenis dokumen non-persediaan dari Pengaturan (huruf besar saja). */
function kodeNP_(jenis) {
  const st = getSettings_();
  const v = jenis === 'keluar' ? st.KODE_NP_KELUAR : st.KODE_NP_MASUK;
  return String(v || SETTING_DEFAULTS[jenis === 'keluar' ? 'KODE_NP_KELUAR' : 'KODE_NP_MASUK']).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

/**
 * Nomor BAST Masuk non-persediaan berikutnya: <prefix>/<urut>/NPM/<bulan romawi>/<tahun>.
 * Nomor urut melanjutkan nomor yang sudah ada (termasuk nomor lama tanpa kode), mulai lagi dari 001 setiap tahun.
 */
function nextBastNo_(used, prefix, iso, year) {
  let max = 0;
  used.forEach(function (n) {
    const m = String(n || '').match(/\/(\d+)\/(?:[A-Z0-9-]+\/)?[IVX]+\/(\d{4})\s*$/);
    if (m && Number(m[2]) === year && String(n).indexOf(prefix + '/') === 0) max = Math.max(max, Number(m[1]));
  });
  const bulan = Number(String(iso || '').slice(5, 7)) || Number(Utilities.formatDate(new Date(), tz_(), 'M'));
  return nomorNP_(prefix, max + 1, kodeNP_('masuk'), bulan, year);
}

/**
 * Susun ulang No. BAST Keluar barang non-persediaan: per tahun, urut menurut Tanggal Keluar
 * (tanggal sama: yang lebih dulu dicatat), mulai 001. Bulan romawi mengikuti Tanggal Keluar.
 * dates: daftar tanggal (yyyy-MM-dd) yang tahunnya perlu disusun ulang; null = semua tahun.
 */
function urutkanBastKeluar_(user, dates) {
  const prefix = getSettings_().BAST_PREFIX || 'BA-DURT';
  const kode = kodeNP_('keluar');
  invalidate_();
  const rows = readAll_('titipan');
  const years = {};
  if (dates) dates.forEach(function (d) { if (d) years[String(d).slice(0, 4)] = true; });
  else rows.forEach(function (r) { if (r.tanggalKeluar) years[r.tanggalKeluar.slice(0, 4)] = true; });
  const target = {};
  Object.keys(years).forEach(function (y) {
    rows.filter(function (r) { return r.tanggalKeluar && r.tanggalKeluar.slice(0, 4) === y; })
      .sort(function (a, b) {
        return a.tanggalKeluar.localeCompare(b.tanggalKeluar) || (a.createdAt || '9').localeCompare(b.createdAt || '9') || a._row - b._row;
      })
      .forEach(function (r, i) {
        const bln = Number(r.tanggalKeluar.slice(5, 7));
        target[r.id] = nomorNP_(prefix, i + 1, kode, bln, y);
      });
  });
  // Barang yang Tanggal Keluar-nya dikosongkan tidak punya No. BAST Keluar
  rows.forEach(function (r) { if (!r.tanggalKeluar && r.noBastKeluar) target[r.id] = ''; });
  const sh = sheet_(SH.TITIPAN);
  const col = ensureHead_(MODULES.titipan, sh).indexOf('No. BAST Keluar') + 1;
  const diubah = [];
  rows.forEach(function (r) {
    if (!Object.prototype.hasOwnProperty.call(target, r.id) || target[r.id] === r.noBastKeluar) return;
    sh.getRange(r._row, col).setValue(target[r.id]);
    if (r.noBastKeluar) diubah.push(r.nama + ': ' + r.noBastKeluar + ' → ' + (target[r.id] || '(kosong)'));
  });
  if (diubah.length) log_(user, 'URUT ULANG', 'titipan', 'No. BAST Keluar — ' + diubah.join('; '));
  invalidate_();
  return diubah;
}

/**
 * Jalankan SEKALI dari editor (pilih tambahKodeNomorNonPersediaan lalu Run):
 * nomor BAST barang non-persediaan lama tanpa kode diberi kode jenis dokumen, nomor urut tidak berubah.
 *   BA-DURT/001/XI/2026 (No. BAST Masuk)  → BA-DURT/001/NPM/XI/2026
 *   BA-DURT/001/XI/2026 (No. BAST Keluar) → BA-DURT/001/NPK/XI/2026
 * Setiap perubahan dicatat di sheet LOG. Aman dijalankan lebih dari sekali.
 */
function tambahKodeNomorNonPersediaan() {
  const prefix = getSettings_().BAST_PREFIX || 'BA-DURT';
  const esc = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lama = new RegExp('^' + esc + '/(\\d+)/([IVX]+)/(\\d{4})$');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  const diubah = [];
  try {
    invalidate_();
    const sh = sheet_(SH.TITIPAN);
    const head = ensureHead_(MODULES.titipan, sh);
    [['noBast', 'No. BAST Masuk', kodeNP_('masuk')], ['noBastKeluar', 'No. BAST Keluar', kodeNP_('keluar')]].forEach(function (x) {
      const col = head.indexOf(x[1]) + 1;
      readAll_('titipan').forEach(function (r) {
        const m = String(r[x[0]] || '').trim().match(lama);
        if (!m) return;
        const baru = prefix + '/' + m[1] + '/' + x[2] + '/' + m[2] + '/' + m[3];
        sh.getRange(r._row, col).setValue(baru);
        diubah.push(x[1] + ' ' + r.nama + ': ' + r[x[0]] + ' → ' + baru);
      });
    });
    invalidate_();
    if (diubah.length) log_({ username: 'editor' }, 'TAMBAH KODE', 'titipan', diubah.join('; '));
  } finally { lock.releaseLock(); }
  formSync_(); // daftar pilihan barang keluar di Google Form ikut memakai nomor baru
  Logger.log(diubah.length ? 'Nomor yang diberi kode (' + diubah.length + '):\n' + diubah.join('\n') : 'Semua nomor non-persediaan sudah memakai kode.');
}

/** Jalankan SEKALI dari editor (pilih urutkanUlangSemuaBastKeluar lalu Run) untuk merapikan nomor yang sudah ada. */
function urutkanUlangSemuaBastKeluar() {
  const diubah = urutkanBastKeluar_({ username: 'editor' }, null);
  Logger.log(diubah.length ? 'Nomor yang berubah:\n' + diubah.join('\n') : 'Semua No. BAST Keluar sudah urut.');
}

/** Simpan link lampiran (diunggah dari kolom Lampiran Dokumen) ke baris barang non-persediaan. */
/** Link lampiran hanya boleh file Google Drive (hasil unggah aplikasi), bukan situs lain. */
function linkDriveSah_(url) {
  return /^https:\/\/(drive|docs)\.google\.com\/[^\s"'<>]+$/.test(String(url || ''));
}

function setTitipanLampiran_(user, p) {
  const url = String(p.url || '');
  if (!linkDriveSah_(url)) throw new Error('Link lampiran tidak valid (harus file Google Drive).');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const ex = readAll_('titipan').find(function (r) { return r.id === String(p.id || ''); });
    if (!ex) throw new Error('Data barang tidak ditemukan (mungkin sudah dihapus).');
    ensureHead_(MODULES.titipan, sheet_(SH.TITIPAN));
    putRow_(SH.TITIPAN, ex._row, { 'Lampiran Dokumen': url });
    invalidate_();
    log_(user, 'LAMPIRAN', 'titipan', ex.nama);
    return { url: url };
  } finally {
    lock.releaseLock();
  }
}

/** Simpan link lampiran (diunggah dari kolom lampiran di daftar) ke baris Barang Masuk / Barang Keluar. */
function setLampiran_(user, p) {
  const mod = p.module === 'masuk' ? 'masuk' : 'keluar';
  const url = String(p.url || '');
  if (!linkDriveSah_(url)) throw new Error('Link lampiran tidak valid (harus file Google Drive).');
  const m = MODULES[mod];
  const fld = m.fields.filter(function (f) { return f.type === 'file' && f.key === (p.key || 'lampiran'); })[0];
  if (!fld) throw new Error('Kolom lampiran tidak dikenal.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const semua = readAll_(mod);
    const ex = semua.find(function (r) { return r.id === String(p.id || ''); });
    if (!ex) throw new Error('Data tidak ditemukan (mungkin sudah dihapus).');
    ensureHead_(m, sheet_(m.sheet));
    const val = {}; val[fld.label] = url;
    // Barang keluar: satu BAST berisi beberapa barang (No. BAST sama) → pindaian BAST / bukti ACC berlaku untuk semuanya
    const grup = mod === 'keluar' && ex.noFpb ? semua.filter(function (r) { return r.noFpb === ex.noFpb; }) : [ex];
    grup.forEach(function (r) { putRow_(m.sheet, r._row, val); });
    invalidate_();
    log_(user, 'LAMPIRAN', mod, fld.label + ' — ' + summary_(ex));
    return { url: url };
  } finally {
    lock.releaseLock();
  }
}

/** Simpan PDF BAST barang non-persediaan ke Google Drive dan catat link-nya di baris data. */
function saveBastPdf_(user, p) {
  const jenis = p.jenis === 'keluar' ? 'keluar' : 'masuk';
  if (!p.data) throw new Error('File PDF kosong.');
  const bytes = Utilities.base64Decode(p.data);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Ukuran file maksimal 10 MB.');
  if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) throw new Error('File harus berformat PDF.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const ex = readAll_('titipan').find(function (r) { return r.id === String(p.id || ''); });
    if (!ex) throw new Error('Data barang tidak ditemukan (mungkin sudah dihapus).');
    const parent = lampiranFolder_();
    const it = parent.getFoldersByName('BAST Barang Non-Persediaan');
    const folder = it.hasNext() ? it.next() : parent.createFolder('BAST Barang Non-Persediaan');
    const nomor = String(p.nomor || '').trim();
    const fname = ('BAST ' + (jenis === 'masuk' ? 'Masuk' : 'Keluar') + ' - ' + ex.nama + (nomor ? ' - ' + nomor : '') + ' - ' + (p.tanggal || ex.tanggal) + '.pdf')
      .replace(/[\\\/:*?"<>|]/g, '_').slice(0, 180);
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', fname));
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain bisa melarang */ }
    const key = jenis === 'masuk' ? 'pdfMasuk' : 'pdfKeluar';
    const label = jenis === 'masuk' ? 'PDF BAST Masuk' : 'PDF BAST Keluar';
    const old = ex[key];
    const sh = sheet_(SH.TITIPAN);
    ensureHead_(MODULES.titipan, sh);
    putRow_(SH.TITIPAN, ex._row, (function () { const o = {}; o[label] = file.getUrl(); return o; })());
    // File lama (bila ada) dipindahkan ke sampah Google Drive setelah file baru tersimpan
    const m = String(old || '').match(/\/d\/([\w-]+)/);
    if (m) { try { DriveApp.getFileById(m[1]).setTrashed(true); } catch (e) { /* abaikan */ } }
    invalidate_();
    log_(user, 'SIMPAN PDF', 'titipan', label + ' — ' + ex.nama);
    return { url: file.getUrl(), name: fname, key: key };
  } finally {
    lock.releaseLock();
  }
}

function lampiranFolder_() {
  const id = getSettings_().FOLDER_LAMPIRAN_ID;
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* buat baru */ } }
  const folder = DriveApp.createFolder('Lampiran Gudang BAZNAS');
  setSetting_('FOLDER_LAMPIRAN_ID', folder.getId());
  return folder;
}

/* ===================== ARSIP PDF LAPORAN PERSEDIAAN (per bulan) ===================== */
/*
 * Satu file PDF per bulan (periode yyyy-MM). File disimpan di subfolder
 * "Arsip Laporan Persediaan" di dalam folder lampiran. Mengganti arsip memindahkan
 * file lama ke sampah Google Drive (masih bisa dipulihkan ±30 hari).
 */
function idx_(head) { const ix = {}; head.forEach(function (h, i) { ix[String(h).trim()] = i; }); return ix; }
function get_(row, ix, label) { return ix[label] != null ? row[ix[label]] : ''; }
function metaStr_(v) { return v instanceof Date ? fmtDT_(v) : String(v || ''); }
function bulanIni_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM'); }

function periodeOf_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM');
  const m = String(v || '').trim().match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '-' + pad_(m[2]) : '';
}

function periodeLabel_(p) {
  const m = String(p || '').match(/^(\d{4})-(\d{2})$/);
  return m ? BULAN_ID[Number(m[2]) - 1] + ' ' + m[1] : String(p || '');
}

/** Tulis satu baris berdasarkan judul kolom; kolom yang tidak disebut dibiarkan. */
function putRow_(name, rowNum, val) {
  const sh = sheet_(name);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  const row = rowNum ? sh.getRange(rowNum, 1, 1, head.length).getValues()[0] : head.map(function () { return ''; });
  head.forEach(function (h, i) { if (Object.prototype.hasOwnProperty.call(val, h)) row[i] = val[h]; });
  if (rowNum) sh.getRange(rowNum, 1, 1, head.length).setValues([row]);
  else sh.appendRow(row);
}

function readArsip_() {
  const out = [];
  const sh = ss_().getSheetByName(SH.ARSIP);
  if (!sh || sh.getLastRow() < 2) return out;
  const v = sh.getDataRange().getValues();
  const ix = idx_(v[0]);
  for (let r = 1; r < v.length; r++) {
    const row = v[r];
    const id = String(get_(row, ix, 'ID')).trim();
    if (!id) continue;
    out.push({
      id: id, _row: r + 1,
      periode: periodeOf_(get_(row, ix, 'Periode')),
      nama: String(get_(row, ix, 'Nama File') || ''),
      url: String(get_(row, ix, 'URL') || ''),
      fileId: String(get_(row, ix, 'File ID') || ''),
      ukuran: Number(get_(row, ix, 'Ukuran (KB)')) || 0,
      keterangan: String(get_(row, ix, 'Keterangan') || ''),
      oleh: String(get_(row, ix, 'Diunggah Oleh') || ''),
      pada: metaStr_(get_(row, ix, 'Diunggah Pada'))
    });
  }
  return out;
}

/** Buat sheet ARSIP_LAPORAN otomatis bila belum ada (tidak perlu menjalankan setup()). */
function ensureArsipSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(SH.ARSIP);
  if (sh) return sh;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    sh = ss.getSheetByName(SH.ARSIP); // cek lagi, mungkin sudah dibuat pengguna lain
    if (!sh) {
      sh = ss.insertSheet(SH.ARSIP);
      sh.getRange(1, 1, 1, ARSIP_HEADERS.length).setValues([ARSIP_HEADERS])
        .setFontWeight('bold').setBackground('#E3EFE8');
      sh.setFrozenRows(1);
    }
    return sh;
  } finally {
    lock.releaseLock();
  }
}

function listArsip_() {
  let ready = true;
  try { ensureArsipSheet_(); } catch (e) { ready = false; }
  const items = ready ? readArsip_().map(function (a) {
    const o = Object.assign({}, a); delete o._row; delete o.fileId; return o;
  }) : [];
  return { ready: ready, items: items, bulanIni: bulanIni_() };
}

function arsipFolder_() {
  const parent = lampiranFolder_();
  const it = parent.getFoldersByName(ARSIP_FOLDER_NAME);
  return it.hasNext() ? it.next() : parent.createFolder(ARSIP_FOLDER_NAME);
}

function uploadArsip_(user, p) {
  ensureArsipSheet_();
  const periode = String(p.periode || '').trim();
  const pm = periode.match(/^(\d{4})-(\d{2})$/);
  if (!pm || Number(pm[2]) < 1 || Number(pm[2]) > 12) throw new Error('Periode tidak valid.');
  if (periode > bulanIni_()) throw new Error('Periode ' + periodeLabel_(periode) + ' belum berjalan.');
  if (!p.data) throw new Error('File PDF belum dipilih.');
  const bytes = Utilities.base64Decode(p.data);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Ukuran file maksimal 10 MB.');
  // Cek tanda tangan file PDF: diawali "%PDF"
  if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) {
    throw new Error('File harus berformat PDF.');
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const ex = readArsip_().find(function (a) { return a.periode === periode; });
    if (ex && !p.replace) throw new Error('Arsip PDF ' + periodeLabel_(periode) + ' sudah ada. Gunakan tombol Ganti untuk menggantinya.');
    const fname = 'Laporan Persediaan ' + periode + ' (' + periodeLabel_(periode) + ').pdf';
    const file = arsipFolder_().createFile(Utilities.newBlob(bytes, 'application/pdf', fname));
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain bisa melarang */ }
    putRow_(SH.ARSIP, ex ? ex._row : null, {
      'ID': ex ? ex.id : Utilities.getUuid(),
      'Periode': "'" + periode, // tanda petik agar tidak berubah menjadi tanggal
      'Nama File': fname,
      'URL': file.getUrl(),
      'File ID': file.getId(),
      'Ukuran (KB)': Math.max(1, Math.round(bytes.length / 1024)),
      'Keterangan': safe_(String(p.keterangan || '').trim().slice(0, 300)),
      'Diunggah Oleh': user.username,
      'Diunggah Pada': new Date()
    });
    // File baru sudah aman tersimpan; baru pindahkan file lama ke sampah
    if (ex && ex.fileId) { try { DriveApp.getFileById(ex.fileId).setTrashed(true); } catch (e) { /* abaikan */ } }
    log_(user, ex ? 'GANTI' : 'TAMBAH', 'arsip laporan', periodeLabel_(periode) + ' — ' + fname);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function deleteArsip_(user, id) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const ex = readArsip_().find(function (a) { return a.id === String(id || ''); });
    if (!ex) throw new Error('Arsip tidak ditemukan (mungkin sudah dihapus).');
    if (ex.fileId) { try { DriveApp.getFileById(ex.fileId).setTrashed(true); } catch (e) { /* abaikan */ } }
    sheet_(SH.ARSIP).deleteRow(ex._row);
    log_(user, 'HAPUS', 'arsip laporan', periodeLabel_(ex.periode) + ' — ' + ex.nama);
    return true;
  } finally {
    lock.releaseLock();
  }
}

/* ===================== PENGATURAN ===================== */
function getSettings_() {
  if (MEMO_._settings) return Object.assign({}, MEMO_._settings); // dibaca sekali per panggilan server
  const out = Object.assign({}, SETTING_DEFAULTS);
  const sh = ss_().getSheetByName(SH.SETTING);
  if (sh) {
    sh.getDataRange().getValues().slice(1).forEach(function (r) {
      const k = String(r[0]).trim();
      if (k && Object.prototype.hasOwnProperty.call(SETTING_DEFAULTS, k)) out[k] = String(r[1]);
    });
  }
  // Sekali saja: format No. BAST keluar lama (dengan FPB / tanpa kode) diganti ke format BK
  if (['BA-DURT/{no}/FPB/{bulan}/{tahun}', 'BA-DURT/{no}/{bulan}/{tahun}'].indexOf(String(out.NO_KELUAR_FORMAT).trim()) >= 0) {
    const props = PropertiesService.getScriptProperties();
    if (!props.getProperty('MIGRASI_NO_KELUAR_V2')) {
      out.NO_KELUAR_FORMAT = SETTING_DEFAULTS.NO_KELUAR_FORMAT;
      try { setSetting_('NO_KELUAR_FORMAT', out.NO_KELUAR_FORMAT); } catch (e) { /* tetap pakai format baru */ }
      props.setProperty('MIGRASI_NO_KELUAR_V2', '1');
    }
  }
  MEMO_._settings = Object.assign({}, out);
  return out;
}

function setSetting_(key, value) {
  delete MEMO_._settings;
  const sh = sheet_(SH.SETTING);
  const v = sh.getDataRange().getValues();
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]).trim() === key) { sh.getRange(i + 1, 2).setValue(safe_(value)); return; }
  }
  sh.appendRow([key, safe_(value)]);
}

function saveSettings_(user, s) {
  const lama = getSettings_();
  // Format nomor & domain email terkunci: perubahan ditolak (nilai yang sama boleh dikirim ulang)
  if (!formatTerbuka_() && !daerahAktif_()) {
    const diubah = FORMAT_TERKUNCI.filter(function (k) {
      if (k === 'DOMAIN_EMAIL') return false; // selalu DOMAIN_KANTOR, isian diabaikan
      return Object.prototype.hasOwnProperty.call(s, k) && String(s[k]).trim() !== String(lama[k]).trim();
    });
    if (diubah.length) {
      throw new Error('Pengaturan ' + diubah.join(', ') + ' dikunci agar nomor BAST & aturan email tidak pernah berubah. ' +
        'Bila memang harus diubah, pemilik skrip menjalankan bukaKunciFormat() dari editor Apps Script.');
    }
  }
  // BARDANG daerah yang dikelola pusat: file Drive (template, folder, suara adzan) dan Telegram diatur pusat,
  // email admin wajib diisi agar pemberitahuan daerah tidak terkirim ke akun pusat.
  if (daerahAktif_()) {
    const punya = function (k) { return Object.prototype.hasOwnProperty.call(s, k); };
    const dikunci = KUNCI_DAERAH.filter(function (k) { return punya(k) && String(s[k]).trim() !== String(lama[k] || '').trim(); });
    if (dikunci.length) throw new Error('Pengaturan ' + dikunci.join(', ') + ' untuk BARDANG daerah diatur oleh pusat. Hubungi Admin BARDANG pusat bila perlu diubah.');
    if (s._waTokenBaru || s._waTokenHapus) throw new Error('Notifikasi Telegram hanya tersedia di BARDANG pusat. Notifikasi daerah dikirim lewat email.');
    TEMPLATE_KEYS.forEach(function (k) {
      if (!punya(k) || idDrive_(s[k]) === idDrive_(lama[k])) return;
      if (typeof templateBolehDaerah_ !== 'function' || !templateBolehDaerah_(k, s[k])) {
        throw new Error('Template dokumen daerah hanya boleh template pusat atau salinan di folder daerah. Pakai tombol "Buat salinan untuk diubah" di bagian Dokumen daerah.');
      }
    });
    if (punya('EMAIL_ADMIN')) {
      const em = String(s.EMAIL_ADMIN || '').split(/[,;\s]+/).filter(String);
      if (!em.length || em.some(function (e) { return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); })) {
        throw new Error('Email notifikasi admin wajib diisi dengan email yang benar untuk BARDANG daerah.');
      }
    }
  }
  // Kode / format nomor dokumen: bentuk benar, keempat jenis saling berbeda, dan tidak menabrak nomor yang sudah ada
  const KODE_NOMOR = ['BAST_PREFIX', 'KODE_NP_MASUK', 'KODE_NP_KELUAR', 'NO_KELUAR_FORMAT', 'NO_MASUK_FORMAT'];
  if (KODE_NOMOR.some(function (k) { return Object.prototype.hasOwnProperty.call(s, k) && String(s[k]).trim() !== String(lama[k]).trim(); })) {
    KODE_NOMOR.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(s, k)) s[k] = String(s[k]).trim(); });
    ['KODE_NP_MASUK', 'KODE_NP_KELUAR'].forEach(function (k) { if (s[k] != null) s[k] = String(s[k]).toUpperCase(); });
    cekFormatNomor_(Object.assign({}, lama, s), lama);
  }
  // Isian dengan aturan khusus
  if (Object.prototype.hasOwnProperty.call(s, 'SERAH_BATAS_HARI')) {
    const n = Number(String(s.SERAH_BATAS_HARI).trim());
    if (!(n >= 1 && n <= 30) || Math.floor(n) !== n) throw new Error('Batas serah terima harus 1–30 hari kerja.');
  }
  [['QC_EXP_KRITIS', 1, 365], ['QC_EXP_WASPADA', 1, 730], ['QC_SIMPAN_LAMA', 1, 1095], ['QC_SIMPAN_MAKS', 1, 1095], ['QC_INTERVAL_HARI', 1, 365]].forEach(function (x) {
    if (!Object.prototype.hasOwnProperty.call(s, x[0])) return;
    const n = Number(String(s[x[0]]).trim());
    if (!(n >= x[1] && n <= x[2]) || Math.floor(n) !== n) throw new Error(x[0] + ' harus angka bulat ' + x[1] + '–' + x[2] + ' hari.');
  });
  const kv = function (k, d) { return Number(Object.prototype.hasOwnProperty.call(s, k) ? s[k] : (lama[k] || d)); };
  if (kv('QC_EXP_WASPADA', 90) < kv('QC_EXP_KRITIS', 30)) throw new Error('Batas kedaluwarsa Waspada harus lebih besar atau sama dengan batas Kritis.');
  if (kv('QC_SIMPAN_MAKS', 90) < kv('QC_SIMPAN_LAMA', 60)) throw new Error('Batas Terlalu Lama disimpan harus lebih besar atau sama dengan batas Lama Disimpan.');
  // Daerah: daftar email/domain baru dipakai juga untuk memeriksa email info QC di bawah
  if (!bardangPusat_() && Object.prototype.hasOwnProperty.call(s, 'DOMAIN_EMAIL') && daftarEmailDaerah_(s.DOMAIN_EMAIL).length) {
    delete MEMO_._settings;
    MEMO_._settings = Object.assign({}, getSettings_(), { DOMAIN_EMAIL: daftarEmailDaerah_(s.DOMAIN_EMAIL).join(', ') });
  }
  if (Object.prototype.hasOwnProperty.call(s, 'QC_EMAIL_INFO')) {
    const daftar = String(s.QC_EMAIL_INFO || '').split(/[,;\s]+/).map(function (e) { return e.trim().toLowerCase(); }).filter(String);
    const salah = daftar.filter(function (e) { return typeof emailDiizinkan_ === 'function' ? !emailDiizinkan_(e) : !/^[^@\s]+@baznas\.go\.id$/.test(e); });
    if (salah.length) throw new Error('Email info QC harus email yang terdaftar (' + teksDaftarEmail_() + '): ' + salah.join(', '));
    s.QC_EMAIL_INFO = daftar.join(', ');
  }
  ['NOTIF_AKTIF', 'SERAH_AKTIF', 'SERAH_WAJIB_SCAN', 'QC_NOTIF_AKTIF'].forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(s, k)) return;
    const v = String(s[k]).trim().toLowerCase();
    if (v !== 'ya' && v !== 'tidak') throw new Error(k + ' harus diisi Ya atau Tidak.');
    s[k] = v === 'ya' ? 'Ya' : 'Tidak';
  });
  Object.keys(SETTING_DEFAULTS).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(s, k)) return;
    if (k === 'DOMAIN_EMAIL') {
      if (bardangPusat_()) return; // pusat: domain tetap baznas.go.id (DOMAIN_KANTOR)
      if (daerahAktif_()) return;  // daerah dikelola pusat: semua email boleh (bebas)
      const daftar = daftarEmailDaerah_(s[k]);
      if (!daftar.length) throw new Error('Isi minimal satu domain atau email yang boleh mengisi Google Form, mis. gmail.com atau petugas@gmail.com.');
      setSetting_(k, daftar.join(', ').slice(0, 1000));
      return;
    }
    setSetting_(k, String(s[k]).trim().slice(0, 300));
  });
  // Token bot Telegram: disimpan di Script Properties (tidak terlihat di sheet & tidak pernah dikirim balik ke browser)
  const props = PropertiesService.getScriptProperties();
  if (s._waTokenHapus) { props.deleteProperty('TG_TOKEN'); props.deleteProperty('TG_CHAT_ID'); }
  else if (String(s._waTokenBaru || '').trim()) {
    const tok = String(s._waTokenBaru).trim();
    if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(tok)) throw new Error('Token bot Telegram tidak valid. Contoh bentuknya: 123456789:AAH...(dari @BotFather).');
    props.setProperty('TG_TOKEN', tok);
    props.deleteProperty('TG_CHAT_ID'); // dicari ulang saat "Kirim notifikasi uji"
  }
  log_(user, 'UBAH', 'pengaturan', s._waTokenBaru ? 'token Telegram diganti' : (s._waTokenHapus ? 'token Telegram dihapus' : ''));
  return getSettings_();
}

/**
 * Pemeriksa kode/format nomor dokumen (dipakai saat Pengaturan disimpan).
 *  - Barang masuk/keluar: <awalan>/{no}/<KODE>/{bulan}/{tahun} (KODE boleh tidak ada), agar barcode serah terima tetap terbaca.
 *  - Non-persediaan: <BAST_PREFIX>/{no}/<KODE_NP>/{bulan}/{tahun}.
 *  - Keempat jenis nomor harus saling berbeda: nomor satu jenis tidak boleh bisa terbaca sebagai nomor jenis lain.
 *  - Format baru tidak boleh cocok dengan nomor yang SUDAH dipakai jenis lain.
 *  - Kode BAST keluar non-persediaan tidak boleh diubah bila sudah ada nomornya (nomor itu disusun ulang otomatis
 *    sehingga nomor yang sudah tercetak akan berubah).
 */
function cekFormatNomor_(baru, lama) {
  const RE_FMT = /^[A-Za-z0-9.-]+(\/[A-Za-z0-9.-]+)*\/\{no\}(\/[A-Z][A-Z0-9-]*)?\/\{bulan\}\/\{tahun\}$/;
  [['NO_MASUK_FORMAT', 'Format No. BAST/FPB barang masuk'], ['NO_KELUAR_FORMAT', 'Format No. BAST/FPB barang keluar']].forEach(function (x) {
    if (!RE_FMT.test(baru[x[0]])) throw new Error(x[1] + ' harus berbentuk AWALAN/{no}/KODE/{bulan}/{tahun}, mis. BA-DURT/{no}/BM/{bulan}/{tahun}. KODE huruf besar.');
  });
  if (!/^[A-Za-z0-9.-]+(\/[A-Za-z0-9.-]+)*$/.test(baru.BAST_PREFIX)) throw new Error('Awalan nomor BAST non-persediaan hanya huruf, angka, titik, strip, dan garis miring (mis. BA-DURT).');
  ['KODE_NP_MASUK', 'KODE_NP_KELUAR'].forEach(function (k) {
    if (!/^[A-Z][A-Z0-9-]{0,9}$/.test(baru[k])) throw new Error(k + ' harus huruf besar/angka (1–10 karakter), mis. NPM / NPK.');
  });
  const jenis = [
    { nama: 'barang masuk', fmt: baru.NO_MASUK_FORMAT, ambil: function () { return readAll_('masuk').map(function (r) { return r.noBast; }); } },
    { nama: 'barang keluar', fmt: baru.NO_KELUAR_FORMAT, ambil: function () { return readAll_('keluar').map(function (r) { return r.noFpb; }); } },
    { nama: 'non-persediaan masuk', fmt: baru.BAST_PREFIX + '/{no}/' + baru.KODE_NP_MASUK + '/{bulan}/{tahun}', ambil: function () { return readAll_('titipan').map(function (r) { return r.noBast; }); } },
    { nama: 'non-persediaan keluar', fmt: baru.BAST_PREFIX + '/{no}/' + baru.KODE_NP_KELUAR + '/{bulan}/{tahun}', ambil: function () { return readAll_('titipan').map(function (r) { return r.noBastKeluar; }); } }
  ];
  const contoh = function (fmt) { return fmt.replace('{no}', '001').replace('{bulan}', 'XII').replace('{tahun}', '2026'); };
  jenis.forEach(function (a, i) {
    jenis.forEach(function (b, j) {
      if (i === j) return;
      if (nomorPola_(a.fmt).re.test(contoh(b.fmt))) {
        throw new Error('Nomor ' + a.nama + ' dan ' + b.nama + ' akan sama bentuknya (' + contoh(b.fmt) + '). Beri kode yang berbeda, mis. BM / BK / NPM / NPK.');
      }
    });
  });
  // Format baru tidak boleh membaca nomor lama milik jenis lain sebagai miliknya
  jenis.forEach(function (a, i) {
    const pola = nomorPola_(a.fmt).re;
    jenis.forEach(function (b, j) {
      if (i === j) return;
      const tabrak = b.ambil().filter(function (n) { return n && pola.test(String(n).trim()); })[0];
      if (tabrak) throw new Error('Format nomor ' + a.nama + ' cocok dengan nomor ' + b.nama + ' yang sudah ada (' + tabrak + '). Pilih kode lain.');
    });
  });
  if (lama && (baru.BAST_PREFIX !== lama.BAST_PREFIX || baru.KODE_NP_KELUAR !== String(lama.KODE_NP_KELUAR || '').toUpperCase())) {
    if (readAll_('titipan').some(function (r) { return r.noBastKeluar; })) {
      throw new Error('Awalan BAST non-persediaan / kode BAST keluar non-persediaan tidak bisa diubah karena sudah ada No. BAST Keluar non-persediaan ' +
        '(nomor itu disusun ulang otomatis, sehingga nomor yang sudah tercetak akan ikut berubah).');
    }
  }
}

function publicSchema_() {
  const mods = {};
  Object.keys(MODULES).forEach(function (k) {
    const m = MODULES[k];
    mods[k] = { title: m.title, noun: m.noun, desc: m.desc, dated: m.dated, stock: m.stock, fields: m.fields };
  });
  return { modules: mods, roles: ROLES, canWrite: CAN_WRITE, canDelete: CAN_DELETE };
}

/* ===================== SETUP (jalankan sekali dari editor) ===================== */
function setup() {
  const ss = ss_();
  function ensureSheet(name, headers) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const lastCol = sh.getLastColumn();
    const cur = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
    if (!cur.filter(String).length) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      headers.forEach(function (h) {
        if (cur.indexOf(h) < 0) { cur.push(h); sh.getRange(1, cur.length).setValue(h); }
      });
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, sh.getLastColumn()).setFontWeight('bold').setBackground('#E3EFE8');
  }

  Object.keys(MODULES).forEach(function (k) {
    const old = ss.getSheetByName(MODULES[k].sheet);
    if (old) gantiJudulLama_(MODULES[k], old); // judul lama diganti dulu agar tidak muncul kolom ganda
    ensureSheet(MODULES[k].sheet, headersOf_(MODULES[k]));
  });
  ensureSheet(SH.STOK, STOK_HEADERS);
  ensureSheet(SH.USERS, USER_HEADERS);
  ensureSheet(SH.SETTING, ['Kunci', 'Nilai']);
  ensureSheet(SH.LOG, ['Waktu', 'User', 'Aksi', 'Modul', 'Detail']);
  ensureSheet(SH.ARSIP, ARSIP_HEADERS);

  const existing = {};
  sheet_(SH.SETTING).getDataRange().getValues().slice(1).forEach(function (r) { existing[String(r[0]).trim()] = true; });
  Object.keys(SETTING_DEFAULTS).forEach(function (k) { if (!existing[k]) setSetting_(k, SETTING_DEFAULTS[k]); });

  if (!readUsers_().length) {
    const pw = passwordAcak_();
    const salt = Utilities.getUuid();
    sheet_(SH.USERS).appendRow(['admin', 'Administrator', 'Admin', true, salt, hashPassword_(salt, pw), new Date()]);
    Logger.log('Akun admin dibuat. Username: admin | Password: ' + pw + '  (segera ganti setelah login)');
  }

  invalidate_();
  refreshStokSheet_();
  cekZonaWaktu_().forEach(function (x) { Logger.log('⚠️ ' + x); });
  Logger.log('Setup selesai. Jumlah jenis barang: ' + computeStock_().list.length);
}

/* ===================== RESET AKUN ADMIN ===================== */
/** Password acak 12 karakter (huruf besar, huruf kecil, angka) — tanpa huruf yang mirip (0/O, 1/l). */
function passwordAcak_() {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now() + Math.random());
  let pw = '';
  for (let i = 0; i < 10; i++) pw += A.charAt(((bytes[i] + 256) % 256) % A.length);
  return 'G' + pw + ((bytes[10] + 256) % 10); // selalu ada huruf & angka
}

/**
 * Jalankan dari editor bila lupa password admin: pilih resetPasswordAdmin lalu klik Run.
 * Password baru dibuat ACAK dan hanya tampil di Execution log (tidak tersimpan di kode).
 * Segera ganti setelah login (menu akun → Ganti password).
 */
function resetPasswordAdmin() {
  const USERNAME = 'admin';
  const PASSWORD_BARU = passwordAcak_();
  const sh = sheet_(SH.USERS);
  const salt = Utilities.getUuid();
  const u = readUsers_().find(function (x) { return x.username === USERNAME; });
  if (u) {
    // kolom 3–6: Role, Aktif, Salt, Password Hash
    sh.getRange(u._row, 3, 1, 4).setValues([['Admin', true, salt, hashPassword_(salt, PASSWORD_BARU)]]);
  } else {
    sh.appendRow([USERNAME, 'Administrator', 'Admin', true, salt, hashPassword_(salt, PASSWORD_BARU), new Date()]);
  }
  const cache = CacheService.getScriptCache();
  cache.remove('fail_' + USERNAME); // buka blokir percobaan gagal
  cache.remove('blok_' + USERNAME);
  cache.put('akun_' + USERNAME, JSON.stringify({ role: 'Admin', nama: u ? u.nama : 'Administrator' }), SESSION_TTL);
  log_({ username: 'editor' }, 'RESET PASSWORD', 'users', USERNAME);
  Logger.log('Password admin direset. Username: admin | Password: ' + PASSWORD_BARU + '  (segera ganti setelah login)');
}
