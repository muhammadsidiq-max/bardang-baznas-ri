/**
 * BARDANG UNTUK BAZNAS DAERAH — berbagi lewat "Buat salinan" tanpa saling memengaruhi.
 * Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *
 * PRINSIP
 *  - Yang dibagikan BUKAN spreadsheet pusat, melainkan TEMPLATE BERSIH (tanpa data, tanpa akun, tanpa email/ID pusat).
 *  - Setiap salinan daerah memakai spreadsheet-nya sendiri, proyek Apps Script-nya sendiri, Google Form-nya sendiri,
 *    folder Drive-nya sendiri, dan link aplikasi (/exec)-nya sendiri.
 *  - Spreadsheet pusat terkunci ke proyek resmi pusat (penanda BARDANG_SCRIPT_ID), jadi skrip salinan mana pun
 *    tidak bisa membuka atau mengubah data pusat walaupun kodenya sama.
 *
 * DI PUSAT (sekali, setiap kali ingin memperbarui paket untuk daerah):
 *   Jalankan buatTemplateDaerah dari editor proyek resmi pusat → link template + link "Buat salinan" ada di Execution log.
 *
 * DI DAERAH (sekali, setelah membuat salinan):
 *   Buka spreadsheet salinan → Ekstensi → Apps Script → pilih pasangBardangBaru → Run → ikuti Execution log.
 */

/** Pengaturan yang dikosongkan / diganti di salinan daerah (selebihnya memakai SETTING_DEFAULTS). */
const PENGATURAN_DAERAH = {
  INSTANSI: 'BAZNAS (isi nama daerah)',
  BAST_PREFIX: 'BA',
  NO_KELUAR_FORMAT: 'BA/{no}/BK/{bulan}/{tahun}',
  NO_MASUK_FORMAT: 'BA/{no}/BM/{bulan}/{tahun}',
  EMAIL_ADMIN: '',
  FOLDER_LAMPIRAN_ID: '',
  TTD1_NAMA: '', TTD1_JABATAN: '',
  TTD2_NAMA: '', TTD2_JABATAN: '',
  TTD3_NAMA: '', TTD3_JABATAN: '',
  SERAH_AKTIF: 'Tidak',
  QC_EMAIL_INFO: ''
};

/* ===================== DI PUSAT ===================== */

/**
 * Membuat TEMPLATE BERSIH dari BARDANG pusat, LENGKAP DENGAN KODE TERBARU.
 * Yang disalin adalah spreadsheet tempat proyek Apps Script pusat menempel, sehingga seluruh kode
 * proyek pusat ikut tersalin otomatis (tidak perlu menempel kode satu per satu).
 * Spreadsheet pusat dan data DB_GUDANG_BAZNAS tidak diubah: semua pembersihan dilakukan pada salinan.
 * Jalankan setiap ada daerah yang meminta → hasilnya selalu kode pusat yang sedang dipakai.
 */
function buatTemplateDaerah() {
  const pusat = ss_(); // memastikan dijalankan dari proyek resmi pusat
  if (pusat.getId() !== SPREADSHEET_ID) throw new Error('buatTemplateDaerah hanya dijalankan dari BARDANG pusat (proyek ini membuka ' + pusat.getId() + ').');

  let wadah = null;
  try { wadah = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { /* proyek berdiri sendiri */ }
  const bawaKode = !!wadah; // proyek menempel di spreadsheet → salin spreadsheet itu, kode ikut
  const sumberId = bawaKode ? wadah.getId() : SPREADSHEET_ID;

  const nama = 'BARDANG - Template BAZNAS Daerah ' + Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HHmm');
  // Properti skrip pusat (ID form, token, rahasia PIN) jangan sampai ikut tersalin bersama kode:
  // dikosongkan sebentar selama penyalinan (kunci skrip dipegang agar tidak ada proses lain), lalu dikembalikan.
  const props = PropertiesService.getScriptProperties();
  const simpan = props.getProperties();
  try { CacheService.getScriptCache().put('CADANGAN_PROPERTI', JSON.stringify(simpan), 21600); } catch (e) { /* cadangan tambahan saja */ }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  let file;
  try {
    if (bawaKode) props.deleteAllProperties();
    file = DriveApp.getFileById(sumberId).makeCopy(nama);
  } finally {
    if (bawaKode) props.setProperties(simpan, true);
    lock.releaseLock();
  }
  if (Object.keys(props.getProperties()).length !== Object.keys(simpan).length) {
    Logger.log('⚠️ Properti skrip pusat belum kembali lengkap. Segera jalankan pulihkanPropertiPusat.');
  }

  const t = SpreadsheetApp.openById(file.getId());
  if (t.getId() === SPREADSHEET_ID || t.getId() === sumberId) throw new Error('Salinan gagal dibuat.'); // pengaman

  bukaSemuaKunciSheet_(t);
  const n = kosongkanData_(t);
  aturUlangPengaturan_(t);
  t.getDeveloperMetadata().forEach(function (m) {
    if (m.getKey() === KUNCI_SKRIP || m.getKey() === PENANDA_TEMPLATE) m.remove();
  });
  t.addDeveloperMetadata(PENANDA_TEMPLATE, 'Ya', SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
  SpreadsheetApp.flush();

  // Akses: siapa saja yang punya link boleh MELIHAT (lalu Buat salinan). Bila dilarang kebijakan kantor, coba BAZNAS saja.
  let akses = '';
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); akses = 'Siapa saja yang memiliki link (Pelihat)'; }
  catch (e) {
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); akses = 'hanya akun BAZNAS (kebijakan kantor melarang berbagi ke luar)'; }
    catch (e2) { akses = 'BELUM dibagikan: atur manual lewat tombol Bagikan'; }
  }
  // Dokumen template BAST & Surat Perintah dibagikan sebagai Pelihat agar bisa disalin daerah
  ['TEMPLATE_BAST_ID', 'TEMPLATE_SPPB_ID'].forEach(function (k) {
    const id = String(getSettings_()[k] || SETTING_DEFAULTS[k] || '').match(/[\w-]{25,}/);
    if (!id) return;
    try {
      const f = DriveApp.getFileById(id[0]);
      if (f.getSharingAccess() === DriveApp.Access.PRIVATE) {
        try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
        catch (e) { f.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); }
      }
    } catch (e) { Logger.log('⚠️ ' + k + ' belum bisa dibagikan otomatis: bagikan manual sebagai Pelihat.'); }
  });

  Logger.log('✓ Template dibuat: ' + nama + ' (' + n + ' baris data lama dikosongkan, tidak ikut).');
  Logger.log(bawaKode ? '✓ Seluruh kode Apps Script pusat ikut tersalin (versi ' + BARDANG_VERSI + ').'
    : '⚠️ Proyek pusat tidak menempel di spreadsheet: kode TIDAK ikut. Tempel kode manual di template (Ekstensi → Apps Script).');
  Logger.log('✓ Akses template: ' + akses);
  Logger.log('================ KIRIM KE DAERAH ================');
  Logger.log('Link aplikasi ("Buat salinan"): https://docs.google.com/spreadsheets/d/' + t.getId() + '/copy');
  Logger.log('Link panduan: https://claude.ai/artifact/A599XxixRmpgmB3ob9JmrA');
  Logger.log('(Template untuk dibuka sendiri: ' + t.getUrl() + ' — jangan Jalankan/Terapkan apa pun di sana.)');
}

/** Darurat: kembalikan properti skrip pusat dari cadangan bila buatTemplateDaerah terhenti di tengah jalan (berlaku 6 jam). */
function pulihkanPropertiPusat() {
  const j = CacheService.getScriptCache().get('CADANGAN_PROPERTI');
  if (!j) { Logger.log('Cadangan tidak ditemukan (lebih dari 6 jam, atau tidak pernah dibuat).'); return; }
  const d = JSON.parse(j);
  PropertiesService.getScriptProperties().setProperties(d, false);
  Logger.log('✓ ' + Object.keys(d).length + ' properti skrip dikembalikan.');
}

/* ===================== DI DAERAH ===================== */

/**
 * Memasang BARDANG di spreadsheet SALINAN milik BAZNAS daerah. Jalankan dari Ekstensi → Apps Script di salinan itu.
 * Aman: menolak berjalan di spreadsheet pusat, dan tidak berjalan dua kali di salinan yang sudah terpasang.
 */
function pasangBardangBaru() {
  let ss = null;
  try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { /* proyek berdiri sendiri */ }
  if (!ss) throw new Error('Jalankan dari spreadsheet salinan: buka spreadsheet → Ekstensi → Apps Script → pasangBardangBaru → Run.');
  if (ss.getId() === SPREADSHEET_ID) throw new Error('Ini spreadsheet BARDANG pusat. pasangBardangBaru hanya untuk salinan daerah.');

  let kunci = null, template = false;
  ss.getDeveloperMetadata().forEach(function (m) {
    if (m.getKey() === KUNCI_SKRIP && !kunci) kunci = m.getValue();
    if (m.getKey() === PENANDA_TEMPLATE) template = true;
  });
  if (kunci === ScriptApp.getScriptId() && !template) {
    Logger.log('BARDANG sudah terpasang di spreadsheet ini. Tidak ada yang diubah (data aman).');
    return;
  }

  console.log('Akun pemasang: ' + Session.getEffectiveUser().getEmail());
  // 1. Lepas semua yang terbawa dari asal salinan: properti skrip (ID form, token), trigger, kunci lama
  const props = PropertiesService.getScriptProperties();
  props.deleteAllProperties();
  ScriptApp.getProjectTriggers().forEach(function (tr) { ScriptApp.deleteTrigger(tr); });
  bukaSemuaKunciSheet_(ss);
  const n = kosongkanData_(ss); // salinan dari spreadsheet yang sedang dipakai → datanya milik asal, dikosongkan
  aturUlangPengaturan_(ss);
  // Email yang boleh mengisi form: bawaan = domain kantor pemasang, atau email pemasang sendiri bila memakai Gmail
  const emailSaya = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  const domSaya = emailSaya.split('@')[1] || '';
  const umum = /^(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|ymail)\./.test(domSaya);
  const awalEmail = umum ? emailSaya : (domSaya || 'baznas.go.id');
  const shSet = ss.getSheetByName(SH.SETTING);
  const vSet = shSet.getDataRange().getValues();
  for (let i = 1; i < vSet.length; i++) if (String(vSet[i][0]).trim() === 'DOMAIN_EMAIL') shSet.getRange(i + 1, 2).setValue(awalEmail);
  ss.getDeveloperMetadata().forEach(function (m) {
    if (m.getKey() === KUNCI_SKRIP || m.getKey() === PENANDA_TEMPLATE) m.remove();
  });
  ss.addDeveloperMetadata(KUNCI_SKRIP, ScriptApp.getScriptId(), SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
  SpreadsheetApp.flush();
  ID_SS_ = ss.getId(); SS_ = null; MEMO_ = {};
  console.log('✓ Spreadsheet ini sekarang milik proyek ini sendiri' + (n ? ' (' + n + ' baris data asal dikosongkan)' : '') + '.');

  // 2. Sheet, pengaturan bawaan, dan akun admin pertama (password di log)
  setup();

  // 3. Folder Drive sendiri + salinan template dokumen milik daerah
  const folder = DriveApp.createFolder('BARDANG - ' + ss.getName());
  setSetting_('FOLDER_LAMPIRAN_ID', folder.getId());
  ['TEMPLATE_BAST_ID', 'TEMPLATE_SPPB_ID'].forEach(function (k) {
    const idAsal = String(SETTING_DEFAULTS[k] || '').trim();
    if (!idAsal) return;
    try {
      const salinan = DriveApp.getFileById(idAsal).makeCopy((k === 'TEMPLATE_BAST_ID' ? 'Template BAST' : 'Template Surat Perintah') + ' - ' + ss.getName(), folder);
      setSetting_(k, salinan.getId());
      console.log('✓ ' + k + ': disalin ke Drive Anda (ubah kop/nama di dokumen ini): ' + salinan.getUrl());
    } catch (e) {
      console.log('⚠️ ' + k + ': template asal tidak bisa dibuka. Minta pengembang membagikannya (Pelihat), lalu jalankan pasangBardangBaru lagi, ' +
        'atau isi ID template milik Anda sendiri di Pengaturan aplikasi.');
    }
  });

  // 4. Trigger, kunci sheet, cadangan harian
  try { pasangOtomatis(); } catch (e) { console.log('⚠️ pasangOtomatis: ' + e.message + ' — jalankan pasangOtomatis sekali lagi.'); }

  console.log('================ LANGKAH SELANJUTNYA ================');
  console.log('1. Catat username & password admin di atas.');
  console.log('2. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone within BAZNAS (atau sesuai kebutuhan) → Deploy.');
  console.log('   Link /exec yang muncul adalah link aplikasi BARDANG daerah Anda. Pembaruan berikutnya: Manage deployments → New version.');
  console.log('3. Buka aplikasi → Pengaturan: isi Nama instansi, Email admin, nama penanda tangan, dan format nomor dokumen.');
  console.log('   Email yang boleh mengisi Google Form sekarang: ' + awalEmail + '. Ubah di Pengaturan → "Email / domain yang boleh mengisi',
    'Google Form" (pisahkan koma), mis. gmail.com untuk semua Gmail, atau daftar email petugas satu per satu.');
  console.log('4. Dari aplikasi buat Google Form (titipan & persediaan), lalu jalankan pasangOtomatis sekali lagi.');
}

/* ===================== BANTUAN (dipakai keduanya) ===================== */

/** Kosongkan semua baris data (judul kolom tetap) di semua sheet kecuali PENGATURAN. Tidak pernah menyentuh pusat. */
function kosongkanData_(ss) {
  if (ss.getId() === SPREADSHEET_ID) throw new Error('Pengaman: data BARDANG pusat tidak boleh dikosongkan.');
  let n = 0;
  ss.getSheets().forEach(function (sh) {
    if (sh.getName() === SH.SETTING) return;
    const last = sh.getLastRow();
    if (last > 1) n += last - 1;
    const maks = sh.getMaxRows();
    if (maks > 1) sh.getRange(2, 1, maks - 1, sh.getMaxColumns()).clearContent().clearNote();
    if (maks > 101) sh.deleteRows(102, maks - 101); // sisakan 100 baris kosong
  });
  return n;
}

/** Tulis ulang sheet PENGATURAN: nilai bawaan + pengaturan khusus daerah (tanpa email, folder, nama pejabat pusat). */
function aturUlangPengaturan_(ss) {
  if (ss.getId() === SPREADSHEET_ID) throw new Error('Pengaman: pengaturan BARDANG pusat tidak boleh diubah dari sini.');
  let sh = ss.getSheetByName(SH.SETTING);
  if (!sh) sh = ss.insertSheet(SH.SETTING);
  sh.clearContents();
  const baris = [['Kunci', 'Nilai']];
  Object.keys(SETTING_DEFAULTS).forEach(function (k) {
    const v = Object.prototype.hasOwnProperty.call(PENGATURAN_DAERAH, k) ? PENGATURAN_DAERAH[k] : SETTING_DEFAULTS[k];
    baris.push([k, String(v)]);
  });
  sh.getRange(1, 1, baris.length, 2).setNumberFormat('@').setValues(baris);
}

/** Lepas kunci sheet yang terbawa dari asal (nanti dikunci ulang oleh pasangOtomatis untuk akun daerah). */
function bukaSemuaKunciSheet_(ss) {
  if (ss.getId() === SPREADSHEET_ID) return;
  ss.getSheets().forEach(function (sh) {
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { try { p.remove(); } catch (e) { /* abaikan */ } });
    sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) { try { p.remove(); } catch (e) { /* abaikan */ } });
  });
}
