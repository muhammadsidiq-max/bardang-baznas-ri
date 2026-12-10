/**
 * ============================================================
 *  BARDANG DAERAH YANG DIKELOLA PUSAT (menu "Daerah")
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Pasang: File > + > Script, beri nama DaerahPusat, tempel isi file ini, Simpan,
 *          lalu Deploy → Manage deployments → pensil → New version → Deploy.
 *
 *  Cara kerja
 *   - Admin BARDANG pusat membuat daerah dari menu Daerah: kode, nama instansi, akun Admin daerah,
 *     password sementara, dan email admin daerah.
 *   - Setiap daerah mendapat SPREADSHEET DATA SENDIRI dan FOLDER DRIVE SENDIRI (dibuat otomatis di folder
 *     "BARDANG Daerah" milik akun pusat). Data, akun, dan pengaturan daerah terpisah dari pusat dan daerah lain.
 *   - Link aplikasi SAMA dengan pusat. Akun daerah masuk dengan username-nya; aplikasi otomatis membuka data daerahnya.
 *     Halaman tanpa login (formulir, serah terima, dashboard) memakai link ?d=<kode daerah>.
 *   - Kode program, format nomor BAST, dan template dokumen SAMA dengan pusat, jadi daerah selalu ikut versi terbaru.
 *   - Aplikasi pusat tidak menampilkan isi data daerah. (Catatan: file spreadsheet daerah tetap tersimpan di
 *     Google Drive akun pusat, karena dibuat oleh skrip pusat.)
 *   - Nonaktifkan = semua akun daerah itu langsung keluar dan tidak bisa masuk; data tetap utuh. Aktifkan lagi kapan saja.
 *
 *  Cara lama ("Buat salinan" lewat Daerah.gs) tetap bisa dipakai bila daerah ingin memegang sendiri kode & datanya.
 */

const DAERAH_SHEET = 'DAERAH';
const DAERAH_HEADERS = ['Kode', 'Nama Instansi', 'Spreadsheet ID', 'Folder ID', 'Admin', 'Email Admin', 'Status',
  'Dibuat Pada', 'Dibuat Oleh', 'Diubah Pada', 'Diubah Oleh'];
const DAERAH_AKUN_SHEET = 'DAERAH_AKUN';           // username akun daerah → kode daerah (untuk login)
const DAERAH_AKUN_HEADERS = ['Username', 'Kode Daerah', 'Dicatat Pada'];
const DAERAH_FOLDER = 'BARDANG Daerah';
const DAERAH_CACHE = 600;                           // detik

/* ===================== SPREADSHEET PUSAT (daftar daerah) ===================== */
let SS_PUSAT_ = null;
/** Spreadsheet pusat, walaupun panggilan ini sedang membuka data daerah. */
function ssPusat_() {
  if (!pusatInduk_()) throw new Error('Fitur Daerah hanya tersedia di BARDANG pusat.');
  if (!daerahAktif_()) return ss_();
  if (!SS_PUSAT_) {
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    jagaSkripResmi_(ss);
    if (ss.getDeveloperMetadata().some(function (m) { return m.getKey() === PENANDA_DAERAH; })) pelanggaran_('spreadsheet pusat membawa penanda daerah');
    SS_PUSAT_ = ss;
  }
  return SS_PUSAT_;
}

function sheetPusat_(nama, headers) {
  const ss = ssPusat_();
  let sh = ss.getSheetByName(nama);
  if (sh) return sh;
  try { sh = ss.insertSheet(nama); }
  catch (e) { sh = ss.getSheetByName(nama); if (sh) return sh; throw e; }
  sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#E3EFE8');
  sh.setFrozenRows(1);
  return sh;
}

function normKode_(v) { return String(v || '').trim().toLowerCase(); }

/** Semua daerah dari sheet DAERAH di spreadsheet pusat. */
function bacaDaerah_() {
  const v = sheetPusat_(DAERAH_SHEET, DAERAH_HEADERS).getDataRange().getValues();
  const ix = idx_(v[0] || []);
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const kode = normKode_(get_(r, ix, 'Kode'));
    if (!kode) continue;
    out.push({
      _row: i + 1, kode: kode, nama: String(get_(r, ix, 'Nama Instansi') || ''), ssId: String(get_(r, ix, 'Spreadsheet ID') || ''),
      folderId: String(get_(r, ix, 'Folder ID') || ''), admin: String(get_(r, ix, 'Admin') || '').toLowerCase(),
      email: String(get_(r, ix, 'Email Admin') || ''), aktif: String(get_(r, ix, 'Status') || '') !== 'Nonaktif',
      dibuat: metaStr_(get_(r, ix, 'Dibuat Pada')), oleh: String(get_(r, ix, 'Dibuat Oleh') || ''),
      diubah: metaStr_(get_(r, ix, 'Diubah Pada')), diubahOleh: String(get_(r, ix, 'Diubah Oleh') || '')
    });
  }
  return out;
}

/** Info satu daerah (disimpan sementara 10 menit agar setiap panggilan tetap cepat). */
function daerahInfo_(kode) {
  kode = normKode_(kode);
  if (!/^[a-z0-9-]{2,20}$/.test(kode)) return null;
  const cache = CacheService.getScriptCache();
  const c = cache.get('daerah_' + kode);
  if (c) { try { return JSON.parse(c); } catch (e) { /* baca ulang */ } }
  const semua = bacaDaerah_();
  const d = semua.filter(function (x) { return x.kode === kode; })[0];
  // Pengaman: spreadsheet daerah tidak boleh spreadsheet pusat, dan tidak boleh dipakai bersama daerah lain
  if (d && (!d.ssId || d.ssId === SPREADSHEET_ID || semua.some(function (x) { return x.kode !== d.kode && x.ssId === d.ssId; }))) {
    pelanggaran_('daftar DAERAH untuk ' + kode + ' menunjuk spreadsheet pusat atau spreadsheet daerah lain');
  }
  const info = d ? { kode: d.kode, nama: d.nama, ssId: d.ssId, aktif: d.aktif } : { kode: kode, tidakAda: true };
  cache.put('daerah_' + kode, JSON.stringify(info), DAERAH_CACHE);
  return info.tidakAda ? null : info;
}

/** Buka data daerah untuk panggilan ini. Ditolak bila daerah tidak ada atau sedang dinonaktifkan. */
function pakaiDaerah_(kode) {
  kode = normKode_(kode);
  if (!kode) { kembaliPusat_(); return; }
  if (!pusatInduk_()) return; // salinan daerah buatan "Buat salinan": tidak mengenal daerah lain
  if (daerahAktif_() === kode) return;
  kembaliPusat_();
  const d = daerahInfo_(kode);
  if (!d || !d.ssId) throw new Error('BARDANG daerah "' + kode + '" tidak ditemukan. Periksa link dari admin gudang.');
  if (!d.aktif) throw new Error('BARDANG ' + (d.nama || kode) + ' sedang dinonaktifkan oleh pusat. Hubungi Admin BARDANG pusat.');
  aturTenant_(d.kode, d.ssId);
}

/* ===================== AKUN DAERAH (untuk login dari satu halaman) ===================== */
function bacaAkunDaerah_() {
  const v = sheetPusat_(DAERAH_AKUN_SHEET, DAERAH_AKUN_HEADERS).getDataRange().getValues();
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const u = String(v[i][0] || '').trim().toLowerCase();
    if (u) out.push({ _row: i + 1, username: u, kode: normKode_(v[i][1]) });
  }
  return out;
}

/** Kode daerah pemilik username ('' bila bukan akun daerah). */
function cariAkunDaerah_(username) {
  username = String(username || '').trim().toLowerCase();
  if (!username) return '';
  try { if (!pusatInduk_()) return ''; } catch (e) { return ''; }
  const cache = CacheService.getScriptCache();
  const c = cache.get('akund_' + username);
  if (c !== null) return c === '-' ? '' : c;
  const a = bacaAkunDaerah_().filter(function (x) { return x.username === username; })[0];
  cache.put('akund_' + username, a ? a.kode : '-', DAERAH_CACHE);
  return a ? a.kode : '';
}

function catatAkunDaerah_(username, kode) {
  username = String(username || '').trim().toLowerCase();
  if (!username || !kode) return;
  const sh = sheetPusat_(DAERAH_AKUN_SHEET, DAERAH_AKUN_HEADERS);
  if (!bacaAkunDaerah_().some(function (x) { return x.username === username; })) sh.appendRow([username, normKode_(kode), new Date()]);
  CacheService.getScriptCache().remove('akund_' + username);
}

function hapusAkunDaerah_(username) {
  username = String(username || '').trim().toLowerCase();
  const sh = sheetPusat_(DAERAH_AKUN_SHEET, DAERAH_AKUN_HEADERS);
  bacaAkunDaerah_().filter(function (x) { return x.username === username; }).reverse().forEach(function (x) { sh.deleteRow(x._row); });
  CacheService.getScriptCache().remove('akund_' + username);
}

/** true bila username sudah dipakai akun pusat atau akun daerah mana pun. */
function usernameDipakai_(username) {
  username = String(username || '').trim().toLowerCase();
  if (!username) return false;
  try { if (!pusatInduk_()) return false; } catch (e) { return false; }
  if (bacaAkunDaerah_().some(function (x) { return x.username === username; })) return true;
  const sh = ssPusat_().getSheetByName(SH.USERS);
  if (!sh) return false;
  return sh.getDataRange().getValues().slice(1).some(function (r) { return String(r[0] || '').trim().toLowerCase() === username; });
}

/* ===================== MENU DAERAH (Admin pusat) ===================== */
function wajibAdminPusat_(user) {
  if (!user || user.role !== 'Admin' || user.daerah || daerahAktif_() || !bardangPusat_()) {
    throw new Error('Menu Daerah hanya untuk Admin BARDANG pusat.');
  }
}

/** Link aplikasi & empat link formulir untuk satu daerah. */
function linkDaerah_(kode) {
  let base = '';
  try { base = ScriptApp.getService().getUrl() || ''; } catch (e) { base = ''; }
  const q = '?d=' + encodeURIComponent(kode);
  const f = typeof FORMULIR_WEB !== 'undefined' ? FORMULIR_WEB : {};
  return {
    aplikasi: base,
    publik: base ? base + q : '',
    formulir: Object.keys(f).map(function (j) {
      return { jenis: j, judul: f[j].judulPendek || f[j].judul, url: base ? base + '?formulir=' + j + '&d=' + encodeURIComponent(kode) : '' };
    })
  };
}

function daerahList_(user) {
  wajibAdminPusat_(user);
  return {
    items: bacaDaerah_().map(function (d) {
      const pw = pwSementara_(d.kode);
      return { kode: d.kode, nama: d.nama, admin: d.admin, email: d.email, aktif: d.aktif, dibuat: d.dibuat, oleh: d.oleh,
        diubah: d.diubah, diubahOleh: d.diubahOleh, link: linkDaerah_(d.kode),
        // Password sementara hanya tersimpan sampai Admin daerah menggantinya sendiri
        password: pw && pw.u === d.admin ? pw.p : '', passwordStatus: pw && pw.u === d.admin ? 'sementara' : 'diganti',
        spreadsheet: d.ssId ? 'https://docs.google.com/spreadsheets/d/' + d.ssId + '/edit' : '',
        folder: d.folderId ? 'https://drive.google.com/drive/folders/' + d.folderId : '',
        bagikan: statusBagikan_(d.kode) };
    }).sort(function (a, b) { return String(b.dibuat).localeCompare(String(a.dibuat)); }),
    formulirSiap: typeof FORMULIR_WEB !== 'undefined'
  };
}

/** Folder "BARDANG Daerah" di dalam folder lampiran pusat. */
function folderDaerahInduk_() {
  const parent = lampiranFolder_();
  const it = parent.getFoldersByName(DAERAH_FOLDER);
  return it.hasNext() ? it.next() : parent.createFolder(DAERAH_FOLDER);
}

/** Email/domain yang boleh mengisi formulir daerah: domain kantor email admin, atau email itu sendiri bila Gmail dsb. */
function domainAwalDaerah_(email) {
  const dom = String(email).split('@')[1] || '';
  const umum = /^(gmail|googlemail|yahoo|outlook|hotmail|live|icloud|ymail)\./.test(dom);
  return umum || !dom ? String(email) : dom;
}

/**
 * Buat BARDANG daerah baru: spreadsheet data + folder Drive sendiri, sheet & pengaturan bawaan, akun Admin daerah.
 * p = { kode, nama, username, password, email }
 */
function daerahBuat_(user, p) {
  wajibAdminPusat_(user);
  const kode = normKode_(p.kode);
  if (!/^[a-z0-9][a-z0-9-]{1,19}$/.test(kode)) throw new Error('Kode daerah 2–20 karakter: huruf kecil, angka, atau strip (mis. jabar, kab-bogor).');
  const nama = String(p.nama || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (nama.length < 3) throw new Error('Nama instansi wajib diisi (mis. BAZNAS Provinsi Jawa Barat).');
  const username = String(p.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username Admin daerah 3–30 karakter: huruf kecil, angka, titik, strip, garis bawah (mis. admin.' + kode + ').');
  const password = String(p.password || '');
  cekKekuatanPassword_(password, username);
  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) throw new Error('Email admin daerah wajib diisi dengan benar. Pemberitahuan isian formulir & dokumen dikirim ke email ini.');

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    if (bacaDaerah_().some(function (d) { return d.kode === kode; })) throw new Error('Kode daerah "' + kode + '" sudah dipakai.');
    if (usernameDipakai_(username)) throw new Error('Username "' + username + '" sudah dipakai di BARDANG pusat atau daerah lain.');
    const pusat = getSettings_(); // format nomor & template dokumen sama dengan pusat
    const judul = 'BARDANG - ' + nama + ' (' + kode + ')';

    // 1. Folder & spreadsheet data milik daerah
    const folder = folderDaerahInduk_().createFolder(judul);
    const ss = SpreadsheetApp.create(judul);
    DriveApp.getFileById(ss.getId()).moveTo(folder);
    ss.setSpreadsheetTimeZone(ZONA_WAKTU);
    ss.addDeveloperMetadata(KUNCI_SKRIP, ScriptApp.getScriptId(), SpreadsheetApp.DeveloperMetadataVisibility.DOCUMENT);
    // Penanda milik daerah ini: PROJECT = hanya terlihat oleh skrip BARDANG, tidak bisa diubah daerah walau spreadsheet dibagikan
    ss.addDeveloperMetadata(PENANDA_DAERAH, kode, SpreadsheetApp.DeveloperMetadataVisibility.PROJECT);
    try { DriveApp.getFileById(ss.getId()).setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (e) { /* bawaan sudah pribadi */ }
    const shU = ss.getSheets()[0];
    shU.setName(SH.USERS);
    const salt = Utilities.getUuid();
    shU.getRange(1, 1, 2, USER_HEADERS.length).setValues([USER_HEADERS,
      [username, 'Admin ' + nama, 'Admin', true, salt, hashPassword_(salt, password), new Date()]]);
    SpreadsheetApp.flush();

    // 2. Sheet & pengaturan bawaan, di spreadsheet daerah
    aturTenant_(kode, ss.getId());
    try {
      setup();
      const isi = {
        INSTANSI: nama, EMAIL_ADMIN: email, FOLDER_LAMPIRAN_ID: folder.getId(), DOMAIN_EMAIL: '*', // semua email (Gmail dll.) boleh mengisi formulir daerah
        QC_EMAIL_INFO: '', SERAH_AKTIF: 'Tidak',
        TTD1_NAMA: '', TTD1_JABATAN: '', TTD2_NAMA: '', TTD2_JABATAN: '', TTD3_NAMA: '', TTD3_JABATAN: ''
      };
      ['BAST_PREFIX', 'KODE_NP_MASUK', 'KODE_NP_KELUAR', 'NO_KELUAR_FORMAT', 'NO_MASUK_FORMAT', 'TEMPLATE_BAST_ID', 'TEMPLATE_SPPB_ID',
        'ADZAN_FILE_ID', 'ADZAN_SUBUH_FILE_ID', 'TTD1_LABEL', 'TTD2_LABEL', 'TTD3_LABEL'].forEach(function (k) { isi[k] = pusat[k] || SETTING_DEFAULTS[k] || ''; });
      Object.keys(isi).forEach(function (k) { setSetting_(k, isi[k]); });
      log_({ username: user.username }, 'DAERAH DIBUAT', 'daerah', 'oleh pusat — admin ' + username);
    } finally { kembaliPusat_(); }

    // 3. Catat di pusat
    const now = new Date();
    sheetPusat_(DAERAH_SHEET, DAERAH_HEADERS).appendRow([kode, safe_(nama), ss.getId(), folder.getId(), username, email, 'Aktif', now, user.username, '', '']);
    catatAkunDaerah_(username, kode);
    simpanPwSementara_(kode, username, password);
    CacheService.getScriptCache().remove('daerah_' + kode);
    log_(user, 'TAMBAH DAERAH', 'daerah', kode + ' — ' + nama + ' (admin ' + username + ')');
    // Spreadsheet & folder langsung dibagikan ke email admin daerah (gagal = bisa diulang dari tombol di kartu daerah)
    try { bagikanDaerah_({ kode: kode, ssId: ss.getId(), folderId: folder.getId(), email: email }); } catch (eB) { /* dicatat di status bagikan */ }
    pasangTriggerHarianDaerah_();
    if (typeof pasangTriggerAntrianIsian_ === 'function') pasangTriggerAntrianIsian_();
  } finally { lock.releaseLock(); }
  return daerahList_(user);
}

/** Aktifkan / nonaktifkan daerah. Nonaktif: akun daerah langsung keluar, link formulir ditolak; data tetap utuh. */
function daerahStatus_(user, p) {
  wajibAdminPusat_(user);
  const kode = normKode_(p.kode);
  const aktif = !!p.aktif;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const d = bacaDaerah_().filter(function (x) { return x.kode === kode; })[0];
    if (!d) throw new Error('Daerah tidak ditemukan.');
    const sh = sheetPusat_(DAERAH_SHEET, DAERAH_HEADERS);
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
    const set = function (label, val) { const c = head.indexOf(label); if (c >= 0) sh.getRange(d._row, c + 1).setValue(val); };
    set('Status', aktif ? 'Aktif' : 'Nonaktif');
    set('Diubah Pada', new Date());
    set('Diubah Oleh', user.username);
    CacheService.getScriptCache().remove('daerah_' + kode);
    log_(user, aktif ? 'AKTIFKAN DAERAH' : 'NONAKTIFKAN DAERAH', 'daerah', kode + ' — ' + d.nama);
  } finally { lock.releaseLock(); }
  return daerahList_(user);
}

/** Atur ulang password Admin daerah (mis. lupa password). Akun dibuat lagi bila sudah terhapus. */
function daerahResetAdmin_(user, p) {
  wajibAdminPusat_(user);
  const kode = normKode_(p.kode);
  const d = bacaDaerah_().filter(function (x) { return x.kode === kode; })[0];
  if (!d) throw new Error('Daerah tidak ditemukan.');
  const password = String(p.password || '');
  cekKekuatanPassword_(password, d.admin);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    aturTenant_(d.kode, d.ssId);
    try {
      const sh = sheet_(SH.USERS);
      const salt = Utilities.getUuid();
      const u = readUsers_().filter(function (x) { return x.username === d.admin; })[0];
      if (u) sh.getRange(u._row, 3, 1, 4).setValues([['Admin', true, salt, hashPassword_(salt, password)]]);
      else sh.appendRow([d.admin, 'Admin ' + d.nama, 'Admin', true, salt, hashPassword_(salt, password), new Date()]);
      log_({ username: user.username }, 'RESET PASSWORD', 'users', d.admin + ' (oleh Admin pusat)');
    } finally { kembaliPusat_(); }
    catatAkunDaerah_(d.admin, d.kode);
    simpanPwSementara_(d.kode, d.admin, password);
    const cache = CacheService.getScriptCache();
    cache.remove('fail_' + d.admin);
    cache.remove('blok_' + d.admin);
    cache.put('akun_' + d.admin, JSON.stringify({ role: 'Admin', nama: 'Admin ' + d.nama }), SESSION_TTL);
    log_(user, 'RESET ADMIN DAERAH', 'daerah', kode + ' — ' + d.admin);
  } finally { lock.releaseLock(); }
  return true;
}

function apiDaerah_(user, action, p) {
  switch (action) {
    case 'daerahList': return { data: daerahList_(user) };
    case 'daerahBuat': return { data: daerahBuat_(user, p) };
    case 'daerahStatus': return { data: daerahStatus_(user, p) };
    case 'daerahResetAdmin': return { data: daerahResetAdmin_(user, p) };
    case 'daerahPdf': return { data: daerahPdf_(user, p) };
    case 'daerahBagikan': {
      wajibAdminPusat_(user);
      const d = bacaDaerah_().filter(function (x) { return x.kode === normKode_(p.kode); })[0];
      if (!d) throw new Error('Daerah tidak ditemukan.');
      bagikanDaerah_(d);
      log_(user, 'BAGIKAN DAERAH', 'daerah', d.kode + ' — ' + JSON.stringify(statusBagikan_(d.kode)));
      return { data: daerahList_(user) };
    }
    case 'templateInfo': return { data: templateInfo_(user) };
    case 'templateSalin': return { data: templateSalin_(user, p) };
    case 'templatePusat': return { data: templatePusat_(user, p) };
    default: return null;
  }
}

/* ===================== PASSWORD SEMENTARA & PDF AKSES ===================== */
/*
 * Password sementara Admin daerah disimpan di Script Properties (tidak di sheet, tidak terlihat daerah) HANYA sampai
 * Admin daerah menggantinya sendiri. Setelah diganti, pusat tidak bisa melihat password daerah lagi (pakai Reset bila lupa).
 */
function simpanPwSementara_(kode, username, pw) {
  PropertiesService.getScriptProperties().setProperty('DAERAH_PW_' + normKode_(kode), JSON.stringify({ u: username, p: pw, t: Date.now() }));
}
function pwSementara_(kode) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('DAERAH_PW_' + normKode_(kode)) || 'null'); } catch (e) { return null; }
}
/** Dipanggil saat akun daerah mengganti password: password sementara di pusat dihapus. */
function lupakanPwSementara_(kode, username) {
  const x = pwSementara_(kode);
  if (x && x.u === String(username || '').toLowerCase()) PropertiesService.getScriptProperties().deleteProperty('DAERAH_PW_' + normKode_(kode));
}

/** PDF "Akses BARDANG" untuk dikirim ke daerah: link, username, password sementara, link formulir, langkah awal. */
function daerahPdf_(user, p) {
  wajibAdminPusat_(user);
  const d = bacaDaerah_().filter(function (x) { return x.kode === normKode_(p.kode); })[0];
  if (!d) throw new Error('Daerah tidak ditemukan.');
  const L = linkDaerah_(d.kode);
  const pw = pwSementara_(d.kode);
  const e = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  const baris = function (k, v, link) {
    return '<tr><td class="k">' + e(k) + '</td><td>' + (link ? '<a href="' + e(v) + '">' + e(v) + '</a>' : e(v)) + '</td></tr>';
  };
  const html = '<html><head><meta charset="utf-8"><style>' +
    '@page{size:A4;margin:16mm 18mm}body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#17211C;line-height:1.45}' +
    '.kop{background:#0E4D36;color:#fff;padding:14px 18px;border-radius:8px}.kop b{font-size:16pt;letter-spacing:2px}.kop div{color:#F4C430;font-weight:bold;font-size:10pt}' +
    'h2{font-size:12.5pt;color:#0B5239;margin:18px 0 6px;border-bottom:1px solid #CFE3D7;padding-bottom:3px}table{width:100%;border-collapse:collapse}' +
    'td{padding:5px 6px;border-bottom:1px solid #E8ECE8;vertical-align:top;word-break:break-all}td.k{width:34%;color:#5C6A63;word-break:normal}' +
    '.pw{font-family:Courier New,monospace;font-size:13pt;font-weight:bold;letter-spacing:1px}.peringatan{background:#FBEFD6;color:#8F5C0C;padding:8px 10px;border-radius:6px;margin-top:8px}' +
    'ol{margin:4px 0 0;padding-left:18px}li{margin:3px 0}.kaki{margin-top:22px;font-size:8.5pt;color:#5C6A63}' +
    '</style></head><body>' +
    '<div class="kop"><b>BARDANG</b><div>Sistem Informasi Barang dan Administrasi Gudang</div></div>' +
    '<h2>Akses aplikasi ' + e(d.nama) + '</h2><table>' +
    baris('Nama instansi', d.nama) + baris('Kode daerah', d.kode) + baris('Link aplikasi', L.aplikasi, true) +
    baris('Username Admin', d.admin) +
    '<tr><td class="k">Password sementara</td><td>' + (pw && pw.u === d.admin ? '<span class="pw">' + e(pw.p) + '</span>'
      : 'Sudah diganti oleh Admin daerah. Bila lupa, minta pusat melakukan Reset password.') + '</td></tr>' +
    baris('Email admin daerah', d.email) +
    baris('Spreadsheet data daerah', 'https://docs.google.com/spreadsheets/d/' + d.ssId + '/edit', true) +
    (d.folderId ? baris('Folder Drive daerah (lampiran & PDF)', 'https://drive.google.com/drive/folders/' + d.folderId, true) : '') + '</table>' +
    '<p style="font-size:9.5pt;color:#5C6A63;margin:6px 0 0">Spreadsheet & folder dibagikan ke email admin daerah. Buka dengan akun Google email tersebut. ' +
    'Ubah data lewat aplikasi; mengubah langsung di spreadsheet (menghapus kolom/sheet) bisa membuat aplikasi daerah berhenti.</p>' +
    '<div class="peringatan">Rahasiakan password ini. Saat pertama masuk, aplikasi meminta Anda menggantinya dengan password sendiri.</div>' +
    '<h2>Link untuk pegawai / pengisi (tanpa login)</h2><table>' + baris('Halaman depan gudang', L.publik, true) +
    L.formulir.map(function (f) { return baris(f.judul, f.url, true); }).join('') + '</table>' +
    '<h2>Langkah awal Admin daerah</h2><ol>' +
    '<li>Buka link aplikasi, masuk dengan username dan password sementara di atas, lalu buat password baru.</li>' +
    '<li>Menu <b>Pengaturan</b>: isi nama penanda tangan dan email notifikasi admin, dan bila perlu ubah kode nomor BAST. Formulir daerah bisa diisi dengan email apa pun (Gmail, dll.).</li>' +
    '<li>Menu <b>Pengaturan → Dokumen daerah</b>: buat salinan template BAST / Surat Perintah bila kop atau isinya perlu disesuaikan.</li>' +
    '<li>Menu <b>Isian Formulir → Atur formulir</b>: sesuaikan pertanyaan, pilihan (mis. lokasi gudang, divisi), dan tambahkan pertanyaan sendiri.</li>' +
    '<li>Menu <b>Pengguna</b>: tambahkan akun petugas gudang daerah.</li>' +
    '<li>Bagikan link formulir di atas ke pegawai yang menyerahkan / mengambil barang.</li></ol>' +
    '<p class="kaki">Data ' + e(d.nama) + ' tersimpan terpisah dari BARDANG pusat dan daerah lain. Dokumen dibuat ' +
    Utilities.formatDate(new Date(), tz_(), 'dd/MM/yyyy HH:mm') + ' WIB oleh ' + e(user.nama || user.username) + '.<br>' + e(APP_CREDIT) + '</p>' +
    '</body></html>';
  const nama = ('Akses BARDANG - ' + d.nama + ' (' + d.kode + ').pdf').replace(/[\\\/:*?"<>|]/g, '_');
  const blob = HtmlService.createHtmlOutput(html).getBlob().getAs('application/pdf');
  log_(user, 'PDF AKSES DAERAH', 'daerah', d.kode);
  return { name: nama, data: Utilities.base64Encode(blob.getBytes()) };
}

/* ===================== SPREADSHEET & FOLDER UNTUK DAERAH ===================== */
/**
 * Bagikan spreadsheet data daerah (Editor) dan folder Drive daerah (Pelihat) ke email admin daerah
 * (email saat dibuat + Email notifikasi admin di Pengaturan daerah). Setiap sheet diberi peringatan
 * "ubah lewat aplikasi" agar tidak terubah tanpa sengaja. Hasil disimpan untuk ditampilkan di kartu daerah.
 */
function bagikanDaerah_(d) {
  let emails = String(d.email || '').split(/[,;\s]+/);
  try {
    aturTenant_(d.kode, d.ssId);
    emails = emails.concat(String(getSettings_().EMAIL_ADMIN || '').split(/[,;\s]+/));
    ss_().getSheets().forEach(function (sh) {
      try {
        const ada = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0];
        const p = ada || sh.protect();
        p.setDescription('Data BARDANG ' + d.kode + ': ubah lewat aplikasi BARDANG, bukan langsung di sheet.');
        p.setWarningOnly(true);
      } catch (e) { /* lanjut sheet lain */ }
    });
  } finally { kembaliPusat_(); }
  emails = emails.map(function (x) { return String(x || '').trim().toLowerCase(); })
    .filter(function (x, i, a) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x) && a.indexOf(x) === i; });
  const ok = [], gagal = [];
  const file = DriveApp.getFileById(d.ssId);
  let folder = null;
  try { if (d.folderId) folder = DriveApp.getFolderById(d.folderId); } catch (e) { folder = null; }
  emails.forEach(function (em) {
    try {
      file.addEditor(em);
      if (folder) { try { folder.addViewer(em); } catch (eF) { /* spreadsheet tetap dibagikan */ } }
      ok.push(em);
    } catch (e) { gagal.push(em + ' (' + (e && e.message ? e.message : e) + ')'); }
  });
  const st = { ok: ok, gagal: gagal, t: Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm') };
  PropertiesService.getScriptProperties().setProperty('DAERAH_BAGI_' + normKode_(d.kode), JSON.stringify(st));
  return st;
}

function statusBagikan_(kode) {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('DAERAH_BAGI_' + normKode_(kode)) || 'null'); } catch (e) { return null; }
}

/* ===================== DOKUMEN (TEMPLATE) MILIK DAERAH ===================== */
/*
 * Daerah memakai template BAST & Surat Perintah pusat. Admin daerah bisa membuat SALINAN template ke folder daerahnya
 * (akses edit diberikan ke email admin daerah), lalu mengubah kop / kalimatnya di Google Dokumen.
 * Pengaman: daerah hanya boleh memakai template pusat atau file yang ada di folder daerahnya sendiri.
 */
function wajibAdminDaerah_(user) {
  if (!user || user.role !== 'Admin' || !daerahAktif_()) throw new Error('Hanya untuk Admin BARDANG daerah.');
}

/** Nilai pengaturan di spreadsheet PUSAT (walaupun panggilan ini membuka data daerah). */
function settingPusat_(key) {
  const sh = ssPusat_().getSheetByName(SH.SETTING);
  let v = '';
  if (sh) sh.getDataRange().getValues().slice(1).forEach(function (r) { if (String(r[0]).trim() === key) v = String(r[1]); });
  return v || String(SETTING_DEFAULTS[key] || '');
}

/** true bila file ada langsung di folder lampiran daerah yang sedang dibuka. */
function fileDiFolderDaerah_(id) {
  const fid = idDrive_(getSettings_().FOLDER_LAMPIRAN_ID);
  if (!id || !fid) return false;
  try {
    const it = DriveApp.getFileById(id).getParents();
    while (it.hasNext()) if (it.next().getId() === fid) return true;
  } catch (e) { return false; }
  return false;
}

/** Boleh dipakai sebagai template oleh daerah? (template pusat, atau salinan di folder daerah) */
function templateBolehDaerah_(key, nilai) {
  if (!String(nilai || '').trim()) return true; // kosong = cadangan HTML bawaan
  const id = idDrive_(nilai);
  if (!id) return false;
  return id === idDrive_(settingPusat_(key)) || id === idDrive_(SETTING_DEFAULTS[key]) || fileDiFolderDaerah_(id);
}

function templateInfo_(user) {
  wajibAdminDaerah_(user);
  const st = getSettings_();
  const satu = function (key) {
    const id = idDrive_(st[key]);
    return { id: id, url: id ? 'https://docs.google.com/document/d/' + id + '/edit' : '', milikDaerah: !!id && fileDiFolderDaerah_(id) };
  };
  const fid = idDrive_(st.FOLDER_LAMPIRAN_ID);
  return { bast: satu('TEMPLATE_BAST_ID'), sppb: satu('TEMPLATE_SPPB_ID'), email: st.EMAIL_ADMIN || '',
    spreadsheet: ss_().getUrl(), folder: fid ? 'https://drive.google.com/drive/folders/' + fid : '' };
}

function templateSalin_(user, p) {
  wajibAdminDaerah_(user);
  const jenis = p.jenis === 'sppb' ? 'sppb' : 'bast';
  const key = jenis === 'sppb' ? 'TEMPLATE_SPPB_ID' : 'TEMPLATE_BAST_ID';
  const st = getSettings_();
  const asal = idDrive_(st[key]) || idDrive_(settingPusat_(key));
  if (!asal) throw new Error('Template pusat belum diatur. Hubungi Admin BARDANG pusat.');
  const pesan = [];
  if (!fileDiFolderDaerah_(asal)) {
    const folder = DriveApp.getFolderById(idDrive_(st.FOLDER_LAMPIRAN_ID));
    const copy = DriveApp.getFileById(asal).makeCopy((jenis === 'sppb' ? 'Template Surat Perintah - ' : 'Template BAST - ') + (st.INSTANSI || daerahAktif_()), folder);
    String(st.EMAIL_ADMIN || '').split(/[,;\s]+/).filter(String).forEach(function (em) {
      try { copy.addEditor(em); } catch (e) { pesan.push('Akses edit untuk ' + em + ' belum bisa diberikan (' + (e && e.message ? e.message : e) + ').'); }
    });
    setSetting_(key, copy.getId());
    log_(user, 'SALIN TEMPLATE', 'pengaturan', key + ' → ' + copy.getId());
  }
  const out = templateInfo_(user);
  out.pesan = pesan;
  return out;
}

function templatePusat_(user, p) {
  wajibAdminDaerah_(user);
  const key = p.jenis === 'sppb' ? 'TEMPLATE_SPPB_ID' : 'TEMPLATE_BAST_ID';
  setSetting_(key, settingPusat_(key));
  log_(user, 'TEMPLATE PUSAT', 'pengaturan', key);
  return templateInfo_(user);
}

/* ===================== PEMERIKSAAN HARIAN SETIAP DAERAH ===================== */
/**
 * Dipanggil otomatis setiap 2 jam (dipasang saat daerah pertama dibuat). Setiap daerah aktif diproses sekali sehari:
 * kode barcode, serah terima (bila dinyalakan daerah), info QC harian ke email admin daerah, dan cadangan data harian.
 * Daerah yang belum sempat (batas waktu 6 menit) dikerjakan pada putaran berikutnya.
 */
function harianDaerah() {
  if (!pusatInduk_()) return;
  const mulai = Date.now();
  const props = PropertiesService.getScriptProperties();
  const hariIni = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const jam = Number(Utilities.formatDate(new Date(), tz_(), 'H'));
  if (jam < 6) return; // mulai pagi hari
  const daftar = bacaDaerah_().filter(function (d) { return d.aktif && d.ssId; });
  const hasil = [];
  daftar.forEach(function (d) {
    if (Date.now() - mulai > 4 * 60 * 1000) return;
    const key = 'HARIAN_DAERAH_' + d.kode;
    if (props.getProperty(key) === hariIni) return;
    props.setProperty(key, hariIni);
    const catat = [];
    const langkah = function (judul, fn) {
      try { const r = fn(); if (r) catat.push(judul + ': ' + r); }
      catch (e) { catat.push(judul + ' GAGAL: ' + (e && e.message ? e.message : e)); }
    };
    try {
      aturTenant_(d.kode, d.ssId);
      langkah('barcode', function () { return typeof pastikanBarcode_ === 'function' ? String(pastikanBarcode_()) : ''; });
      langkah('serah terima', function () { return typeof cekSerahTerima === 'function' && serahAktif_() ? cekSerahTerima() : ''; });
      langkah('info QC', function () {
        const st = getSettings_();
        if (typeof kirimInfoQC_ !== 'function' || !String(st.EMAIL_ADMIN || '').trim()) return '';
        if (String(st.QC_NOTIF_AKTIF || 'Ya').toLowerCase() !== 'ya') return '';
        // Penanda "sudah terkirim hari ini" milik pusat dikembalikan, agar info QC pusat tetap terkirim
        const kunci = typeof QC_PROP_KIRIM !== 'undefined' ? QC_PROP_KIRIM : '';
        const lama = kunci ? props.getProperty(kunci) : null;
        try { return kirimInfoQC_(true); }
        finally { if (kunci) { if (lama === null) props.deleteProperty(kunci); else props.setProperty(kunci, lama); } }
      });
      langkah('cadangan', function () { return typeof cadangkanData === 'function' ? cadangkanData() : ''; });
      log_({ username: 'sistem' }, 'HARIAN DAERAH', 'sistem', catat.join(' | ').slice(0, 1500));
    } catch (e) {
      catat.push('GAGAL: ' + (e && e.message ? e.message : e));
    } finally { kembaliPusat_(); }
    hasil.push(d.kode + ' — ' + (catat.join(' | ') || 'ok'));
  });
  if (hasil.length) Logger.log(hasil.join('\n'));
}

/** Pasang trigger harianDaerah (setiap 2 jam) bila belum ada. Aman dipanggil berulang. */
function pasangTriggerHarianDaerah_() {
  const ada = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'harianDaerah'; });
  if (!ada) ScriptApp.newTrigger('harianDaerah').timeBased().everyHours(2).create();
}

/**
 * Jalankan dari editor (pilih cekPemisahanData lalu Run) untuk memeriksa bahwa data pusat dan setiap daerah terpisah.
 * Hanya membaca, kecuali memasang penanda daerah yang belum ada. Hasil di Execution log.
 */
function cekPemisahanData() {
  const out = [];
  kembaliPusat_();
  const pusat = ss_();
  const tp = cekTabrakan_();
  out.push((tp.length ? '⚠️ ' : '✓ ') + 'Pusat: ' + pusat.getName() + ' — tanpa penanda daerah' + (tp.length ? '; ' + tp.join('; ') : ', tidak ada data ganda'));
  const list = bacaDaerah_();
  const dipakai = {};
  list.forEach(function (d) {
    const masalah = [];
    if (!d.ssId) masalah.push('ID spreadsheet kosong');
    if (d.ssId === SPREADSHEET_ID) masalah.push('menunjuk spreadsheet PUSAT');
    if (dipakai[d.ssId]) masalah.push('spreadsheet sama dengan daerah ' + dipakai[d.ssId]);
    dipakai[d.ssId] = d.kode;
    let akses = '';
    if (!masalah.length) {
      try {
        aturTenant_(d.kode, d.ssId);
        ss_(); // memasang / memeriksa penanda daerah
        const f = DriveApp.getFileById(d.ssId);
        akses = String(f.getSharingAccess());
        const editor = f.getEditors().map(function (u) { return u.getEmail(); });
        if (akses !== String(DriveApp.Access.PRIVATE)) masalah.push('file dibagikan lewat link (' + akses + ') — sebaiknya Pribadi');
        const izin = ((statusBagikan_(d.kode) || {}).ok || []).map(function (x) { return String(x).toLowerCase(); });
        const asing = editor.filter(function (em) { return izin.indexOf(String(em).toLowerCase()) < 0; });
        if (asing.length) masalah.push('ada editor yang bukan admin daerah ini: ' + asing.join(', '));
        cekTabrakan_().forEach(function (x) { masalah.push(x); });
      } catch (e) { masalah.push(e && e.message ? e.message : String(e)); }
      finally { kembaliPusat_(); }
    }
    out.push((masalah.length ? '⚠️ ' : '✓ ') + d.kode + ' — ' + d.nama + (masalah.length ? ': ' + masalah.join('; ') : ': terpisah, penanda cocok, file pribadi, tidak ada data ganda'));
  });
  if (!list.length) out.push('Belum ada daerah.');
  Logger.log(out.join('\n'));
  return out;
}

/** Data ganda di gudang yang sedang dibuka: ID baris, No. BAST/PPD Master Barang, kode barcode. [] = bersih. */
function cekTabrakan_() {
  invalidate_();
  const out = [];
  const ganda = function (list, nama) {
    const lihat = {};
    list.filter(String).forEach(function (v) { const k = String(v).trim().toLowerCase(); lihat[k] = (lihat[k] || 0) + 1; });
    const x = Object.keys(lihat).filter(function (k) { return lihat[k] > 1; });
    if (x.length) out.push(nama + ' ganda: ' + x.slice(0, 5).join(', ') + (x.length > 5 ? ' …' : ''));
  };
  Object.keys(MODULES).forEach(function (m) { try { ganda(readAll_(m).map(function (r) { return r.id; }), 'ID ' + MODULES[m].title); } catch (e) { /* sheet belum ada */ } });
  ganda(readAll_('master').map(function (r) { return r.kode; }), 'No. BAST/PPD Master Barang');
  ganda(readAll_('master').map(function (r) { return r.barcode; }), 'Kode barcode');
  return out;
}

/** Jalankan dari editor bila trigger daerah hilang, atau untuk melihat daftar daerah di Execution log. */
function cekDaerah() {
  pasangTriggerHarianDaerah_();
  if (typeof pasangTriggerAntrianIsian_ === 'function') pasangTriggerAntrianIsian_();
  cekPemisahanData();
  const list = bacaDaerah_();
  Logger.log(list.length ? list.map(function (d) {
    return (d.aktif ? '✓ ' : '✗ ') + d.kode + ' — ' + d.nama + ' | admin ' + d.admin + ' | ' + d.email + ' | https://docs.google.com/spreadsheets/d/' + d.ssId;
  }).join('\n') : 'Belum ada daerah. Buat dari menu Daerah di aplikasi (Admin pusat).');
  Logger.log('Trigger harianDaerah (setiap 2 jam) dan prosesAntrianIsian (setiap 10 menit): aktif.');
}
