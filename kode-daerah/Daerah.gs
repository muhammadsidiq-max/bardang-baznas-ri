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
 * Membuat TEMPLATE BERSIH dari BARDANG pusat. Spreadsheet pusat sama sekali tidak diubah:
 * semua pembersihan dilakukan pada salinan baru.
 */
function buatTemplateDaerah() {
  const pusat = ss_(); // memastikan dijalankan dari proyek resmi pusat
  if (pusat.getId() !== SPREADSHEET_ID) throw new Error('buatTemplateDaerah hanya dijalankan dari BARDANG pusat (proyek ini membuka ' + pusat.getId() + ').');

  const nama = 'BARDANG - Template BAZNAS Daerah ' + Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const file = DriveApp.getFileById(SPREADSHEET_ID).makeCopy(nama);
  const t = SpreadsheetApp.openById(file.getId());
  if (t.getId() === SPREADSHEET_ID) throw new Error('Salinan gagal dibuat.'); // pengaman: jangan pernah membersihkan pusat

  bukaSemuaKunciSheet_(t);
  const n = kosongkanData_(t);
  aturUlangPengaturan_(t);
  t.getDeveloperMetadata().forEach(function (m) {
    if (m.getKey() === KUNCI_SKRIP || m.getKey() === PENANDA_TEMPLATE) m.remove();
  });
  t.addDeveloperMetadata(PENANDA_TEMPLATE, 'Ya', SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
  SpreadsheetApp.flush();

  const bound = (function () { try { const a = SpreadsheetApp.getActiveSpreadsheet(); return !!a && a.getId() === SPREADSHEET_ID; } catch (e) { return false; } })();
  Logger.log('✓ Template bersih dibuat: ' + nama + ' (' + n + ' baris data pusat tidak ikut).');
  Logger.log('  Buka template : ' + t.getUrl());
  Logger.log('  Link untuk daerah ("Buat salinan"): https://docs.google.com/spreadsheets/d/' + t.getId() + '/copy');
  Logger.log('LANGKAH BERIKUTNYA DI TEMPLATE (sekali):');
  if (bound) {
    Logger.log('  1. Buka template → Ekstensi → Apps Script → Setelan proyek (ikon gerigi) → Properti skrip:');
    Logger.log('     bila ada isinya, hapus semua (agar token/ID pusat tidak ikut tersalin).');
  } else {
    Logger.log('  1. Proyek pusat tidak menempel di spreadsheet, jadi kode belum ikut. Buka template → Ekstensi → Apps Script,');
    Logger.log('     buat file dengan nama yang sama persis lalu tempel semua kode BARDANG (Code.gs, Daerah.gs, dst.). Simpan.');
  }
  Logger.log('  2. Bagikan template: Bagikan → Akses umum → "BAZNAS" (atau siapa saja dengan link) → Pelihat. JANGAN beri akses Editor.');
  Logger.log('  3. Bagikan juga dokumen template BAST & Surat Perintah sebagai Pelihat agar bisa disalin oleh daerah.');
  Logger.log('  4. Kirim link "Buat salinan" di atas ke BAZNAS daerah, bersama panduan pemasangan.');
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
