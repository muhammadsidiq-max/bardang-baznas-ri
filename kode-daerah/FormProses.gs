/**
 * ============================================================
 *  PEMROSESAN GOOGLE FORM YANG DIJAMIN + PENGAMANAN JANGKA PANJANG
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Cara pakai (sekali saja, oleh pemilik spreadsheet & skrip):
 *   Pilih fungsi pasangOtomatis lalu klik Run, izinkan akses, lalu baca Execution log.
 *
 *  Jaminan untuk setiap jawaban Google Form:
 *   1. Setiap jawaban dicatat di sheet FORM_RESPONS (status data & status email).
 *   2. Data tidak pernah tercatat dua kali: setiap baris data menyimpan ID respons form-nya.
 *   3. Bila gagal karena gangguan sementara (server sibuk, kuota, jaringan), jawaban
 *      diproses ulang otomatis setiap 10 menit — data maupun email PDF-nya.
 *   4. Bila ditolak (mis. stok tidak cukup, email bukan email kantor), pengisi diberi tahu
 *      lewat email dan admin mendapat pemberitahuan.
 *   5. Hanya email kantor (Pengaturan → Domain email, bawaan baznas.go.id) yang diterima.
 *
 *  Pengamanan jangka panjang (dipasang oleh pasangOtomatis):
 *   - Trigger form + pemeriksa antrian 10 menit + cadangan data harian (60 hari terakhir disimpan).
 *   - Semua sheet dikunci: hanya pemilik/skrip yang bisa mengubah langsung; perubahan lewat aplikasi.
 */

const FR_SHEET = 'FORM_RESPONS';
const FR_HEADERS = ['Response ID', 'Form', 'Waktu Isi', 'Email', 'Jenis', 'Status Data', 'Status Email',
  'Percobaan Data', 'Percobaan Email', 'Nomor', 'Pesan', 'Diperbarui'];
const FR_MAKS_DATA = 5;    // percobaan simpan data bila gangguan sementara
const FR_MAKS_EMAIL = 10;  // percobaan kirim email PDF (± 1,5 jam bila tiap 10 menit)
const FR_HARI = 30;        // jawaban hingga 30 hari terakhir ikut diperiksa antrian
const FR_USER = { username: 'google-form', nama: 'Google Form', role: 'Petugas' };
const FR_FORMS = {
  persediaan: { nama: 'Form Barang Persediaan', idProp: 'GFORM_PERSEDIAAN_ID', handler: 'terimaFormPersediaan' },
  titipan: { nama: 'Form Barang Non-Persediaan', idProp: 'GFORM_TITIPAN_ID', handler: 'terimaGoogleForm' }
};
const CADANGAN_FOLDER = 'Cadangan Data Gudang';
const CADANGAN_SIMPAN = 60;

/* ===================== CATATAN RESPONS (sheet FORM_RESPONS) ===================== */
function frSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(FR_SHEET);
  if (!sh) {
    sh = ss.insertSheet(FR_SHEET);
    sh.getRange(1, 1, 1, FR_HEADERS.length).setValues([FR_HEADERS]).setFontWeight('bold').setBackground('#E3EFE8');
    sh.setFrozenRows(1);
  }
  return sh;
}

function frSemua_() {
  const v = frSheet_().getDataRange().getValues();
  const out = {};
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const id = String(r[0] || '').trim();
    if (!id) continue;
    out[id] = {
      _row: i + 1, id: id, form: String(r[1] || ''), waktu: r[2], email: String(r[3] || ''), jenis: String(r[4] || ''),
      statusData: String(r[5] || ''), statusEmail: String(r[6] || ''), cobaData: Number(r[7]) || 0, cobaEmail: Number(r[8]) || 0,
      nomor: String(r[9] || ''), pesan: String(r[10] || '')
    };
  }
  return out;
}

function frSimpan_(L) {
  const sh = frSheet_();
  const row = [safe_(L.id), L.form, L.waktu || '', safe_(L.email), L.jenis || '', L.statusData || '', L.statusEmail || '',
    L.cobaData || 0, L.cobaEmail || 0, safe_(L.nomor || ''), safe_(String(L.pesan || '').slice(0, 500)), new Date()];
  if (L._row) sh.getRange(L._row, 1, 1, row.length).setValues([row]);
  else { sh.appendRow(row); L._row = sh.getLastRow(); }
}

/** Waktu mulai jaminan: jawaban sebelum waktu ini dianggap sudah diproses sistem lama (agar tidak tercatat dua kali). */
function frMulai_() {
  const props = PropertiesService.getScriptProperties();
  let v = props.getProperty('FR_MULAI');
  if (!v) { v = String(Date.now() - 60 * 1000); props.setProperty('FR_MULAI', v); }
  return new Date(Number(v));
}

/* ===================== ATURAN ===================== */
/**
 * Email yang boleh mengisi form & menerima PDF.
 *  - BARDANG pusat: SELALU baznas.go.id (DOMAIN_KANTOR di Code.gs), tidak bisa diubah dari Pengaturan.
 *  - Salinan BAZNAS daerah: diatur admin daerah di Pengaturan (DOMAIN_EMAIL). Isinya boleh domain
 *    (mis. baznaskabbogor.go.id, gmail.com) dan/atau alamat email satu per satu (mis. petugas@gmail.com).
 */
function domainEmail_() {
  const kantor = typeof DOMAIN_KANTOR !== 'undefined' ? DOMAIN_KANTOR : 'baznas.go.id';
  // BARDANG daerah yang dikelola pusat: email BEBAS (Gmail atau email apa pun). Pusat tetap hanya @baznas.go.id.
  if (typeof daerahAktif_ === 'function' && daerahAktif_()) return ['*'];
  if (typeof bardangPusat_ !== 'function' || bardangPusat_()) return [kantor];
  const daftar = daftarEmailDaerah_(getSettings_().DOMAIN_EMAIL);
  return daftar.length ? daftar : [kantor];
}

/** Pecah isian DOMAIN_EMAIL daerah: "a.go.id, orang@gmail.com" → ['a.go.id', 'orang@gmail.com']. */
function daftarEmailDaerah_(v) {
  if (/(^|[\s,;])(\*|semua)([\s,;]|$)/i.test(String(v || ''))) return ['*']; // * / semua = semua email boleh
  return String(v || '').split(/[,;\s]+/).map(function (x) { return x.trim().toLowerCase().replace(/^@/, ''); })
    .filter(function (x) { return /^([a-z0-9._%+'-]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(x); })
    .filter(function (x, i, a) { return a.indexOf(x) === i; });
}

/** true hanya untuk alamat yang sah dan berakhiran @baznas.go.id (atau subdomain resmi *.baznas.go.id). */
function emailDiizinkan_(email) {
  const e = String(email || '').trim().toLowerCase();
  if (!/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(e)) return false;
  const host = e.split('@')[1];
  return domainEmail_().some(function (d) {
    if (d === '*') return true; // semua email boleh (daerah)
    if (d.indexOf('@') >= 0) return e === d; // alamat email tertentu
    return host === d || host.slice(-(d.length + 1)) === '.' + d;
  });
}

/** Lempar galat bila email bukan email kantor (dipakai sebelum mengirim PDF). */
function wajibEmailKantor_(email) {
  if (!emailDiizinkan_(email)) {
    throw new Error('Email ' + (email || '(kosong)') + ' ditolak: PDF hanya dikirim ke email yang terdaftar (' + teksDaftarEmail_() + ').');
  }
}

/** Gangguan sementara (boleh dicoba ulang) vs penolakan isian (tidak dicoba ulang). */
function galatSementara_(msg) {
  return /sibuk|busy|timed? ?out|timeout|service|layanan|exceeded|quota|kuota|too many|try again|coba lagi|internal|unavailable|lock|server|network|jaringan|backend/i
    .test(String(msg || ''));
}

/* ===================== PROSES SATU JAWABAN ===================== */
/**
 * Proses satu jawaban Google Form sampai tuntas: simpan data (sekali saja) lalu kirim email PDF.
 * Aman dipanggil berkali-kali untuk jawaban yang sama (dari trigger form maupun antrian 10 menit).
 */
function prosesRespons_(kind, response) {
  if (!response) throw new Error('Fungsi ini dijalankan otomatis saat form dikirim.');
  const cfg = FR_FORMS[kind];
  frMulai_();
  // Kunci per akun skrip: trigger form dan antrian tidak memproses jawaban yang sama bersamaan
  const lock = LockService.getUserLock();
  if (!lock.tryLock(25000)) return; // sedang sibuk: antrian 10 menit akan memprosesnya
  try {
    const id = response.getId();
    let L = frSemua_()[id];
    if (!L) {
      L = {
        id: id, form: cfg.nama, waktu: response.getTimestamp(), email: emailRespons_(response),
        statusData: 'BARU', statusEmail: 'MENUNGGU', cobaData: 0, cobaEmail: 0
      };
    }
    invalidate_();

    // ---------- 1. Data ----------
    if (L.statusData !== 'OK') {
      if (L.statusData === 'DITOLAK' || L.cobaData >= FR_MAKS_DATA) return;
      L.cobaData++;
      try {
        if (!emailDiizinkan_(L.email)) {
          throw new Error('Email ' + (L.email || '(kosong)') + ' tidak diizinkan. Formulir hanya untuk email kantor @' + domainEmail_().join(' / @') + '.');
        }
        const hasil = kind === 'persediaan' ? fpProses_(response, id, L.email) : gfProses_(response, id, L.email);
        L.statusData = 'OK'; L.jenis = hasil.jenis; L.nomor = hasil.nomor || ''; L.pesan = '';
        L.statusEmail = L.email ? 'MENUNGGU' : 'TANPA EMAIL';
        frSimpan_(L);
        // Notifikasi ke admin (email + Telegram), sekali saja saat data pertama kali tersimpan. Gagal kirim tidak menghentikan proses.
        if (typeof notifFormBaru_ === 'function') {
          try { notifFormBaru_(kind, id, hasil, L.email); } catch (eWa) { log_(FR_USER, 'GAGAL NOTIF', kind, eWa && eWa.message ? eWa.message : eWa); }
        }
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        const ulang = galatSementara_(msg) && L.cobaData < FR_MAKS_DATA;
        L.statusData = ulang ? 'ULANG' : 'DITOLAK';
        L.statusEmail = '-';
        L.pesan = msg;
        frSimpan_(L);
        log_(FR_USER, ulang ? 'ULANG FORM' : 'GAGAL FORM', kind, msg + (L.email ? ' — ' + L.email : ''));
        if (!ulang) {
          // Beri tahu pengisi (hanya email kantor, agar email skrip tidak dipakai mengirim ke sembarang alamat)
          if (L.email && emailDiizinkan_(L.email)) kirimPenolakan_(kind, L.email, msg);
          if (emailDiizinkan_(L.email)) notifAdmin_('Isian Google Form ditolak', cfg.nama + '\nPengisi: ' + (L.email || '-') + '\nAlasan: ' + msg);
        }
        return;
      }
    }

    // ---------- 2. Email PDF ----------
    if (L.statusEmail !== 'MENUNGGU' && L.statusEmail !== 'ULANG') return;
    if (L.cobaEmail >= FR_MAKS_EMAIL) return;
    L.cobaEmail++;
    try {
      if (kind === 'persediaan') fpKirimRespons_(id, L.email); else gfKirimRespons_(id, L.email);
      L.statusEmail = 'OK'; L.pesan = '';
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      L.statusEmail = L.cobaEmail >= FR_MAKS_EMAIL ? 'GAGAL' : 'ULANG';
      L.pesan = 'Email: ' + msg;
      if (L.statusEmail === 'GAGAL') {
        notifAdmin_('Email PDF gagal dikirim', cfg.nama + ' — ' + (L.nomor || id) + '\nPenerima: ' + L.email + '\nAlasan: ' + msg +
          '\n\nData sudah tercatat. Kirim ulang dari aplikasi (tombol amplop di baris data).');
      }
    }
    frSimpan_(L);
  } finally {
    lock.releaseLock();
  }
}

/** Email pengisi dari jawaban (email terverifikasi / yang diketik pengisi). */
function emailRespons_(response) {
  try { return String((response.getRespondentEmail && response.getRespondentEmail()) || '').trim(); } catch (e) { return ''; }
}

function kirimPenolakan_(kind, email, msg) {
  try {
    MailApp.sendEmail({
      to: email, name: 'Gudang ' + (getSettings_().INSTANSI || APP_NAME),
      subject: 'Formulir ' + (kind === 'persediaan' ? 'barang persediaan' : 'barang non-persediaan') + ' belum tercatat',
      htmlBody: '<p>Mohon maaf, isian formulir Anda belum bisa dicatat:</p><p><b>' + escHtml_(msg) + '</b></p>' +
        '<p>Silakan perbaiki lalu kirim ulang formulir, atau hubungi petugas gudang.</p>'
    });
  } catch (e) { /* kuota habis: tercatat di sheet FORM_RESPONS */ }
}

/** Kirim pemberitahuan ke admin (Pengaturan → Email notifikasi admin; kosong = pemilik skrip). */
function notifAdmin_(judul, isi) {
  try {
    const to = String(getSettings_().EMAIL_ADMIN || '').trim() || (typeof daerahAktif_ === 'function' && daerahAktif_() ? '' : Session.getEffectiveUser().getEmail());
    if (to) {
      MailApp.sendEmail(to, '[Gudang ' + (getSettings_().INSTANSI || APP_NAME) + '] ' + judul,
        isi + '\n\nLihat rincian di sheet FORM_RESPONS dan LOG.');
    }
  } catch (e) { /* abaikan */ }
}

function escHtml_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ===================== ANTRIAN (setiap 10 menit) ===================== */
/** Dipanggil otomatis setiap 10 menit: memproses jawaban yang terlewat / gagal sementara / emailnya belum terkirim. */
function prosesAntrianForm() {
  const mulai = Date.now();
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('FR_MULAI')) return; // belum dipasang
  const batas = new Date(Math.max(frMulai_().getTime(), Date.now() - FR_HARI * 864e5));
  Object.keys(FR_FORMS).forEach(function (kind) {
    const id = props.getProperty(FR_FORMS[kind].idProp);
    if (!id) return;
    let form;
    try { form = FormApp.openById(id); } catch (e) { return; }
    const catatan = frSemua_();
    form.getResponses(batas).forEach(function (resp) {
      if (Date.now() - mulai > 4.5 * 60 * 1000) return; // batas waktu eksekusi 6 menit
      if (resp.getTimestamp().getTime() < batas.getTime()) return;
      const L = catatan[resp.getId()];
      const segar = Date.now() - resp.getTimestamp().getTime() < 3 * 60 * 1000;
      const perlu = !L ? !segar
        : (L.statusData === 'ULANG' || L.statusData === 'BARU' ||
          (L.statusData === 'OK' && (L.statusEmail === 'MENUNGGU' || L.statusEmail === 'ULANG')));
      if (!perlu) return;
      try { prosesRespons_(kind, resp); } catch (e) { log_(FR_USER, 'GAGAL ANTRIAN', kind, e && e.message ? e.message : e); }
    });
  });
}

/* ===================== KIRIM ULANG PDF DARI APLIKASI ===================== */
/** Admin memperbaiki data lalu mengirim ulang PDF (Surat Perintah/BAST) ke email pengisi. */
function kirimUlangEmail_(user, p) {
  const mod = ['masuk', 'keluar', 'titipan'].indexOf(p.module) >= 0 ? p.module : '';
  if (!mod) throw new Error('Modul tidak dikenal.');
  const email = String(p.email || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Alamat email tidak valid.');
  wajibEmailKantor_(email);
  invalidate_();
  const ex = readAll_(mod).filter(function (r) { return r.id === String(p.id || ''); })[0];
  if (!ex) throw new Error('Data tidak ditemukan (mungkin sudah dihapus).');
  if (mod === 'titipan') {
    if (typeof kirimBast_ !== 'function') throw new Error('File FormGoogle.gs belum ada di proyek.');
    const arah = p.arah === 'keluar' && ex.tanggalKeluar ? 'keluar' : 'masuk';
    kirimBast_(ex.id, arah, email);
  } else {
    if (typeof fpKirimDokumen_ !== 'function') throw new Error('File FormPersediaan.gs belum ada di proyek.');
    fpKirimDokumen_(mod, grupDokumen_(mod, ex), email);
  }
  log_(user, 'KIRIM ULANG PDF', mod, (ex.noBast || ex.noFpb || ex.noBastKeluar || ex.nama) + ' → ' + email);
  return true;
}

/* ===================== AKSES FORM: HANYA EMAIL KANTOR ===================== */
/**
 * Batasi form: (1) wajib login akun organisasi (berlaku bila form milik akun Google Workspace kantor),
 * (2) email pengisi diambil dari akun yang login (terverifikasi, tidak bisa dipalsukan).
 * Lapisan terakhir tetap di server: email di luar domain ditolak dan datanya tidak dicatat.
 */
function aturAksesForm_(form) {
  const hasil = [];
  // Jawaban form disimpan di form & diproses skrip ini; form tidak boleh ditautkan ke spreadsheet mana pun
  try {
    if (form.getDestinationId && form.getDestinationId()) {
      form.removeDestination();
      hasil.push('tautan ke spreadsheet lain DILEPAS (form hanya terhubung ke aplikasi ini)');
    }
  } catch (e) { /* tidak ada tujuan */ }
  try { form.setRequireLogin(true); hasil.push('wajib login akun organisasi: aktif'); }
  catch (e) { hasil.push('wajib login akun organisasi: tidak tersedia (form bukan milik akun Workspace kantor) — penyaringan di server tetap aktif'); }
  try { form.setEmailCollectionType(FormApp.EmailCollectionType.VERIFIED); hasil.push('email pengisi: terverifikasi dari akun yang login'); }
  catch (e) {
    try { form.setEmailCollectionType(FormApp.EmailCollectionType.RESPONDER_INPUT); } catch (e2) { form.setCollectEmail(true); }
    hasil.push('email pengisi: diketik pengisi (verifikasi tidak tersedia) — penyaringan di server tetap aktif');
  }
  // Semua akun @baznas.go.id langsung bisa mengisi (tanpa layar "Minta akses")
  if (typeof bukaAksesResponden_ === 'function') {
    try { bukaAksesResponden_(form).forEach(function (x) { hasil.push(x); }); }
    catch (e) { hasil.push('⚠️ akses responden belum bisa dibuka otomatis: ' + (e && e.message ? e.message : e)); }
  }
  return hasil;
}

/** Teks pemberitahuan di form tentang siapa yang boleh mengisi. */
function teksAksesForm_() {
  const d = domainEmail_();
  if (typeof bardangPusat_ === 'function' && !bardangPusat_()) {
    return '\n\nHanya untuk email yang terdaftar di gudang (' + teksDaftarEmail_() + '). Isian dari email lain tidak dicatat.';
  }
  return d.length ? '\n\nHanya untuk pegawai: masuk dengan akun email kantor (@' + d.join(' / @') + '). Isian dari email lain tidak dicatat.' +
    '\nBila muncul "Minta akses / Request access", Anda sedang memakai akun Gmail pribadi: klik foto profil di kanan atas → ganti ke akun @' + d[0] + '.' : '';
}

/** "@baznas.go.id / petugas@gmail.com" — untuk pesan ke pengguna. */
function teksDaftarEmail_() {
  if (domainEmail_().indexOf('*') >= 0) return 'semua email';
  return domainEmail_().map(function (x) { return x.indexOf('@') >= 0 ? x : '@' + x; }).join(' / ');
}

/* ===================== PASANG SEMUA (jalankan sekali) ===================== */
/** Jalankan fn; bila gagal karena gangguan Google ("unknown error", sibuk), coba lagi sampai 3 kali. */
function coba_(fn) {
  let galat;
  for (let i = 0; i < 3; i++) {
    try { return fn(); } catch (e) { galat = e; Utilities.sleep(2000 * (i + 1)); }
  }
  throw galat;
}

/**
 * Jalankan SEKALI dari editor (pilih pasangOtomatis lalu Run), oleh akun pemilik spreadsheet.
 * Setiap langkah ditulis langsung ke Execution log. Langkah yang gagal tidak menghentikan langkah lain;
 * cukup jalankan pasangOtomatis lagi (aman diulang, tidak membuat trigger ganda).
 */
function pasangOtomatis() {
  const props = PropertiesService.getScriptProperties();
  let gagal = 0;
  const langkah = function (judul, fn) {
    try {
      const hasil = coba_(fn);
      console.log('✓ ' + judul + (hasil ? ': ' + hasil : ''));
    } catch (e) {
      gagal++;
      console.log('⚠️ ' + judul + ' GAGAL: ' + (e && e.message ? e.message : e));
    }
  };
  console.log('Akun pemasang: ' + Session.getEffectiveUser().getEmail());

  langkah('Kunci spreadsheet data ke proyek ini saja', pasangKunciSkrip_);
  langkah('Catatan respons (sheet ' + FR_SHEET + ')', function () { frMulai_(); frSheet_(); return ''; });

  Object.keys(FR_FORMS).forEach(function (kind) {
    const f = FR_FORMS[kind];
    const id = props.getProperty(f.idProp);
    if (!id) { console.log('– ' + f.nama + ': belum dibuat (buat dari aplikasi, lalu jalankan pasangOtomatis lagi).'); return; }
    langkah(f.nama + ' — trigger', function () {
      const form = FormApp.openById(id);
      pasangTrigger_(f.handler, function (b) { return b.forForm(form).onFormSubmit(); });
      return 'aktif';
    });
    langkah(f.nama + ' — akses email kantor', function () { return aturAksesForm_(FormApp.openById(id)).join('; '); });
  });

  langkah('Pemeriksa antrian form (setiap 10 menit)', function () {
    pasangTrigger_('prosesAntrianForm', function (b) { return b.timeBased().everyMinutes(10); }); return 'aktif';
  });
  langkah('Pemeriksaan harian (±06.00): trigger, email kantor, template, PDF gagal', function () {
    pasangTrigger_('cekHarian', function (b) { return b.timeBased().everyDays(1).atHour(6); }); return 'aktif';
  });
  langkah('Zona waktu Asia/Jakarta', function () {
    const z = cekZonaWaktu_();
    if (z.length) { gagal++; return z.join(' | '); }
    return 'sesuai';
  });
  langkah('Cadangan data harian (±01.00)', function () {
    pasangTrigger_('cadangkanData', function (b) { return b.timeBased().everyDays(1).atHour(1); }); return 'aktif';
  });
  langkah('Kunci sheet', function () {
    const h = lindungiSheet_();
    if (h.indexOf('belum terkunci') >= 0) gagal++;
    return h;
  });
  langkah('Cadangan pertama', cadangkanData);

  const st = getSettings_();
  console.log('Domain email yang diizinkan: ' + (domainEmail_().length ? '@' + domainEmail_().join(', @') : '(semua — atur di Pengaturan)'));
  console.log('Email notifikasi admin: ' + (st.EMAIL_ADMIN || Session.getEffectiveUser().getEmail() + ' (pemilik skrip)'));
  if (typeof notifFormBaru_ !== 'function') console.log('⚠️ File SerahTerima.gs belum ditambahkan: notifikasi isian form ke admin belum aktif.');
  else console.log('Notifikasi isian form ke admin: ' + (String(st.NOTIF_AKTIF).toLowerCase() === 'ya' ? 'email AKTIF' : 'MATI') +
    ' | Telegram: ' + (tgSiap_() ? 'AKTIF' : 'belum diatur (opsional)'));
  console.log('Konfirmasi serah terima di gudang: ' + (serahAktif_() ? 'AKTIF (batas ' + (st.SERAH_BATAS_HARI || 3) + ' hari kerja)' : 'TIDAK (isian langsung tercatat)'));
  console.log(gagal ? 'SELESAI dengan ' + gagal + ' langkah gagal. Jalankan pasangOtomatis sekali lagi; bila tetap gagal, kirim log ini ke pengembang.'
    : 'SELESAI. Semua langkah berhasil.');
}

/** Pasang satu trigger untuk handler (trigger lama dengan handler sama dihapus dulu agar tidak ganda). */
function pasangTrigger_(handler, buat) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === handler) ScriptApp.deleteTrigger(t);
  });
  buat(ScriptApp.newTrigger(handler)).create();
}

/* ===================== KUNCI SHEET ===================== */
/**
 * Kunci semua sheet: hanya akun skrip & pemilik spreadsheet yang bisa mengubah langsung.
 * Tiap sheet diproses sendiri-sendiri; sheet yang gagal dikunci disebutkan di hasil.
 */
/** Satu-satunya akun yang boleh mengubah sheet secara langsung (selain lewat aplikasi). */
const PENGELOLA_SHEET = 'muhammad.sidiq@baznas.go.id';
/** Di BARDANG pusat = PENGELOLA_SHEET. Di salinan BAZNAS daerah = akun yang memasang aplikasi di sana. */
function pengelolaSheet_() {
  return idSs_() === SPREADSHEET_ID ? PENGELOLA_SHEET : String(Session.getEffectiveUser().getEmail() || PENGELOLA_SHEET);
}

function lindungiSheet_() {
  const ss = ss_();
  const PENGELOLA = pengelolaSheet_();
  const pengelola = PENGELOLA.toLowerCase();
  let pemilik = '';
  try { pemilik = String(ss.getOwner().getEmail() || '').toLowerCase(); } catch (e) { /* drive bersama: tidak ada pemilik tunggal */ }
  let ok = 0;
  const gagalSheet = [];
  ss.getSheets().forEach(function (sh) {
    try {
      coba_(function () {
        let p = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0];
        if (!p) p = sh.protect();
        p.setDescription('Dikunci aplikasi Gudang — hanya ' + PENGELOLA + '. Ubah data lewat aplikasi, bukan langsung di sheet.');
        try { p.addEditor(pengelola); } catch (e) { /* pengelola = pemilik */ }
        // Semua akun lain dihapus dari daftar yang boleh mengubah (pemilik file tidak bisa dihapus oleh Google)
        const lain = p.getEditors().map(function (u) { return String(u.getEmail() || '').toLowerCase(); })
          .filter(function (em) { return em && em !== pengelola && em !== pemilik; });
        if (lain.length) p.removeEditors(lain);
        try { if (p.canDomainEdit()) p.setDomainEdit(false); } catch (e) { /* bukan akun Workspace */ }
      });
      ok++;
    } catch (e) {
      gagalSheet.push(sh.getName() + ' (' + (e && e.message ? e.message : e) + ')');
    }
  });
  let hasil = ok + ' sheet dikunci (yang bisa mengubah langsung: ' + PENGELOLA + ')';
  if (pemilik && pemilik !== pengelola) {
    hasil += ' — ⚠️ PEMILIK spreadsheet masih ' + pemilik + ' dan Google selalu mengizinkan pemilik mengubah. ' +
      'Agar benar-benar hanya ' + PENGELOLA + ': buka spreadsheet dengan akun ' + pemilik + ' → Bagikan → ' +
      PENGELOLA + ' → Jadikan pemilik (Transfer ownership).';
  }
  return hasil + (gagalSheet.length ? ' — belum terkunci: ' + gagalSheet.join('; ') : '');
}

/** Buka kunci semua sheet (jalankan dari editor bila memang perlu mengubah sheet langsung). */
function bukaKunciSheet() {
  let n = 0;
  ss_().getSheets().forEach(function (sh) {
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); n++; });
  });
  Logger.log(n + ' kunci sheet dibuka. Jalankan pasangOtomatis lagi untuk mengunci kembali.');
}

/* ===================== CADANGAN HARIAN ===================== */
/** Salin spreadsheet ke folder "Cadangan Data Gudang" (di folder lampiran). Menyimpan 60 cadangan terakhir. */
function cadangkanData() {
  const parent = lampiranFolder_();
  const it = parent.getFoldersByName(CADANGAN_FOLDER);
  const folder = it.hasNext() ? it.next() : parent.createFolder(CADANGAN_FOLDER);
  const nama = 'Cadangan Gudang ' + Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HHmm');
  // Salinan DATA saja (spreadsheet baru + salin tiap sheet): tidak ikut membawa skrip Apps Script,
  // jadi cadangan tidak pernah tersambung ke aplikasi atau bisa mengubah data asli.
  const baru = SpreadsheetApp.create(nama);
  const awal = baru.getSheets();
  ss_().getSheets().forEach(function (sh) { sh.copyTo(baru).setName(sh.getName()); });
  awal.forEach(function (sh) { baru.deleteSheet(sh); });
  const copy = DriveApp.getFileById(baru.getId());
  copy.moveTo(folder);
  const files = [];
  const fi = folder.getFiles();
  while (fi.hasNext()) files.push(fi.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); })
    .slice(CADANGAN_SIMPAN).forEach(function (f) { try { f.setTrashed(true); } catch (e) { /* abaikan */ } });
  log_({ username: 'sistem' }, 'CADANGAN', 'data', nama);
  return nama + ' — ' + copy.getUrl();
}

/* ===================== LINK GOOGLE FORM DI HALAMAN DEPAN ===================== */
/**
 * Empat link Google Form untuk halaman depan & login. Setiap link langsung memilih jenis isian
 * (Barang Masuk / Barang Keluar) sehingga user tinggal klik Berikutnya. Disimpan sementara dan dibuat
 * ulang otomatis bila form disusun ulang.
 */
function linkFormPublik_() {
  const props = PropertiesService.getScriptProperties();
  const KUNCI = 'LINK_FORM_PUBLIK';
  const sig = ['GFORM_PERSEDIAAN_ID', 'GFORM_PERSEDIAAN_VER', 'GFORM_TITIPAN_ID', 'GFORM_TITIPAN_ID_VER']
    .map(function (k) { return props.getProperty(k) || ''; }).join('|');
  try {
    const c = JSON.parse(props.getProperty(KUNCI) || 'null');
    if (c && c.sig === sig) return c.links;
  } catch (e) { /* buat ulang */ }
  const links = [];
  const buat = function (idKey, mapKey, grup, daftar) {
    const id = props.getProperty(idKey);
    if (!id) return;
    let form;
    try { form = FormApp.openById(id); } catch (e) { return; }
    const map = JSON.parse(props.getProperty(mapKey) || '{}');
    const jenisId = Object.keys(map).filter(function (k) { return map[k] === '_jenis'; })[0];
    daftar.forEach(function (d) {
      let url = form.getPublishedUrl();
      try {
        const item = form.getItemById(Number(jenisId)).asMultipleChoiceItem();
        url = form.createResponse().withItemResponse(item.createResponse(d.pilihan)).toPrefilledUrl();
      } catch (e) { /* pakai link biasa */ }
      links.push({ grup: grup, judul: d.judul, ket: d.ket, arah: d.arah, url: url });
    });
  };
  buat('GFORM_PERSEDIAAN_ID', 'GFORM_PERSEDIAAN_MAP', 'Barang Persediaan', [
    { judul: 'Barang Masuk', ket: 'Penerimaan barang persediaan ke gudang (dari penyedia / muzaki).', arah: 'masuk', pilihan: 'Barang Masuk' },
    { judul: 'Barang Keluar', ket: 'Pengambilan barang persediaan dari gudang, dengan Surat Perintah.', arah: 'keluar', pilihan: 'Barang Keluar' }
  ]);
  buat('GFORM_TITIPAN_ID', 'GFORM_TITIPAN_MAP', 'Barang Non-Persediaan', [
    { judul: 'Barang Non-Persediaan Masuk', ket: 'Menitipkan / menyimpan barang non-persediaan di gudang.', arah: 'masuk', pilihan: 'Barang Masuk' },
    { judul: 'Pengambilan Barang Non-Persediaan', ket: 'Mengambil kembali barang non-persediaan dari gudang, dengan Surat Perintah.', arah: 'keluar', pilihan: 'Barang Keluar' }
  ]);
  props.setProperty(KUNCI, JSON.stringify({ sig: sig, links: links }));
  return links;
}

/* ===================== PERBAIKAN CEPAT PDF (1 KLIK) & PEMERIKSAAN HARIAN ===================== */
/**
 * Pasang ulang trigger yang hilang (form, antrian 10 menit, cadangan harian, pemeriksaan harian).
 * Trigger yang sudah benar tidak disentuh. Mengembalikan daftar yang diperbaiki.
 */
function perbaikiTrigger_() {
  const props = PropertiesService.getScriptProperties();
  const out = [];
  frMulai_();
  const tr = ScriptApp.getProjectTriggers();
  Object.keys(FR_FORMS).forEach(function (kind) {
    const f = FR_FORMS[kind];
    const id = props.getProperty(f.idProp);
    if (!id) return;
    const ada = tr.some(function (t) { return t.getHandlerFunction() === f.handler && t.getTriggerSourceId() === id; });
    if (ada) return;
    const form = FormApp.openById(id);
    pasangTrigger_(f.handler, function (b) { return b.forForm(form).onFormSubmit(); });
    out.push('Trigger ' + f.nama + ' dibuat ulang');
  });
  [
    ['prosesAntrianForm', function (b) { return b.timeBased().everyMinutes(10); }],
    ['cadangkanData', function (b) { return b.timeBased().everyDays(1).atHour(1); }],
    ['cekHarian', function (b) { return b.timeBased().everyDays(1).atHour(6); }]
  ].forEach(function (x) {
    if (tr.some(function (t) { return t.getHandlerFunction() === x[0]; })) return;
    pasangTrigger_(x[0], x[1]);
    out.push('Trigger ' + x[0] + ' dibuat ulang');
  });
  return out;
}

function fmtWaktu_(v) {
  return v instanceof Date ? Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm') : String(v || '');
}

/** Ringkasan pengiriman PDF 30 hari terakhir untuk layar Pengaturan (Admin). */
function statusPdf_() {
  const props = PropertiesService.getScriptProperties();
  const cat = frSemua_();
  const batas = Date.now() - 30 * 864e5;
  const hit = { ok: 0, menunggu: 0, gagal: 0, ditolak: 0, tanpaEmail: 0 };
  const masalah = [];
  Object.keys(cat).forEach(function (id) {
    const L = cat[id];
    const t = L.waktu instanceof Date ? L.waktu.getTime() : 0;
    if (t && t < batas) return;
    let s;
    if (L.statusData === 'DITOLAK') s = 'ditolak';
    else if (L.statusData !== 'OK') s = 'menunggu';
    else if (L.statusEmail === 'OK') s = 'ok';
    else if (L.statusEmail === 'GAGAL') s = 'gagal';
    else if (L.statusEmail === 'TANPA EMAIL') s = 'tanpaEmail';
    else s = 'menunggu';
    hit[s]++;
    if (s !== 'ok') {
      masalah.push({ id: id, status: s, form: L.form, waktu: fmtWaktu_(L.waktu), email: L.email, jenis: L.jenis,
        nomor: L.nomor, percobaan: L.cobaEmail, pesan: L.pesan });
    }
  });
  masalah.sort(function (a, b) { return b.waktu.localeCompare(a.waktu); });
  const tr = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  const trigger = [];
  Object.keys(FR_FORMS).forEach(function (k) {
    if (props.getProperty(FR_FORMS[k].idProp)) trigger.push({ nama: FR_FORMS[k].nama, aktif: tr.indexOf(FR_FORMS[k].handler) >= 0 });
  });
  trigger.push({ nama: 'Antrian kirim ulang otomatis (10 menit)', aktif: tr.indexOf('prosesAntrianForm') >= 0 });
  trigger.push({ nama: 'Pemeriksaan harian', aktif: tr.indexOf('cekHarian') >= 0 });
  let kuota = null;
  try { kuota = MailApp.getRemainingDailyQuota(); } catch (e) { /* abaikan */ }
  return { hit: hit, masalah: masalah.slice(0, 100), trigger: trigger, kuota: kuota, domain: domainEmail_(), zona: cekZonaWaktu_() };
}

/**
 * PERBAIKAN CEPAT: perbaiki trigger, lalu kirim ulang SEMUA PDF yang belum terkirim (gagal / menunggu)
 * ke email pengisi (hanya @baznas.go.id), lalu proses jawaban form yang terlewat.
 * Dipanggil dari tombol di menu Pengaturan atau dari editor (perbaikiPdf).
 */
function ulangPdfGagal_(user) {
  const mulai = Date.now();
  const diperbaiki = perbaikiTrigger_();
  const hasil = { terkirim: 0, gagal: 0, belum: 0, trigger: diperbaiki, pesan: [] };
  const lock = LockService.getUserLock();
  if (!lock.tryLock(25000)) throw new Error('Antrian form sedang berjalan. Coba lagi 1 menit lagi.');
  try {
    const cat = frSemua_();
    Object.keys(cat).forEach(function (id) {
      const L = cat[id];
      if (L.statusData !== 'OK' || ['GAGAL', 'ULANG', 'MENUNGGU'].indexOf(L.statusEmail) < 0) return;
      if (Date.now() - mulai > 4 * 60 * 1000) { hasil.belum++; return; }
      const kind = Object.keys(FR_FORMS).filter(function (k) { return FR_FORMS[k].nama === L.form; })[0];
      if (!kind) return;
      L.cobaEmail = (L.cobaEmail || 0) + 1;
      try {
        wajibEmailKantor_(L.email);
        if (kind === 'persediaan') fpKirimRespons_(id, L.email); else gfKirimRespons_(id, L.email);
        L.statusEmail = 'OK'; L.pesan = '';
        hasil.terkirim++;
      } catch (err) {
        const msg = err && err.message ? err.message : String(err);
        L.statusEmail = 'GAGAL'; L.pesan = 'Email: ' + msg;
        hasil.gagal++;
        hasil.pesan.push((L.nomor || id) + ' → ' + (L.email || '-') + ': ' + msg);
      }
      frSimpan_(L);
    });
  } finally { lock.releaseLock(); }
  // Jawaban yang sama sekali belum tercatat (mis. trigger sempat mati) ikut diproses
  if (Date.now() - mulai < 4 * 60 * 1000) { try { prosesAntrianForm(); } catch (e) { hasil.pesan.push('Antrian: ' + e.message); } }
  log_(user || FR_USER, 'PERBAIKI PDF', 'form', 'terkirim ' + hasil.terkirim + ', gagal ' + hasil.gagal + (diperbaiki.length ? ', ' + diperbaiki.join('; ') : ''));
  return hasil;
}

/** Jalankan dari editor (pilih perbaikiPdf lalu Run) bila ada user yang tidak menerima PDF. Hasil ada di Execution log. */
function perbaikiPdf() {
  const r = ulangPdfGagal_({ username: 'editor' });
  Logger.log('Trigger diperbaiki: ' + (r.trigger.length ? r.trigger.join(', ') : 'tidak ada (semua aktif)') +
    '\nPDF terkirim ulang: ' + r.terkirim + '\nMasih gagal: ' + r.gagal + (r.belum ? '\nBelum sempat diproses (jalankan lagi): ' + r.belum : '') +
    (r.pesan.length ? '\n\nRincian:\n' + r.pesan.join('\n') : '') +
    '\nSisa kuota email hari ini: ' + MailApp.getRemainingDailyQuota());
}

/**
 * Dipanggil otomatis setiap hari ±06.00 (dipasang oleh pasangOtomatis).
 * Memperbaiki trigger yang hilang, menegakkan aturan email kantor di form, memeriksa zona waktu,
 * struktur kolom sheet, perubahan template dokumen, dan PDF yang belum terkirim.
 * Bila ada masalah, admin dikirimi email ringkasannya.
 */
function cekHarian() {
  const props = PropertiesService.getScriptProperties();
  const masalah = [];
  const catat = function (judul, fn) {
    try { const r = fn(); if (r && r.length) r.forEach(function (x) { masalah.push(judul + ': ' + x); }); }
    catch (e) { masalah.push(judul + ' GAGAL: ' + (e && e.message ? e.message : e)); }
  };
  catat('Kunci spreadsheet', function () { pasangKunciSkrip_(); return []; });
  catat('Trigger', perbaikiTrigger_);
  catat('Akses form', function () {
    const out = [];
    Object.keys(FR_FORMS).forEach(function (k) {
      const id = props.getProperty(FR_FORMS[k].idProp);
      if (!id) return;
      aturAksesForm_(FormApp.openById(id)).forEach(function (x) { if (/tidak tersedia|belum bisa|⚠️/.test(x)) out.push(FR_FORMS[k].nama + ' — ' + x); });
    });
    return out;
  });
  // Pengingat serah terima & pembatalan otomatis (SerahTerima.gs). Rekapnya dikirim terpisah ke admin.
  catat('Serah terima', function () { if (typeof cekSerahTerima === 'function') cekSerahTerima(); return []; });
  catat('Zona waktu', cekZonaWaktu_);
  catat('Struktur sheet', function () {
    const out = [];
    Object.keys(MODULES).forEach(function (k) {
      const m = MODULES[k];
      const sh = ss_().getSheetByName(m.sheet);
      if (!sh) { out.push('sheet ' + m.sheet + ' tidak ada'); return; }
      const head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (x) { return String(x).trim(); });
      if (head.indexOf('ID') < 0) out.push(m.sheet + ': kolom ID hilang');
      const kenal = headersOf_(m).concat(m.fields.map(function (f) { return f.oldLabel; }).filter(String));
      const asing = head.filter(function (x) { return x && kenal.indexOf(x) < 0; });
      if (asing.length) out.push(m.sheet + ': judul kolom tidak dikenal (mungkin diganti manual) — ' + asing.join(', '));
    });
    return out;
  });
  catat('Template dokumen', function () {
    const out = [];
    ['bast', 'sppb'].forEach(function (j) {
      const id = templateDokumenId_(j);
      if (!id) return;
      const t = String(DriveApp.getFileById(id).getLastUpdated().getTime());
      const key = 'TEMPLATE_' + j.toUpperCase() + '_UBAH';
      const lama = props.getProperty(key);
      if (lama && lama !== t) out.push('template ' + j.toUpperCase() + ' diubah pada ' + fmtWaktu_(new Date(Number(t))) + ' — periksa bentuk PDF-nya');
      props.setProperty(key, t);
    });
    return out;
  });
  catat('Email PDF', function () {
    const s = statusPdf_();
    const out = [];
    if (s.hit.gagal) out.push(s.hit.gagal + ' PDF gagal terkirim. Buka aplikasi → Pengaturan → "Kirim ulang semua PDF yang belum terkirim".');
    if (s.kuota != null && s.kuota < 20) out.push('sisa kuota email hari ini tinggal ' + s.kuota);
    return out;
  });
  if (masalah.length) notifAdmin_('Pemeriksaan harian: ' + masalah.length + ' hal perlu perhatian', masalah.join('\n'));
  log_({ username: 'sistem' }, 'CEK HARIAN', 'sistem', masalah.length ? masalah.join(' | ').slice(0, 1500) : 'semua normal');
  return masalah;
}
