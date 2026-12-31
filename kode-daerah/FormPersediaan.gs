/**
 * ============================================================
 *  GOOGLE FORM → BARANG PERSEDIAAN (masuk & pengambilan, satu form)
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Cara pakai (sekali saja):
 *   1. Tambahkan file ini ke proyek Apps Script (File > + > Script, beri nama FormPersediaan).
 *      File Dokumen.gs juga harus ada.
 *   2. Pilih fungsi buatFormPersediaan lalu klik Run, dan izinkan akses yang diminta.
 *   3. Lihat Execution log: ada link untuk diisi user dan link untuk mengedit form.
 *      Link juga bisa disalin dari tombol "Link Google Form" di menu Barang Masuk / Barang Keluar.
 *
 *  Alur form:
 *   Halaman 1        : Jenis Pengisian → Barang Masuk / Barang Keluar (judul bagian mengikuti pilihan)
 *   Semua pertanyaan wajib diisi kecuali Keterangan (dan Barang 2–5 di Barang Keluar, karena boleh hanya 1 barang).
 *   Barang Masuk     : tercatat di Barang Masuk (No. BAST/FPB otomatis), otomatis ikut tercatat di Master Barang,
 *                      Stok Barang, dan Daftar Persediaan → PDF BAST masuk dikirim ke email.
 *   Pengambilan      : isi No. Surat Perintah (wajib) dan pilih sampai 5 barang yang masih ada stoknya → tercatat
 *                      di Barang Keluar dengan satu No. BAST/FPB otomatis + No. Surat Perintah isian user
 *                      → PDF Surat Perintah Pengambilan Barang + PDF BAST keluar dikirim ke email.
 *  User mencetak PDF dari email: Surat Perintah ditandatangani Direktur/Kepala Biro, lalu dibawa ke gudang
 *  bersama BAST untuk ditandatangani kedua pihak.
 *  Lampiran PDF BAST ke Penyedia/Muzaki (bagian Barang Masuk):
 *   Google Apps Script tidak bisa membuat pertanyaan "Upload file", jadi tambahkan SEKALI secara manual
 *   di editor Google Form: di bagian Barang Masuk, tepat setelah "No. BAST ke Penyedia/Muzaki",
 *   + Tambah pertanyaan → jenis "Upload file", judul "Lampiran PDF BAST ke Penyedia/Muzaki",
 *   aktifkan Wajib diisi, izinkan hanya PDF, maksimal 1 file, 10 MB. Pertanyaan ini dikenali otomatis (tidak perlu Run apa pun)
 *   dan tidak ikut terhapus saat form disusun ulang. File yang diunggah dipindahkan ke folder lampiran
 *   aplikasi dan link-nya tercatat di kolom "PDF BAST Penyedia/Muzaki" Barang Masuk.
 *  Daftar pilihan barang diperbarui otomatis setiap ada perubahan barang masuk/keluar/master.
 *  Jawaban yang gagal (mis. stok tidak cukup) dicatat di sheet LOG (aksi "GAGAL FORM") dan pengisi
 *  mendapat email pemberitahuan.
 */

const FP_PROP = 'GFORM_PERSEDIAAN';      // _ID, _URL, _VER, _MAP, _PILIH
const FP_VERSI = '14';                     // naikkan bila isi form diubah, agar form disusun ulang (v14: tanggal kedaluwarsa & batch untuk QC)
const FP_USER = { username: 'google-form', nama: 'Google Form', role: 'Petugas' };
const FP_JENIS = { title: 'Jenis Pengisian', masuk: 'Barang Masuk', keluar: 'Barang Keluar' }; // juga judul bagian form
const FP_KOSONG = '(Belum ada barang yang tersedia)';
const FP_MAKS = 5;
const FP_MASUK_MAKS = 10;                  // jenis barang dalam satu isian Barang Masuk (satu donatur / satu BAST)
const FP_LANJUT = { judul: 'Ada jenis barang lain dari donatur/sumber yang sama?', tidak: 'Tidak, kirim formulir', ya: 'Ya, tambah jenis barang berikutnya' };

// Pilihan ditulis langsung (tidak memakai konstanta file lain) agar tidak bergantung urutan file di proyek.
const FP_ASAL = ['Pengadaan (Penyedia)', 'Pengumpulan (Muzaki)', 'Pengumpulan (Donatur)', 'Titipan (Penitip)']; // sama dengan ASAL_BARANG di Code.gs
const FP_KONDISI = ['Baik', 'Rusak', 'Sebagian Rusak'];

const FP_MASUK = [
  { title: 'Tanggal Diterima', key: 'tanggal', type: 'date', required: true },
  { title: 'No. BAST ke Penyedia/Muzaki', key: 'kode', type: 'text', required: true,
    help: 'Nomor dokumen dari penyedia/muzaki. Bila nomor ini sudah terdaftar, nama barang dan satuan mengikuti Master Barang.' },
  { title: 'Asal Barang', key: 'asal', type: 'choice', options: FP_ASAL, required: true },
  { title: 'Sumber/Donatur', key: 'sumber', type: 'text', required: true },
  { section: 'Divisi & Direktorat penanggung jawab', help: 'Divisi dan Direktorat/Biro BAZNAS yang menangani barang ini (daftar sama dengan Barang Keluar).' },
  { title: 'Divisi/Unit Kerja', key: 'divisi', type: 'dropdown', pilihan: 'divisi', help: 'Klik lalu pilih, atau ketik awal nama divisi untuk mencari.' },
  { title: 'Direktorat/Biro', key: 'direktorat', type: 'dropdown', pilihan: 'direktorat', help: 'Klik lalu pilih, atau ketik awal nama direktorat/biro untuk mencari.' },
  { section: 'Rincian barang masuk' },
  { title: 'Jenis Barang', key: 'nama', type: 'text', required: true },
  { title: 'Jumlah', key: 'qty', type: 'number', required: true },
  { title: 'Satuan', key: 'satuan', type: 'dropdown', pilihan: 'satuan', help: 'Klik lalu pilih, atau ketik awal nama satuan untuk mencari.' },
  { title: 'Isi Paket', key: 'isiPaket', type: 'paragraph', optional: true,
    help: 'Isi HANYA bila barang berupa paket (Satuan = Paket). Tulis isinya satu jenis per baris, contoh:\nBeras 5 kg — 1 karung\nMinyak goreng 2 L — 1 botol\nGula pasir 1 kg — 1 bungkus' },
  { title: 'Kondisi Diterima', key: 'kondisi', type: 'choice', options: FP_KONDISI, required: true },
  { title: 'Tanggal Kedaluwarsa', key: 'exp', type: 'date', optional: true,
    help: 'Lihat di kemasan. Kosongkan bila barang tidak punya tanggal kedaluwarsa (mis. pakaian, peralatan).' },
  { title: 'No. Batch/Lot', key: 'batch', type: 'text', optional: true, help: 'Lihat di kemasan, bila ada.' },
  { title: 'Kategori Barang', key: 'kategori', type: 'dropdown', pilihan: 'kategori', lainnya: true,
    help: 'Klik lalu pilih, atau ketik awal nama kategori untuk mencari. Bila tidak ada, pilih Lainnya dan jelaskan di Keterangan.' },
  { title: 'Lokasi Penyimpanan', key: 'lokasi', type: 'choice', pilihan: 'lokasi', other: true,
    help: 'Tempat barang disimpan. Dipakai di Master Barang dan Daftar Persediaan.' },
  { section: 'Pihak yang menyerahkan barang' },
  { title: 'Nama PIC', key: 'pic', type: 'text', required: true },
  { title: 'NIA PIC', key: '_nia', type: 'text' },
  { title: 'Jabatan PIC', key: '_jabatan', type: 'choice', pilihan: 'jabatan' },
  { title: 'Nomor WhatsApp PIC', key: 'picTelp', type: 'phone', required: true,
    help: 'Contoh: 081234567890. Dipakai petugas gudang untuk menghubungi Anda.' },
  { title: 'Keterangan', key: 'keterangan', type: 'paragraph' }
];

/** Pertanyaan untuk jenis barang ke-n (n >= 2) dalam satu isian Barang Masuk. Donatur, tanggal, dan PIC ikut jenis pertama. */
function fpMasukJenisQuestions_(n) {
  const p = '_b' + n + '_';
  return [
    { title: 'Jenis Barang', key: p + 'nama', type: 'text', required: true },
    { title: 'Jumlah', key: p + 'qty', type: 'number', required: true },
    { title: 'Satuan', key: p + 'satuan', type: 'dropdown', pilihan: 'satuan', help: 'Klik lalu pilih, atau ketik awal nama satuan untuk mencari.' },
    { title: 'Isi Paket', key: p + 'isiPaket', type: 'paragraph', optional: true,
      help: 'Isi HANYA bila barang berupa paket. Satu jenis per baris, contoh: Beras 5 kg — 1 karung' },
    { title: 'Kondisi Diterima', key: p + 'kondisi', type: 'choice', options: FP_KONDISI },
    { title: 'Kategori Barang', key: p + 'kategori', type: 'dropdown', pilihan: 'kategori', lainnya: true },
    { title: 'Tanggal Kedaluwarsa', key: p + 'exp', type: 'date', optional: true, help: 'Kosongkan bila tidak ada.' },
    { title: 'No. Batch/Lot', key: p + 'batch', type: 'text', optional: true }
  ];
}

function fpKeluarQuestions_() {
  const q = [
    { title: 'Tanggal Pengambilan', key: 'tanggal', type: 'date', required: true },
    { title: 'Divisi/Unit Kerja Pemohon', key: 'pemohon', type: 'dropdown', pilihan: 'divisi', help: 'Klik lalu pilih, atau ketik awal nama divisi untuk mencari.' },
    { section: 'Surat Perintah Pengambilan Barang', help: 'Isi nomor Surat Perintah Pengambilan Barang dan data pejabat yang memberi perintah (Direktur/Kepala Biro). Nomor ini tercetak di Surat Perintah yang dikirim ke email Anda.' },
    { title: 'No. Surat Perintah Pengambilan Barang', key: 'noSppb', type: 'text', required: true, help: 'Nomor surat dari Direktorat/Biro pemberi perintah.' },
    { title: 'Nama Direktur/Kepala Biro', key: 'sppbNama', type: 'text', required: true },
    { title: 'Direktorat/Biro', key: 'sppbBiro', type: 'dropdown', pilihan: 'direktorat', help: 'Tercetak sebagai "Direktur/Kepala Biro …".' },
    { section: 'Pegawai yang mengambil barang' },
    { title: 'Nama', key: 'pic', type: 'text', required: true },
    { title: 'NIA', key: 'picNia', type: 'text', required: true },
    { title: 'Jabatan', key: 'picJabatan', type: 'choice', pilihan: 'jabatan' },
    { title: 'Nomor WhatsApp', key: 'picTelp', type: 'phone', required: true,
      help: 'Contoh: 081234567890. Dipakai petugas gudang untuk menghubungi Anda.' },
    { title: 'Keperluan', key: 'keperluan', type: 'dropdown', pilihan: 'keperluan', lainnya: true, help: 'Klik lalu pilih, atau ketik awal kata untuk mencari. Bila tidak ada, pilih Lainnya dan jelaskan di Keterangan.' },
    { title: 'Disalurkan Kepada', key: 'tujuan', type: 'text' },
    { section: 'Rincian barang', help: 'Barang 1 wajib diisi. Barang 2–' + FP_MAKS + ' isi bila perlu. Hanya barang yang masih ada stoknya yang bisa dipilih.' }
  ];
  for (let i = 1; i <= FP_MAKS; i++) {
    q.push({ title: 'Barang ' + i, key: '_barang' + i, type: 'list', optional: i > 1 });
    q.push({ title: 'Jumlah Barang ' + i, key: '_qty' + i, type: 'number', optional: i > 1,
      help: 'Satuan mengikuti barang yang dipilih (lihat di daftar Barang ' + i + ').' });
  }
  q.push({ title: 'Keterangan', key: 'keterangan', type: 'paragraph' });
  return q;
}

/** Jalankan dari editor untuk membuat (atau menyusun ulang) Google Form barang persediaan. */
function buatFormPersediaan() {
  const r = buatFormPersediaan_();
  Logger.log((r.baru ? 'Google Form dibuat.' : 'Google Form disusun ulang (link tetap sama).') +
    '\nLink untuk user : ' + r.url + '\nLink edit form  : ' + r.editUrl);
}

function fpUrl_() {
  return PropertiesService.getScriptProperties().getProperty(FP_PROP + '_URL') || '';
}

function buatFormPersediaan_() {
  const props = PropertiesService.getScriptProperties();
  let form = null, baru = false;
  const oldId = props.getProperty(FP_PROP + '_ID');
  if (oldId) { try { form = FormApp.openById(oldId); } catch (e) { form = null; } }
  if (form && props.getProperty(FP_PROP + '_VER') === FP_VERSI) {
    perbaruiPilihanPersediaan_();
    return { url: form.getPublishedUrl(), editUrl: form.getEditUrl(), baru: false };
  }
  const judul = 'Formulir Barang Persediaan — ' + (getSettings_().INSTANSI || APP_NAME);
  if (!form) { form = FormApp.create(judul); baru = true; }
  // Pertanyaan Upload file (dibuat manual, tidak bisa dibuat ulang dari skrip) tidak ikut dihapus
  else form.getItems().forEach(function (it) { if (it.getType() !== FormApp.ItemType.FILE_UPLOAD) form.deleteItem(it); });

  form.setTitle(judul);
  form.setDescription('Formulir untuk mencatat barang persediaan yang MASUK ke gudang atau KELUAR (diambil) dari gudang. ' +
    'Data langsung tercatat di aplikasi Gudang dan No. BAST dibuat otomatis. Dokumen siap cetak dikirim ke email Anda.' + teksAksesForm_());
  const hari = Number(getSettings_().SERAH_BATAS_HARI) || 3;
  if (!serahAktif_()) {
    form.setConfirmationMessage('Terima kasih. Data sudah tercatat di gudang.\n\n' +
      'Dokumen siap cetak dikirim ke email Anda dalam 1–2 menit:\n' +
      '• Barang keluar: Surat Perintah Pengambilan Barang (minta tanda tangan Direktur/Kepala Biro) dan BAST.\n' +
      '• Barang masuk: BAST.\n' +
      'Cetak dan bawa ke gudang untuk ditandatangani. Bila email tidak masuk, periksa folder Spam.');
  } else form.setConfirmationMessage('Terima kasih. Isian Anda sudah tercatat, tetapi BELUM SELESAI.\n\n' +
    'Dokumen siap cetak dikirim ke email Anda dalam 1–2 menit:\n' +
    '• Barang keluar: Surat Perintah Pengambilan Barang (minta tanda tangan Direktur/Kepala Biro) dan BAST.\n' +
    '• Barang masuk: BAST.\n\n' +
    'WAJIB datang ke gudang paling lambat ' + hari + ' hari kerja membawa dokumen yang sudah dicetak untuk ditandatangani bersama petugas. ' +
    'Bila tidak datang sampai batas itu, isian DIBATALKAN otomatis dan Anda harus mengisi formulir lagi.\n' +
    'Bila email tidak masuk, periksa folder Spam.');
  form.setAllowResponseEdits(false);
  aturAksesForm_(form); // hanya email kantor; email pengisi terverifikasi

  const map = {}, pilih = [];
  const jenis = form.addMultipleChoiceItem().setTitle(FP_JENIS.title).setRequired(true)
    .setHelpText('Barang Masuk: penerimaan barang persediaan ke gudang.\nBarang Keluar: pengambilan barang persediaan dari gudang.');
  map[jenis.getId()] = '_jenis';

  const pMasuk = form.addPageBreakItem().setTitle(FP_JENIS.masuk)
    .setHelpText('No. BAST/FPB dibuat otomatis setelah dikirim, lalu PDF BAST dikirim ke email Anda.');
  fpAddQuestions_(form, FP_MASUK, map, pilih);
  // Jenis barang ke-2 dst. dari donatur yang sama: halaman berikutnya hanya muncul bila pengisi memilih "Ya"
  const tanyaLanjut = function () {
    const it = form.addMultipleChoiceItem().setTitle(FP_LANJUT.judul).setRequired(true)
      .setHelpText('Pilih Ya untuk mencatat jenis barang lain dalam BAST yang sama (maksimal ' + FP_MASUK_MAKS + ' jenis).');
    map[it.getId()] = '_lanjut';
    return it;
  };
  const lanjut = [];
  let tanya = tanyaLanjut();
  for (let n = 2; n <= FP_MASUK_MAKS; n++) {
    const pg = form.addPageBreakItem().setTitle('Barang Masuk — jenis ke-' + n)
      .setHelpText('Donatur/sumber, tanggal, dan PIC sama dengan halaman pertama.');
    lanjut.push([tanya, pg]);
    fpAddQuestions_(form, fpMasukJenisQuestions_(n), map, pilih);
    tanya = n < FP_MASUK_MAKS ? tanyaLanjut() : null;
  }
  lanjut.forEach(function (x) {
    x[0].setChoices([x[0].createChoice(FP_LANJUT.tidak, FormApp.PageNavigationType.SUBMIT), x[0].createChoice(FP_LANJUT.ya, x[1])]);
  });
  const pKeluar = form.addPageBreakItem().setTitle(FP_JENIS.keluar)
    .setHelpText('No. BAST/FPB dibuat otomatis setelah dikirim, lalu PDF Surat Perintah Pengambilan Barang dan BAST dikirim ke email Anda.');
  pKeluar.setGoToPage(FormApp.PageNavigationType.SUBMIT); // selesai bagian masuk → langsung kirim
  fpAddQuestions_(form, fpKeluarQuestions_(), map, pilih);

  jenis.setChoices([jenis.createChoice(FP_JENIS.masuk, pMasuk), jenis.createChoice(FP_JENIS.keluar, pKeluar)]);
  fpPosisiUpload_(form, map);

  props.setProperty(FP_PROP + '_MAP', JSON.stringify(map));
  props.setProperty(FP_PROP + '_PILIH', JSON.stringify(pilih));
  props.setProperty(FP_PROP + '_ID', form.getId());
  props.setProperty(FP_PROP + '_URL', form.getPublishedUrl());
  props.setProperty(FP_PROP + '_VER', FP_VERSI);

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'terimaFormPersediaan') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('terimaFormPersediaan').forForm(form).onFormSubmit().create();
  perbaruiPilihanPersediaan_();
  return { url: form.getPublishedUrl(), editUrl: form.getEditUrl(), baru: baru };
}

function fpAddQuestions_(form, list, map, pilih) {
  list.forEach(function (q) {
    if (q.section) {
      const sh = form.addSectionHeaderItem().setTitle(q.section);
      if (q.help) sh.setHelpText(q.help);
      return;
    }
    let item;
    if (q.type === 'date') item = form.addDateItem();
    else if (q.type === 'paragraph') item = form.addParagraphTextItem();
    else if (q.type === 'list') { item = form.addListItem(); item.setChoiceValues([FP_KOSONG]); pilih.push(item.getId()); }
    else if (q.type === 'choice') {
      item = form.addMultipleChoiceItem();
      item.setChoiceValues(q.options || pilihan_(q.pilihan));
      if (q.other) item.showOtherOption(true); // pilihan "Lainnya" yang bisa diketik
    }
    else if (q.type === 'dropdown') { item = form.addListItem(); item.setChoiceValues(pilihan_(q.pilihan).concat(q.lainnya ? ['Lainnya'] : [])); }
    else {
      item = form.addTextItem();
      if (q.type === 'number') {
        item.setValidation(FormApp.createTextValidation().requireNumberGreaterThan(0).setHelpText('Isi dengan angka lebih dari 0.').build());
      } else if (q.type === 'phone') {
        item.setValidation(FormApp.createTextValidation().requireTextMatchesPattern('^(\\+?62|0)8[0-9]{7,12}$')
          .setHelpText('Isi nomor HP/WhatsApp tanpa spasi, contoh 081234567890.').build());
      }
    }
    item.setTitle(q.title);
    if (q.help) item.setHelpText(q.help);
    // Semua pertanyaan wajib diisi, kecuali Keterangan dan Barang 2–5
    item.setRequired(q.title !== 'Keterangan' && !q.optional);
    map[item.getId()] = q.key;
  });
}

/** Letakkan pertanyaan Upload file tepat setelah "No. BAST ke Penyedia/Muzaki" (bagian Barang Masuk). */
function fpPosisiUpload_(form, map) {
  const kodeId = Object.keys(map).filter(function (id) { return map[id] === 'kode'; })[0];
  if (!kodeId) return;
  form.getItems(FormApp.ItemType.FILE_UPLOAD).forEach(function (u) {
    const k = form.getItemById(Number(kodeId)).getIndex();
    const i = u.getIndex();
    if (i !== k + 1) form.moveItem(i, i < k ? k : k + 1);
  });
}

/** Pindahkan file dari Google Form ke folder lampiran aplikasi, buka akses lihat, kembalikan link-nya. */
function fpSimpanUpload_(fileIds, input) {
  const id = (fileIds || [])[0];
  if (!id) return '';
  const file = DriveApp.getFileById(id);
  try {
    const parent = lampiranFolder_();
    const it = parent.getFoldersByName('BAST Penyedia-Muzaki');
    file.moveTo(it.hasNext() ? it.next() : parent.createFolder('BAST Penyedia-Muzaki'));
  } catch (e) { /* tetap di folder jawaban Google Form */ }
  try {
    const ext = (String(file.getName()).match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0];
    file.setName(('BAST Penyedia-Muzaki - ' + (input.kode || '') + ' - ' + (input.nama || '') + ext).replace(/[\\\/:*?"<>|]/g, '_').slice(0, 180));
  } catch (e) { /* abaikan */ }
  try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain bisa melarang */ }
  return file.getUrl();
}

/**
 * Label pilihan: "Nama barang — sisa 10 dus [No. BAST/PPD]". Kode di dalam [ ] dipakai saat jawaban diproses.
 * Barang yang perlu segera disalurkan (QC.gs) diberi awalan PRIORITAS dan ditaruh paling atas.
 */
function fpLabel_(s, q) {
  let awal = '';
  if (q && q.lvl >= 1 && q.lvl < 4) {
    awal = 'PRIORITAS ' + (q.exp && q.sisa !== null && q.sisa <= q.batasWaspada ? '(exp ' + fpTgl_(q.exp) + ')' : '(lama disimpan)') + ' — ';
  }
  const isi = String(s.isiPaket || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(String).join(', ');
  return awal + s.nama + (isi ? ' (isi: ' + (isi.length > 90 ? isi.slice(0, 88) + '…' : isi) + ')' : '') +
    ' — sisa ' + s.stok + ' ' + (s.satuan || '') + ' [' + s.kode + ']';
}

function fpTgl_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Number(m[3]) + ' ' + BULAN_ID[Number(m[2]) - 1].slice(0, 3) + ' ' + m[1] : '';
}

function fpKodeDari_(label) {
  const m = String(label || '').match(/\[([^\[\]]+)\]\s*$/);
  return m ? m[1] : '';
}

/** Isi ulang daftar "Barang 1–5" dengan barang yang masih ada stoknya. */
function perbaruiPilihanPersediaan_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(FP_PROP + '_ID');
  const pilih = JSON.parse(props.getProperty(FP_PROP + '_PILIH') || '[]');
  if (!id || !pilih.length) return;
  const form = FormApp.openById(id);
  const labels = fpDaftarPilihan_();
  pilih.forEach(function (itemId) {
    const it = form.getItemById(Number(itemId));
    if (it) it.asListItem().setChoiceValues(labels.length ? labels : [FP_KOSONG]);
  });
  // Pilihan "Asal Barang" ikut diperbarui tanpa menyusun ulang form (mis. tambahan Donatur / Titipan)
  try {
    const map = JSON.parse(props.getProperty(FP_PROP + '_MAP') || '{}');
    Object.keys(map).forEach(function (itemId) {
      if (map[itemId] !== 'asal') return;
      const it = form.getItemById(Number(itemId));
      if (!it || it.getType() !== FormApp.ItemType.MULTIPLE_CHOICE) return;
      const mc = it.asMultipleChoiceItem();
      const ada = mc.getChoices().map(function (c) { return c.getValue(); });
      if (ada.join('|') !== FP_ASAL.join('|')) mc.setChoiceValues(FP_ASAL);
    });
  } catch (e) { /* form lama tanpa peta: pilihan diperbarui saat form disusun ulang */ }
}

/**
 * Daftar pilihan barang keluar (label "Nama — sisa 10 dus [No. BAST/PPD]"), dipakai Google Form & Formulir BARDANG.
 * Barang kedaluwarsa / karantina tidak ditawarkan; barang prioritas paling atas (FEFO).
 */
function fpDaftarPilihan_() {
  let qc = null, waspada = 90;
  try { if (typeof statusQC_ === 'function') { const st = statusQC_(); qc = st.map; waspada = st.cfg.waspada; } } catch (e) { qc = null; }
  const q = function (s) { const x = qc && qc[s.kode]; return x ? Object.assign({ batasWaspada: waspada }, x) : null; };
  const prio = function (s) { const x = q(s); return x && x.lvl >= 1 && x.lvl < 4 ? x : null; };
  return computeStock_().list
    .filter(function (s) { const x = q(s); return s.terdaftar && s.stok > 0 && !(x && x.blokir); })
    .sort(function (a, b) {
      const pa = prio(a), pb = prio(b);
      if (pa && pb) return typeof urutPrioritas_ === 'function' ? urutPrioritas_(pa, pb) : 0;
      if (pa || pb) return pa ? -1 : 1;
      return String(a.nama).localeCompare(String(b.nama), 'id');
    })
    .map(function (s) { return fpLabel_(s, q(s)); });
}

/** Dipanggil otomatis setiap ada jawaban Google Form. Jangan dijalankan manual. Proses dijamin lewat FormProses.gs. */
function terimaFormPersediaan(e) {
  try { prosesRespons_('persediaan', e && e.response); }
  catch (err) { log_(FP_USER, 'GAGAL FORM', 'persediaan', err && err.message ? err.message : err); }
}

/** Baca jawaban form menjadi { a: {key: nilai}, unggahan: [fileId] }. */
function fpBaca_(response) {
  const map = JSON.parse(PropertiesService.getScriptProperties().getProperty(FP_PROP + '_MAP') || '{}');
  const a = {};
  let unggahan = [];
  response.getItemResponses().forEach(function (ir) {
    if (ir.getItem().getType() === FormApp.ItemType.FILE_UPLOAD) { unggahan = unggahan.concat(ir.getResponse() || []); return; }
    const key = map[ir.getItem().getId()];
    if (key) a[key] = String(ir.getResponse() == null ? '' : ir.getResponse()).trim();
  });
  return { a: a, unggahan: unggahan };
}

/**
 * Simpan satu jawaban form ke Barang Masuk / Barang Keluar. Aman diulang: setiap baris menyimpan ID respons
 * (kolom "ID Respons Form"), jadi baris yang sudah tersimpan tidak dibuat lagi.
 * Mengembalikan { jenis, nomor }. Penolakan (mis. stok tidak cukup) dilempar sebagai error.
 */
function fpProses_(response, respId, email) {
  const baca = fpBaca_(response);
  return fpProsesData_(baca.a, baca.unggahan, respId, email);
}

/**
 * Inti pencatatan isian barang persediaan (dipakai Google Form dan Formulir BARDANG / Formulir.gs).
 * a = { key: nilai } sesuai kunci pertanyaan; unggahan = [ID file Drive lampiran]; pengguna = pencatat (bawaan Google Form).
 */
function fpProsesData_(a, unggahan, respId, email, pengguna) {
  const PENCATAT = pengguna || FP_USER;
  unggahan = unggahan || [];
  invalidate_();
  if (a._jenis === FP_JENIS.keluar) {
    // Kumpulkan barang yang dipilih (barang sama digabung)
    const items = [], byKode = {};
    for (let i = 1; i <= FP_MAKS; i++) {
      const label = a['_barang' + i];
      if (!label || label === FP_KOSONG) continue;
      const kode = fpKodeDari_(label);
      const qty = Number(String(a['_qty' + i] || '').replace(',', '.'));
      if (!kode) throw new Error('Barang ' + i + ' tidak dikenali.');
      if (!(qty > 0)) throw new Error('Jumlah Barang ' + i + ' belum diisi.');
      if (byKode[kode]) byKode[kode].qty += qty;
      else { byKode[kode] = { kode: kode, qty: qty }; items.push(byKode[kode]); }
    }
    if (!items.length) throw new Error('Belum ada barang yang dipilih.');
    // Baris yang sudah tersimpan dari jawaban ini (bila proses sebelumnya terputus)
    const sudah = {};
    readAll_('keluar').forEach(function (r) {
      const m = String(r.formResp || '').match(/^(.+)#(\d+)$/);
      if (m && m[1] === respId) sudah[Number(m[2])] = r;
    });
    // Cek stok semua barang yang belum tersimpan dulu agar tidak tersimpan sebagian
    const st = computeStock_().map;
    items.forEach(function (x, i) {
      if (sudah[i]) return;
      const s = st[x.kode];
      if (!s || !s.terdaftar) throw new Error('Barang ' + x.kode + ' tidak ada di Master Barang.');
      if (x.qty > s.stok) throw new Error('Stok ' + s.nama + ' tidak cukup: diminta ' + x.qty + ', sisa ' + s.stok + ' ' + s.satuan + '.');
    });
    const hariIni = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
    const tunggu = serahAktif_(); // Tidak (bawaan) = langsung tercatat tanpa konfirmasi gudang
    const batas = tunggu && typeof batasSerah_ === 'function' ? batasSerah_() : '';
    let nomor = Object.keys(sudah).length ? sudah[Object.keys(sudah)[0]].noFpb : '';
    items.forEach(function (x, i) {
      if (sudah[i]) return;
      const input = {
        id: '', tanggal: a.tanggal, kode: x.kode, qty: x.qty, pemohon: a.pemohon, tujuan: a.tujuan || '', noSppb: a.noSppb || '',
        pic: a.pic, picNia: a.picNia, picJabatan: a.picJabatan, picTelp: a.picTelp,
        sppbTanggal: hariIni, sppbNama: a.sppbNama, sppbBiro: biroSingkat_(a.sppbBiro),
        keperluan: a.keperluan || '', keterangan: a.keterangan || '',
        emailPengisi: email || '', formResp: respId + '#' + i,
        // Bila alur serah terima dinyalakan: belum sah sampai barang diambil di gudang (stok sudah dipesan)
        serah: tunggu ? SERAH.keluar.tunggu : '', __batasSerah: batas
      };
      if (nomor) input.noFpb__pakai = nomor; // satu No. BAST Keluar untuk semua barang dalam satu pengisian
      const res = saveRecord_(PENCATAT, 'keluar', input);
      if (!nomor) {
        invalidate_();
        nomor = readAll_('keluar').filter(function (r) { return r.id === res.id; })[0].noFpb;
      }
    });
    return { jenis: 'Barang Keluar', nomor: nomor };
  }
  // Barang masuk: jenis pertama + jenis ke-2 dst. (satu donatur, satu No. BAST/FPB).
  // Aman diulang: jenis pertama menyimpan ID respons, jenis ke-n menyimpan "ID respons#n".
  const semua = readAll_('masuk');
  const sudahAda = function (resp) { return semua.filter(function (r) { return r.formResp === resp; })[0]; };
  const umum = { id: '' };
  FP_MASUK.forEach(function (q) { if (q.key && q.key.charAt(0) !== '_') umum[q.key] = a[q.key] || ''; });
  umum.picJabatan = niaJabatan_(a._nia, a._jabatan);
  umum.emailPengisi = email || '';
  if (serahAktif_()) { // Tidak (bawaan) = langsung tercatat & masuk stok tanpa konfirmasi gudang
    umum.serah = SERAH.masuk.tunggu;
    umum.__batasSerah = typeof batasSerah_ === 'function' ? batasSerah_() : '';
  }
  const daftar = [{ n: 1, resp: respId, input: Object.assign({}, umum) }];
  for (let n = 2; n <= FP_MASUK_MAKS; n++) {
    const p = '_b' + n + '_';
    if (!String(a[p + 'nama'] || '').trim()) continue;
    const qty = Number(String(a[p + 'qty'] || '').replace(',', '.'));
    if (!(qty > 0)) throw new Error('Jumlah barang jenis ke-' + n + ' belum diisi.');
    daftar.push({ n: n, resp: respId + '#' + n, input: Object.assign({}, umum, {
      nama: String(a[p + 'nama']).trim(), qty: qty, satuan: a[p + 'satuan'] || '', isiPaket: a[p + 'isiPaket'] || '',
      kondisi: a[p + 'kondisi'] || '', kategori: a[p + 'kategori'] || '', exp: a[p + 'exp'] || '', batch: a[p + 'batch'] || ''
    }) });
  }
  // Satu jenis = satu No. BAST/PPD di Master Barang. Banyak jenis: nomor donatur + " #2", " #3", …
  const dipakai = {};
  daftar.forEach(function (d) {
    const ex = sudahAda(d.resp);
    d.input.kode = ex ? ex.kode : (daftar.length === 1 ? umum.kode : kodeJenisKe_(umum.kode, d.n, d.input.nama, dipakai));
    dipakai[String(d.input.kode).toLowerCase()] = true;
  });
  let lamp = '';
  if (unggahan.length && daftar.some(function (d) { return !sudahAda(d.resp); })) {
    try { lamp = fpSimpanUpload_(unggahan, umum); }
    catch (eUp) { log_(PENCATAT, 'GAGAL LAMPIRAN FORM', 'masuk', umum.nama + ' — ' + (eUp && eUp.message ? eUp.message : eUp)); }
  }
  let nomor = '';
  daftar.forEach(function (d) { const ex = sudahAda(d.resp); if (ex && !nomor) nomor = ex.noBast; });
  const baru = [];
  daftar.forEach(function (d) {
    if (sudahAda(d.resp)) return;
    const input = d.input;
    input.formResp = d.resp;
    if (lamp) input.lampiranDasar = lamp;
    if (nomor) input.noBast__pakai = nomor;
    const res = saveRecord_(PENCATAT, 'masuk', input);
    invalidate_();
    const row = readAll_('masuk').filter(function (r) { return r.id === res.id; })[0];
    if (!nomor) nomor = row.noBast;
    baru.push(row.kode);
  });
  // Label barcode siap cetak dikirim ke admin (QC.gs). Gagal tidak membatalkan data.
  if (baru.length && typeof kabarLabelBaru_ === 'function') kabarLabelBaru_(baru);
  return { jenis: 'Barang Masuk', nomor: nomor };
}

/** Kirim PDF untuk satu jawaban form (dicari lewat ID respons). Melempar error bila gagal agar dicoba ulang. */
function fpKirimRespons_(respId, email) {
  invalidate_();
  const cari = function (mod) {
    return readAll_(mod).filter(function (r) { const f = String(r.formResp || ''); return f === respId || f.indexOf(respId + '#') === 0; })
      .map(function (r) { return r.id; });
  };
  const k = cari('keluar');
  if (k.length) return fpKirimDokumen_('keluar', k, email);
  const m = cari('masuk');
  if (m.length) return fpKirimDokumen_('masuk', m, email);
  throw new Error('Data jawaban ini tidak ditemukan (mungkin sudah dihapus admin).');
}

/** Buat PDF dokumen, simpan ke Drive (link tercatat di baris data), lalu kirim ke email pengisi form. */
function fpKirimDokumen_(mod, ids, email) {
  try {
    invalidate_();
    let rows = readAll_(mod).filter(function (r) { return ids.indexOf(r.id) >= 0; });
    if (!rows.length) throw new Error('data tidak ditemukan setelah disimpan');
    if (mod === 'keluar' && typeof lengkapiSumberRows_ === 'function') rows = lengkapiSumberRows_(rows); // tanda sumber tiap barang di BAST
    const st = getSettings_();
    const masuk = mod === 'masuk';
    const r = rows[0];
    const nomor = masuk ? r.noBast : r.noFpb;
    if (email && typeof wajibEmailKantor_ === 'function') wajibEmailKantor_(email); // PDF hanya ke @baznas.go.id
    const files = [], links = [];
    if (!masuk) {
      const sppb = dokumenPdf_(dokumenData_(mod, rows, 'sppb', st), namaDokumen_(mod, 'sppb', nomor));
      links.push({ nama: 'Surat Perintah Pengambilan Barang', url: simpanDokumenPdf_(mod, ids, 'sppb', sppb) });
      files.push(sppb);
    }
    const bast = dokumenPdf_(dokumenData_(mod, rows, 'bast', st), namaDokumen_(mod, 'bast', nomor));
    links.push({ nama: 'Berita Acara Serah Terima (BAST)', url: simpanDokumenPdf_(mod, ids, 'bast', bast) });
    files.push(bast);
    // Pengambilan diwakilkan: kartu pengambil berbarcode (satu per orang)
    if (!masuk && typeof kartuPengambilPdf_ === 'function') {
      const kartu = kartuPengambilPdf_(rows);
      if (kartu) { files.push(kartu); links.push({ nama: 'Kartu Pengambil', url: simpanKartuPdf_(kartu) }); }
    }

    if (email) {
      const inst = st.INSTANSI || APP_NAME;
      const wakil = !masuk && typeof pengambilDok_ === 'function' ? pengambilDok_(rows) : null; // pengambilan diwakilkan
      const daftar = rows.map(function (x) { return '<li>' + fpEsc_(x.nama) + ' — ' + fpEsc_(x.qty) + ' ' + fpEsc_(x.satuan) + '</li>'; }).join('');
      const pesan = {
        to: email, name: 'Gudang ' + inst, attachments: files,
        subject: (masuk ? 'BAST Barang Masuk ' : 'Surat Perintah & BAST Pengambilan Barang ' + (wakil ? '(Diwakilkan) ' : '')) + nomor,
        htmlBody: '<p>Yth. ' + fpEsc_(wakil ? wakil[0].nama : (r.pic || 'Bapak/Ibu')) + ',</p>' +
          (wakil ? '<p>Pengambil yang ditunjuk: <b>' + wakil.slice(1).map(function (o) { return fpEsc_(o.nama); }).join(', ') + '</b>' +
            ' (' + fpEsc_(r.picJabatan || '') + ', ' + (r.keperluan === 'Kebutuhan pribadi (dibawa pulang)' ? 'dipakai sendiri' : 'untuk didistribusikan' + (r.tujuan ? ' ke ' + fpEsc_(r.tujuan) : '')) + '). Anda dan setiap pengambil mendapat <b>Kartu Pengambil</b> (terlampir, ' + wakil.length + ' kartu).</p>' : '') +
          '<p>Data ' + (masuk ? 'barang masuk' : 'pengambilan barang') + ' sudah tercatat di gudang dengan No. BAST/FPB <b>' + fpEsc_(nomor) + '</b>' +
          (!masuk && r.noSppb ? ' (No. Surat Perintah Pengambilan Barang <b>' + fpEsc_(r.noSppb) + '</b>)' : '') + ':</p>' +
          '<ul>' + daftar + '</ul>' +
          (masuk
            ? '<p>Terlampir Berita Acara Serah Terima (BAST). <b>Mohon dicetak 2 (dua) rangkap</b>.</p>' + fpTeksSerah_('masuk', rows)
            : fpTeksSiapAmbil_(rows)) +
          (typeof teksSerahEmail_ === 'function' ? teksSerahEmail_(mod, rows) : '') +
          (typeof linkCadangan_ === 'function' ? linkCadangan_(links) : '') +
          '<p>Terima kasih.<br>Gudang ' + fpEsc_(inst) + '</p>'
      };
      kirimEmailPdf_(pesan, links);
    }
    try { log_(FP_USER, 'DOKUMEN FORM', mod, nomor + (email ? ' — dikirim ke ' + email : ' — tanpa email')); } catch (eL) { /* email sudah terkirim */ }
  } catch (err) {
    log_(FP_USER, 'GAGAL DOKUMEN FORM', mod, ids.join(',') + ' — ' + (err && err.message ? err.message : err));
    throw err; // dicoba ulang otomatis oleh antrian form
  }
}

/**
 * Kirim email PDF dengan cadangan berlapis agar dokumen PASTI sampai:
 *  1) email + lampiran PDF; 2) bila gagal bukan karena kuota → email tanpa lampiran berisi link PDF di Drive.
 * Selalu disertai teks biasa (body) dan Reply-To admin. Kuota habis → error dilempar (antrian mencoba lagi).
 */
function kirimEmailPdf_(pesan, links) {
  const st = getSettings_();
  const admin = String(st.EMAIL_ADMIN || '').trim();
  if (admin && /@/.test(admin)) pesan.replyTo = admin;
  pesan.body = String(pesan.htmlBody || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n').trim() +
    ((links || []).length ? '\n\nUnduh dokumen:\n' + links.map(function (l) { return '- ' + l.nama + ': ' + l.url; }).join('\n') : '');
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Kuota email harian habis — dicoba lagi otomatis.');
  try {
    MailApp.sendEmail(pesan);
  } catch (e1) {
    const m = String(e1 && e1.message ? e1.message : e1);
    if (/quota|kuota|too many|limit|Service invoked too many/i.test(m) || !(links || []).length) throw e1;
    const tanpa = {};
    Object.keys(pesan).forEach(function (k) { if (k !== 'attachments') tanpa[k] = pesan[k]; });
    tanpa.subject = pesan.subject + ' (link dokumen)';
    tanpa.htmlBody = '<p><b>Lampiran PDF tidak bisa dilampirkan, silakan unduh dari link berikut:</b></p><ul>' +
      links.map(function (l) { return '<li><a href="' + l.url + '">' + fpEsc_(l.nama) + '</a></li>'; }).join('') + '</ul>' + (pesan.htmlBody || '');
    MailApp.sendEmail(tanpa);
    try { log_(FP_USER, 'EMAIL TANPA LAMPIRAN', 'dokumen', pesan.to + ' — ' + m); } catch (e2) { /* abaikan */ }
  }
}

/** Lepas Google Form persediaan dari aplikasi (form-nya tidak dihapus dari Drive). */
function putuskanFormPersediaan() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'terimaFormPersediaan') ScriptApp.deleteTrigger(t);
  });
  const props = PropertiesService.getScriptProperties();
  ['_ID', '_URL', '_VER', '_MAP', '_PILIH'].forEach(function (k) { props.deleteProperty(FP_PROP + k); });
  Logger.log('Google Form persediaan sudah dilepas dari aplikasi.');
}

/**
 * Email: langkah serah terima mandiri di gudang (barcode BAST + PIN), agar pengisi cukup SEKALI datang
 * dan tetap tercatat walau petugas gudang sedang tidak di tempat.
 */
function fpTeksSiapAmbil_(rows) { return fpTeksSerah_('keluar', rows); }

function fpTeksSerah_(mod, rows) {
  const r = rows[0] || {};
  const nomor = mod === 'masuk' ? r.noBast : r.noFpb;
  const kode = typeof kodeSerah_ === 'function' ? kodeSerah_(nomor, mod) : '';
  const pin = typeof pinSerah_ === 'function' && nomor ? pinSerah_(mod, nomor) : '';
  const url = typeof urlAplikasi_ === 'function' ? urlAplikasi_() : (ScriptApp.getService().getUrl() || '');
  const tunggu = typeof SERAH !== 'undefined' && r.serah === SERAH[mod].tunggu;
  const li = function (t) { return '<li style="margin:4px 0">' + t + '</li>'; };
  const siap = mod === 'keluar'
    ? '<p style="margin:0 0 6px"><b>Sebelum berangkat ke gudang, siapkan:</b></p><ul style="margin:0 0 8px;padding-left:20px">' +
      li('<b>Surat Perintah Pengambilan Barang</b> — dicetak dan <b>sudah ditandatangani</b> Direktur/Kepala Biro' + (r.sppbNama ? ' (' + fpEsc_(r.sppbNama) + ')' : '') + '.') +
      li('<b>BAST</b> — dicetak 2 (dua) rangkap dan Anda tandatangani sebagai PIHAK KEDUA.') +
      li('HP dengan kamera dan email ini (untuk PIN).') +
      (typeof pengambilDok_ === 'function' && pengambilDok_(rows)
        ? li('<b>Kartu Pengambil</b> (terlampir, satu kartu per orang): bagikan ke setiap nama. Setiap orang yang datang <b>men-scan kartunya</b> di gudang; kartu hanya bisa di-scan sebanyak jumlah nama (' + pengambilDok_(rows).length + ' orang), lebih dari itu ditolak sistem.')
        : '') + '</ul>'
    : '<p style="margin:0 0 6px"><b>Sebelum menaruh barang di gudang, siapkan:</b></p><ul style="margin:0 0 8px;padding-left:20px">' +
      li('<b>Label barcode</b> setiap barang: buka BARDANG → <b>Ambil / Serah Barang</b> → ketik kode <b>' + fpEsc_(kode) + '</b> + PIN → <b>Cetak label</b>, lalu tempel di setiap dus/barang.') +
      li('<b>BAST</b> — dicetak 2 (dua) rangkap dan Anda tandatangani sebagai PIHAK PERTAMA.') + '</ul>';
  const langkah = '<p style="margin:0 0 6px"><b>Di gudang (cukup sekali datang, tidak perlu menunggu petugas):</b></p><ol style="margin:0 0 8px;padding-left:20px">' +
    li('Buka BARDANG di HP' + (url ? ' (<a href="' + url + '">' + url + '</a>)' : '') + ' → tombol <b>Ambil / Serah Barang</b>.') +
    li('Scan barcode <b>Kode serah terima ' + fpEsc_(kode) + '</b> di kanan atas BAST, lalu masukkan PIN.') +
    li('Scan label setiap barang yang ' + (mod === 'keluar' ? 'Anda ambil' : 'Anda taruh') + '.') +
    (mod === 'keluar' && typeof pengambilDok_ === 'function' && pengambilDok_(rows) ? li('<b>Setiap orang yang datang men-scan Kartu Pengambil</b> miliknya.') : '') +
    li(mod === 'keluar' ? 'Foto Surat Perintah yang sudah ditandatangani dan foto BAST, lalu <b>Kirim</b>.' : 'Foto BAST dan foto barang di gudang, lalu <b>Kirim</b>.') +
    li('Tinggalkan 1 rangkap BAST' + (mod === 'keluar' ? ' dan Surat Perintah asli' : '') + ' di <b>kotak dokumen gudang</b>.') + '</ol>';
  return '<div style="border:2px solid #13704F;border-radius:8px;padding:10px 14px;margin:12px 0;background:#F1F8F4">' + siap + langkah +
    (pin ? '<p style="margin:8px 0 0;font-size:16px">PIN serah terima: <b style="letter-spacing:3px;font-size:20px">' + pin + '</b> <span style="font-size:12px;color:#555">(rahasia, jangan dibagikan)</span></p>' : '') +
    (tunggu && mod === 'keluar' ? '<p style="margin:8px 0 0">Barang sudah <b>dipesankan untuk Anda</b> (tidak bisa diambil pemohon lain) sampai batas waktu di bawah.</p>' : '') +
    '</div>';
}

function fpEsc_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Jalankan SEKALI dari editor (pilih izinkanAkses lalu Run) dan klik Allow.
 * Memberi izin yang dibutuhkan Google Form persediaan: kirim email, Google Dokumen, Drive, Form, trigger.
 */
function izinkanAkses() {
  Logger.log('Sisa kuota email hari ini: ' + MailApp.getRemainingDailyQuota());
  Logger.log('Folder lampiran: ' + lampiranFolder_().getName());
  ['bast', 'sppb'].forEach(function (j) {
    const id = templateDokumenId_(j);
    Logger.log('Template ' + j.toUpperCase() + ': ' + (id ? DocumentApp.openById(id).getName() : '(belum diatur)'));
  });
  const formId = PropertiesService.getScriptProperties().getProperty(FP_PROP + '_ID');
  if (formId) Logger.log('Google Form: ' + FormApp.openById(formId).getTitle());
  Logger.log('Trigger aktif: ' + ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); }).join(', '));
  Logger.log('Izin lengkap. Email BAST & Surat Perintah sekarang bisa terkirim.');
}

/**
 * Kirim ulang PDF Surat Perintah + BAST ke email untuk satu No. BAST/FPB barang keluar
 * (mis. pengisian yang emailnya gagal). Ubah NOMOR dan EMAIL di bawah, simpan, lalu Run.
 */
function kirimUlangDokumen() {
  const NOMOR = 'BA-DURT/001/BK/XI/2026';
  const EMAIL = 'nama@baznas.go.id';
  invalidate_();
  const ids = readAll_('keluar').filter(function (r) { return r.noFpb === NOMOR; }).map(function (r) { return r.id; });
  if (!ids.length) throw new Error('No. BAST/FPB ' + NOMOR + ' tidak ditemukan di Barang Keluar.');
  fpKirimDokumen_('keluar', ids, EMAIL);
  Logger.log('Selesai. Lihat baris terakhir sheet LOG: "DOKUMEN FORM" = terkirim, "GAGAL DOKUMEN FORM" = gagal.');
}

/**
 * ============================================================
 *  PERIKSA EMAIL GOOGLE FORM — jalankan dari editor bila email PDF tidak masuk.
 *  Pilih fungsi cekEmailForm lalu klik Run (klik Allow bila diminta), lalu baca Execution log.
 * ============================================================
 *  Yang diperiksa dan diperbaiki otomatis:
 *   1. Izin akses (email, Drive, Dokumen, Form, trigger) — diberikan saat fungsi ini dijalankan.
 *   2. Trigger "terimaFormPersediaan" & "terimaGoogleForm" — dibuat ulang bila hilang.
 *   3. Pengumpulan email di kedua form — dinyalakan bila mati (tanpa email, PDF tidak bisa dikirim).
 *   4. Sisa kuota email hari ini.
 *   5. 10 catatan terakhir tentang form di sheet LOG (berhasil / gagal beserta alasannya).
 *   6. Kirim email uji ke akun pemilik skrip.
 */
function cekEmailForm() {
  const out = [];
  const props = PropertiesService.getScriptProperties();
  const saya = Session.getEffectiveUser().getEmail();
  out.push('Akun yang menjalankan skrip & mengirim email: ' + saya);

  const kuota = MailApp.getRemainingDailyQuota();
  out.push('Sisa kuota email hari ini: ' + kuota + (kuota < 5 ? '  ⚠️ HAMPIR/SUDAH HABIS — email baru terkirim lagi besok.' : ''));

  const forms = [
    { nama: 'Form Barang Persediaan', idKey: FP_PROP + '_ID', handler: 'terimaFormPersediaan' },
    { nama: 'Form Barang Non-Persediaan', idKey: 'GFORM_TITIPAN_ID', handler: 'terimaGoogleForm' }
  ];
  const triggers = ScriptApp.getProjectTriggers();
  forms.forEach(function (f) {
    const id = props.getProperty(f.idKey);
    if (!id) { out.push(f.nama + ': belum dibuat (lewati).'); return; }
    let form;
    try { form = FormApp.openById(id); }
    catch (e) { out.push(f.nama + ': ⚠️ form tidak bisa dibuka (' + e.message + '). Buat ulang lewat tombol Link Google Form.'); return; }
    out.push(f.nama + ': ' + form.getPublishedUrl());

    // Trigger
    const ada = triggers.filter(function (t) { return t.getHandlerFunction() === f.handler && t.getTriggerSourceId() === id; });
    if (ada.length) out.push('  ✓ Trigger ' + f.handler + ' aktif.');
    else {
      triggers.filter(function (t) { return t.getHandlerFunction() === f.handler; }).forEach(function (t) { ScriptApp.deleteTrigger(t); });
      ScriptApp.newTrigger(f.handler).forForm(form).onFormSubmit().create();
      out.push('  ⚠️ Trigger ' + f.handler + ' tidak ada / salah form → SUDAH DIBUAT ULANG. Silakan coba isi form lagi.');
    }

    // Pengumpulan email
    let kumpul = true;
    try {
      kumpul = form.getEmailCollectionType ? form.getEmailCollectionType() !== FormApp.EmailCollectionType.DO_NOT_COLLECT : form.collectsEmail();
    } catch (e) { try { kumpul = form.collectsEmail(); } catch (e2) { /* abaikan */ } }
    if (!kumpul) out.push('  ⚠️ Form TIDAK mengumpulkan email → SUDAH DINYALAKAN. Pengisi sebelumnya tidak dikirimi PDF karena emailnya tidak tercatat.');
    aturAksesForm_(form).forEach(function (x) { out.push('  ' + x); });

    // Jawaban terakhir
    const res = form.getResponses();
    if (res.length) {
      const r = res[res.length - 1];
      out.push('  Jawaban terakhir: ' + Utilities.formatDate(r.getTimestamp(), tz_(), 'yyyy-MM-dd HH:mm') +
        ' — email pengisi: ' + ((r.getRespondentEmail && r.getRespondentEmail()) || '(KOSONG — email tidak terkumpul)'));
    } else out.push('  Belum ada jawaban.');
  });

  // Trigger antrian & catatan respons
  const adaAntrian = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'prosesAntrianForm'; });
  out.push(adaAntrian ? '✓ Pemeriksa antrian 10 menit aktif.' : '⚠️ Pemeriksa antrian belum aktif — jalankan pasangOtomatis.');
  try {
    const cat = frSemua_(), hit = {};
    Object.keys(cat).forEach(function (k) { const s = cat[k].statusData + ' / email ' + cat[k].statusEmail; hit[s] = (hit[s] || 0) + 1; });
    out.push('Ringkasan sheet FORM_RESPONS (status data / status email):');
    Object.keys(hit).forEach(function (s) { out.push('  ' + s + ': ' + hit[s]); });
    if (!Object.keys(hit).length) out.push('  (belum ada jawaban sejak sistem jaminan dipasang)');
  } catch (e) { /* FormProses.gs belum ada */ }

  // Catatan LOG terakhir
  try {
    const log = sheet_(SH.LOG).getDataRange().getValues().slice(1)
      .filter(function (r) { return /FORM|BAST FORM|DOKUMEN FORM/.test(String(r[2])); }).slice(-10);
    out.push('');
    out.push('10 catatan form terakhir di sheet LOG:');
    if (!log.length) out.push('  (kosong — form belum pernah diproses. Biasanya karena trigger/izin belum aktif.)');
    log.forEach(function (r) {
      const w = r[0] instanceof Date ? Utilities.formatDate(r[0], tz_(), 'yyyy-MM-dd HH:mm') : r[0];
      out.push('  ' + w + ' | ' + r[2] + ' | ' + r[4]);
    });
  } catch (e) { out.push('Sheet LOG tidak bisa dibaca: ' + e.message); }

  // Email uji
  if (!saya) { out.push('(Email akun tidak terbaca, email uji dilewati.)'); Logger.log(out.join('\n')); return; }
  try {
    MailApp.sendEmail(saya, 'Uji email Gudang ' + (getSettings_().INSTANSI || APP_NAME),
      'Email uji dari aplikasi Gudang. Bila email ini masuk, pengiriman email dari skrip berfungsi.');
    out.push('');
    out.push('✓ Email uji dikirim ke ' + saya + '. Periksa Kotak Masuk dan folder Spam.');
  } catch (e) {
    out.push('⚠️ Email uji GAGAL: ' + e.message);
  }
  Logger.log(out.join('\n'));
}
