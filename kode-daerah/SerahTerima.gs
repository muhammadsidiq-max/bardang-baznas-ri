/**
 * ============================================================
 *  NOTIFIKASI ISIAN FORM KE ADMIN, AKSES FORM TANPA MINTA IZIN, SERAH TERIMA (OPSIONAL)
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Pasang: File > + > Script, beri nama SerahTerima, tempel isi file ini, Simpan,
 *          lalu jalankan pasangOtomatis (FormProses.gs) sekali dan klik Allow.
 *
 *  1. AKSES FORM: semua akun @baznas.go.id bisa langsung mengisi Google Form tanpa "Minta akses".
 *     (Form dipublikasikan dengan responden "Siapa saja di BAZNAS dengan link"; akun lain tetap ditolak.)
 *
 *  2. NOTIFIKASI KE ADMIN (gratis) setiap pengisi selesai mengisi Google Form — hanya pemberitahuan,
 *     isian tetap langsung tercatat tanpa perlu disetujui:
 *     - EMAIL ke Pengaturan → Email notifikasi admin (kosong = akun pemilik skrip). Langsung aktif.
 *       Nyalakan notifikasi aplikasi Gmail di HP agar berbunyi setiap ada isian.
 *     - TELEGRAM (opsional): buat bot lewat @BotFather di Telegram → salin token → aplikasi → Pengaturan
 *       → Token bot Telegram → Simpan → kirim pesan apa saja ke bot Anda → klik "Kirim notifikasi uji".
 *
 *  3. SERAH TERIMA DI GUDANG (OPSIONAL, bawaan MATI — Pengaturan → SERAH_AKTIF):
 *     Bila dinyalakan, isian form persediaan menunggu konfirmasi staf gudang, diingatkan setiap pagi,
 *     dan dibatalkan otomatis bila tidak datang sampai batas waktu.
 */

/* ===================== NOTIFIKASI TELEGRAM (GRATIS) ===================== */
const TG_API = 'https://api.telegram.org/bot';

function tgToken_() {
  // Bot Telegram milik pusat: tidak dipakai untuk BARDANG daerah (notifikasi daerah lewat email admin daerah)
  if (typeof daerahAktif_ === 'function' && daerahAktif_()) return '';
  return PropertiesService.getScriptProperties().getProperty('TG_TOKEN') || '';
}
function tgSiap_() { return !!tgToken_() && !!PropertiesService.getScriptProperties().getProperty('TG_CHAT_ID'); }

function notifAktif_() { return String(getSettings_().NOTIF_AKTIF || 'Ya').toLowerCase() === 'ya'; }

/**
 * Cari ID chat admin: pesan terakhir yang dikirim ke bot. Admin cukup membuka bot di Telegram,
 * tekan START / kirim pesan apa saja, lalu klik "Kirim notifikasi uji" di Pengaturan.
 */
function tgCariChat_() {
  const tok = tgToken_();
  if (!tok) throw new Error('Token bot Telegram belum diisi di Pengaturan.');
  const res = UrlFetchApp.fetch(TG_API + tok + '/getUpdates', { muteHttpExceptions: true });
  const j = JSON.parse(res.getContentText() || '{}');
  if (!j.ok) throw new Error('Token bot Telegram ditolak (' + (j.description || 'HTTP ' + res.getResponseCode()) + ').');
  const pesan = (j.result || []).map(function (u) { return u.message || u.channel_post || u.my_chat_member; }).filter(Boolean);
  if (!pesan.length) throw new Error('Bot belum menerima pesan. Buka bot Anda di Telegram, tekan START atau kirim pesan apa saja, lalu klik tombol uji lagi.');
  const chat = pesan[pesan.length - 1].chat;
  PropertiesService.getScriptProperties().setProperty('TG_CHAT_ID', String(chat.id));
  return chat;
}

/** Kirim pesan Telegram ke admin. Tidak pernah melempar galat: mengembalikan { ok, pesan }. */
function kirimTelegram_(teks) {
  if (!tgSiap_()) return { ok: false, pesan: 'Telegram belum diatur' };
  try {
    const res = UrlFetchApp.fetch(TG_API + tgToken_() + '/sendMessage', {
      method: 'post', muteHttpExceptions: true,
      payload: { chat_id: PropertiesService.getScriptProperties().getProperty('TG_CHAT_ID'), text: String(teks || '').slice(0, 4000), disable_web_page_preview: 'true' }
    });
    const j = JSON.parse(res.getContentText() || '{}');
    if (j.ok) return { ok: true, pesan: 'terkirim ke Telegram' };
    log_({ username: 'sistem' }, 'GAGAL TELEGRAM', 'notifikasi', j.description || ('HTTP ' + res.getResponseCode()));
    return { ok: false, pesan: j.description || ('HTTP ' + res.getResponseCode()) };
  } catch (e) {
    log_({ username: 'sistem' }, 'GAGAL TELEGRAM', 'notifikasi', e && e.message ? e.message : e);
    return { ok: false, pesan: e && e.message ? e.message : String(e) };
  }
}

/** Email notifikasi ke admin (Pengaturan → Email notifikasi admin; kosong = pemilik skrip). */
function emailAdmin_(judul, teks) {
  try {
    const to = String(getSettings_().EMAIL_ADMIN || '').trim() || (typeof daerahAktif_ === 'function' && daerahAktif_() ? '' : Session.getEffectiveUser().getEmail());
    if (!to) return { ok: false, pesan: 'email admin kosong' };
    MailApp.sendEmail(to, '[Gudang ' + (getSettings_().INSTANSI || APP_NAME) + '] ' + judul, teks);
    return { ok: true, pesan: 'email ke ' + to };
  } catch (e) {
    log_({ username: 'sistem' }, 'GAGAL EMAIL NOTIF', 'notifikasi', e && e.message ? e.message : e);
    return { ok: false, pesan: e && e.message ? e.message : String(e) };
  }
}

/** Tombol "Kirim notifikasi uji" di Pengaturan (Admin): email + Telegram (bila token diisi). */
function ujiWhatsApp_(user) {
  const teks = 'Uji notifikasi aplikasi BARDANG berhasil.\nDikirim oleh: ' + (user ? user.nama || user.username : '-') +
    '\nWaktu: ' + Utilities.formatDate(new Date(), tz_(), 'dd/MM/yyyy HH:mm') + ' WIB';
  const hasil = [];
  const em = emailAdmin_('Uji notifikasi', teks);
  hasil.push(em.ok ? '✓ ' + em.pesan : '✗ email: ' + em.pesan);
  if (tgToken_()) {
    if (!PropertiesService.getScriptProperties().getProperty('TG_CHAT_ID')) {
      const chat = tgCariChat_();
      hasil.push('chat Telegram ditemukan: ' + (chat.first_name || chat.title || chat.id));
    }
    const tg = kirimTelegram_(teks);
    hasil.push(tg.ok ? '✓ ' + tg.pesan : '✗ Telegram: ' + tg.pesan);
  } else hasil.push('Telegram belum diatur (opsional)');
  log_(user, 'UJI NOTIF', 'notifikasi', hasil.join('; '));
  return hasil.join(' · ');
}

/* ===================== BATAS WAKTU SERAH TERIMA ===================== */
const HARI_ST = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_ST = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

/** Tanggal batas = hari ini + N hari kerja (Senin–Jumat). Hari libur nasional belum dihitung. */
function batasSerah_() {
  let n = Math.max(1, Math.min(30, Math.floor(Number(getSettings_().SERAH_BATAS_HARI) || 3)));
  const d = toDate_(Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'));
  while (n > 0) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) n--;
  }
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

/** '2026-12-03' → 'Kamis, 3 Desember 2026'. */
function tglHari_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '-';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return HARI_ST[d.getDay()] + ', ' + Number(m[3]) + ' ' + BULAN_ST[Number(m[2]) - 1] + ' ' + m[1];
}

function escSt_(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Paragraf email: wajib datang ke gudang sebelum batas (dipakai di email PDF barang persediaan). */
function teksSerahEmail_(mod, rows) {
  const r = (rows || [])[0] || {};
  if (!SERAH[mod] || r.serah !== SERAH[mod].tunggu || !r.batasSerah) return '';
  const aksi = mod === 'masuk' ? 'menyerahkan barang' : 'mengambil barang';
  return '<div style="border:2px solid #A8352B;border-radius:8px;padding:10px 14px;margin:12px 0;background:#FDF3F1">' +
    '<p style="margin:0 0 6px"><b>WAJIB DATANG KE GUDANG paling lambat ' + escSt_(tglHari_(r.batasSerah)) + '</b> untuk ' + aksi +
    ' dan menandatangani BAST bersama petugas gudang.</p>' +
    '<p style="margin:0">Dokumen ini <b>belum sah</b> sebelum ditandatangani di gudang. Bila tidak datang sampai batas tersebut, ' +
    'isian Anda <b>DIBATALKAN otomatis</b>' + (mod === 'keluar' ? ' (stok dilepas untuk pemohon lain)' : '') +
    ' dan Anda harus mengisi formulir lagi.</p></div>';
}

/* ===================== NOTIFIKASI ISIAN FORM BARU ===================== */
/** Baris data yang tercatat dari satu jawaban form. */
function barisRespons_(kind, respId) {
  invalidate_();
  const cocok = function (f) { f = String(f || ''); return f === respId || f.indexOf(respId + '#') === 0; };
  if (kind === 'titipan') {
    return readAll_('titipan').filter(function (r) { return cocok(r.formResp) || cocok(r.formRespKeluar); })
      .map(function (r) { return { mod: 'titipan', arah: cocok(r.formRespKeluar) ? 'keluar' : 'masuk', r: r }; });
  }
  const out = [];
  ['masuk', 'keluar'].forEach(function (mod) {
    readAll_(mod).filter(function (r) { return cocok(r.formResp); }).forEach(function (r) { out.push({ mod: mod, arah: mod, r: r }); });
  });
  return out;
}

/**
 * Dipanggil sekali setelah data jawaban form tersimpan (FormProses.gs).
 * Kirim pemberitahuan ke admin: email (selalu, bila NOTIF_AKTIF = Ya) dan Telegram (bila diatur).
 */
function notifFormBaru_(kind, respId, hasil, email) {
  if (!notifAktif_()) return;
  const baris = barisRespons_(kind, respId);
  if (!baris.length) return;
  const b0 = baris[0], r = b0.r;
  const np = kind === 'titipan';
  const keluar = b0.arah === 'keluar';
  const nomor = (hasil && hasil.nomor) || (np ? (keluar ? r.noBastKeluar : r.noBast) : (keluar ? r.noFpb : r.noBast)) || '-';
  const barang = baris.map(function (x) {
    const y = x.r;
    if (np) return '• ' + ((keluar && y.namaKeluar) || y.nama) + ' — ' + ((keluar && Number(y.jumlahKeluar)) ? y.jumlahKeluar : y.jumlah) + ' ' + (y.satuan || '');
    return '• ' + y.nama + ' — ' + y.qty + ' ' + (y.satuan || '');
  }).join('\n');
  const pic = np ? (keluar ? r.picNamaKeluar || r.picNama : r.picNama) : r.pic;
  const telp = np ? (keluar ? r.picTelpKeluar : '') : r.picTelp;
  const unit = np ? (keluar ? r.pemilikKeluar || r.pemilik : r.pemilik) : (keluar ? r.pemohon : (r.sumber || r.divisi));
  const jenis = (np ? 'Non-Persediaan ' : 'Persediaan ') + (keluar ? 'KELUAR' : 'MASUK');
  const teks = '📥 Isian Google Form baru — ' + jenis + '\n' +
    'No. BAST: ' + nomor + (keluar && r.noSppb ? '\nNo. Surat Perintah: ' + r.noSppb : '') + '\n' +
    'Pengisi: ' + (pic || '-') + (unit ? ' (' + unit + ')' : '') + '\nEmail: ' + (email || '-') + (telp ? '\nTelepon: ' + telp : '') + '\n' +
    barang + '\nWaktu: ' + Utilities.formatDate(new Date(), tz_(), 'dd/MM/yyyy HH:mm') + ' WIB';
  // Hanya pemberitahuan: data sudah tercatat, admin tidak perlu menyetujui apa pun
  emailAdmin_('Isian baru: ' + jenis + ' ' + nomor + ' — ' + (pic || '-'), teks + '\n\nData sudah tercatat otomatis di aplikasi. Email ini hanya pemberitahuan.');
  if (tgSiap_()) kirimTelegram_(teks);
}

/* ===================== PENGINGAT & PEMBATALAN OTOMATIS ===================== */
/**
 * Dipanggil dari pemeriksaan harian (cekHarian, ±06.00) — boleh juga dijalankan manual dari editor.
 * Isian form persediaan yang masih menunggu: diingatkan; yang lewat batas: dibatalkan (stok kembali).
 */
function cekSerahTerima() {
  if (!serahAktif_()) { Logger.log('Serah terima tidak aktif (Pengaturan → SERAH_AKTIF = Tidak).'); return 'tidak aktif'; }
  const user = { username: 'sistem' };
  const hariIni = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const batal = [], tunggu = [], kodes = [];
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    ['masuk', 'keluar'].forEach(function (mod) {
      const S = SERAH[mod], m = MODULES[mod], key = mod === 'masuk' ? 'noBast' : 'noFpb';
      ensureHead_(m, sheet_(m.sheet));
      const grup = {}, urut = [];
      readAll_(mod).filter(function (r) { return r.serah === S.tunggu; }).forEach(function (r) {
        const g = r[key] || r.id;
        if (!grup[g]) { grup[g] = []; urut.push(g); }
        grup[g].push(r);
      });
      urut.forEach(function (g) {
        const rows = grup[g], r = rows[0];
        const info = { mod: mod, nomor: r[key] || '(tanpa nomor)', rows: rows, r: r };
        if (r.batasSerah && hariIni > r.batasSerah) {
          rows.forEach(function (x) {
            putRow_(m.sheet, x._row, {
              'Status Serah Terima': S.batal,
              'Dikonfirmasi Oleh': 'sistem (lewat batas ' + x.batasSerah + ')',
              'Keterangan': safe_([x.keterangan, 'Dibatalkan otomatis ' + hariIni + ': tidak ' + (mod === 'masuk' ? 'diserahkan' : 'diambil') +
                ' sampai batas ' + x.batasSerah + '.'].filter(String).join('\n').slice(0, 2000))
            });
            kodes.push(x.kode);
          });
          batal.push(info);
        } else {
          tunggu.push(info);
        }
      });
    });
    invalidate_();
    if (batal.length) log_(user, 'BATAL OTOMATIS', 'serah terima', batal.map(function (x) { return x.mod + ' ' + x.nomor; }).join('; '));
  } finally { lock.releaseLock(); }

  // Stok & daftar pilihan form diperbarui setelah pembatalan (stok barang keluar kembali)
  if (kodes.length) {
    try { refreshStokSheet_(); formSyncPersediaan_(); sinkronPersediaan_(user, kodes, false); }
    catch (e) { log_(user, 'GAGAL SINKRON', 'serah terima', e && e.message ? e.message : e); }
  }
  batal.forEach(function (x) { kabariSerah_(x, 'batal'); });
  tunggu.forEach(function (x) { if (x.r.batasSerah) kabariSerah_(x, 'ingat'); });

  // Rekap untuk admin lewat email
  if (batal.length || tunggu.length) {
    const baris = function (x) {
      return '• ' + (x.mod === 'masuk' ? 'MASUK ' : 'KELUAR ') + x.nomor + ' — ' + (x.r.pic || '-') +
        (x.r.batasSerah ? ' (batas ' + x.r.batasSerah.split('-').reverse().join('/') + ')' : '');
    };
    const isi = 'Rekap serah terima gudang ' + hariIni.split('-').reverse().join('/') + '\n\n' +
      (tunggu.length ? 'Menunggu datang ke gudang (' + tunggu.length + '):\n' + tunggu.slice(0, 30).map(baris).join('\n') + '\n\n' : '') +
      (batal.length ? 'Dibatalkan otomatis hari ini (' + batal.length + '):\n' + batal.slice(0, 30).map(baris).join('\n') : '');
    if (typeof notifAdmin_ === 'function') notifAdmin_('Rekap serah terima: ' + tunggu.length + ' menunggu, ' + batal.length + ' dibatalkan', isi);
  }
  const ringkas = 'menunggu ' + tunggu.length + ', dibatalkan ' + batal.length;
  Logger.log('Serah terima: ' + ringkas);
  return ringkas;
}

/** Email ke pengisi: pengingat (jenis 'ingat') atau pemberitahuan pembatalan (jenis 'batal'). */
function kabariSerah_(x, jenis) {
  const r = x.r, mod = x.mod;
  const barang = x.rows.map(function (y) { return y.nama + ' — ' + y.qty + ' ' + (y.satuan || ''); });
  const aksi = mod === 'masuk' ? 'diserahkan ke gudang' : 'diambil di gudang';
  const judul = jenis === 'batal'
    ? 'DIBATALKAN: ' + (mod === 'masuk' ? 'Barang Masuk ' : 'Pengambilan Barang ') + x.nomor
    : 'Pengingat: ' + (mod === 'masuk' ? 'serahkan barang ' : 'ambil barang ') + x.nomor + ' sebelum ' + tglHari_(r.batasSerah);
  const teks = jenis === 'batal'
    ? 'Isian ' + (mod === 'masuk' ? 'barang masuk' : 'pengambilan barang') + ' No. ' + x.nomor + ' DIBATALKAN otomatis karena barang tidak ' + aksi +
      ' sampai batas ' + tglHari_(r.batasSerah) + '. Dokumen PDF yang sudah dikirim TIDAK BERLAKU. Bila masih diperlukan, silakan isi formulir lagi.'
    : 'Barang No. ' + x.nomor + ' BELUM ' + aksi + '. Batas: ' + tglHari_(r.batasSerah) + '. Bawa dokumen yang sudah dicetak' +
      (mod === 'keluar' ? ' (Surat Perintah bertanda tangan Direktur/Kepala Biro + BAST)' : ' (BAST)') +
      ' untuk ditandatangani bersama petugas gudang. Lewat batas, isian dibatalkan otomatis dan Anda harus mengisi formulir lagi.';
  const inst = getSettings_().INSTANSI || 'BAZNAS';
  if (r.emailPengisi && typeof emailDiizinkan_ === 'function' && emailDiizinkan_(r.emailPengisi)) {
    try {
      MailApp.sendEmail({
        to: r.emailPengisi, name: 'Gudang ' + inst, subject: judul,
        htmlBody: '<p>Yth. ' + escSt_(r.pic || 'Bapak/Ibu') + ',</p><p>' + escSt_(teks) + '</p><ul>' +
          barang.map(function (b) { return '<li>' + escSt_(b) + '</li>'; }).join('') + '</ul><p>Terima kasih.<br>Gudang ' + escSt_(inst) + '</p>'
      });
    } catch (e) { log_({ username: 'sistem' }, 'GAGAL EMAIL SERAH', mod, x.nomor + ' — ' + (e && e.message ? e.message : e)); }
  }
}

/* ===================== AKSES GOOGLE FORM: SEMUA @baznas.go.id TANPA MINTA IZIN ===================== */
/**
 * Publikasikan form dan jadikan responden "Siapa saja di BAZNAS dengan link" (Drive API, view=published).
 * Inilah yang menghilangkan layar "Anda memerlukan akses / Minta akses". Akun di luar domain tetap tidak bisa membuka form,
 * dan server tetap menolak email selain @baznas.go.id.
 */
function bukaAksesResponden_(form) {
  const out = [];
  const UMUM = ['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.id', 'outlook.com', 'hotmail.com', 'live.com', 'icloud.com', 'ymail.com'];
  const daftar = typeof domainEmail_ === 'function' ? domainEmail_() : [typeof DOMAIN_KANTOR !== 'undefined' ? DOMAIN_KANTOR : 'baznas.go.id'];
  // Email pribadi (Gmail dsb.) atau alamat satu per satu tidak bisa dibuka per domain → responden "siapa saja dengan link".
  // Server tetap hanya mencatat email yang ada di daftar.
  const siapaSaja = daftar.some(function (d) { return d === '*' || d.indexOf('@') >= 0 || UMUM.indexOf(d) >= 0; });
  const domains = siapaSaja ? [] : daftar;
  const dom = domains.join(', @') || 'siapa saja dengan link';
  try {
    if (typeof form.isPublished === 'function' && !form.isPublished()) { form.setPublished(true); out.push('form dipublikasikan'); }
  } catch (e) { out.push('status publikasi tidak bisa diatur dari skrip (' + (e && e.message ? e.message : e) + ')'); }
  const base = 'https://www.googleapis.com/drive/v3/files/' + form.getId() + '/permissions';
  const opt = function (extra) {
    return Object.assign({ headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true }, extra || {});
  };
  const tambah = function (izin) {
    const c = UrlFetchApp.fetch(base + '?supportsAllDrives=true', opt({
      method: 'post', contentType: 'application/json',
      payload: JSON.stringify(Object.assign({ role: 'reader', view: 'published', allowFileDiscovery: false }, izin))
    }));
    if (c.getResponseCode() >= 300) throw new Error('HTTP ' + c.getResponseCode() + ' — ' + c.getContentText().slice(0, 200));
  };
  try {
    const res = UrlFetchApp.fetch(base + '?supportsAllDrives=true&fields=permissions(id,type,role,domain,view)', opt());
    if (res.getResponseCode() !== 200) throw new Error('HTTP ' + res.getResponseCode() + ' — ' + res.getContentText().slice(0, 200));
    const perms = JSON.parse(res.getContentText()).permissions || [];
    if (siapaSaja) {
      const ada = perms.some(function (p) { return p.type === 'anyone' && p.view === 'published'; });
      if (!ada) tambah({ type: 'anyone' });
      out.push('responden: siapa saja dengan link bisa membuka form — yang dicatat hanya email terdaftar (' + teksDaftarEmail_() + ')');
      return out;
    }
    // Responden "siapa saja dengan link" dilepas agar hanya akun kantor
    perms.filter(function (p) { return p.type === 'anyone' && p.view === 'published'; }).forEach(function (p) {
      UrlFetchApp.fetch(base + '/' + p.id + '?supportsAllDrives=true', opt({ method: 'delete' }));
      out.push('responden "siapa saja dengan link" dilepas');
    });
    domains.forEach(function (d) {
      const ada = perms.some(function (p) { return p.type === 'domain' && String(p.domain || '').toLowerCase() === d && p.view === 'published'; });
      if (ada) { out.push('responden @' + d + ': sudah bisa mengisi tanpa minta izin'); return; }
      tambah({ type: 'domain', domain: d });
      out.push('responden @' + d + ': DIBUKA — semua pegawai bisa mengisi tanpa minta izin');
    });
  } catch (e) {
    out.push('⚠️ responden @' + dom + ' belum bisa dibuka otomatis (' + (e && e.message ? e.message : e) + '). ' +
      'Buka form di editor → tombol "Publikasikan"/"Published" → Responden → pilih ' + (siapaSaja ? '"Siapa saja dengan link".' : '"Siapa saja di organisasi dengan link".'));
  }
  return out;
}

/** Jalankan dari editor (pilih bukaAksesFormSemua lalu Run) bila user masih diminta "Minta akses". */
function bukaAksesFormSemua() {
  const props = PropertiesService.getScriptProperties();
  [['Form Barang Persediaan', 'GFORM_PERSEDIAAN_ID'], ['Form Barang Non-Persediaan', 'GFORM_TITIPAN_ID']].forEach(function (f) {
    const id = props.getProperty(f[1]);
    if (!id) { Logger.log(f[0] + ': belum dibuat.'); return; }
    try { Logger.log(f[0] + ': ' + aturAksesForm_(FormApp.openById(id)).join('; ')); }
    catch (e) { Logger.log(f[0] + ': GAGAL — ' + (e && e.message ? e.message : e)); }
  });
}
