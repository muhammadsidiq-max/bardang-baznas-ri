/**
 * ============================================================
 *  BARCODE, SCAN BARANG KELUAR, DAN QC BARANG GUDANG
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Pasang: File > + > Script, beri nama QC, tempel isi file ini, Simpan.
 *  Lalu jalankan SEKALI dari editor (pilih fungsinya, klik Run):
 *    1. pasangBarcodeQC   → kode barcode untuk semua barang lama + sheet QC_BARANG + pengingat harian 07.00 WIB.
 *  Fungsi lain (opsional, dari editor):
 *    - cekQCHarian        → kirim info "segera distribusikan" sekarang juga (untuk mencoba).
 *    - hapusPengingatQC   → mematikan pengingat harian.
 *
 *  Aturan yang dijaga agar data tidak berubah saat dipakai:
 *   - Kode barcode (mis. BRD260021) dibuat server satu kali, tidak bisa diubah dari aplikasi,
 *     dan nomornya tidak pernah dipakai ulang walau barangnya dihapus (penghitung di Script Properties).
 *   - Satu barcode = satu No. BAST/PPD (satu batch) di Master Barang.
 *   - Barang kedaluwarsa / hasil QC terakhir "Tidak Lulus" tidak bisa dikeluarkan, kecuali untuk
 *     retur atau pemusnahan (tulis "Retur" / "Pemusnahan" di Keperluan).
 *   - Scan keluar beberapa barang disimpan dengan SATU No. BAST; bila satu barang gagal, semuanya dibatalkan.
 */

const QC_SHEET_JENIS = ['Penerimaan Barang', 'Pemeriksaan Berkala', 'Sebelum Dikeluarkan', 'Stock Opname'];
const QC_KHUSUS_KELUAR = /retur|musnah/i;   // keperluan yang boleh mengeluarkan barang kedaluwarsa / karantina
const BARCODE_AWAL = 'BRD';
const BARCODE_RE = /^BRD(\d{2})(\d{4,})$/;
const QC_PROP_KIRIM = 'QC_INFO_TERKIRIM';

/* ===================== CODE 128 (dipakai untuk label di aplikasi & PDF) ===================== */
const C128_ = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'.split(' ');
const C128_STOP_ = '2331112';

/**
 * Pola lebar batang Code 128-B: deretan angka 1–4 (batang, spasi, batang, …) dari kode, termasuk
 * start, checksum, dan stop. Browser menggambar barcode dari pola ini, jadi hasilnya selalu sama.
 */
function code128Pola_(teks) {
  teks = String(teks == null ? '' : teks);
  if (!/^[\x20-\x7E]{1,40}$/.test(teks)) throw new Error('Kode barcode tidak valid: ' + teks);
  const kode = [104];
  for (let i = 0; i < teks.length; i++) kode.push(teks.charCodeAt(i) - 32);
  let sum = 104;
  for (let i = 1; i < kode.length; i++) sum += kode[i] * i;
  kode.push(sum % 103);
  return kode.map(function (k) { return C128_[k]; }).join('') + C128_STOP_;
}

/* ===================== NOMOR BARCODE ===================== */
function barcodeSah_(v) { return BARCODE_RE.test(String(v || '').trim()); }

/**
 * Kode barcode berikutnya: BRD + 2 digit tahun + 4 digit urut (BRD260001). Urut per tahun.
 * Penghitung disimpan di Script Properties sehingga nomor tidak pernah dipakai ulang.
 * Dipanggil saat kunci skrip sedang dipegang (di dalam saveRecord_ / pastikanBarcode_).
 */
function barcodeBaru_(iso) {
  const yy = String(iso && /^\d{4}-/.test(iso) ? iso : Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd')).slice(2, 4);
  const props = PropertiesService.getScriptProperties();
  const key = 'BARCODE_SEQ_' + yy;
  let max = Number(props.getProperty(key) || 0) || 0;
  readAll_('master').forEach(function (r) {
    const m = String(r.barcode || '').match(BARCODE_RE);
    if (m && m[1] === yy) max = Math.max(max, Number(m[2]));
  });
  const n = max + 1;
  props.setProperty(key, String(n));
  const kode = BARCODE_AWAL + yy + String(n).padStart(4, '0');
  if (readAll_('master').some(function (r) { return r.barcode === kode; })) throw new Error('Kode barcode ganda ' + kode + '. Coba simpan lagi.');
  return kode;
}

/** Beri kode barcode ke barang Master yang belum punya (aman dijalankan berulang). Mengembalikan jumlah yang diberi kode. */
function pastikanBarcode_(pakaiKunci) {
  invalidate_();
  if (!readAll_('master').some(function (r) { return !barcodeSah_(r.barcode); })) return 0;
  const lock = LockService.getScriptLock();
  if (pakaiKunci !== false && !lock.tryLock(20000)) return 0; // dicoba lagi lain kali
  try {
    const m = MODULES.master, sh = sheet_(m.sheet);
    const head = ensureHead_(m, sh);
    const col = head.indexOf('Kode Barcode') + 1;
    invalidate_();
    const kosong = readAll_('master').filter(function (r) { return !barcodeSah_(r.barcode); })
      .sort(function (a, b) { return (a.tanggalMasuk || a.createdAt || '9').localeCompare(b.tanggalMasuk || b.createdAt || '9') || a._row - b._row; });
    kosong.forEach(function (r) {
      const kode = barcodeBaru_(r.tanggalMasuk || '');
      sh.getRange(r._row, col).setValue(kode);
      r.barcode = kode; // agar urutan berikutnya ikut terhitung (readAll_ masih memakai memo yang sama)
    });
    invalidate_();
    if (kosong.length) log_({ username: 'sistem' }, 'BARCODE', 'master', kosong.length + ' barang diberi kode barcode');
    return kosong.length;
  } finally { if (pakaiKunci !== false) lock.releaseLock(); }
}

/** Cari barang dari hasil scan: kode barcode atau No. BAST/PPD. */
function cariScan_(teks) {
  const t = String(teks || '').trim().toUpperCase();
  if (!t) return null;
  return readAll_('master').filter(function (r) { return String(r.barcode).toUpperCase() === t || String(r.kode).toUpperCase() === t; })[0] || null;
}

/* ===================== SHEET QC ===================== */
function buatSheetQC_() { return buatSheetQCDasar_(); }

function qcRows_() {
  try { return readAll_('qc'); } catch (e) { return []; }
}

/* ===================== STATUS QC SETIAP BATCH ===================== */
function qcAngka_(v, def, min, max) {
  const n = Math.floor(Number(String(v == null ? '' : v).trim()));
  return n >= min && n <= max ? n : def;
}

function qcCfg_() {
  const st = getSettings_();
  const c = {
    kritis: qcAngka_(st.QC_EXP_KRITIS, 30, 1, 365),
    waspada: qcAngka_(st.QC_EXP_WASPADA, 90, 1, 730),
    lama: qcAngka_(st.QC_SIMPAN_LAMA, 60, 1, 1095),
    maks: qcAngka_(st.QC_SIMPAN_MAKS, 90, 1, 1095),
    interval: qcAngka_(st.QC_INTERVAL_HARI, 30, 1, 365)
  };
  if (c.waspada < c.kritis) c.waspada = c.kritis;
  if (c.maks < c.lama) c.maks = c.lama;
  return c;
}

function qcHariIni_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }

/** Selisih hari b − a (keduanya yyyy-MM-dd). */
function qcSelisih_(a, b) {
  const p = function (s) { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN; };
  const d = Math.round((p(b) - p(a)) / 864e5);
  return isNaN(d) ? null : d;
}

function qcTgl_(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Number(m[3]) + ' ' + BULAN_ID[Number(m[2]) - 1] + ' ' + m[1] : '-';
}

/**
 * Status setiap batch (No. BAST/PPD) di Master Barang:
 *  - Tanggal kedaluwarsa: dari QC terakhir yang mengisinya (sudah dicek fisik), bila tidak ada dari Barang Masuk (yang paling awal).
 *  - Lama disimpan: sejak Tanggal Masuk Pertama.
 *  - lvl 4 = Kedaluwarsa / Karantina (tidak boleh disalurkan), 3 = Kritis, 2 = Terlalu Lama, 1 = Waspada / Lama Disimpan, 0 = Aman.
 */
function statusQC_() {
  if (MEMO_._qc) return MEMO_._qc;
  const cfg = qcCfg_(), today = qcHariIni_();
  const qc = qcRows_().slice().sort(function (a, b) {
    return (b.tanggal || '').localeCompare(a.tanggal || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  const terakhir = {}, terakhirExp = {};
  qc.forEach(function (r) {
    if (!terakhir[r.kode]) terakhir[r.kode] = r;
    if (r.exp && !terakhirExp[r.kode]) terakhirExp[r.kode] = r.exp;
  });
  const expMasuk = {}, batch = {}, picMasuk = {};
  trx_('masuk').forEach(function (r) {
    if (r.exp && (!expMasuk[r.kode] || r.exp < expMasuk[r.kode])) expMasuk[r.kode] = r.exp;
    if (r.batch && !batch[r.kode]) batch[r.kode] = r.batch;
    if (r.pic && !picMasuk[r.kode]) picMasuk[r.kode] = r.pic; // PIC yang menyerahkan / menitipkan (untuk label)
  });
  const map = {}, list = [];
  computeStock_().list.forEach(function (s) {
    if (!s.terdaftar) return;
    const q = terakhir[s.kode] || null;
    const exp = terakhirExp[s.kode] || expMasuk[s.kode] || '';
    const sisa = exp ? qcSelisih_(today, exp) : null;
    const umur = s.masukPertama ? Math.max(0, qcSelisih_(s.masukPertama, today) || 0) : null;
    const karantina = !!q && /^Tidak Lulus/i.test(String(q.hasil || ''));
    let lvl = 0, teks = 'Aman';
    const why = [];
    if (sisa !== null && sisa < 0) { lvl = 4; teks = 'Kedaluwarsa'; why.push('lewat ' + (-sisa) + ' hari dari tanggal kedaluwarsa'); }
    else if (karantina) { lvl = 4; teks = 'Karantina'; why.push('QC ' + qcTgl_(q.tanggal) + ' tidak lulus'); }
    else {
      if (sisa !== null && sisa <= cfg.kritis) { lvl = 3; teks = 'Kritis'; why.push('kedaluwarsa ' + sisa + ' hari lagi'); }
      else if (sisa !== null && sisa <= cfg.waspada) { lvl = 1; teks = 'Waspada'; why.push('kedaluwarsa ' + sisa + ' hari lagi'); }
      if (umur !== null && umur >= cfg.maks) { if (lvl < 2) { lvl = 2; teks = 'Terlalu Lama'; } why.push('disimpan ' + umur + ' hari'); }
      else if (umur !== null && umur >= cfg.lama) { if (lvl < 1) { lvl = 1; teks = 'Lama Disimpan'; } why.push('disimpan ' + umur + ' hari'); }
    }
    const ada = s.stok > 0;
    if (!ada && lvl < 4) { lvl = 0; teks = 'Stok Habis'; }
    const qcHari = q ? qcSelisih_(q.tanggal, today) : null;
    const o = {
      kode: s.kode, barcode: s.barcode || '', nama: s.nama, satuan: s.satuan, kategori: s.kategori, lokasi: s.lokasi,
      sumber: s.sumber, asal: s.asal, pic: picMasuk[s.kode] || '', stok: s.stok, masukPertama: s.masukPertama || '', masukTerakhir: s.masukTerakhir || '',
      exp: exp, sisa: sisa, umur: umur, batch: batch[s.kode] || (q && q.batch) || '',
      lvl: lvl, teks: teks, why: why.join(' · '), blokir: lvl === 4,
      qcTanggal: q ? q.tanggal : '', qcHasil: q ? q.hasil : '', qcTindakan: q ? q.tindakan : '',
      qcDue: ada && (!q || qcHari === null || qcHari > cfg.interval), ada: ada,
      labelCetak: s.labelCetak || '', isiPaket: s.isiPaket || ''
    };
    map[s.kode] = o;
    list.push(o);
  });
  const prioritas = list.filter(function (x) { return x.ada && x.lvl >= 1 && x.lvl < 4; }).sort(urutPrioritas_);
  const karantina = list.filter(function (x) { return x.ada && x.lvl === 4; }).sort(urutPrioritas_);
  const hit = function (f) { return list.filter(function (x) { return x.ada && f(x); }).length; };
  const kpi = {
    batch: hit(function () { return true; }),
    blokir: karantina.length,
    kritis: hit(function (x) { return x.lvl === 3; }),
    waspada: hit(function (x) { return x.lvl < 4 && x.sisa !== null && x.sisa > cfg.kritis && x.sisa <= cfg.waspada; }),
    lama: hit(function (x) { return x.lvl < 4 && x.umur !== null && x.umur >= cfg.maks; }),
    qcDue: hit(function (x) { return x.qcDue; }),
    tanpaExp: hit(function (x) { return !x.exp; }),
    labelBaru: list.filter(function (x) { return x.ada && !x.labelCetak; }).length
  };
  MEMO_._qc = { cfg: cfg, today: today, list: list, map: map, prioritas: prioritas, karantina: karantina, kpi: kpi };
  return MEMO_._qc;
}

/** FEFO: yang paling dulu kedaluwarsa paling atas, lalu yang paling lama disimpan. */
function urutPrioritas_(a, b) {
  const ea = a.sisa === null ? 1e6 : a.sisa, eb = b.sisa === null ? 1e6 : b.sisa;
  return b.lvl - a.lvl || ea - eb || (b.umur || 0) - (a.umur || 0) || String(a.nama).localeCompare(String(b.nama), 'id');
}

/** Data QC untuk dashboard (juga dashboard publik sebelum login): hanya kolom yang aman dibagikan. */
function qcPublik_() {
  const q = statusQC_();
  const pilih = function (x) {
    return { kode: x.kode, barcode: x.barcode, nama: x.nama, satuan: x.satuan, kategori: x.kategori, lokasi: x.lokasi, stok: x.stok,
      exp: x.exp, sisa: x.sisa, umur: x.umur, lvl: x.lvl, teks: x.teks, why: x.why, qcTanggal: x.qcTanggal, qcHasil: x.qcHasil,
      qcDue: x.qcDue, masukPertama: x.masukPertama, isiPaket: x.isiPaket };
  };
  return {
    cfg: q.cfg, today: q.today, kpi: q.kpi,
    list: q.list.filter(function (x) { return x.ada; }).sort(urutPrioritas_).map(pilih),
    prioritas: q.prioritas.map(pilih), karantina: q.karantina.map(pilih)
  };
}

/** Rincian satu barang + riwayat QC (untuk jendela rincian; publik tanpa nama pemeriksa & catatan internal). */
function qcDetail_(kode, publik) {
  const q = statusQC_();
  const x = q.map[String(kode || '')];
  if (!x) throw new Error('Barang tidak ditemukan.');
  const riwayat = qcRows_().filter(function (r) { return r.kode === x.kode; })
    .sort(function (a, b) { return (b.tanggal || '').localeCompare(a.tanggal || '') || (b.createdAt || '').localeCompare(a.createdAt || ''); })
    .slice(0, publik ? 10 : 50).map(function (r) {
      const o = { tanggal: r.tanggal, jenisQC: r.jenisQC, qty: r.qty, rusak: r.rusak, exp: r.exp, kemasan: r.kemasan, fisik: r.fisik,
        suhu: r.suhu, rh: r.rh, hasil: r.hasil, tindakan: r.tindakan,
        temuan: ['cekLabel', 'cekIzin', 'cekHalal', 'cekBast', 'cekPalet', 'cekHama', 'cekKimia', 'cekFefo', 'cekTumpuk', 'cekLabelBc']
          .filter(function (k) { return r[k] === 'Tidak'; }).map(function (k) {
            return MODULES.qc.fields.filter(function (f) { return f.key === k; })[0].label;
          }) };
      if (!publik) { o.pemeriksa = r.pemeriksa; o.keterangan = r.keterangan; o.lampiran = r.lampiran; o.id = r.id; }
      return o;
    });
  return { item: x, riwayat: riwayat, cfg: q.cfg, today: q.today };
}

/* ===================== ATURAN BARANG KELUAR ===================== */
/** Tolak barang kedaluwarsa / karantina, kecuali keperluan retur atau pemusnahan. Dipanggil dari HOOKS.keluar. */
function cekKeluarQC_(rec, ex) {
  if (ex && ex.kode === rec.kode && Number(ex.qty) >= Number(rec.qty)) return; // perubahan data lama (tidak menambah) tetap boleh
  if (QC_KHUSUS_KELUAR.test([rec.keperluan, rec.tujuan, rec.keterangan].join(' '))) return;
  const s = statusQC_().map[rec.kode];
  if (s && s.blokir) {
    throw new Error(s.nama + ' (' + s.kode + ') berstatus ' + s.teks + ': ' + s.why + '. Barang ini tidak boleh disalurkan. ' +
      'Bila dikeluarkan untuk retur atau pemusnahan, tulis "Retur" atau "Pemusnahan" di Keperluan.');
  }
}

/* ===================== SCAN BARANG KELUAR (seperti kasir) ===================== */
/**
 * Simpan beberapa barang hasil scan sebagai Barang Keluar dengan SATU No. BAST.
 * p.items = [{ kode, qty }], p.record = data pengambilan (sama untuk semua barang).
 * Semua stok diperiksa dulu; bila satu barang gagal disimpan, barang yang sudah tersimpan dibatalkan.
 */
function scanKeluar_(user, p) {
  const raw = Array.isArray(p.items) ? p.items : [];
  if (!raw.length) throw new Error('Keranjang masih kosong. Scan barang dulu.');
  // Pengambilan URGENT: hanya Admin; wajib nama pemberi ACC, alasan, dan screenshot ACC (WhatsApp) dari user
  const ug = p.urgent && typeof p.urgent === 'object' ? p.urgent : null;
  if (ug) {
    if (!user || user.role !== 'Admin') throw new Error('Pengambilan urgent hanya bisa dicatat oleh Admin.');
    if (!String(ug.acc || '').trim()) throw new Error('Isi nama Direktur/Kepala Biro yang memberi ACC urgent.');
    if (!String(ug.alasan || '').trim()) throw new Error('Isi alasan pengambilan urgent.');
    if (!ug.bukti || !ug.bukti.data) throw new Error('Lampirkan screenshot ACC/oke dari Direktur (WhatsApp).');
  }
  if (raw.length > 50) throw new Error('Maksimal 50 jenis barang dalam satu BAST.');
  invalidate_();
  pastikanBarcode_();
  invalidate_();
  const st = computeStock_().map;
  const gabung = {}, items = [];
  raw.forEach(function (x) {
    const mi = cariScan_(x && x.kode);
    if (!mi) throw new Error('Barang "' + (x && x.kode) + '" tidak ada di Master Barang.');
    const qty = Number(String(x.qty == null ? '' : x.qty).replace(',', '.'));
    if (!(qty > 0) || !isFinite(qty)) throw new Error('Jumlah ' + mi.nama + ' harus lebih dari 0.');
    if (gabung[mi.kode]) gabung[mi.kode].qty += qty;
    else { gabung[mi.kode] = { kode: mi.kode, nama: mi.nama, satuan: mi.satuan, qty: qty }; items.push(gabung[mi.kode]); }
  });
  items.forEach(function (x) {
    const s = st[x.kode];
    const sisa = s ? s.stok : 0;
    if (x.qty > sisa) throw new Error('Stok ' + x.nama + ' tidak cukup: diminta ' + x.qty + ', sisa ' + sisa + ' ' + x.satuan + '.');
  });
  // Data pengambilan: hanya kolom Barang Keluar yang memang diisi dari form
  const umum = {};
  const lewati = ['kode', 'nama', 'satuan', 'qty', 'noFpb', 'serah', 'tanggalSerah', 'batasSerah', 'petugasSerah', 'emailPengisi', 'lampiran'];
  MODULES.keluar.fields.forEach(function (f) {
    if (f.hidden || f.formOnly || lewati.indexOf(f.key) >= 0) return;
    const v = p.record ? p.record[f.key] : '';
    umum[f.key] = v == null ? '' : v;
  });
  if (p.record && p.record.emailPengisi) umum.emailPengisi = String(p.record.emailPengisi).trim();
  let isiUrgent = null;
  // URGENT: No. Surat Perintah dibuat otomatis berurutan (SPPB-URGENT/001/XII/2026, …) dan Keterangan diberi tanda [URGENT]
  let noSpUrgent = '';
  if (ug) {
    noSpUrgent = nomorSpUrgent_(umum.tanggal);
    umum.noSppb = noSpUrgent;
    umum.keterangan = /\[URGENT\]/i.test(String(umum.keterangan || '')) ? umum.keterangan : ('[URGENT] ' + String(umum.keterangan || '')).trim();
  }
  if (ug) {
    const nama = String(ug.bukti.name || 'Screenshot ACC urgent.jpg');
    const up = uploadFile_({ data: ug.bukti.data, mime: ug.bukti.mime, name: 'ACC Urgent - ' + nama });
    isiUrgent = { urgent: 'Ya', accUrgent: String(ug.acc).trim().slice(0, 150), alasanUrgent: String(ug.alasan).trim().slice(0, 500), buktiUrgent: up.url };
  }
  const ids = [];
  let nomor = '';
  ISIAN_SERVER_ = isiUrgent ? { mod: 'keluar', isi: isiUrgent } : null;
  try {
    items.forEach(function (x) {
      const input = Object.assign({}, umum, { id: '', kode: x.kode, qty: x.qty });
      if (nomor) input.noFpb__pakai = nomor;
      const res = saveRecord_(user, 'keluar', input);
      ids.push(res.id);
      if (!nomor) {
        invalidate_();
        const r = readAll_('keluar').filter(function (y) { return y.id === res.id; })[0];
        nomor = r ? r.noFpb : '';
      }
    });
  } catch (e) {
    ids.slice().reverse().forEach(function (id) {
      try { deleteRecord_(user, 'keluar', id); }
      catch (e2) { log_(user, 'GAGAL BATAL SCAN', 'keluar', id + ' — ' + (e2 && e2.message ? e2.message : e2)); }
    });
    throw new Error((ids.length ? 'Dibatalkan, tidak ada yang tersimpan. ' : '') + (e && e.message ? e.message : e));
  } finally { ISIAN_SERVER_ = null; }
  log_(user, ug ? 'SCAN KELUAR URGENT' : 'SCAN KELUAR', 'keluar', nomor + ' — ' + items.map(function (x) { return x.nama + ' ' + x.qty + ' ' + x.satuan; }).join('; ') +
    (isiUrgent ? ' — ACC: ' + isiUrgent.accUrgent : ''));
  return { noFpb: nomor, ids: ids, urgent: !!ug, noSppb: noSpUrgent };
}

/* ===================== NOMOR SURAT PERINTAH URGENT (OTOMATIS) ===================== */
/**
 * Format No. Surat Perintah untuk pengambilan URGENT dari Kasir. {no} = urutan urgent dalam setahun (001, 002, …),
 * {bulan} = bulan Romawi, {tahun} = tahun dari Tanggal pengambilan. Kata URGENT ikut tercetak di Surat Perintah,
 * BAST (Dokumen Dasar), daftar Barang Keluar, dan laporan, sehingga admin & atasan langsung tahu.
 */
const FORMAT_SP_URGENT = 'SPPB-URGENT/{no}/{bulan}/{tahun}';
function nomorSpUrgent_(tanggal) {
  const t0 = tanggal instanceof Date ? Utilities.formatDate(tanggal, tz_(), 'yyyy-MM-dd') : String(tanggal || '');
  const iso = /^\d{4}-\d{2}-\d{2}/.test(t0) ? t0.slice(0, 10) : Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const th = iso.slice(0, 4), bl = Number(iso.slice(5, 7));
  const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const props = PropertiesService.getScriptProperties(), key = 'SP_URGENT_SEQ_' + th;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    // Urutan dari penghitung + nomor urgent yang sudah ada di Barang Keluar (tidak pernah dipakai ulang)
    let max = Number(props.getProperty(key) || 0) || 0;
    invalidate_();
    readAll_('keluar').forEach(function (r) {
      const m = String(r.noSppb || '').match(/URGENT\/(\d+)\/[IVX]+\/(\d{4})/i);
      if (m && m[2] === th) max = Math.max(max, Number(m[1]) || 0);
    });
    const n = max + 1;
    props.setProperty(key, String(n));
    return FORMAT_SP_URGENT.replace('{no}', String(n).padStart(3, '0')).replace('{bulan}', ROMAWI[bl - 1] || '').replace('{tahun}', th);
  } finally { lock.releaseLock(); }
}

/** Salinan baris Barang Keluar yang dilengkapi asal/sumber/PIC penitip dari Master Barang (untuk BAST). */
function lengkapiSumberRows_(rows) {
  let map = {};
  try { map = statusQC_().map || {}; } catch (e) { map = {}; }
  return rows.map(function (r) {
    const m = map[r.kode] || {};
    return Object.assign({}, r, { asal: r.asal || m.asal || '', sumber: r.sumber || m.sumber || '', pic: m.pic || '' });
  });
}

/* ===================== LABEL BARCODE ===================== */
/**
 * Tanda sumber barang untuk label & BAST, mis. "PENYEDIA: PT Abadi", "MUZAKI: Bpk. Fulan",
 * "DONATUR: PT X", "TITIPAN: Divisi Y · PIC penitip: Budi". Kosong bila asal & sumber belum diisi.
 */
function tandaSumber_(asal, sumber, pic) {
  asal = String(asal || ''); sumber = String(sumber || '').trim(); pic = String(pic || '').trim();
  const jenis = /^Titipan/i.test(asal) ? 'TITIPAN' : /Donatur/i.test(asal) ? 'DONATUR'
    : /^Pengumpulan|Muzaki/i.test(asal) ? 'MUZAKI' : /^Pengadaan|Penyedia/i.test(asal) ? 'PENYEDIA' : '';
  if (!jenis && !sumber) return '';
  return (jenis || 'SUMBER') + (sumber ? ': ' + sumber : '') + (jenis === 'TITIPAN' && pic ? ' · PIC penitip: ' + pic : '');
}

/** Data label untuk semua barang di Master Barang (pola batang dibuat server). */
function labelData_() {
  pastikanBarcode_();
  invalidate_();
  const q = statusQC_();
  const inst = getSettings_().INSTANSI || 'BAZNAS';
  return {
    instansi: inst,
    items: q.list.filter(function (x) { return barcodeSah_(x.barcode); }).map(function (x) {
      return { kode: x.kode, barcode: x.barcode, pola: code128Pola_(x.barcode), nama: x.nama, satuan: x.satuan, lokasi: x.lokasi,
        stok: x.stok, ada: x.ada, masuk: x.masukPertama, exp: x.exp, batch: x.batch, labelCetak: x.labelCetak, lvl: x.lvl, teks: x.teks,
        isiPaket: x.isiPaket, asal: x.asal || '', sumber: x.sumber || '', pic: x.pic || '', dihapus: labelDihapus_(x.labelCetak) };
    }).sort(function (a, b) { return (a.labelCetak ? 1 : 0) - (b.labelCetak ? 1 : 0) || String(b.masuk).localeCompare(String(a.masuk)); })
  };
}

/** Tandai label sudah dicetak (kolom tersembunyi "Label Dicetak" di Master Barang). */
function labelTandai_(user, p) {
  const kodes = (Array.isArray(p.kodes) ? p.kodes : []).map(String);
  if (!kodes.length) return 0;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const m = MODULES.master;
    ensureHead_(m, sheet_(m.sheet));
    invalidate_();
    const now = fmtDT_(new Date());
    let n = 0;
    readAll_('master').forEach(function (r) {
      if (kodes.indexOf(r.kode) < 0) return;
      putRow_(m.sheet, r._row, { 'Label Dicetak': now });
      n++;
    });
    invalidate_();
    log_(user, 'CETAK LABEL', 'master', n + ' label');
    return n;
  } finally { lock.releaseLock(); }
}

/** PDF label (dilampirkan di email admin). Batang digambar dengan garis tepi agar tercetak tajam. */
function labelPdf_(items) {
  const esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const inst = getSettings_().INSTANSI || 'BAZNAS';
  const bars = function (pola) {
    let html = '', hitam = true;
    for (let i = 0; i < pola.length; i++) {
      const w = (Number(pola.charAt(i)) * 0.3).toFixed(2);
      html += hitam ? '<span style="display:inline-block;height:13mm;width:0;border-left:' + w + 'mm solid #000"></span>'
        : '<span style="display:inline-block;height:13mm;width:' + w + 'mm"></span>';
      hitam = !hitam;
    }
    return html;
  };
  const sel = items.map(function (x) {
    return '<td style="width:63mm;height:34mm;border:0.3mm dashed #999;padding:2mm 3mm;vertical-align:top">' +
      '<div style="font-size:7pt;font-weight:bold;border-bottom:0.3mm solid #000">GUDANG ' + esc(inst).toUpperCase() + '</div>' +
      '<div style="font-size:9pt;font-weight:bold;margin:1mm 0">' + esc(x.nama) + '</div>' +
      (x.isiPaket ? '<div style="font-size:6.5pt">Isi: ' + esc(String(x.isiPaket).split(/\r?\n/).filter(String).join(', ')).slice(0, 110) + '</div>' : '') +
      (tandaSumber_(x.asal, x.sumber, x.pic) ? '<div style="font-size:6.5pt;font-weight:bold">' + esc(tandaSumber_(x.asal, x.sumber, x.pic)).slice(0, 120) + '</div>' : '') +
      '<div style="font-size:0;white-space:nowrap;padding-left:3mm">' + bars(code128Pola_(x.barcode)) + '</div>' +
      '<div style="font:bold 9pt monospace;letter-spacing:1pt;text-align:center">' + esc(x.barcode) + '</div>' +
      '<div style="font-size:7pt">Masuk: ' + qcTgl_(x.masukPertama) + ' &nbsp; Exp: <b>' + (x.exp ? qcTgl_(x.exp) : '-') + '</b><br>' + esc(x.kode) + '</div></td>';
  });
  let rows = '';
  for (let i = 0; i < sel.length; i += 3) rows += '<tr>' + sel.slice(i, i + 3).join('') + '</tr>';
  const html = '<html><head><meta charset="utf-8"><style>@page{size:A4;margin:8mm}body{font-family:Arial,sans-serif;margin:0}table{border-collapse:separate;border-spacing:2mm}</style></head><body><table>' + rows + '</table></body></html>';
  return HtmlService.createHtmlOutput(html).getBlob().getAs('application/pdf').setName('Label Barcode ' + items.map(function (x) { return x.barcode; }).join('-').slice(0, 120) + '.pdf');
}

/**
 * Pemberitahuan ke admin setiap ada barang masuk dari Google Form: label siap cetak (PDF + link aplikasi).
 * kodes = satu No. BAST/PPD atau daftar. Dipanggil dari FormPersediaan.gs setelah data tersimpan. Gagal = hanya dicatat di LOG.
 */
function kabarLabelBaru_(kodes) {
  kodes = [].concat(kodes || []).filter(String);
  try {
    if (!kodes.length) return;
    invalidate_();
    pastikanBarcode_();
    invalidate_();
    const map = statusQC_().map;
    const items = kodes.map(function (k) { return map[k]; }).filter(function (x) { return x && barcodeSah_(x.barcode); });
    if (!items.length) return;
    const st = getSettings_();
    const esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
    const to = String(st.EMAIL_ADMIN || '').trim() || (typeof daerahAktif_ === 'function' && daerahAktif_() ? '' : Session.getEffectiveUser().getEmail());
    const url = ScriptApp.getService().getUrl() || '';
    const opsi = {
      to: to, name: 'Gudang ' + (st.INSTANSI || APP_NAME),
      subject: '[Gudang] Label siap cetak: ' + items[0].nama + (items.length > 1 ? ' dan ' + (items.length - 1) + ' jenis lain' : '') + ' (' + items[0].barcode + ')',
      htmlBody: '<p>Ada barang masuk baru dari Google Form. Label barcode siap dicetak dan ditempel di barang:</p><ul>' +
        items.map(function (x) {
          return '<li><b>' + esc(x.nama) + '</b> — ' + x.stok + ' ' + esc(x.satuan) + ' — kode <b>' + esc(x.barcode) + '</b>' +
            (x.exp ? ' — exp ' + qcTgl_(x.exp) : '') + (x.isiPaket ? '<br><span style="color:#555">Isi: ' + esc(String(x.isiPaket).split(/\r?\n/).filter(String).join(', ')) + '</span>' : '') + '</li>';
        }).join('') + '</ul>' +
        '<p>PDF label terlampir (kertas A4). Untuk mengatur jumlah label per barang atau memakai printer label 50×30 mm, buka aplikasi → menu <b>Label Barcode</b>' +
        (url ? ': <a href="' + url + '">' + url + '</a>' : '') + '.</p>'
    };
    try { opsi.attachments = [labelPdf_(items)]; } catch (eP) { log_({ username: 'sistem' }, 'GAGAL PDF LABEL', 'master', eP && eP.message ? eP.message : eP); }
    if (to) MailApp.sendEmail(opsi);
    if (typeof kirimTelegram_ === 'function' && typeof tgSiap_ === 'function' && tgSiap_()) {
      kirimTelegram_('Label siap cetak (' + items.length + '):\n' + items.map(function (x) { return '• ' + x.nama + ' — ' + x.barcode; }).join('\n') +
        '\nBuka menu Label Barcode di aplikasi.');
    }
  } catch (e) {
    log_({ username: 'sistem' }, 'GAGAL NOTIF LABEL', 'master', kodes.join(', ') + ' — ' + (e && e.message ? e.message : e));
  }
}

/* ===================== BARANG MASUK BANYAK JENIS (satu donatur) ===================== */
/**
 * Catat beberapa jenis barang dari satu donatur / satu dokumen sekaligus, dengan SATU No. BAST/FPB gudang.
 * p.record = data bersama (tanggal, No. BAST donatur, sumber, PIC, …); p.items = [{ nama, qty, satuan, kondisi, kategori, lokasi, exp, batch, isiPaket }].
 * Jenis pertama memakai No. BAST donatur, berikutnya " #2", " #3", … Bila satu baris gagal, semua dibatalkan.
 */
function masukBanyak_(user, p) {
  const rec = p.record || {};
  const rows = Array.isArray(p.items) ? p.items : [];
  if (!rows.length) throw new Error('Isi minimal satu jenis barang.');
  if (rows.length > 30) throw new Error('Maksimal 30 jenis barang dalam satu BAST. Bagi menjadi beberapa BAST.');
  const dasar = String(rec.kode || '').trim();
  if (!dasar) throw new Error('No. BAST ke Penyedia/Muzaki wajib diisi.');
  if (/\s#\d+$/.test(dasar)) throw new Error('Tulis No. BAST donatur tanpa "#" di akhir; nomor per jenis dibuat otomatis.');
  rows.forEach(function (r, i) {
    const no = 'Baris ' + (i + 1) + ': ';
    if (!String(r.nama || '').trim()) throw new Error(no + 'Nama barang wajib diisi.');
    if (!String(r.satuan || '').trim()) throw new Error(no + 'Satuan wajib diisi.');
    const q = Number(String(r.qty == null ? '' : r.qty).replace(',', '.'));
    if (!(q > 0) || !isFinite(q)) throw new Error(no + 'Jumlah harus lebih dari 0.');
    if (r.exp && !/^\d{4}-\d{2}-\d{2}$/.test(String(r.exp))) throw new Error(no + 'Format tanggal kedaluwarsa tidak valid.');
  });
  // Data bersama: hanya kolom Barang Masuk yang memang diisi sekali untuk semua jenis
  const perJenis = ['kode', 'nama', 'satuan', 'qty', 'kondisi', 'kategori', 'lokasi', 'exp', 'batch', 'isiPaket', 'noBast', 'qtyAppraisal', 'tanggalAppraisal',
    'serah', 'tanggalSerah', 'batasSerah', 'petugasSerah', 'pdfBast', 'formResp', 'lampiran'];
  const umum = {};
  MODULES.masuk.fields.forEach(function (f) {
    if (f.hidden || f.formOnly || perJenis.indexOf(f.key) >= 0) return;
    umum[f.key] = rec[f.key] == null ? '' : rec[f.key];
  });
  invalidate_();
  const dipakai = {}, ids = [], masterBaru = [];
  let nomor = '';
  try {
    rows.forEach(function (r, i) {
      const nama = String(r.nama).trim();
      const kode = rows.length === 1 ? dasar : kodeJenisKe_(dasar, i + 1, nama, dipakai);
      dipakai[kode.toLowerCase()] = true;
      if (!findMaster_(kode)) masterBaru.push(kode);
      const input = Object.assign({}, umum, {
        id: '', kode: kode, nama: nama, satuan: String(r.satuan).trim(), qty: Number(String(r.qty).replace(',', '.')),
        kondisi: r.kondisi || '', kategori: r.kategori || '', lokasi: r.lokasi || rec.lokasi || '', exp: r.exp || '',
        batch: r.batch || '', isiPaket: r.isiPaket || ''
      });
      if (nomor) input.noBast__pakai = nomor;
      const res = saveRecord_(user, 'masuk', input);
      ids.push(res.id);
      if (!nomor) {
        invalidate_();
        const row = readAll_('masuk').filter(function (y) { return y.id === res.id; })[0];
        nomor = row ? row.noBast : '';
      }
    });
  } catch (e) {
    ids.slice().reverse().forEach(function (id) {
      try { deleteRecord_(user, 'masuk', id); }
      catch (e2) { log_(user, 'GAGAL BATAL MASUK', 'masuk', id + ' — ' + (e2 && e2.message ? e2.message : e2)); }
    });
    invalidate_();
    masterBaru.forEach(function (k) {
      const mi = findMaster_(k);
      if (!mi) return;
      try { deleteRecord_(user, 'master', mi.id); } catch (e3) { /* sudah dipakai transaksi lain: biarkan */ }
    });
    throw new Error((ids.length ? 'Dibatalkan, tidak ada yang tersimpan. ' : '') + (e && e.message ? e.message : e));
  }
  invalidate_();
  const kodes = readAll_('masuk').filter(function (y) { return ids.indexOf(y.id) >= 0; }).map(function (y) { return y.kode; });
  log_(user, 'MASUK BANYAK', 'masuk', nomor + ' — ' + rows.length + ' jenis dari ' + (umum.sumber || dasar));
  return { noBast: nomor, ids: ids, kodes: kodes };
}

/* ===================== INFO HARIAN "SEGERA DISTRIBUSIKAN" ===================== */
function qcPenerima_() {
  const st = getSettings_();
  const out = [];
  const admin = String(st.EMAIL_ADMIN || '').trim() || (typeof daerahAktif_ === 'function' && daerahAktif_() ? '' : Session.getEffectiveUser().getEmail());
  String(admin || '').split(/[,;\s]+/).forEach(function (e) { if (e) out.push(e.toLowerCase()); });
  String(st.QC_EMAIL_INFO || '').split(/[,;\s]+/).forEach(function (e) {
    e = e.trim().toLowerCase();
    if (!e || out.indexOf(e) >= 0) return;
    const ok = typeof emailDiizinkan_ === 'function' ? emailDiizinkan_(e) : new RegExp('@' + DOMAIN_KANTOR.replace(/\./g, '\\.') + '$').test(e);
    if (ok) out.push(e);
  });
  return out;
}

/** Kirim info barang yang perlu segera disalurkan (email + Telegram). paksa = abaikan "sudah terkirim hari ini". */
function kirimInfoQC_(paksa) {
  const props = PropertiesService.getScriptProperties();
  invalidate_();
  const q = statusQC_();
  if (!paksa && props.getProperty(QC_PROP_KIRIM) === q.today) return 'sudah terkirim hari ini';
  if (String(getSettings_().QC_NOTIF_AKTIF || 'Ya').toLowerCase() !== 'ya' && !paksa) return 'info harian dimatikan di Pengaturan';
  const pr = q.prioritas, kr = q.karantina, due = q.list.filter(function (x) { return x.qcDue; });
  if (!pr.length && !kr.length && !due.length) { props.setProperty(QC_PROP_KIRIM, q.today); return 'tidak ada barang yang perlu diinformasikan'; }
  const esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const tabel = function (rows) {
    return '<table style="border-collapse:collapse;font-size:13px"><tr style="background:#E3EFE8"><th style="padding:5px 8px;text-align:left">Barang</th><th style="padding:5px 8px">Sisa</th><th style="padding:5px 8px">Kedaluwarsa</th><th style="padding:5px 8px;text-align:left">Alasan</th></tr>' +
      rows.map(function (x) {
        return '<tr><td style="padding:5px 8px;border-top:1px solid #ddd"><b>' + esc(x.nama) + '</b><br><span style="color:#666">' + esc(x.barcode || x.kode) + ' · ' + esc(x.lokasi || '-') + '</span></td>' +
          '<td style="padding:5px 8px;border-top:1px solid #ddd;text-align:right">' + x.stok + ' ' + esc(x.satuan) + '</td>' +
          '<td style="padding:5px 8px;border-top:1px solid #ddd">' + (x.exp ? qcTgl_(x.exp) : '-') + '</td>' +
          '<td style="padding:5px 8px;border-top:1px solid #ddd">' + esc(x.teks) + ': ' + esc(x.why) + '</td></tr>';
      }).join('') + '</table>';
  };
  const st = getSettings_();
  const inst = st.INSTANSI || APP_NAME;
  const url = ScriptApp.getService().getUrl() || '';
  const formUrl = typeof fpUrl_ === 'function' ? fpUrl_() : '';
  const isiUser = (pr.length ? '<h3 style="margin:16px 0 6px">Segera distribusikan (' + pr.length + ')</h3>' + tabel(pr) : '') +
    '<p>Ajukan pengambilan lewat Google Form Barang Keluar' + (formUrl ? ' (<a href="' + formUrl + '">buka formulir</a>)' : '') +
    '. Barang bertanda PRIORITAS ada di urutan teratas.</p>';
  const isiAdmin = (kr.length ? '<h3 style="margin:16px 0 6px;color:#A8352B">Kedaluwarsa / karantina — jangan disalurkan (' + kr.length + ')</h3>' + tabel(kr) +
    '<p>Pisahkan ke area karantina, lalu buat Berita Acara retur atau pemusnahan.</p>' : '') +
    (due.length ? '<p><b>' + due.length + ' batch</b> belum di-QC lebih dari ' + q.cfg.interval + ' hari. Catat di menu QC Barang.</p>' : '');
  const penerima = qcPenerima_();
  const admin = penerima[0];
  let n = 0;
  penerima.forEach(function (to, i) {
    if (i > 0 && !pr.length) return; // user hanya menerima bila ada barang yang perlu disalurkan
    try {
      MailApp.sendEmail({
        to: to, name: 'Gudang ' + inst,
        subject: (i === 0 ? '[Gudang] Laporan QC harian ' : 'Barang gudang yang perlu segera disalurkan — ') + qcTgl_(q.today),
        htmlBody: '<p>Yth. Bapak/Ibu,</p><p>Berikut barang di Gudang ' + esc(inst) + ' per ' + qcTgl_(q.today) + ' yang perlu didahulukan:</p>' +
          isiUser + (to === admin ? isiAdmin : '') + (url ? '<p style="color:#666;font-size:12px">Dashboard: <a href="' + url + '">' + url + '</a></p>' : '') +
          '<p>Terima kasih.<br>Gudang ' + esc(inst) + '</p>'
      });
      n++;
    } catch (e) { log_({ username: 'sistem' }, 'GAGAL INFO QC', 'qc', to + ' — ' + (e && e.message ? e.message : e)); }
  });
  if (typeof kirimTelegram_ === 'function' && typeof tgSiap_ === 'function' && tgSiap_()) {
    kirimTelegram_('QC gudang ' + qcTgl_(q.today) + '\n' +
      (pr.length ? 'Segera distribusikan:\n' + pr.slice(0, 15).map(function (x) { return '• ' + x.nama + ' — ' + x.stok + ' ' + x.satuan + ' (' + x.why + ')'; }).join('\n') + '\n' : '') +
      (kr.length ? 'Kedaluwarsa/karantina:\n' + kr.slice(0, 15).map(function (x) { return '• ' + x.nama + ' — ' + x.why; }).join('\n') : ''));
  }
  props.setProperty(QC_PROP_KIRIM, q.today);
  log_({ username: 'sistem' }, 'INFO QC', 'qc', n + ' email · ' + pr.length + ' prioritas · ' + kr.length + ' karantina');
  return n + ' email terkirim (' + pr.length + ' barang prioritas, ' + kr.length + ' kedaluwarsa/karantina)';
}

/** Dijalankan otomatis setiap pagi (pasang lewat pasangBarcodeQC). Bisa juga dijalankan manual dari editor. */
function cekQCHarian() {
  // Pilihan Google Form ikut diperbarui setiap pagi (status prioritas/kedaluwarsa berubah mengikuti tanggal)
  try { invalidate_(); if (typeof formSyncPersediaan_ === 'function') formSyncPersediaan_(); } catch (e) { /* abaikan */ }
  Logger.log(kirimInfoQC_(false));
}

/* ===================== PEMASANGAN (jalankan sekali dari editor) ===================== */
function pasangBarcodeQC() {
  setup_qc_();
  Logger.log('Kode barcode baru: ' + pastikanBarcode_() + ' barang.');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cekQCHarian') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('cekQCHarian').timeBased().everyDays(1).atHour(7).inTimezone(ZONA_WAKTU).create();
  Logger.log('Pengingat QC harian aktif (sekitar 07.00 WIB).');
  invalidate_();
  refreshStokSheet_();
  if (typeof formSyncPersediaan_ === 'function') formSyncPersediaan_();
  Logger.log('Selesai. Batas QC: ' + JSON.stringify(qcCfg_()));
}

function hapusPengingatQC() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'cekQCHarian') ScriptApp.deleteTrigger(t); });
  Logger.log('Pengingat QC harian dimatikan.');
}

/** Sheet QC, kolom baru di Master Barang & Barang Masuk, dan pengaturan QC bawaan. */
function setup_qc_() {
  buatSheetQC_();
  ['master', 'masuk', 'qc'].forEach(function (k) { ensureHead_(MODULES[k], sheet_(MODULES[k].sheet)); });
  const ada = {};
  sheet_(SH.SETTING).getDataRange().getValues().slice(1).forEach(function (r) { ada[String(r[0]).trim()] = true; });
  Object.keys(SETTING_DEFAULTS).forEach(function (k) { if (!ada[k]) setSetting_(k, SETTING_DEFAULTS[k]); });
  invalidate_();
}

/* ===================== SERAH TERIMA MANDIRI DENGAN BARCODE (staf gudang tidak harus di tempat) ===================== */
/*
 * BAST barang masuk & barang keluar memuat barcode "Kode serah terima" (BM26-005 / BK26-012) di kanan atas.
 * Setiap dokumen punya PIN 6 angka yang hanya dikirim ke email pengisi Google Form.
 *
 * Barang KELUAR (sekali datang ke gudang):
 *   1. Isi Google Form → stok dipesan → email berisi Surat Perintah, BAST (ada barcode), dan PIN.
 *   2. Minta tanda tangan Direktur/Kepala Biro di Surat Perintah.
 *   3. Datang ke gudang membawa semua dokumen → buka BARDANG → "Ambil / Serah Barang" → scan barcode BAST → isi PIN
 *      → scan label setiap barang yang diambil → foto Surat Perintah bertanda tangan & BAST → Kirim. Selesai.
 *   4. Admin menerima pemberitahuan (email/Telegram) dengan foto, lalu cukup menandai "Sudah dicek" di aplikasi.
 * Barang MASUK: sama — cetak label dari aplikasi (dengan PIN), tempel di barang, scan BAST + label saat menaruh di gudang.
 */
const SERAH_RAHASIA = 'SERAH_RAHASIA';
const MANDIRI = 'Mandiri';

/** Kode pendek dari No. BAST: keluar "BA-DURT/012/BK/XII/2026" → "BK26-012", masuk "…/005/BM/…/2026" → "BM26-005". */
function kodeSerah_(nomor, mod) {
  const m = String(nomor || '').trim().match(/\/(\d{1,5})\/(?:[A-Z][A-Z0-9-]*\/)?[IVX]+\/(\d{4})\s*$/);
  return m ? (mod === 'masuk' ? 'BM' : 'BK') + m[2].slice(2) + '-' + m[1] : '';
}
function kodeAmbil_(noFpb) { return kodeSerah_(noFpb, 'keluar'); }

/** PIN 6 angka untuk satu dokumen (dihitung dari kunci rahasia skrip; tidak disimpan di sheet). */
function pinSerah_(mod, nomor) {
  const props = PropertiesService.getScriptProperties();
  let rahasia = props.getProperty(SERAH_RAHASIA);
  if (!rahasia) { rahasia = Utilities.getUuid() + Utilities.getUuid(); props.setProperty(SERAH_RAHASIA, rahasia); }
  // BARDANG daerah: kode daerah ikut dihitung, jadi PIN dokumen daerah tidak pernah berlaku di pusat / daerah lain
  const tenant = typeof daerahAktif_ === 'function' && daerahAktif_() ? daerahAktif_() + '|' : '';
  const b = Utilities.computeHmacSha256Signature(Utilities.newBlob(tenant + mod + '|' + String(nomor || '').trim()).getBytes(), Utilities.newBlob(rahasia).getBytes());
  let n = 0;
  for (let i = 0; i < 4; i++) n = n * 256 + ((b[i] + 256) % 256);
  return String(n % 1000000).padStart(6, '0');
}

/** Cari dokumen dari hasil scan: Kode serah terima atau No. BAST. Mengembalikan { mod, nomor, rows }. */
function cariSerah_(teks) {
  const t = String(teks || '').trim().toUpperCase();
  if (!t) return null;
  const urutan = /^BM/.test(t) ? ['masuk', 'keluar'] : ['keluar', 'masuk'];
  for (let i = 0; i < urutan.length; i++) {
    const mod = urutan[i], key = mod === 'masuk' ? 'noBast' : 'noFpb';
    const rows = readAll_(mod);
    const kena = rows.filter(function (r) { return r[key] && (kodeSerah_(r[key], mod) === t || String(r[key]).trim().toUpperCase() === t); })[0];
    if (kena) return { mod: mod, nomor: kena[key], rows: rows.filter(function (r) { return r[key] === kena[key]; }) };
  }
  return null;
}

function statusSerah_(mod, rows) {
  const S = SERAH[mod];
  const aktif = rows.filter(function (x) { return x.serah !== S.batal; });
  if (!aktif.length) return S.batal;
  return aktif.some(function (x) { return x.serah === S.tunggu; }) ? S.tunggu : S.ok;
}

/** Ringkasan satu dokumen untuk layar serah terima. adminLihat = tampilkan PIN (hanya untuk petugas). */
function ringkasSerah_(g, adminLihat) {
  const mod = g.mod, rows = g.rows, r = rows[0], S = SERAH[mod];
  const mst = {};
  readAll_('master').forEach(function (m) { mst[m.kode] = m; });
  const qc = statusQC_().map;
  const aktif = rows.filter(function (x) { return x.serah !== S.batal; });
  const petugas = aktif.map(function (x) { return x.petugasSerah; }).filter(String)[0] || '';
  const o = {
    mod: mod, nomor: g.nomor, kode: kodeSerah_(g.nomor, mod), status: statusSerah_(mod, rows), tanggal: r.tanggal,
    instansiGudang: getSettings_().INSTANSI || 'BAZNAS',
    batasSerah: r.batasSerah || '', tanggalSerah: aktif.map(function (x) { return x.tanggalSerah; }).filter(String)[0] || '',
    petugasSerah: petugas, mandiri: petugas.indexOf(MANDIRI) === 0, dicek: / · dicek /.test(petugas),
    pic: r.pic || '', picNia: r.picNia || '', instansi: mod === 'masuk' ? (r.sumber || '') : (r.pemohon || ''),
    noSppb: r.noSppb || '', sppbNama: r.sppbNama || '', sppbBiro: r.sppbBiro || '', keperluan: r.keperluan || '',
    lampiran: rows.map(function (x) { return x.lampiran; }).filter(function (u) { return /^https:\/\//.test(String(u || '')); })[0] || '',
    items: rows.map(function (x) {
      const m = mst[x.kode] || {}, q = qc[x.kode] || {};
      const it = { kode: x.kode, barcode: m.barcode || '', nama: x.nama, qty: x.qty, satuan: x.satuan, isiPaket: m.isiPaket || x.isiPaket || '',
        batal: x.serah === S.batal, blokir: mod === 'keluar' && !!q.blokir, teks: q.teks || '' };
      // Barang masuk: data label agar pengirim bisa mencetak & menempel label sebelum/ saat menaruh barang
      if (mod === 'masuk' && barcodeSah_(m.barcode)) {
        it.label = { kode: x.kode, barcode: m.barcode, pola: code128Pola_(m.barcode), nama: x.nama, satuan: x.satuan, lokasi: m.lokasi || '',
          masuk: m.tanggalMasuk || x.tanggal, exp: q.exp || x.exp || '', isiPaket: it.isiPaket, labelCetak: m.labelCetak || '',
          asal: x.asal || m.asal || '', sumber: x.sumber || m.sumber || '', pic: x.pic || '' };
      }
      return it;
    })
  };
  if (mod === 'keluar') { const pg = pengambilDok_(rows); if (pg) o.pengambil = pg; }
  if (adminLihat) { o.pin = pinSerah_(mod, g.nomor); o.ids = rows.map(function (x) { return x.id; }); }
  return o;
}

/* ===================== KARTU PENGAMBIL (Pengambilan Diwakilkan) ===================== */
/**
 * Daftar orang yang boleh mengambil untuk BAST "Pengambilan Diwakilkan": staf PJ + semua nama penerima.
 * Dibaca dari kolom Pengambil yang diisi Formulir.gs: "Rina (PJ) / Andi / Budi". null = bukan pengambilan diwakilkan.
 */
function pengambilDok_(rows) {
  const r = (rows || [])[0] || {};
  const pic = String(r.pic || '');
  if (!/\(PJ\)\s*\//.test(pic)) return null;
  const jenis = String(r.picJabatan || '').trim() || 'Pengambil';
  return pic.split(/\s*\/\s*/).map(function (s) { return s.trim(); }).filter(String).map(function (s, i) {
    const pj = /\(PJ\)$/.test(s);
    return { i: i + 1, nama: s.replace(/\s*\(PJ\)$/, '').trim(), peran: pj ? 'Staf penanggung jawab' : jenis };
  });
}

/** Kode kartu pengambil: PG-<kode serah>-<urutan>-<tanda 4 huruf>. Tanda dihitung dari kunci rahasia + nama, jadi tidak bisa dibuat sendiri. */
function kodeKartu_(nomor, i, nama) {
  const props = PropertiesService.getScriptProperties();
  let rahasia = props.getProperty(SERAH_RAHASIA);
  if (!rahasia) { rahasia = Utilities.getUuid() + Utilities.getUuid(); props.setProperty(SERAH_RAHASIA, rahasia); }
  const tenant = typeof daerahAktif_ === 'function' && daerahAktif_() ? daerahAktif_() + '|' : '';
  const b = Utilities.computeHmacSha256Signature(Utilities.newBlob(tenant + 'kartu|' + String(nomor).trim() + '|' + i + '|' + String(nama).trim().toUpperCase()).getBytes(), Utilities.newBlob(rahasia).getBytes());
  const tanda = [0, 1].map(function (k) { return ((b[k] + 256) % 256).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  return 'PG-' + kodeSerah_(nomor, 'keluar') + '-' + i + '-' + tanda;
}

/** Cocokkan kartu yang di-scan dengan daftar pengambil BAST ini. Mengembalikan daftar orang yang datang, atau melempar error. */
function cekKartuPengambil_(g, kartu) {
  const daftar = pengambilDok_(g.rows);
  if (!daftar) return [];
  const kodeDok = kodeSerah_(g.nomor, 'keluar');
  const sah = {};
  daftar.forEach(function (o) { sah[kodeKartu_(g.nomor, o.i, o.nama)] = o; });
  const lihat = {}, datang = [];
  (Array.isArray(kartu) ? kartu : []).map(function (k) { return String(k || '').trim().toUpperCase(); }).filter(String).forEach(function (k) {
    if (lihat[k]) return;
    lihat[k] = true;
    const o = sah[k];
    if (!o) {
      const m = k.match(/^PG-(B[KM]\d{2}-\d+)-/);
      if (m && m[1] !== kodeDok) throw new Error('Kartu ' + k + ' milik BAST lain (' + m[1] + '), bukan ' + kodeDok + '.');
      throw new Error('Kartu ' + k + ' tidak sah untuk BAST ' + kodeDok + '.');
    }
    datang.push(o);
  });
  if (datang.length > daftar.length) throw new Error('Kartu yang di-scan melebihi jumlah pengambil (' + daftar.length + ' orang).');
  return datang;
}

/** PDF kartu pengambil (satu kartu per orang) untuk dilampirkan di email staf. null = bukan pengambilan diwakilkan. */
function kartuPengambilPdf_(rows) {
  const daftar = pengambilDok_(rows);
  if (!daftar || !daftar.length) return null;
  const r = rows[0], nomor = r.noFpb, kodeDok = kodeSerah_(nomor, 'keluar');
  const esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const inst = getSettings_().INSTANSI || 'BAZNAS';
  const bars = function (pola) {
    let html = '', hitam = true;
    for (let i = 0; i < pola.length; i++) {
      const w = (Number(pola.charAt(i)) * 0.28).toFixed(2);
      html += hitam ? '<span style="display:inline-block;height:14mm;width:0;border-left:' + w + 'mm solid #000"></span>'
        : '<span style="display:inline-block;height:14mm;width:' + w + 'mm"></span>';
      hitam = !hitam;
    }
    return html;
  };
  // Barcode sebagai gambar PNG (sama seperti barcode BAST, terbukti terbaca kamera HP); cadangan: garis HTML
  const gambar = function (kode) {
    try {
      const png = barcodePng_(kode);
      const b = png && png.blob ? png.blob : png;
      return '<img src="data:image/png;base64,' + Utilities.base64Encode(b.getBytes()) + '" style="width:76mm;height:15mm;image-rendering:pixelated" alt="' + esc(kode) + '">';
    } catch (e) { return '<div style="font-size:0;white-space:nowrap">' + bars(code128Pola_(kode)) + '</div>'; }
  };
  const barang = rows.map(function (x) { return x.nama + ' ' + x.qty + ' ' + (x.satuan || ''); }).join(', ');
  const kartu = daftar.map(function (o) {
    const kode = kodeKartu_(nomor, o.i, o.nama);
    return '<td style="width:88mm;height:58mm;border:0.4mm solid #13704F;border-radius:3mm;padding:3mm 4mm;vertical-align:top">' +
      '<div style="font-size:7pt;font-weight:bold;color:#13704F;border-bottom:0.3mm solid #13704F;padding-bottom:1mm">KARTU PENGAMBIL BARANG · GUDANG ' + esc(inst).toUpperCase() + '</div>' +
      '<div style="font-size:13pt;font-weight:bold;margin:1.5mm 0 0">' + esc(o.nama) + '</div>' +
      '<div style="font-size:8pt">' + esc(o.peran) + ' · kartu ' + o.i + ' dari ' + daftar.length + '</div>' +
      '<div style="font-size:7.5pt;margin-top:1mm">BAST <b>' + esc(nomor) + '</b> (' + esc(kodeDok) + ')<br>' + esc(barang).slice(0, 120) + '</div>' +
      '<div style="margin-top:1.5mm;line-height:0">' + gambar(kode) + '</div>' +
      '<div style="font:bold 8.5pt monospace;letter-spacing:0.5pt">' + esc(kode) + '</div>' +
      '<div style="font-size:6.5pt;color:#444">Bawa kartu ini ke gudang (cetak atau tunjukkan di HP). Scan saat serah terima. Berlaku 1 kali untuk BAST ini saja.</div></td>';
  });
  let isi = '';
  for (let i = 0; i < kartu.length; i += 2) isi += '<tr>' + kartu.slice(i, i + 2).join('') + (i + 1 >= kartu.length ? '<td></td>' : '') + '</tr>';
  const html = '<html><head><meta charset="utf-8"><style>@page{size:A4;margin:10mm}body{font-family:Arial,sans-serif;margin:0}table{border-collapse:separate;border-spacing:4mm}</style></head><body>' +
    '<div style="font-size:10pt;margin:0 4mm 2mm"><b>Kartu Pengambil — ' + esc(nomor) + '</b>. Gunting per kartu dan berikan ke setiap orang. Yang datang ke gudang men-scan kartunya masing-masing; jumlah kartu yang bisa di-scan = ' + daftar.length + ' orang.</div>' +
    '<table>' + isi + '</table></body></html>';
  return HtmlService.createHtmlOutput(html).getBlob().getAs('application/pdf').setName('Kartu Pengambil ' + String(nomor).replace(/[\\\/:*?"<>|]/g, '-') + '.pdf');
}

/** Simpan PDF kartu pengambil di Drive (cadangan link bila email tanpa lampiran). */
function simpanKartuPdf_(blob) {
  try {
    const parent = lampiranFolder_();
    const it = parent.getFoldersByName('Kartu Pengambil');
    const folder = it.hasNext() ? it.next() : parent.createFolder('Kartu Pengambil');
    const f = folder.createFile(blob);
    try { f.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain */ }
    return f.getUrl();
  } catch (e) { return ''; }
}

/** Admin: unduh ulang kartu pengambil dari menu Pengambilan Diwakilkan. */
function kartuPengambilUnduh_(p) {
  invalidate_();
  const g = cariSerah_(p.nomor || p.kode);
  if (!g || g.mod !== 'keluar') throw new Error('BAST tidak ditemukan.');
  const blob = kartuPengambilPdf_(g.rows);
  if (!blob) throw new Error('BAST ini bukan pengambilan diwakilkan.');
  return { nama: blob.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}

/* ===================== HAPUS LABEL (Admin) ===================== */
const LABEL_DIHAPUS = 'Dihapus';
function labelDihapus_(v) { return String(v || '').indexOf(LABEL_DIHAPUS) === 0; }
/** Hapus label dari menu Label Barcode (barang & stok TIDAK terhapus). pulihkan = tampilkan lagi. */
function labelHapus_(user, p) {
  const kodes = (Array.isArray(p.kodes) ? p.kodes : []).map(String);
  if (!kodes.length) return 0;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    const m = MODULES.master;
    ensureHead_(m, sheet_(m.sheet));
    invalidate_();
    const now = fmtDT_(new Date());
    let n = 0;
    readAll_('master').forEach(function (r) {
      if (kodes.indexOf(r.kode) < 0) return;
      putRow_(m.sheet, r._row, { 'Label Dicetak': p.pulihkan ? '' : LABEL_DIHAPUS + ' ' + now + ' oleh ' + user.username });
      n++;
    });
    invalidate_();
    log_(user, p.pulihkan ? 'PULIHKAN LABEL' : 'HAPUS LABEL', 'master', n + ' label: ' + kodes.join(', ').slice(0, 300));
    return n;
  } finally { lock.releaseLock(); }
}

/** Batasi percobaan PIN: 6 kali salah per dokumen = dikunci 15 menit. */
function cekPinSerah_(g, pin) {
  const cache = CacheService.getScriptCache();
  const key = 'pinsalah_' + (typeof daerahAktif_ === 'function' ? daerahAktif_() : '') + '_' + g.mod + '_' + kodeSerah_(g.nomor, g.mod);
  const salah = Number(cache.get(key) || 0);
  if (salah >= 6) throw new Error('Terlalu banyak PIN salah. Coba lagi 15 menit lagi, atau hubungi admin gudang.');
  if (String(pin || '').replace(/\D/g, '') !== pinSerah_(g.mod, g.nomor)) {
    cache.put(key, String(salah + 1), 900);
    throw new Error('PIN salah. PIN 6 angka ada di email dokumen (cari email dari "Gudang ' + (getSettings_().INSTANSI || 'BAZNAS') + '").');
  }
  cache.remove(key);
}

function petugasBoleh_(user) { return !!user && CAN_WRITE.indexOf(user.role) >= 0; }

/** Buka dokumen dari hasil scan. Pengunjung wajib PIN; petugas yang login tidak. */
function mandiriInfo_(user, p) {
  invalidate_();
  const g = cariSerah_(p.kode);
  if (!g) throw new Error('Barcode "' + String(p.kode || '') + '" tidak dikenali. Scan barcode di kanan atas BAST (Kode serah terima BK… / BM…).');
  const admin = petugasBoleh_(user);
  if (!admin) cekPinSerah_(g, p.pin);
  return ringkasSerah_(g, admin);
}

/** Simpan foto bukti (JPG/PNG/PDF) ke folder lampiran, kembalikan link. */
function simpanFotoSerah_(f, nama) {
  if (!f || !f.data) return '';
  const bytes = Utilities.base64Decode(String(f.data));
  if (bytes.length > 8 * 1024 * 1024) throw new Error('Foto terlalu besar (maksimal 8 MB).');
  const b0 = (bytes[0] + 256) % 256, b1 = (bytes[1] + 256) % 256;
  const jenis = b0 === 0xFF && b1 === 0xD8 ? ['image/jpeg', '.jpg'] : b0 === 0x89 && b1 === 0x50 ? ['image/png', '.png'] : b0 === 0x25 && b1 === 0x50 ? ['application/pdf', '.pdf'] : null;
  if (!jenis) throw new Error('Foto harus berupa JPG, PNG, atau PDF.');
  const parent = lampiranFolder_();
  const it = parent.getFoldersByName('Foto Serah Terima');
  const folder = it.hasNext() ? it.next() : parent.createFolder('Foto Serah Terima');
  const file = folder.createFile(Utilities.newBlob(bytes, jenis[0], (nama + jenis[1]).replace(/[\\\/:*?"<>|]/g, '_').slice(0, 180)));
  try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain */ }
  return file.getUrl();
}

/**
 * Selesaikan serah terima satu dokumen.
 *  p = { kode, pin, scan: [No. BAST/PPD barang yang sudah di-scan], foto1, foto2: { data, mime }, setuju }
 *  Pengunjung: PIN, semua barang wajib di-scan, dua foto wajib. Petugas login: tanpa PIN; foto mengikuti Pengaturan.
 */
function mandiriSelesai_(user, p) {
  const admin = petugasBoleh_(user);
  invalidate_();
  const g0 = cariSerah_(p.kode);
  if (!g0) throw new Error('Dokumen tidak ditemukan.');
  if (!admin) cekPinSerah_(g0, p.pin);
  if (!admin && !p.setuju) throw new Error('Centang pernyataan di bawah dulu.');
  const S = SERAH[g0.mod];
  const aktif0 = g0.rows.filter(function (x) { return x.serah !== S.batal; });
  if (!aktif0.length) throw new Error('Dokumen ini sudah DIBATALKAN' + (g0.rows[0].batasSerah ? ' (lewat batas ' + g0.rows[0].batasSerah + ')' : '') + '. Isi Google Form lagi.');
  if (aktif0.every(function (x) { return x.serah === S.ok && x.petugasSerah; })) return { sudah: true, info: ringkasSerah_(g0, admin) };
  // Semua barang harus di-scan (label cocok dengan barang di BAST)
  const discan = (Array.isArray(p.scan) ? p.scan : []).map(String);
  const kurang = aktif0.filter(function (x) { return discan.indexOf(x.kode) < 0; });
  if (kurang.length && !admin) throw new Error('Barang belum di-scan: ' + kurang.map(function (x) { return x.nama; }).join(', ') + '.');
  if (g0.mod === 'keluar') {
    const qc = statusQC_().map;
    const ket = [g0.rows[0].keperluan, g0.rows[0].tujuan, g0.rows[0].keterangan].join(' ');
    const blok = aktif0.filter(function (x) { return qc[x.kode] && qc[x.kode].blokir; });
    if (blok.length && !QC_KHUSUS_KELUAR.test(ket)) {
      throw new Error('Tidak bisa diambil: ' + blok.map(function (x) { return x.nama + ' (' + qc[x.kode].teks + ')'; }).join(', ') + '. Hubungi admin gudang.');
    }
  }
  // Pengambilan diwakilkan: setiap orang yang datang men-scan kartu pengambilnya (min. 1, tidak boleh melebihi jumlah nama)
  const datang = g0.mod === 'keluar' ? cekKartuPengambil_(g0, p.kartu) : [];
  if (!admin && g0.mod === 'keluar' && pengambilDok_(g0.rows) && !datang.length) throw new Error('Scan kartu pengambil dulu (minimal 1 orang yang datang).');
  const wajibFoto = !admin || String(getSettings_().SERAH_WAJIB_SCAN || '').toLowerCase() === 'ya';
  if (wajibFoto && !(p.foto1 && p.foto1.data) && !aktif0.some(function (x) { return /^https:\/\//.test(String(x.lampiran || '')); })) {
    throw new Error(g0.mod === 'keluar' ? 'Foto Surat Perintah yang sudah ditandatangani Direktur/Kepala Biro wajib diunggah.' : 'Foto BAST wajib diunggah.');
  }
  if (!admin && !(p.foto2 && p.foto2.data)) throw new Error(g0.mod === 'keluar' ? 'Foto BAST yang sudah ditandatangani petugas gudang dan Anda wajib diunggah.' : 'Foto barang yang sudah ditaruh di gudang wajib diunggah.');
  // Foto barang wajib: pengambilan min. 3 foto barang; penyerahan foto "Barang di gudang" + min. 2 foto barang (total 3)
  const nFotoBarang = (Array.isArray(p.fotoLain) ? p.fotoLain : []).filter(function (f) { return f && f.data; }).length;
  const wajibFotoBarang = g0.mod === 'keluar' ? 3 : 2;
  if (!admin && nFotoBarang < wajibFotoBarang) throw new Error(g0.mod === 'keluar'
    ? 'Foto barang wajib minimal 3 (baru ' + nFotoBarang + '). Tekan "Tambah foto barang".'
    : 'Foto barang wajib total 3: foto "Barang di gudang" + minimal 2 foto barang lagi (baru ' + nFotoBarang + '). Tekan "Tambah foto barang".');
  const kodeDok = kodeSerah_(g0.nomor, g0.mod);
  // Sistem membaca barcode di foto (di HP): foto BAST wajib berbarcode BAST ini; foto Surat Perintah wajib berbarcode "SP-" + kode ini
  const fotoBast = g0.mod === 'keluar' ? p.foto2 : p.foto1;
  const fotoSp = g0.mod === 'keluar' ? p.foto1 : null;
  const kodeBastFoto = String(p.bastBarcode || '').trim().toUpperCase();
  const kodeSpFoto = String(p.spBarcode || '').trim().toUpperCase();
  const ulang = ' Bila pesan ini terus muncul, tutup lalu buka ulang aplikasi.';
  if (kodeDok && fotoBast && fotoBast.data && kodeBastFoto !== kodeDok.toUpperCase()) {
    throw new Error(kodeBastFoto ? 'Foto BAST bukan BAST dokumen ini (terbaca ' + kodeBastFoto + ', seharusnya ' + kodeDok + '). Ambil ulang foto BAST yang benar.'
      : 'Barcode di foto BAST belum terbaca. Ambil ulang foto BAST sampai barcode di kanan atas terlihat jelas.' + ulang);
  }
  if (kodeDok && fotoSp && fotoSp.data && kodeSpFoto !== ('SP-' + kodeDok).toUpperCase()) {
    throw new Error(kodeSpFoto ? 'Foto Surat Perintah tidak sesuai (terbaca ' + kodeSpFoto + ', seharusnya SP-' + kodeDok + '). Ambil ulang foto Surat Perintah yang benar.'
      : 'Barcode di foto Surat Perintah belum terbaca. Ambil ulang foto Surat Perintah sampai barcode di kanan atas terlihat jelas.' + ulang);
  }
  const url1 = simpanFotoSerah_(p.foto1, kodeDok + (g0.mod === 'keluar' ? ' - Surat Perintah' : ' - BAST') + ' - ' + (g0.rows[0].pic || ''));
  const url2 = simpanFotoSerah_(p.foto2, kodeDok + (g0.mod === 'keluar' ? ' - BAST' : ' - Barang') + ' - ' + (g0.rows[0].pic || ''));
  // Foto barang tambahan (boleh lebih dari satu, maks. 8)
  const urlLain = (Array.isArray(p.fotoLain) ? p.fotoLain : []).slice(0, 8).map(function (f, i) {
    return simpanFotoSerah_(f, kodeDok + ' - Foto barang ' + (i + 1) + ' - ' + (g0.rows[0].pic || ''));
  }).filter(String);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  let hasil;
  try {
    invalidate_();
    const g = cariSerah_(p.kode);
    const aktif = g.rows.filter(function (x) { return x.serah !== S.batal; });
    if (aktif.every(function (x) { return x.serah === S.ok && x.petugasSerah; })) { hasil = { sudah: true, info: ringkasSerah_(g, admin) }; return hasil; }
    const m = MODULES[g.mod];
    ensureHead_(m, sheet_(m.sheet));
    const hariIni = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
    const jam = Utilities.formatDate(new Date(), tz_(), 'HH:mm');
    const namaDatang = datang.map(function (o) { return o.nama; }).join(', ');
    const oleh = admin ? user.username : (MANDIRI + ' — ' + String(namaDatang || g.rows[0].pic || 'pengisi form').slice(0, 60));
    const bukti = [url1 ? (g.mod === 'keluar' ? 'foto Surat Perintah: ' : 'foto BAST: ') + url1 : '', url2 ? (g.mod === 'keluar' ? 'foto BAST: ' : 'foto barang: ') + url2 : '',
      urlLain.length ? 'foto barang lain: ' + urlLain.join(' ') : '',
      datang.length ? 'kartu pengambil di-scan: ' + namaDatang + ' (' + datang.length + ' dari ' + pengambilDok_(g.rows).length + ' orang)' : '',
      (fotoBast && fotoBast.data ? 'barcode foto BAST cocok' : '') + (fotoSp && fotoSp.data ? ', barcode foto Surat Perintah cocok' : '')].filter(String).join(' · ');
    aktif.forEach(function (x) {
      const o = { 'Status Serah Terima': S.ok, 'Tanggal Serah Terima': toDate_(hariIni), 'Dikonfirmasi Oleh': oleh };
      const lampBast = g.mod === 'keluar' ? url2 : url1;
      if (lampBast && !/^https:\/\//.test(String(x.lampiran || ''))) o['Lampiran BAST'] = lampBast;
      if (bukti) o['Keterangan'] = safe_([x.keterangan, 'Serah terima ' + (admin ? 'oleh ' + user.username : 'mandiri') + ' ' + hariIni + ' ' + jam + ' — ' + bukti].filter(String).join('\n').slice(0, 2000));
      putRow_(m.sheet, x._row, o);
    });
    invalidate_();
    log_(admin ? user : { username: 'mandiri' }, 'SERAH TERIMA', g.mod, g.nomor + ' (' + kodeDok + ') — ' + (g.rows[0].pic || '') + ', ' + aktif.length + ' barang' + (admin ? '' : ' (mandiri)'));
    hasil = { sudah: false, info: ringkasSerah_(cariSerah_(p.kode), admin) };
  } finally { lock.releaseLock(); }
  try { refreshStokSheet_(); if (g0.mod === 'masuk' && typeof formSyncPersediaan_ === 'function') formSyncPersediaan_(); } catch (e) { /* abaikan */ }
  if (!admin) kabarSerahMandiri_(hasil.info, url1, url2, urlLain);
  return hasil;
}

/** Pemberitahuan ke admin: serah terima mandiri selesai (dengan link foto bukti). */
function kabarSerahMandiri_(info, url1, url2, urlLain) {
  try {
    const jenis = info.mod === 'keluar' ? 'PENGAMBILAN' : 'PENYERAHAN';
    const barang = info.items.filter(function (x) { return !x.batal; }).map(function (x) { return x.nama + ' — ' + x.qty + ' ' + (x.satuan || ''); });
    const teks = jenis + ' barang mandiri selesai (' + info.kode + ', No. BAST ' + info.nomor + ')\n' +
      'Oleh: ' + (info.pic || '-') + (info.instansi ? ' — ' + info.instansi : '') + '\n' + barang.map(function (b) { return '• ' + b; }).join('\n') +
      '\nFoto: ' + [url1, url2].concat(urlLain || []).filter(String).join('  ') + '\nCek lalu tandai "Sudah dicek" di aplikasi (menu Scan Barcode → Serah terima).';
    if (typeof emailAdmin_ === 'function') emailAdmin_(jenis + ' mandiri ' + info.kode + ' — ' + (info.pic || ''), teks);
    if (typeof kirimTelegram_ === 'function' && typeof tgSiap_ === 'function' && tgSiap_()) kirimTelegram_(teks);
  } catch (e) { log_({ username: 'sistem' }, 'GAGAL NOTIF SERAH', 'serah terima', e && e.message ? e.message : e); }
}

/** Untuk petugas: dokumen yang menunggu serah terima dan serah terima mandiri yang belum dicek. */
function serahDaftar_() {
  invalidate_();
  const menunggu = [], cek = [];
  ['keluar', 'masuk'].forEach(function (mod) {
    const key = mod === 'masuk' ? 'noBast' : 'noFpb', S = SERAH[mod];
    const rows = readAll_(mod), sudah = {};
    rows.forEach(function (r) {
      const no = r[key];
      if (!no || sudah[no]) return;
      const tunggu = r.serah === S.tunggu;
      const mandiri = String(r.petugasSerah || '').indexOf(MANDIRI) === 0 && !/ · dicek /.test(String(r.petugasSerah || ''));
      if (!tunggu && !mandiri) return;
      sudah[no] = true;
      const info = ringkasSerah_({ mod: mod, nomor: no, rows: rows.filter(function (x) { return x[key] === no; }) }, true);
      if (info.status === S.tunggu) menunggu.push(info);
      else if (info.mandiri && !info.dicek) cek.push(info);
    });
  });
  menunggu.sort(function (a, b) { return (a.batasSerah || '9').localeCompare(b.batasSerah || '9'); });
  cek.sort(function (a, b) { return (b.tanggalSerah || '').localeCompare(a.tanggalSerah || ''); });
  return { menunggu: menunggu, cek: cek, urgent: urgentBelumLengkap_(readAll_('keluar')) };
}

/** Petugas menandai serah terima mandiri sudah dicek (barang & dokumen fisik sesuai). */
function serahCek_(user, p) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    const g = cariSerah_(p.kode);
    if (!g) throw new Error('Dokumen tidak ditemukan.');
    const m = MODULES[g.mod];
    ensureHead_(m, sheet_(m.sheet));
    let n = 0;
    g.rows.forEach(function (x) {
      const ps = String(x.petugasSerah || '');
      if (ps.indexOf(MANDIRI) !== 0 || / · dicek /.test(ps)) return;
      putRow_(m.sheet, x._row, { 'Dikonfirmasi Oleh': ps + ' · dicek ' + user.username });
      n++;
    });
    invalidate_();
    log_(user, 'CEK SERAH MANDIRI', g.mod, g.nomor + ' — ' + n + ' baris');
    return n;
  } finally { lock.releaseLock(); }
}

/** Jumlah serah terima mandiri yang belum dicek (untuk pemberitahuan di dashboard). */
function jumlahMandiriBelumCek_() {
  let n = 0;
  ['keluar', 'masuk'].forEach(function (mod) {
    const key = mod === 'masuk' ? 'noBast' : 'noFpb', lihat = {};
    readAll_(mod).forEach(function (r) {
      const ps = String(r.petugasSerah || '');
      if (ps.indexOf(MANDIRI) === 0 && !/ · dicek /.test(ps) && !lihat[r[key]]) { lihat[r[key]] = true; n++; }
    });
  });
  return n;
}

/* ---------- Barcode sebagai gambar PNG (untuk PDF dari template Google Dokumen) ---------- */
/** Huruf 5x7 untuk teks di bawah barcode (tiap baris = 5 bit, bit kiri = 16). */
const HURUF_5X7_ = {
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31], '3': [31, 2, 4, 2, 1, 17, 14],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14], '6': [6, 8, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 2, 12],
  'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30], 'C': [14, 17, 16, 16, 16, 17, 14], 'D': [28, 18, 17, 17, 17, 18, 28],
  'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16], 'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [14, 4, 4, 4, 4, 4, 14], 'J': [7, 2, 2, 2, 2, 18, 12], 'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 17, 25, 21, 19, 17, 17], 'O': [14, 17, 17, 17, 17, 17, 14], 'P': [30, 17, 17, 30, 16, 16, 16],
  'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17], 'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14], 'V': [17, 17, 17, 17, 17, 10, 4], 'W': [17, 17, 17, 21, 21, 21, 10], 'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 10, 4, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
  '-': [0, 0, 0, 31, 0, 0, 0], ':': [0, 12, 12, 0, 12, 12, 0], '/': [1, 1, 2, 4, 8, 16, 16], '.': [0, 0, 0, 0, 0, 12, 12],
  '#': [10, 10, 31, 10, 31, 10, 10], ' ': [0, 0, 0, 0, 0, 0, 0],
  ',': [0, 0, 0, 0, 12, 4, 8], '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8], '&': [12, 18, 20, 8, 21, 18, 13],
  "'": [4, 4, 8, 0, 0, 0, 0], '+': [0, 4, 4, 31, 4, 4, 0]
};

/**
 * PNG barcode Code 128 (hitam-putih, tanpa layanan luar).
 * caption (opsional): teks yang digambar di bawah garis, mis. "KODE SERAH TERIMA: BK26-012",
 * sehingga gambar bisa diletakkan di mana saja tanpa menambah baris teks di dokumen.
 */
function barcodePng_(teks, caption) {
  const pola = code128Pola_(teks);
  const mod = 3, diam = 10, tinggi = 60;
  let n = diam * 2;
  for (let i = 0; i < pola.length; i++) n += Number(pola.charAt(i));
  const wBar = n * mod;
  // caption boleh satu teks atau beberapa baris (array), mis. kode serah terima + tanda sumber barang
  const caps = (Array.isArray(caption) ? caption : [caption]).map(function (c) {
    return String(c || '').toUpperCase().replace(/[·•]/g, '-').split('').filter(function (ch) { return HURUF_5X7_[ch]; }).join('').trim();
  }).filter(String);
  const sk = 2; // skala huruf
  const panjang = caps.reduce(function (m, c) { return Math.max(m, c.length); }, 0);
  const wCap = caps.length ? panjang * 6 * sk + 2 * sk * 2 : 0;
  const w = Math.max(wBar, wCap);
  const hBaris = 4 + 7 * sk + 3;
  const hCap = caps.length * hBaris;
  const h = tinggi + hCap;
  const baris = [];
  for (let i = 0; i < w; i++) baris.push(255);
  let x = Math.floor((w - wBar) / 2) + diam * mod;
  for (let i = 0; i < pola.length; i++) {
    const lebar = Number(pola.charAt(i)) * mod;
    if (i % 2 === 0) for (let k = 0; k < lebar; k++) baris[x + k] = 0;
    x += lebar;
  }
  const raw = [];
  for (let y = 0; y < tinggi; y++) { raw.push(0); for (let i = 0; i < w; i++) raw.push(baris[i]); }
  caps.forEach(function (cap) {
    const x0 = Math.floor((w - (cap.length * 6 - 1) * sk) / 2);
    for (let y = 0; y < hBaris; y++) {
      raw.push(0);
      const gy = Math.floor((y - 4) / sk);
      for (let i = 0; i < w; i++) {
        let v = 255;
        if (y >= 4 && gy >= 0 && gy < 7 && i >= x0) {
          const gx = Math.floor((i - x0) / sk), ci = Math.floor(gx / 6), cx = gx % 6;
          if (ci < cap.length && cx < 5 && (HURUF_5X7_[cap.charAt(ci)][gy] & (16 >> cx))) v = 0;
        }
        raw.push(v);
      }
    }
  });
  // zlib tanpa kompresi (blok "stored") + adler32
  const z = [0x78, 0x01];
  for (let off = 0; off < raw.length; off += 65535) {
    const len = Math.min(65535, raw.length - off);
    z.push(off + len >= raw.length ? 1 : 0, len & 255, len >> 8, (~len) & 255, ((~len) >> 8) & 255);
    for (let i = 0; i < len; i++) z.push(raw[off + i]);
  }
  let a = 1, b = 0;
  for (let i = 0; i < raw.length; i++) { a = (a + raw[i]) % 65521; b = (b + a) % 65521; }
  z.push((b >> 8) & 255, b & 255, (a >> 8) & 255, a & 255);
  const crcTab = [];
  for (let n2 = 0; n2 < 256; n2++) { let c = n2; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crcTab.push(c >>> 0); }
  const u32 = function (v) { return [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; };
  const chunk = function (tipe, data) {
    const t = tipe.split('').map(function (c) { return c.charCodeAt(0); });
    let c = 0xFFFFFFFF;
    t.concat(data).forEach(function (byte) { c = crcTab[(c ^ byte) & 255] ^ (c >>> 8); });
    return u32(data.length).concat(t, data, u32((c ^ 0xFFFFFFFF) >>> 0));
  };
  const png = [137, 80, 78, 71, 13, 10, 26, 10]
    .concat(chunk('IHDR', u32(w).concat(u32(h), [8, 0, 0, 0, 0])), chunk('IDAT', z), chunk('IEND', []));
  const signed = png.map(function (v) { return v > 127 ? v - 256 : v; });
  return { blob: Utilities.newBlob(signed, 'image/png', 'kode-serah-terima.png'), w: w, h: h };
}

/** Paragraf teratas berisi teks tertentu (dipakai untuk baris Lampiran Internal Memo di template). */
function cariParagrafAtas_(body, re, maks) {
  const n = Math.min(body.getNumChildren(), maks || 6);
  for (let i = 0; i < n; i++) {
    const el = body.getChild(i);
    if (el.getType() === DocumentApp.ElementType.PARAGRAPH && re.test(el.asParagraph().getText())) return i;
  }
  return -1;
}

/**
 * Kepala dokumen dari template:
 *  - pakaiLampiran = false (BAST barang masuk & Surat Perintah): 3 baris "Lampiran … Internal Memo / Nomor / Tanggal"
 *    dihapus; tempatnya diisi barcode (rata kanan) bila ada kode.
 *  - pakaiLampiran = true (BAST barang keluar): baris Lampiran tetap; barcode diletakkan melayang di kanan atas
 *    sejajar baris Lampiran sehingga tidak menambah tinggi halaman.
 * Teks "Kode serah terima" sudah tergambar di dalam gambar barcode.
 */
/** Pecah teks menjadi beberapa baris pendek (untuk teks di bawah barcode). */
function pecahBaris_(teks, maks, nBaris) {
  const kata = String(teks || '').split(/\s+/).filter(String), out = [];
  let b = '';
  kata.forEach(function (k) {
    if (!b) b = k;
    else if ((b + ' ' + k).length <= maks) b += ' ' + k;
    else { out.push(b); b = k; }
  });
  if (b) out.push(b);
  return out.slice(0, nBaris || 3).map(function (x) { return x.length > maks ? x.slice(0, maks - 1) + '.' : x; });
}

function kepalaDokumen_(doc, kode, pakaiLampiran, tanda) {
  const body = doc.getBody();
  // Tanda sumber barang (Penyedia/Muzaki/Donatur/Titipan) di bawah barcode; tanpa barcode → teks kecil di kanan atas
  // Tiap bagian (sumber, PIC penitip) maks. 2 baris agar nama PIC selalu ikut tercetak
  const tandaBaris = tanda ? String(tanda).split(' · ').reduce(function (acc, bag) { return acc.concat(pecahBaris_(bag, 32, 2)); }, []).slice(0, 4) : [];
  const tulisTanda = function (p) {
    p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT).setSpacingBefore(0).setSpacingAfter(2).setLineSpacing(1);
    p.editAsText().setText(String(tanda));
    p.editAsText().setFontSize(8).setBold(true);
  };
  const lebar = tandaBaris.length ? 150 : 128; // pt ≈ 45–53 mm: mudah dipindai kamera HP
  const g = kode ? barcodePng_(kode, [(/^SP-/.test(String(kode)) ? 'KODE SURAT PERINTAH: ' : 'KODE SERAH TERIMA: ') + kode].concat(tandaBaris)) : null;
  const tinggi = g ? Math.round(lebar * g.h / g.w) : 0;
  const iL = cariParagrafAtas_(body, /^\s*Lampiran\s+I+\s+Internal\s+Memo/i, 4);
  if (!pakaiLampiran && iL >= 0) {
    // hapus "Nomor: [@NomorND]" dan "Tanggal: [@TanggalND]" lalu kosongkan baris Lampiran (jadi tempat barcode)
    for (let k = Math.min(iL + 2, body.getNumChildren() - 2); k > iL; k--) {
      const el = body.getChild(k);
      if (el.getType() === DocumentApp.ElementType.PARAGRAPH && /\[@(NomorND|TanggalND)\]/.test(el.asParagraph().getText())) body.removeChild(el);
    }
    const p = body.getChild(iL).asParagraph();
    p.clear();
    if (g) {
      p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT).setSpacingBefore(0).setSpacingAfter(4).setLineSpacing(1);
      p.appendInlineImage(g.blob).setWidth(lebar).setHeight(tinggi);
    } else if (tanda) {
      tulisTanda(p);
    } else {
      body.removeChild(p);
    }
    return;
  }
  if (!g) {
    if (tanda) tulisTanda(body.insertParagraph(0, ''));
    return;
  }
  if (iL >= 0) {
    // Barcode melayang di kanan atas (tidak mendorong isi ke bawah)
    try {
      const lebarTeks = body.getPageWidth() - body.getMarginLeft() - body.getMarginRight();
      body.getChild(iL).asParagraph().addPositionedImage(g.blob)
        .setWidth(lebar).setHeight(tinggi)
        .setLeftOffset(Math.max(0, lebarTeks - lebar)).setTopOffset(0)
        .setLayout(DocumentApp.PositionedLayout.WRAP_TEXT);
      return;
    } catch (e) { /* lanjut ke cara biasa */ }
  }
  const p = body.insertParagraph(0, '');
  p.setAlignment(DocumentApp.HorizontalAlignment.RIGHT).setSpacingBefore(0).setSpacingAfter(2).setLineSpacing(1);
  p.appendInlineImage(g.blob).setWidth(lebar).setHeight(tinggi);
}

/** Jumlah halaman PDF (0 = tidak terbaca). */
function jumlahHalamanPdf_(blob) {
  try {
    const s = Utilities.newBlob(blob.getBytes()).getDataAsString('ISO-8859-1');
    const c = s.match(/\/Type\s*\/Page(?![a-zA-Z])/g);
    return c ? c.length : 0;
  } catch (e) { return 0; }
}

/**
 * Rapatkan dokumen bertahap agar muat 1 halaman A4. tahap 1: margin atas/bawah dikecilkan & paragraf kosong dirapatkan;
 * tahap 2: baris tabel barang yang kosong dibuang & jarak antarparagraf dikurangi; tahap 3+: huruf dikecilkan 0,5 pt.
 */
function rapatkanDokumen_(doc, tahap) {
  const body = doc.getBody();
  const E = DocumentApp.ElementType;
  if (tahap === 1) {
    body.setMarginTop(34).setMarginBottom(30);
    try { body.setMarginLeft(62).setMarginRight(62); } catch (e) { /* abaikan */ }
  }
  const ubah = function (el) {
    const t = el.getType();
    if (t === E.PARAGRAPH) return el.asParagraph();
    if (t === E.TABLE) return el.asTable();
    if (t === E.TABLE_ROW) return el.asTableRow();
    if (t === E.TABLE_CELL) return el.asTableCell();
    if (t === E.BODY_SECTION) return el;
    return null;
  };
  const jalan = function (el, fn) {
    const x = ubah(el);
    if (!x) return;
    fn(x);
    if (x.getType() === E.PARAGRAPH) return;
    for (let i = 0; i < x.getNumChildren(); i++) jalan(x.getChild(i), fn);
  };
  if (tahap === 2) {
    // buang baris tabel barang yang benar-benar kosong (kolom No masih berisi angka)
    jalan(body, function (el) {
      if (el.getType() !== E.TABLE) return;
      const t = el;
      for (let r = t.getNumRows() - 1; r >= 1; r--) {
        const row = t.getRow(r);
        if (row.getNumCells() < 4) continue;
        let kosong = /^\s*\d+\s*$/.test(row.getCell(0).getText());
        for (let c = 1; c < row.getNumCells() && kosong; c++) if (row.getCell(c).getText().replace(/[.\s]/g, '')) kosong = false;
        if (kosong && t.getNumRows() > 3) t.removeRow(r);
      }
    });
  }
  jalan(body, function (el) {
    if (el.getType() !== E.PARAGRAPH) return;
    const p = el;
    const teks = p.getText();
    if (tahap === 1 && !teks.trim() && !p.findElement(E.INLINE_IMAGE) && !p.getPositionedImages().length) { p.setSpacingBefore(0).setSpacingAfter(0); return; }
    if (tahap >= 2) {
      const sa = p.getSpacingAfter(), sb = p.getSpacingBefore();
      if (sa > 4) p.setSpacingAfter(Math.max(4, Math.round(sa * 0.6)));
      if (sb > 2) p.setSpacingBefore(Math.max(0, Math.round(sb * 0.5)));
    }
    if (tahap >= 3 && teks) {
      const tx = p.editAsText();
      const idx = tx.getTextAttributeIndices();
      const panjang = tx.getText().length;
      for (let i = 0; i < idx.length; i++) {
        if (idx[i] >= panjang) continue;
        const ukuran = tx.getFontSize(idx[i]) || 11;
        const akhir = (i + 1 < idx.length ? idx[i + 1] : panjang) - 1;
        if (akhir >= idx[i]) tx.setFontSize(idx[i], akhir, Math.max(8, ukuran - 0.5));
      }
    }
  });
}
