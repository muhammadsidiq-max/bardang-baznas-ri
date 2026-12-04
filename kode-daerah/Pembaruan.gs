/**
 * PEMBARUAN BARDANG UNTUK BAZNAS DAERAH
 * Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *
 * Kode terbaru diterbitkan pusat di GitHub (folder kode-daerah, berkas versi.json).
 * Aplikasi daerah memeriksa folder itu: bila ada versi yang lebih baru, Admin daerah melihat
 * pemberitahuan + daftar file dengan link kode yang tinggal disalin. Tidak ada yang berubah sendiri,
 * jadi daerah yang mengembangkan kodenya sendiri tetap memegang kendali.
 *
 * DI PUSAT, setiap menerbitkan versi baru:
 *   1. Naikkan BARDANG_VERSI di Code.gs (mis. '2027.01.15').
 *   2. Unggah file yang berubah ke GitHub: bardang-baznas-ri/kode-daerah/ (nama file sama persis).
 *   3. Ubah versi.json di folder itu: "versi" sama dengan BARDANG_VERSI, isi "catatan" (apa yang baru).
 *   4. Tempel kode yang sama ke template daerah (agar salinan baru langsung versi terbaru).
 */
const SUMBER_PEMBARUAN = 'https://raw.githubusercontent.com/muhammadsidiq-max/bardang-baznas-ri/main/kode-daerah/';
const FOLDER_PEMBARUAN = 'https://github.com/muhammadsidiq-max/bardang-baznas-ri/tree/main/kode-daerah';

/** 1 bila a lebih baru dari b, -1 bila lebih lama, 0 bila sama. Format: 2026.12.04 atau 2026.12.04.2 */
function bandingVersi_(a, b) {
  const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] || 0, q = y[i] || 0;
    if (p !== q) return p > q ? 1 : -1;
  }
  return 0;
}

/** Info versi untuk halaman Pengaturan & dashboard Admin. Hasil GitHub disimpan 6 jam agar aplikasi tetap cepat. */
function infoPembaruan_(paksa) {
  const out = {
    versi: BARDANG_VERSI, pusat: bardangPusat_(), ada: false, terbaru: '', tanggal: '', catatan: [], file: [],
    folder: FOLDER_PEMBARUAN, editor: 'https://script.google.com/d/' + ScriptApp.getScriptId() + '/edit'
  };
  if (out.pusat) return out; // pusat adalah sumber pembaruan, tidak memeriksa
  const cache = CacheService.getScriptCache();
  let teks = paksa ? null : cache.get('BARDANG_PEMBARUAN');
  if (!teks) {
    try {
      const r = UrlFetchApp.fetch(SUMBER_PEMBARUAN + 'versi.json?t=' + Date.now(), { muteHttpExceptions: true });
      if (r.getResponseCode() === 200) { teks = r.getContentText(); cache.put('BARDANG_PEMBARUAN', teks, 6 * 60 * 60); }
      else out.galat = 'Server pembaruan menjawab ' + r.getResponseCode() + '.';
    } catch (e) { out.galat = 'Tidak bisa menghubungi server pembaruan: ' + (e && e.message ? e.message : e); }
  }
  let d = {};
  try { d = JSON.parse(teks || '{}'); } catch (e) { out.galat = 'Berkas versi.json tidak terbaca.'; }
  out.terbaru = String(d.versi || '');
  out.tanggal = String(d.tanggal || '');
  out.catatan = Array.isArray(d.catatan) ? d.catatan.map(String).slice(0, 30) : [];
  out.file = (Array.isArray(d.file) ? d.file : []).map(function (f) {
    const nama = String(typeof f === 'string' ? f : (f && f.nama) || '').trim();
    if (!/^[\w-]+\.(gs|html)$/.test(nama)) return null;
    return { nama: nama, baru: !!(f && f.baru), url: SUMBER_PEMBARUAN + nama };
  }).filter(Boolean);
  out.ada = !!out.terbaru && bandingVersi_(out.terbaru, BARDANG_VERSI) > 0;
  return out;
}

/** Jalankan dari editor (pilih cekPembaruan lalu Run): lihat versi terpasang & versi terbaru di Execution log. */
function cekPembaruan() {
  const i = infoPembaruan_(true);
  Logger.log('Versi terpasang: ' + i.versi + (i.pusat ? ' (BARDANG pusat — sumber pembaruan)' : ''));
  if (i.pusat) return;
  if (i.galat) Logger.log('⚠️ ' + i.galat);
  if (!i.ada) { Logger.log('✓ Sudah versi terbaru' + (i.terbaru ? ' (' + i.terbaru + ')' : '') + '.'); return; }
  Logger.log('Versi baru tersedia: ' + i.terbaru + (i.tanggal ? ' (' + i.tanggal + ')' : ''));
  i.catatan.forEach(function (c) { Logger.log('  • ' + c); });
  Logger.log('Ganti isi file berikut (buka link, Ctrl+A, Ctrl+C, tempel ke file bernama sama, Ctrl+S):');
  i.file.forEach(function (f) { Logger.log('  ' + f.nama + (f.baru ? ' (FILE BARU: buat dulu lewat + )' : '') + ' → ' + f.url); });
  Logger.log('Lalu Deploy → Manage deployments → pensil → New version → Deploy.');
}
