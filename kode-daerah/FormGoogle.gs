/**
 * ============================================================
 *  GOOGLE FORM → BARANG NON-PERSEDIAAN (masuk & keluar, satu form)
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Cara pakai (sekali saja):
 *   1. Tambahkan file ini ke proyek Apps Script (File > + > Script, beri nama FormGoogle).
 *   2. Pilih fungsi buatGoogleForm lalu klik Run, dan izinkan akses yang diminta.
 *      Bila form versi lama sudah ada, isinya disusun ulang (link form tetap sama).
 *   3. Lihat Execution log: ada link untuk diisi user dan link untuk mengedit form.
 *
 *  Alur form:
 *   Halaman 1  : Jenis Pengisian → Barang Masuk / Barang Keluar
 *   Barang Masuk : data barang dititipkan → tersimpan sebagai baris baru (No. BAST Masuk otomatis)
 *   Barang Keluar: pilih barang yang masih di gudang → baris itu diperbarui (No. BAST Keluar otomatis)
 *  Daftar pilihan barang keluar diperbarui otomatis setiap data barang non-persediaan berubah.
 *  Setelah tersimpan, PDF dibuat otomatis dari template form resmi (Dokumen.gs), disimpan ke Google Drive
 *  (muncul di kolom Lampiran Dokumen), dan dikirim ke email pengisi form untuk dicetak:
 *   - Barang Masuk : BAST saja.
 *   - Barang Keluar: Surat Perintah Pengambilan Barang + BAST. Nomor Surat Perintah diisi user di form (wajib)
 *     dan tersimpan di kolom "No. Surat Perintah"; No. BAST Keluar tetap dibuat otomatis.
 *  Semua pertanyaan wajib diisi kecuali Keterangan.
 *  Jawaban yang gagal disimpan dicatat di sheet LOG (aksi "GAGAL FORM") dan tetap ada
 *  di tab Responses Google Form.
 */

const FORM_PROP_ID = 'GFORM_TITIPAN_ID';
const FORM_PROP_MAP = 'GFORM_TITIPAN_MAP';   // { itemId: key }
const FORM_PROP_PILIH = 'GFORM_TITIPAN_PILIH'; // itemId dropdown barang keluar
const FORM_VERSI = '11'; // naikkan bila isi form diubah, agar form disusun ulang
const FORM_USER = { username: 'google-form', nama: 'Google Form', role: 'Petugas' };
const FORM_JENIS = { title: 'Jenis Pengisian', masuk: 'Barang Masuk', keluar: 'Barang Keluar' };
const FORM_KOSONG = '(Belum ada barang di gudang)';
const KONDISI_ = ['Baik', 'Rusak', 'Sebagian Rusak'];

/** Pertanyaan bagian Barang Masuk. */
const FORM_MASUK = [
  { title: 'Tanggal Masuk', key: 'tanggal', type: 'date', required: true },
  { title: 'Tanggal Akan Dikeluarkan', key: 'rencanaKeluar', type: 'date' },
  { title: 'Status Barang', key: 'statusBarang', type: 'choice', from: 'statusBarang', required: true, help: 'Pilih Lainnya lalu jelaskan di Keterangan bila tidak ada yang cocok.' },
  { section: 'Rincian barang masuk' },
  { title: 'Jenis Barang', key: 'nama', type: 'text', required: true },
  { title: 'Jumlah', key: 'jumlah', type: 'number', required: true },
  { title: 'Satuan', key: 'satuan', type: 'dropdown', pilihan: 'satuan', help: 'Klik lalu pilih, atau ketik awal nama satuan untuk mencari.' },
  { title: 'Lokasi Penyimpanan', key: 'lokasi', type: 'choice', pilihan: 'lokasi', other: true },
  { title: 'Kondisi', key: 'kondisi', type: 'choice', options: KONDISI_ },
  { section: 'Pemilik barang' },
  { title: 'Divisi/Unit Kerja Pemilik', key: 'pemilik', type: 'dropdown', pilihan: 'divisi', help: 'Klik lalu pilih, atau ketik awal nama divisi untuk mencari.' },
  { title: 'Direktorat/Biro Pemilik', key: 'direktorat', type: 'dropdown', pilihan: 'direktorat', help: 'Klik lalu pilih, atau ketik awal nama direktorat/biro untuk mencari.' },
  { title: 'Nama PIC/User', key: 'picNama', type: 'text', required: true },
  { title: 'NIA PIC', key: '_nia', type: 'text' },
  { title: 'Jabatan PIC', key: '_jabatan', type: 'choice', pilihan: 'jabatan' },
  { title: 'Keterangan', key: 'keterangan', type: 'paragraph' }
];

/** Pertanyaan bagian Barang Keluar (format sama dengan barang masuk). */
const FORM_KELUAR = [
  { title: 'Barang yang Dikeluarkan', key: '_barang', type: 'list', required: true, help: 'Pilih barang yang masih ada di gudang (No. BAST Masuk — nama barang — pemilik).' },
  { title: 'Tanggal Keluar', key: 'tanggalKeluar', type: 'date', required: true },
  { title: 'Posisi Barang Setelah Keluar', key: 'status', type: 'choice', options: ['Dikembalikan', 'Digunakan'], required: true },
  { section: 'Rincian barang keluar' },
  { title: 'Jenis Barang', key: 'namaKeluar', type: 'text', required: true },
  { title: 'Jumlah', key: 'jumlahKeluar', type: 'number', required: true, help: 'Satuan otomatis mengikuti satuan saat barang masuk.' },
  { title: 'Lokasi Penyimpanan', key: 'lokasiKeluar', type: 'choice', pilihan: 'lokasi', other: true },
  { title: 'Kondisi', key: 'kondisiKeluar', type: 'choice', options: KONDISI_ },
  { section: 'Pemilik / penerima barang (pegawai yang mengambil)' },
  { title: 'Divisi/Unit Kerja', key: 'pemilikKeluar', type: 'dropdown', pilihan: 'divisi', help: 'Klik lalu pilih, atau ketik awal nama divisi untuk mencari.' },
  { title: 'Nama PIC/User', key: 'picNamaKeluar', type: 'text', required: true },
  { title: 'NIA', key: 'picNiaKeluar', type: 'text', required: true },
  { title: 'Jabatan', key: 'picJabatanKeluar', type: 'choice', pilihan: 'jabatan' },
  { title: 'Nomor Telepon', key: 'picTelpKeluar', type: 'text', required: true },
  { section: 'Surat Perintah Pengambilan Barang', help: 'Isi nomor Surat Perintah Pengambilan Barang dan data pejabat yang memberi perintah. Nomor ini tercetak di Surat Perintah yang dikirim ke email Anda.' },
  { title: 'No. Surat Perintah Pengambilan Barang', key: 'noSppb', type: 'text', required: true, help: 'Nomor surat dari Direktorat/Biro pemberi perintah.' },
  { title: 'Nama Direktur/Kepala Biro', key: 'sppbNama', type: 'text', required: true },
  { title: 'Direktorat/Biro', key: 'sppbBiro', type: 'dropdown', pilihan: 'direktorat', help: 'Tercetak sebagai "Direktur/Kepala Biro …".' },
  { title: 'Keperluan', key: 'keperluan', type: 'dropdown', pilihan: 'keperluan', lainnya: true, help: 'Klik lalu pilih, atau ketik awal kata untuk mencari. Bila tidak ada, pilih Lainnya dan jelaskan di Keterangan.' },
  { title: 'Keterangan', key: '_ketKeluar', type: 'paragraph' }
];

function optionsOf_(key) {
  const f = MODULES.titipan.fields.filter(function (x) { return x.key === key; })[0];
  return f && f.options ? f.options : [];
}

/** Jalankan dari editor untuk membuat (atau menyusun ulang) Google Form. */
function buatGoogleForm() {
  const r = buatGoogleForm_();
  Logger.log((r.baru ? 'Google Form dibuat.' : 'Google Form disusun ulang (link tetap sama).') +
    '\nLink untuk user : ' + r.url + '\nLink edit form  : ' + r.editUrl);
}

/** Buat form, atau susun ulang isinya bila masih versi lama. Dipakai dari editor dan dari aplikasi. */
function buatGoogleForm_() {
  const props = PropertiesService.getScriptProperties();
  let form = null, baru = false;
  const oldId = props.getProperty(FORM_PROP_ID);
  if (oldId) { try { form = FormApp.openById(oldId); } catch (e) { form = null; } }
  if (form && props.getProperty(FORM_PROP_ID + '_VER') === FORM_VERSI) {
    perbaruiPilihanForm_();
    return { url: form.getPublishedUrl(), editUrl: form.getEditUrl(), baru: false };
  }
  if (!form) { form = FormApp.create('Formulir Barang Non-Persediaan — ' + (getSettings_().INSTANSI || APP_NAME)); baru = true; }
  else form.getItems().forEach(function (it) { form.deleteItem(it); }); // form versi lama: kosongkan, link tetap

  form.setTitle('Formulir Barang Non-Persediaan — ' + (getSettings_().INSTANSI || APP_NAME));
  form.setDescription('Formulir untuk mencatat barang non-persediaan yang MASUK ke gudang (dititipkan) ' +
    'atau KELUAR dari gudang (diambil kembali / digunakan). Data langsung tercatat di aplikasi Gudang ' +
    'dan nomor BAST dibuat otomatis.' + teksAksesForm_());
  form.setConfirmationMessage('Terima kasih. Data sudah tercatat di gudang.\n\n' +
    'Dokumen siap cetak dikirim ke email Anda dalam 1–2 menit:\n' +
    '• Barang masuk: Berita Acara Serah Terima (BAST).\n' +
    '• Barang keluar: Surat Perintah Pengambilan Barang (minta tanda tangan Direktur/Kepala Biro) dan BAST.\n' +
    'Cetak dan bawa ke gudang untuk ditandatangani. Bila email tidak masuk, periksa folder Spam.');
  form.setAllowResponseEdits(false);
  // Hanya email kantor; email pengisi terverifikasi dari akun yang login (lihat FormProses.gs)
  aturAksesForm_(form);

  const map = {};
  const jenis = form.addMultipleChoiceItem().setTitle(FORM_JENIS.title).setRequired(true)
    .setHelpText('Barang Masuk: menitipkan / memasukkan barang ke gudang.\nBarang Keluar: mengambil barang yang sebelumnya dititipkan di gudang.');
  map[jenis.getId()] = '_jenis';

  const pMasuk = form.addPageBreakItem().setTitle('Barang Masuk')
    .setHelpText('Isi bagian ini bila barang dimasukkan / dititipkan ke gudang. No. BAST Masuk dibuat otomatis setelah dikirim.');
  addQuestions_(form, FORM_MASUK, map);
  const pKeluar = form.addPageBreakItem().setTitle('Barang Keluar')
    .setHelpText('Isi bagian ini bila barang diambil dari gudang. Pilih barangnya dari daftar; No. BAST Keluar dibuat otomatis setelah dikirim.');
  pKeluar.setGoToPage(FormApp.PageNavigationType.SUBMIT); // selesai bagian masuk → langsung kirim
  const pilih = addQuestions_(form, FORM_KELUAR, map);

  jenis.setChoices([jenis.createChoice(FORM_JENIS.masuk, pMasuk), jenis.createChoice(FORM_JENIS.keluar, pKeluar)]);

  props.setProperty(FORM_PROP_MAP, JSON.stringify(map));
  props.setProperty(FORM_PROP_PILIH, String(pilih));
  props.setProperty(FORM_PROP_ID, form.getId());
  props.setProperty(FORM_PROP_ID + '_URL', form.getPublishedUrl());
  props.setProperty(FORM_PROP_ID + '_VER', FORM_VERSI);

  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'terimaGoogleForm') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('terimaGoogleForm').forForm(form).onFormSubmit().create();
  perbaruiPilihanForm_();
  return { url: form.getPublishedUrl(), editUrl: form.getEditUrl(), baru: baru };
}

/** Tambahkan daftar pertanyaan; kembalikan id dropdown barang (bila ada). */
function addQuestions_(form, list, map) {
  let pilihId = '';
  list.forEach(function (q) {
    if (q.section) {
      const sh = form.addSectionHeaderItem().setTitle(q.section);
      if (q.help) sh.setHelpText(q.help);
      return;
    }
    let item;
    if (q.type === 'date') item = form.addDateItem();
    else if (q.type === 'paragraph') item = form.addParagraphTextItem();
    else if (q.type === 'list') { item = form.addListItem(); item.setChoiceValues([FORM_KOSONG]); pilihId = item.getId(); }
    else if (q.type === 'choice') {
      item = form.addMultipleChoiceItem();
      item.setChoiceValues(q.options || (q.pilihan ? pilihan_(q.pilihan) : optionsOf_(q.from)));
      if (q.other) item.showOtherOption(true); // pilihan "Lainnya" yang bisa diketik
    }
    else if (q.type === 'dropdown') { item = form.addListItem(); item.setChoiceValues(pilihan_(q.pilihan).concat(q.lainnya ? ['Lainnya'] : [])); }
    else {
      item = form.addTextItem();
      if (q.type === 'number') {
        item.setValidation(FormApp.createTextValidation().requireNumberGreaterThanOrEqualTo(0).setHelpText('Isi dengan angka.').build());
      }
    }
    item.setTitle(q.title);
    if (q.help) item.setHelpText(q.help);
    // Semua pertanyaan wajib diisi, kecuali Keterangan
    item.setRequired(q.title !== 'Keterangan');
    map[item.getId()] = q.key;
  });
  return pilihId;
}

/** Label pilihan barang keluar; diakhiri kode #xxxxxxxx (8 huruf awal ID data). */
function labelBarang_(r) {
  return [r.noBast || 'Tanpa No. BAST', r.nama, r.pemilik].filter(String).join(' — ') +
    ' (' + (r.jumlah || 0) + ' ' + (r.satuan || '') + ') #' + r.id.slice(0, 8);
}

/** Pilihan "Barang yang Dikeluarkan": barang non-persediaan yang masih Di Gudang (Google Form & Formulir BARDANG). */
function gfDaftarPilihan_() {
  return readAll_('titipan').filter(function (r) { return r.status === 'Di Gudang'; }).map(labelBarang_);
}

/** Perbarui daftar "Barang yang Dikeluarkan" dengan barang yang masih Di Gudang. */
function perbaruiPilihanForm_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(FORM_PROP_ID), pilih = props.getProperty(FORM_PROP_PILIH);
  if (!id || !pilih) return;
  const item = FormApp.openById(id).getItemById(Number(pilih));
  if (!item) return;
  const labels = gfDaftarPilihan_();
  item.asListItem().setChoiceValues(labels.length ? labels : [FORM_KOSONG]);
}

/** Dipanggil otomatis setiap ada jawaban Google Form. Jangan dijalankan manual. Proses dijamin lewat FormProses.gs. */
function terimaGoogleForm(e) {
  try { prosesRespons_('titipan', e && e.response); }
  catch (err) { log_(FORM_USER, 'GAGAL FORM', 'titipan', err && err.message ? err.message : err); }
}

/**
 * Simpan satu jawaban form ke Barang Non-Persediaan. Aman diulang: ID respons disimpan di baris data
 * (masuk: "ID Respons Form", keluar: "ID Respons Form Keluar"), jadi tidak pernah tercatat dua kali.
 */
function gfProses_(response, respId, email) {
  const map = JSON.parse(PropertiesService.getScriptProperties().getProperty(FORM_PROP_MAP) || '{}');
  const a = {};
  response.getItemResponses().forEach(function (ir) {
    const key = map[ir.getItem().getId()];
    if (key) a[key] = String(ir.getResponse() == null ? '' : ir.getResponse()).trim();
  });
  return gfProsesData_(a, respId, email);
}

/**
 * Inti pencatatan isian barang non-persediaan (dipakai Google Form dan Formulir BARDANG / Formulir.gs).
 * a = { key: nilai } sesuai kunci pertanyaan; pengguna = pencatat (bawaan Google Form).
 */
function gfProsesData_(a, respId, email, pengguna) {
  const PENCATAT = pengguna || FORM_USER;
  invalidate_();
  const semua = readAll_('titipan');

  if (a._jenis === FORM_JENIS.keluar) {
    const sudah = semua.filter(function (r) { return r.formRespKeluar === respId; })[0];
    if (sudah) return { jenis: 'Non-Persediaan Keluar', nomor: sudah.noBastKeluar };
    const m = String(a._barang || '').match(/#([\w-]{8})\s*$/);
    if (!m) throw new Error('Barang yang dikeluarkan tidak dipilih.');
    const kandidat = semua.filter(function (r) { return r.id.slice(0, 8) === m[1]; });
    if (kandidat.length > 1) throw new Error('Kode barang #' + m[1] + ' tidak unik. Hubungi petugas gudang untuk dicatat dari aplikasi.');
    const ex = kandidat[0];
    if (!ex) throw new Error('Data barang tidak ditemukan (mungkin sudah dihapus).');
    if (ex.status !== 'Di Gudang') throw new Error('Barang ini sudah tercatat keluar (' + ex.status + ').');
    // Data lama dipertahankan; hanya kolom keluar yang diisi dari form
    const input = { id: ex.id };
    MODULES.titipan.fields.forEach(function (f) { if (!f.hidden) input[f.key] = ex[f.key] == null ? '' : ex[f.key]; });
    ['tanggalKeluar', 'status', 'namaKeluar', 'jumlahKeluar', 'satuanKeluar', 'lokasiKeluar', 'kondisiKeluar',
      'pemilikKeluar', 'picNamaKeluar', 'picNiaKeluar', 'picJabatanKeluar', 'picTelpKeluar',
      'noSppb', 'sppbNama', 'sppbBiro', 'keperluan'].forEach(function (k) { if (a[k] != null) input[k] = a[k]; });
    input.satuanKeluar = ex.satuan; // satuan otomatis dari data barang masuk
    input.sppbBiro = biroSingkat_(input.sppbBiro);
    input.sppbTanggal = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
    input.keterangan = [ex.keterangan, a._ketKeluar ? 'Keluar: ' + a._ketKeluar : ''].filter(String).join('\n');
    input.emailPengisiKeluar = email || '';
    input.formRespKeluar = respId;
    saveRecord_(PENCATAT, 'titipan', input);
    invalidate_();
    return { jenis: 'Non-Persediaan Keluar', nomor: readAll_('titipan').filter(function (r) { return r.id === ex.id; })[0].noBastKeluar };
  }
  const ada = semua.filter(function (r) { return r.formResp === respId; })[0];
  if (ada) return { jenis: 'Non-Persediaan Masuk', nomor: ada.noBast };
  const input = { id: '', status: 'Di Gudang' };
  FORM_MASUK.forEach(function (q) { if (q.key && q.key.charAt(0) !== '_') input[q.key] = a[q.key] || ''; });
  input.picJabatan = niaJabatan_(a._nia, a._jabatan);
  input.noBast__tahun = String(input.tanggal || '').slice(0, 4); // No. BAST Masuk memakai tahun Tanggal Masuk
  input.emailPengisi = email || '';
  input.formResp = respId;
  const res = saveRecord_(PENCATAT, 'titipan', input);
  invalidate_();
  return { jenis: 'Non-Persediaan Masuk', nomor: readAll_('titipan').filter(function (r) { return r.id === res.id; })[0].noBast };
}

/** Kirim PDF untuk satu jawaban form (dicari lewat ID respons). Melempar error bila gagal agar dicoba ulang. */
function gfKirimRespons_(respId, email) {
  invalidate_();
  const r = readAll_('titipan').filter(function (x) { return x.formResp === respId || x.formRespKeluar === respId; })[0];
  if (!r) throw new Error('Data jawaban ini tidak ditemukan (mungkin sudah dihapus admin).');
  kirimBast_(r.id, r.formRespKeluar === respId ? 'keluar' : 'masuk', email);
}

/* ===================== PDF BAST OTOMATIS (dari jawaban form) ===================== */
const HARI_ = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function terbilang_(n) {
  const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  n = Math.floor(Number(n) || 0);
  if (n < 12) return s[n];
  if (n < 20) return terbilang_(n - 10) + ' belas';
  if (n < 100) return terbilang_(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + terbilang_(n % 10) : '');
  if (n < 200) return 'seratus' + (n > 100 ? ' ' + terbilang_(n - 100) : '');
  if (n < 1000) return terbilang_(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + terbilang_(n % 100) : '');
  if (n < 2000) return 'seribu' + (n > 1000 ? ' ' + terbilang_(n - 1000) : '');
  if (n < 1000000) return terbilang_(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + terbilang_(n % 1000) : '');
  return String(n);
}

function esc_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function tglPanjang_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Number(m[3]) + ' ' + BULAN_ID[Number(m[2]) - 1] + ' ' + m[1] : '....................';
}

/** HTML dokumen BAST — isi sama dengan layar Cetak BAST di aplikasi. */
function bastHtml_(r, jenis) {
  const st = getSettings_();
  const masuk = jenis === 'masuk';
  const gudang = 'Gudang ' + (st.INSTANSI || 'BAZNAS');
  const petugas = { nama: st.TTD1_NAMA, jab: st.TTD1_JABATAN, unit: gudang };
  const pemilik = masuk
    ? { nama: r.picNama, jab: r.picJabatan, unit: r.pemilik }
    : { nama: r.picNamaKeluar || r.picNama, jab: r.picJabatanKeluar || r.picJabatan, unit: r.pemilikKeluar || r.pemilik };
  const p1 = masuk ? pemilik : petugas, p2 = masuk ? petugas : pemilik;
  const tgl = masuk ? r.tanggal : r.tanggalKeluar;
  const nomor = masuk ? r.noBast : r.noBastKeluar;
  const DOTS = '....................................';
  const or = function (v) { return v ? esc_(v) : DOTS; };
  const box = function (on) { return '<span class="bx">' + (on ? 'X' : '&nbsp;') + '</span>'; };
  let kalimat = 'Pada hari ini .................. tanggal ........ bulan .................. tahun ..............';
  const m = String(tgl || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    kalimat = 'Pada hari ini <b>' + HARI_[new Date(y, mo - 1, d).getDay()] + '</b> tanggal <b>' + terbilang_(d) + '</b> bulan <b>' +
      BULAN_ID[mo - 1] + '</b> tahun <b>' + terbilang_(y) + '</b> (' + m[3] + '-' + m[2] + '-' + y + ')';
  }
  const party = function (n, p, sebutan) {
    return '<table class="pt"><tr><td class="n">' + n + '</td><td class="k">Nama</td><td class="c">:</td><td>' + or(p.nama) + '</td></tr>' +
      '<tr><td></td><td class="k">NIA/Jabatan</td><td class="c">:</td><td>' + or(p.jab) + '</td></tr>' +
      '<tr><td></td><td class="k">Unit Kerja/Instansi</td><td class="c">:</td><td>' + or(p.unit) + '</td></tr>' +
      '<tr><td></td><td colspan="3">selanjutnya disebut <b>' + sebutan + '</b></td></tr></table>';
  };
  const statusOpt = optionsOf_('statusBarang').map(function (o) { return '<span class="op">' + box(o === r.statusBarang) + ' ' + esc_(o) + '</span>'; }).join(' ');
  const nama = (!masuk && r.namaKeluar) || r.nama;
  const jumlah = !masuk && Number(r.jumlahKeluar) ? r.jumlahKeluar : r.jumlah;
  const satuan = (!masuk && r.satuanKeluar) || r.satuan;
  const kondisi = (!masuk && r.kondisiKeluar) || r.kondisi;
  const ttd = function (p) {
    return '<td><b>' + (p.nama ? esc_(p.nama) : '........................................') + '</b><div>NIA/Jabatan: ' +
      (p.jab ? esc_(p.jab) : '....................') + '</div><div>Tanggal: ' + tglPanjang_(tgl) + '</div></td>';
  };
  return '<html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:12mm 17mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.38;color:#000}' +
    'h2{text-align:center;font-size:12pt;margin:0;text-decoration:underline}.no{text-align:center;margin:2px 0 10px}p{margin:0 0 5px;text-align:justify}' +
    'table{width:100%;border-collapse:collapse}.pt td{padding:1px 4px;vertical-align:top}.pt td.n{width:20px}.pt td.k{width:140px}.pt td.c{width:10px}' +
    '.mt td{padding:1px 4px;vertical-align:top}.mt td.k{width:170px}.mt td.c{width:10px}' +
    '.it th,.it td,.tt th,.tt td{border:1px solid #000;padding:3px 6px;vertical-align:top}.it th{text-align:center}' +
    '.tt th,.tt td{text-align:center;width:50%}.tt td.sp{height:62px}' +
    '.bx{display:inline-block;width:11px;height:11px;border:1px solid #000;font-size:8pt;line-height:11px;text-align:center;font-weight:bold}.op{white-space:nowrap;margin-right:12px}' +
    '</style></head><body>' +
    '<h2>BERITA ACARA SERAH TERIMA BARANG GUDANG</h2><p class="no">Nomor: ' + or(nomor) + '</p>' +
    '<p>' + kalimat + ', bertempat di ' + esc_(gudang) + ', kami yang bertanda tangan di bawah ini:</p>' +
    party('1.', p1, 'PIHAK PERTAMA (yang menyerahkan)') + party('2.', p2, 'PIHAK KEDUA (yang menerima)') +
    '<table class="mt">' +
    '<tr><td class="k">Jenis Serah Terima</td><td class="c">:</td><td><span class="op">' + box(!masuk) + ' Pengambilan barang dari gudang</span> <span class="op">' + box(masuk) + ' Pemasukan barang ke gudang</span></td></tr>' +
    '<tr><td class="k">Status Barang</td><td class="c">:</td><td>' + statusOpt + '</td></tr>' +
    '<tr><td class="k">Tanggal Masuk</td><td class="c">:</td><td>' + tglPanjang_(r.tanggal) + '</td></tr>' +
    (masuk ? '<tr><td class="k">Tanggal Akan Dikeluarkan</td><td class="c">:</td><td>' + tglPanjang_(r.rencanaKeluar) + '</td></tr>'
      : '<tr><td class="k">Tanggal Keluar</td><td class="c">:</td><td>' + tglPanjang_(r.tanggalKeluar) + '</td></tr>') +
    '<tr><td class="k">Dokumen Dasar</td><td class="c">:</td><td>' +
    '<div>' + box(!masuk) + ' Nomor BAST Non-Persediaan (apabila pengambilan barang): ' + (!masuk && r.noBast ? '<b>' + esc_(r.noBast) + '</b>' : DOTS) + '</div>' +
    '<div>' + box(false) + ' Nomor BAST dengan Penyedia (apabila bersumber dari proses pengadaan): ' + DOTS + '</div>' +
    '<div>' + box(false) + ' Nomor BAST dengan Muzaki (apabila bersumber dari pengumpulan): ' + DOTS + '</div></td></tr></table>' +
    '<p>PIHAK PERTAMA menyerahkan kepada PIHAK KEDUA, dan PIHAK KEDUA menerima dari PIHAK PERTAMA, barang dengan rincian sebagai berikut:</p>' +
    '<table class="it"><tr><th style="width:30px">No</th><th>Jenis Barang</th><th style="width:60px">Jumlah</th><th style="width:70px">Satuan</th><th style="width:80px">Kondisi</th><th>Keterangan</th></tr>' +
    '<tr><td style="text-align:center">1</td><td>' + esc_(nama) + '</td><td style="text-align:center">' + esc_(jumlah) + '</td><td style="text-align:center">' +
    esc_(satuan) + '</td><td style="text-align:center">' + esc_(kondisi) + '</td><td>' + esc_(r.keterangan).replace(/\n/g, '<br>') + '</td></tr></table>' +
    '<p>Dengan ditandatanganinya Berita Acara Serah Terima ini, tanggung jawab atas barang tersebut beralih dari PIHAK PERTAMA kepada PIHAK KEDUA.</p>' +
    '<p>Demikian Berita Acara Serah Terima ini dibuat dalam rangkap 2 (dua) untuk dipergunakan sebagaimana mestinya.</p>' +
    '<table class="tt"><tr><th>PIHAK PERTAMA<div style="font-weight:normal">(yang menyerahkan)</div></th><th>PIHAK KEDUA<div style="font-weight:normal">(yang menerima)</div></th></tr>' +
    '<tr><td class="sp"></td><td class="sp"></td></tr><tr>' + ttd(p1) + ttd(p2) + '</tr></table>' +
    '</body></html>';
}

/**
 * Buat PDF dari template form resmi (Dokumen.gs), simpan ke Drive + catat link di baris data,
 * lalu kirim ke email pengisi form. Masuk: BAST saja. Keluar: BAST + Surat Perintah Pengambilan Barang.
 */
function kirimBast_(id, jenis, email) {
  try {
    invalidate_();
    const r = readAll_('titipan').filter(function (x) { return x.id === id; })[0];
    if (!r) throw new Error('data tidak ditemukan setelah disimpan');
    const st = getSettings_();
    const masuk = jenis === 'masuk';
    const nomor = masuk ? r.noBast : r.noBastKeluar;
    if (email && typeof wajibEmailKantor_ === 'function') wajibEmailKantor_(email); // PDF hanya ke @baznas.go.id
    const files = [], links = [];
    if (!masuk) {
      const sppb = dokumenPdf_(dokumenData_('titipan', [r], 'sppb', st, 'keluar'), namaDokumen_('keluar', 'sppb', nomor));
      links.push({ nama: 'Surat Perintah Pengambilan Barang', url: simpanDokumenPdf_('titipan', [id], 'pdfSppb', sppb) });
      files.push(sppb);
    }
    const bast = dokumenPdf_(dokumenData_('titipan', [r], 'bast', st, jenis), namaDokumen_('titipan', 'bast', nomor, jenis));
    links.push({ nama: 'Berita Acara Serah Terima (BAST)', url: simpanDokumenPdf_('titipan', [id], masuk ? 'pdfMasuk' : 'pdfKeluar', bast) });
    files.push(bast);

    if (email) {
      const inst = st.INSTANSI || APP_NAME;
      const nm = masuk ? r.picNama : (r.picNamaKeluar || r.picNama);
      const barang = (!masuk && r.namaKeluar) || r.nama;
      MailApp.sendEmail({
        to: email, name: 'Gudang ' + inst, attachments: files,
        subject: (masuk ? 'BAST Barang Masuk ' : 'Surat Perintah & BAST Pengambilan Barang ') + nomor + ' — ' + barang,
        htmlBody: '<p>Yth. ' + esc_(nm || 'Bapak/Ibu') + ',</p>' +
          '<p>Data barang non-persediaan <b>' + esc_(barang) + '</b> sudah tercatat sebagai barang <b>' + (masuk ? 'masuk ke' : 'keluar dari') + '</b> gudang ' +
          'dengan nomor <b>' + esc_(nomor) + '</b>' +
          (!masuk && r.noSppb ? ' (No. Surat Perintah Pengambilan Barang <b>' + esc_(r.noSppb) + '</b>)' : '') + '.</p>' +
          (masuk
            ? '<p>Terlampir Berita Acara Serah Terima (BAST). <b>Mohon dicetak 2 (dua) rangkap</b> dan dibawa ke gudang untuk ditandatangani kedua pihak.</p>'
            : '<p>Terlampir:</p><ol><li><b>Surat Perintah Pengambilan Barang</b> — cetak dan mintakan tanda tangan Direktur/Kepala Biro.</li>' +
              '<li><b>Berita Acara Serah Terima (BAST)</b> — cetak 2 (dua) rangkap.</li></ol>' +
              '<p>Bawa kedua dokumen ke gudang saat mengambil barang untuk ditandatangani bersama petugas gudang.</p>') +
          linkCadangan_(links) +
          '<p>Terima kasih.<br>Gudang ' + esc_(inst) + '</p>'
      });
    }
    log_(FORM_USER, 'BAST FORM', 'titipan', (masuk ? 'Masuk ' : 'Keluar ') + nomor + ' — ' + r.nama + (email ? ' — dikirim ke ' + email : ' — tanpa email'));
  } catch (err) {
    log_(FORM_USER, 'GAGAL BAST FORM', 'titipan', id + ' — ' + (err && err.message ? err.message : err));
    throw err; // dicoba ulang otomatis oleh antrian form
  }
}

/** Link Google Drive di badan email: cadangan bila lampiran PDF tidak terbuka / terblokir. */
function linkCadangan_(links) {
  const ada = (links || []).filter(function (l) { return l && l.url; });
  if (!ada.length) return '';
  return '<p style="font-size:13px;color:#555">Bila lampiran tidak terbuka, unduh di sini (masuk dengan akun @baznas.go.id):<br>' +
    ada.map(function (l) { return '• <a href="' + esc_(l.url) + '">' + esc_(l.nama) + '</a>'; }).join('<br>') + '</p>';
}

/** Lepas Google Form dari aplikasi (form-nya tidak dihapus dari Drive). */
function putuskanGoogleForm() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'terimaGoogleForm') ScriptApp.deleteTrigger(t);
  });
  const props = PropertiesService.getScriptProperties();
  [FORM_PROP_ID, FORM_PROP_ID + '_URL', FORM_PROP_ID + '_VER', FORM_PROP_MAP, FORM_PROP_PILIH].forEach(function (k) { props.deleteProperty(k); });
  Logger.log('Google Form sudah dilepas dari aplikasi.');
}

/** Link form untuk ditampilkan di aplikasi ('' bila belum dibuat). */
function googleFormUrl_() {
  return PropertiesService.getScriptProperties().getProperty(FORM_PROP_ID + '_URL') || '';
}