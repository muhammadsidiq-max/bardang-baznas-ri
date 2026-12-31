/**
 * ============================================================
 *  FORMULIR BARDANG (tanpa Google Form) + MENU "ISIAN FORMULIR"
 *  Developed by Muhamad Akbar Sidiq NIA: 15110060 | November 2026
 *  Keterangan pengembang ini wajib dipertahankan. Bila diubah atau dihapus,
 *  aplikasi berhenti berjalan.
 * ============================================================
 *  Pasang: File > + > Script, beri nama Formulir, tempel isi file ini, Simpan.
 *          Butuh FormPersediaan.gs, FormGoogle.gs, FormProses.gs, dan Dokumen.gs versi terbaru.
 *
 *  Empat formulir yang dibuka langsung dari link aplikasi (tanpa login, tanpa Google Form):
 *    <link aplikasi>?formulir=persediaan-masuk     Barang Masuk
 *    <link aplikasi>?formulir=persediaan-keluar    Barang Keluar
 *    <link aplikasi>?formulir=titipan-masuk        Barang Non-Persediaan Masuk
 *    <link aplikasi>?formulir=titipan-keluar       Pengambilan Barang Non-Persediaan
 *  BARDANG daerah: tambahkan &d=<kode daerah>. Link siap salin ada di menu Isian Formulir (dan menu Daerah di pusat).
 *  Pertanyaannya SAMA dengan Google Form (FP_MASUK, FORM_MASUK, …), jadi data & dokumen yang dihasilkan sama.
 *
 *  Alur setiap isian (dicatat di sheet ISIAN_FORMULIR) — DISETUJUI OTOMATIS, Admin tidak perlu menekan apa pun:
 *   - Email pengisi harus terdaftar (Pengaturan → domain email). Isian langsung tercatat (status Disetujui),
 *     No. BAST dibuat, PDF dikirim ke email pengisi, admin diberi tahu.
 *   - Gangguan sementara (server sibuk / kuota) → status Menunggu, diproses ulang otomatis setiap 10 menit
 *     (trigger prosesAntrianIsian, terpasang sendiri). Email PDF yang gagal juga dikirim ulang otomatis.
 *   - Isian yang tidak bisa dicatat (mis. stok tidak cukup) → status DITOLAK beserta alasannya; pengisi langsung
 *     melihat alasannya dan bisa memperbaiki isiannya. Admin tetap bisa memproses ulang / menolak secara manual.
 */

const ISIAN_SHEET = 'ISIAN_FORMULIR';
const ISIAN_HEADERS = ['ID', 'Waktu', 'Formulir', 'Email', 'Email Terverifikasi', 'Status', 'Nomor', 'Ringkasan', 'Pesan',
  'Status Email', 'Diproses Oleh', 'Diproses Pada', 'Data'];
const ISIAN_STATUS = { tunggu: 'Menunggu', ok: 'Disetujui', tolak: 'Ditolak' };
const ISIAN_PENCATAT = { username: 'formulir', nama: 'Formulir BARDANG', role: 'Petugas' };

/** Empat Formulir BARDANG. judulPendek dipakai di menu Daerah. */
const FORMULIR_WEB = {
  'persediaan-masuk': { kind: 'persediaan', arah: 'masuk', grup: 'Barang Persediaan', judul: 'Barang Masuk', judulPendek: 'Formulir Barang Masuk',
    ket: 'Penerimaan barang persediaan ke gudang (dari penyedia / muzaki).' },
  'persediaan-keluar': { kind: 'persediaan', arah: 'keluar', grup: 'Barang Persediaan', judul: 'Barang Keluar', judulPendek: 'Formulir Barang Keluar',
    ket: 'Pengambilan barang persediaan dari gudang, dengan Surat Perintah.' },
  'titipan-masuk': { kind: 'titipan', arah: 'masuk', grup: 'Barang Non-Persediaan', judul: 'Barang Non-Persediaan Masuk', judulPendek: 'Formulir Titipan Masuk',
    ket: 'Menitipkan / menyimpan barang non-persediaan di gudang.' },
  'titipan-keluar': { kind: 'titipan', arah: 'keluar', grup: 'Barang Non-Persediaan', judul: 'Pengambilan Barang Non-Persediaan', judulPendek: 'Formulir Titipan Keluar',
    ket: 'Mengambil kembali barang non-persediaan dari gudang, dengan Surat Perintah.' },
  // Pengambilan diwakilkan: diisi staf ber-email @baznas.go.id. Dua tujuan: dipakai sendiri (dibawa pulang) atau
  // penunjukan pengambil untuk didistribusikan. khusus: link hanya ada di menu admin "Pengambilan Diwakilkan".
  'diwakilkan-keluar': { kind: 'persediaan', arah: 'keluar', relawan: true, khusus: true, grup: 'Diwakilkan', judul: 'Pengambilan Diwakilkan', judulPendek: 'Formulir Diwakilkan',
    ket: 'Diisi staf (email @baznas.go.id) untuk menunjuk / mengambilkan barang: untuk dipakai sendiri (dibawa pulang) atau untuk didistribusikan. Bisa untuk pimpinan, deputi, sestama, direktur, kadiv, relawan, outsourcing, atau non-staf.' }
};

/* ===================== DEFINISI PERTANYAAN (sama dengan Google Form) ===================== */
function formulirCfg_(jenis) {
  const f = FORMULIR_WEB[String(jenis || '')];
  if (!f) throw new Error('Formulir tidak dikenal. Periksa link formulir dari admin gudang.');
  if (f.kind === 'persediaan' && typeof fpProsesData_ !== 'function') throw new Error('File FormPersediaan.gs versi terbaru belum dipasang.');
  if (f.kind === 'titipan' && typeof gfProsesData_ !== 'function') throw new Error('File FormGoogle.gs versi terbaru belum dipasang.');
  return f;
}

function formulirPertanyaan_(f) {
  if (f.relawan) return fpRelawanQuestions_();
  if (f.kind === 'persediaan') return f.arah === 'masuk' ? FP_MASUK : fpKeluarQuestions_();
  return f.arah === 'masuk' ? FORM_MASUK : FORM_KELUAR;
}

/** Wajib diisi: aturan yang sama dengan Google Form masing-masing. */
function formulirWajib_(f, q) {
  if (q.section) return false;
  if (typeof q.wajib === 'boolean') return q.wajib; // diatur Admin (menu Isian Formulir → Atur formulir)
  return f.kind === 'persediaan' ? q.title !== 'Keterangan' && !q.optional : q.title !== 'Keterangan';
}

/** Pertanyaan dalam bentuk yang digambar browser (pilihan sudah diisi). */
function formulirSpec_(f, q, barang) {
  if (q.section) return { section: q.section, help: q.help || '' };
  let opsi = null;
  if (q.type === 'choice') opsi = q.opsiAtur || q.options || (q.pilihan ? pilihan_(q.pilihan) : optionsOf_(q.from));
  else if (q.type === 'dropdown') opsi = (q.opsiAtur || pilihan_(q.pilihan)).concat(q.lainnya ? ['Lainnya'] : []);
  else if (q.type === 'list') opsi = barang || [];
  return { key: q.key, title: q.title, type: q.type, help: q.help || '', wajib: formulirWajib_(f, q), opsi: opsi, other: !!q.other,
    jika: q.jika || null, wajibTampil: !!q.wajibTampil };
}

function formulirBarang_(f) {
  if (f.arah !== 'keluar') return null;
  return f.kind === 'persediaan' ? fpDaftarPilihan_() : gfDaftarPilihan_();
}

/** Email akun Google yang sedang membuka formulir, bila terdaftar (terverifikasi). '' bila tidak terbaca / tidak terdaftar. */
function emailLoginFormulir_() {
  let e = '';
  try { e = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch (x) { e = ''; }
  return e && emailDiizinkan_(e) ? e : '';
}

/** Link empat Formulir BARDANG (pusat, atau daerah yang sedang dibuka). Bentuknya sama dengan link Google Form. */
function linkFormulirWeb_(ikutKhusus) {
  let base = '';
  try { base = ScriptApp.getService().getUrl() || ''; } catch (e) { base = ''; }
  if (!base) return [];
  const d = daerahAktif_() ? '&d=' + encodeURIComponent(daerahAktif_()) : '';
  return Object.keys(FORMULIR_WEB).filter(function (j) { return ikutKhusus || !FORMULIR_WEB[j].khusus; }).map(function (j) {
    const f = FORMULIR_WEB[j];
    return { jenis: j, grup: f.grup, judul: f.judul, ket: f.ket, arah: f.arah, url: base + '?formulir=' + j + d };
  });
}

/* ===================== HALAMAN FORMULIR (tanpa login) ===================== */
function formulirInfo_(p) {
  const f = formulirCfg_(p.jenis);
  const barang = formulirBarang_(f);
  const out = {
    jenis: p.jenis, judul: f.judul, grup: f.grup, ket: f.ket, arah: f.arah, kind: f.kind,
    instansi: getSettings_().INSTANSI || APP_NAME, daerah: daerahAktif_(),
    pertanyaan: pertanyaanAtur_(f, p.jenis).map(function (q) { return formulirSpec_(f, q, barang); }),
    email: emailLoginFormulir_(), teksEmail: teksDaftarEmail_(),
    lampiran: f.kind === 'persediaan' && f.arah === 'masuk',
    barangKosong: !!barang && !barang.length
  };
  if (f.kind === 'persediaan' && f.arah === 'masuk') {
    out.jenisLain = jenisLainAtur_(p.jenis, 2).map(function (q) { return formulirSpec_(f, q, null); });
    out.maksJenis = FP_MASUK_MAKS;
  }
  if (f.kind === 'persediaan' && f.arah === 'keluar') out.maksBarang = FP_MAKS;
  return out;
}

/** Semua pertanyaan yang boleh dikirim untuk satu formulir (termasuk jenis barang ke-2 dst.). */
function formulirSemuaPertanyaan_(f, jenis) {
  let qs = pertanyaanAtur_(f, jenis).filter(function (q) { return !q.section; });
  if (f.kind === 'persediaan' && f.arah === 'masuk') {
    for (let n = 2; n <= FP_MASUK_MAKS; n++) qs = qs.concat(jenisLainAtur_(jenis, n));
  }
  return qs;
}

/** Periksa & rapikan isian dari browser. Melempar galat dengan judul pertanyaan yang salah. */
function formulirBersihkan_(f, masukan, jenis) {
  const qs = formulirSemuaPertanyaan_(f, jenis);
  const a = {};
  qs.forEach(function (q) {
    const v = masukan && Object.prototype.hasOwnProperty.call(masukan, q.key) ? masukan[q.key] : '';
    a[q.key] = String(v == null ? '' : v).trim().slice(0, 2000);
  });
  const periksa = function (q, label) {
    const v = a[q.key];
    if (!v) { if (formulirWajib_(f, q)) throw new Error(label + ' wajib diisi.'); return; }
    if (q.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Error(label + ': tanggal tidak valid.');
    if (q.type === 'number') {
      const n = Number(v.replace(',', '.'));
      const positif = f.kind === 'persediaan' && !q.tambahan;
      if (isNaN(n) || (positif ? n <= 0 : n < 0)) throw new Error(label + ': isi dengan angka' + (positif ? ' lebih dari 0.' : '.'));
      a[q.key] = String(n);
    }
    if (q.type === 'phone' && !/^(\+?62|0)8[0-9]{7,12}$/.test(v.replace(/[\s-]/g, ''))) throw new Error(label + ': isi nomor HP/WhatsApp, contoh 081234567890.');
    if (q.type === 'phone') a[q.key] = v.replace(/[\s-]/g, '');
    if ((q.type === 'choice' && !q.other) || q.type === 'dropdown') {
      const opsi = formulirSpec_(f, q, null).opsi || [];
      if (opsi.length && opsi.indexOf(v) < 0) throw new Error(label + ': pilihan tidak dikenal.');
    }
  };
  const dasar = pertanyaanAtur_(f, jenis).filter(function (q) { return !q.section; });
  dasar.forEach(function (q) {
    // Barang 2–5 (barang keluar) opsional, tetapi jumlahnya wajib bila barangnya dipilih
    const m = String(q.key).match(/^_qty(\d+)$/);
    if (m && Number(m[1]) > 1 && a['_barang' + m[1]] && !a[q.key]) throw new Error(q.title + ' wajib diisi.');
    periksa(q, q.title);
  });
  if (f.kind === 'persediaan' && f.arah === 'masuk') {
    for (let n = 2; n <= FP_MASUK_MAKS; n++) {
      if (!a['_b' + n + '_nama']) continue;
      jenisLainAtur_(jenis, n).forEach(function (q) { periksa(q, q.title + ' (jenis ke-' + n + ')'); });
    }
  }
  if (f.arah === 'keluar' && f.kind === 'persediaan' && !a._barang1) throw new Error('Pilih minimal satu barang.');
  // Jawaban pertanyaan tambahan buatan Admin ikut tercatat di Keterangan (tercetak di BAST)
  const ext = dasar.filter(function (q) { return q.tambahan && a[q.key]; }).map(function (q) { return q.title + ': ' + a[q.key]; });
  if (ext.length) {
    const kk = f.kind === 'titipan' && f.arah === 'keluar' ? '_ketKeluar' : 'keterangan';
    a[kk] = [a[kk], ext.join('\n')].filter(String).join('\n').slice(0, 2000);
  }
  return a;
}

/* ===================== FORMULIR DIWAKILKAN (diisi staf penanggung jawab) ===================== */
/**
 * Pengambilan barang oleh pengambil NON-PEGAWAI yang tidak punya email kantor / NIA:
 * relawan (mis. Ramadan), outsourcing, atau non-staf. Diisi STAF (email kantor) atas nama mereka, 1–10 nama.
 * Diproses persis seperti Barang Keluar (No. BAST, Surat Perintah, BAST, kode serah terima, PIN, foto, stok):
 * dokumen tidak berubah, hanya pertanyaan formulirnya yang berbeda. Formulir Barang Keluar pegawai tidak berubah.
 * Link: <link aplikasi>?formulir=diwakilkan-keluar (ada di menu Isian Formulir; tidak tampil di tombol Formulir halaman depan pusat).
 */
const RELAWAN_MAKS = 10;
// Pejabat: barang diambilkan stafnya. Non-pegawai: siapa pun dari daftar nama boleh datang ke gudang.
const JENIS_PEJABAT = ['Pimpinan', 'Deputi I', 'Deputi II', 'Deputi III', 'Deputi IV', 'Sestama', 'Direktur', 'Kadiv'];
const JENIS_NONPEGAWAI = ['Relawan', 'Outsourcing', 'Non-staf'];
const JENIS_PENGAMBIL = JENIS_PEJABAT.concat(JENIS_NONPEGAWAI);
const KEPERLUAN_PRIBADI = 'Kebutuhan pribadi (dibawa pulang)';
const TUJUAN_PRIBADI = 'Dipakai sendiri (dibawa pulang)';
const TUJUAN_DISTRIBUSI = 'Didistribusikan (penunjukan pengambil)';
const FORMAT_SP_WAKIL = 'SPPB-WAKIL/{no}/{bulan}/{tahun}';
// Nomor otomatis pengambilan pribadi, dibedakan dari nomor biasa:
//   Surat Perintah : SPPB-PRIBADI/001/III/2027 (urutan sendiri, mulai 001 setiap tahun)
//   BAST           : BA-DURT/045/BKP/III/2027  (BKP = Barang Keluar Pribadi; nomor urut bersambung dengan BK)
const FORMAT_SP_PRIBADI = 'SPPB-PRIBADI/{no}/{bulan}/{tahun}';
function formatBastPribadi_(fmt) {
  fmt = String(fmt || '');
  if (fmt.indexOf('/BK/') >= 0) return fmt.replace('/BK/', '/BKP/');
  return fmt.indexOf('{no}') >= 0 ? fmt.replace('{no}', '{no}/BKP') : '';
}
/** Dipanggil Code.gs saat membuat No. BAST Keluar: true bila transaksi ini pengambilan pribadi. */
function bastPribadi_(input) { return !!input && String(input.keperluan || '').trim() === KEPERLUAN_PRIBADI; }
function nomorSpPribadi_(tanggal) { return nomorSpOtomatis_(tanggal, FORMAT_SP_PRIBADI, 'SP_PRIBADI_SEQ_', /PRIBADI\/(\d+)\/[IVX]+\/(\d{4})/i); }
function nomorSpWakil_(tanggal) { return nomorSpOtomatis_(tanggal, FORMAT_SP_WAKIL, 'SP_WAKIL_SEQ_', /WAKIL\/(\d+)\/[IVX]+\/(\d{4})/i); }
function nomorSpOtomatis_(tanggal, format, kunci, pola) {
  const t0 = String(tanggal || '');
  const iso = /^\d{4}-\d{2}-\d{2}/.test(t0) ? t0.slice(0, 10) : Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const th = iso.slice(0, 4), bl = Number(iso.slice(5, 7));
  const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const props = PropertiesService.getScriptProperties(), key = kunci + th;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    // Penghitung + nomor yang sudah ada di Barang Keluar (nomor tidak pernah dipakai ulang)
    let max = Number(props.getProperty(key) || 0) || 0;
    readAll_('keluar').forEach(function (r) {
      const m = String(r.noSppb || '').match(pola);
      if (m && m[2] === th) max = Math.max(max, Number(m[1]) || 0);
    });
    const n = max + 1;
    props.setProperty(key, String(n));
    return format.replace('{no}', String(n).padStart(3, '0')).replace('{bulan}', ROMAWI[bl - 1] || '').replace('{tahun}', th);
  } finally { lock.releaseLock(); }
}
function fpRelawanQuestions_() {
  const buang = ['pic', 'picNia', 'picJabatan', 'picTelp', 'keperluan', 'tujuan', 'noSppb'];
  const asli = fpKeluarQuestions_();
  const qKeperluan = asli.filter(function (x) { return x.key === 'keperluan'; })[0];
  const q = asli.filter(function (x) { return buang.indexOf(x.key) < 0 && x.section !== 'Pegawai yang mengambil barang'; })
    .map(function (x) {
      if (x.section !== 'Surat Perintah Pengambilan Barang') return x;
      return { section: x.section, help: 'No. Surat Perintah DIBUAT OTOMATIS: dipakai sendiri → SPPB-PRIBADI/001/III/2027 (BAST …/BKP/…); untuk distribusi → SPPB-WAKIL/001/III/2027 (BAST …/BK/… seperti biasa). Isi saja pejabat yang memberi perintah (Direktur/Kepala Biro).' };
    });
  const sisip = [
    { section: 'Staf penanggung jawab', help: 'Diisi staf BAZNAS (email @baznas.go.id) yang menunjuk / mengambilkan barang. Surat Perintah, BAST, Kartu Pengambil, kode serah terima, dan PIN dikirim ke email Anda.' },
    { title: 'Nama staf penanggung jawab', key: '_pjNama', type: 'text' },
    { section: 'Tujuan pengambilan', help: 'Dipakai sendiri = barang dibawa pulang oleh penerima. Didistribusikan = orang yang ditunjuk mengambil barang di gudang untuk disalurkan ke penerima manfaat.' },
    { title: 'Barang ini untuk', key: '_tujuanAmbil', type: 'choice', options: [TUJUAN_PRIBADI, TUJUAN_DISTRIBUSI] },
    qKeperluan ? Object.assign({}, qKeperluan, { optional: true, wajibTampil: true, jika: { key: '_tujuanAmbil', sama: TUJUAN_DISTRIBUSI } }) : null,
    { title: 'Disalurkan Kepada', key: 'tujuan', type: 'text', optional: true, wajibTampil: true, jika: { key: '_tujuanAmbil', sama: TUJUAN_DISTRIBUSI }, help: 'Penerima manfaat / lokasi penyaluran.' },
    { section: 'Siapa yang mengambil', help: 'Pimpinan, Deputi, Sestama, Direktur, Kadiv: tulis nama pejabatnya; barang diambil oleh staf penanggung jawab. Relawan, Outsourcing, Non-staf: tulis 1–' + RELAWAN_MAKS + ' nama yang ditunjuk; siapa pun dari daftar boleh datang mengambil. Tidak perlu NIA. Setiap nama mendapat Kartu Pengambil berbarcode.' },
    { title: 'Diambil oleh / untuk', key: '_jenisPengambil', type: 'choice', options: JENIS_PENGAMBIL },
    { title: 'Nama pengambil / penerima', key: '_relawan', type: 'paragraph', help: 'Satu nama per baris (1–' + RELAWAN_MAKS + ' orang). Semua nama tercetak di BAST sebagai PIHAK KEDUA bersama nama staf.' },
    { title: 'Nomor WhatsApp yang bisa dihubungi', key: 'picTelp', type: 'phone', help: 'Contoh: 081234567890. Nomor staf atau salah satu pengambil.' },
    { title: 'Nomor WhatsApp pengambil lain', key: '_waLain', type: 'paragraph', optional: true, help: 'Opsional. Contoh: Budi 081300000000' }
  ];
  let i = q.map(function (x) { return x.section; }).indexOf('Rincian barang');
  if (i < 0) i = q.length;
  Array.prototype.splice.apply(q, [i, 0].concat(sisip.filter(Boolean)));
  return q;
}

/** Ubah jawaban formulir diwakilkan menjadi data pengambil Barang Keluar biasa (dipanggil sebelum isian disimpan). */
function relawanKePengambil_(a, email) {
  if (!/@baznas\.go\.id$/i.test(String(email || ''))) throw new Error('Formulir Pengambilan Diwakilkan hanya bisa diisi staf dengan email @baznas.go.id.');
  const nama = String(a._relawan || '').split(/[\n,;\/]+/).map(function (s) { return s.trim().slice(0, 40); }).filter(String);
  if (!nama.length) throw new Error('Isi minimal satu nama penerima.');
  if (nama.length > RELAWAN_MAKS) throw new Error('Maksimal ' + RELAWAN_MAKS + ' nama penerima dalam satu formulir.');
  const pj = String(a._pjNama || '').trim().slice(0, 60);
  if (!pj) throw new Error('Nama staf penanggung jawab wajib diisi.');
  const jenis = JENIS_PENGAMBIL.indexOf(a._jenisPengambil) >= 0 ? a._jenisPengambil : 'Non-staf';
  a.pic = (pj + ' (PJ) / ' + nama.join(' / ')).slice(0, 480);
  a.picNia = '';
  a.picJabatan = jenis;
  const distribusi = a._tujuanAmbil === TUJUAN_DISTRIBUSI;
  if (distribusi) {
    if (!String(a.keperluan || '').trim()) throw new Error('Keperluan wajib diisi untuk pengambilan yang didistribusikan.');
    if (!String(a.tujuan || '').trim()) throw new Error('Disalurkan Kepada wajib diisi untuk pengambilan yang didistribusikan.');
    if (String(a.keperluan).trim() === KEPERLUAN_PRIBADI) throw new Error('Untuk distribusi, pilih keperluan penyaluran.');
    a.noSppb = nomorSpWakil_(a.tanggal); // BAST tetap nomor biasa (BK)
  } else {
    a._tujuanAmbil = TUJUAN_PRIBADI;
    a.keperluan = KEPERLUAN_PRIBADI; // juga penanda BAST pribadi (kode BKP) di Code.gs
    a.noSppb = nomorSpPribadi_(a.tanggal);
  }
  if (!distribusi) a.tujuan = ('Dipakai sendiri: ' + jenis + ' (' + nama.join(', ') + ')').slice(0, 200);
  const wa = String(a._waLain || '').split(/\n+/).map(function (s) { return s.trim(); }).filter(String).join('; ');
  a.keterangan = ['Pengambilan diwakilkan, ' + (distribusi ? 'untuk distribusi' : 'keperluan pribadi') + ' (' + jenis + ', ' + nama.length + ' orang) · PJ: ' + pj + ' (' + email + ')',
    wa ? 'WA pengambil lain: ' + wa : '', a.keterangan || ''].filter(String).join('\n').slice(0, 2000);
  return a;
}

/** Ringkasan satu baris untuk daftar Isian Formulir. */
function ringkasIsian_(f, a) {
  const nm = function (label) { return String(label || '').replace(/\s*\[[^\]]*\]\s*$/, '').replace(/\s+—\s+sisa\s.*$/, '').replace(/\s*#[\w-]{8}\s*$/, ''); };
  if (f.kind === 'persediaan' && f.arah === 'masuk') {
    let n = 0;
    for (let i = 2; i <= FP_MASUK_MAKS; i++) if (a['_b' + i + '_nama']) n++;
    return [a.nama + ' ' + a.qty + ' ' + (a.satuan || ''), n ? '+' + n + ' jenis lain' : '', 'dari ' + (a.sumber || '-')].filter(String).join(' · ');
  }
  if (f.kind === 'persediaan') {
    const b = [];
    for (let i = 1; i <= FP_MAKS; i++) if (a['_barang' + i]) b.push(nm(a['_barang' + i]) + ' ×' + (a['_qty' + i] || '?'));
    return b.join('; ') + (a.pemohon ? ' · ' + a.pemohon : '');
  }
  if (f.arah === 'masuk') return [a.nama + ' ' + a.jumlah + ' ' + (a.satuan || ''), a.pemilik].filter(String).join(' · ');
  return [nm(a._barang), a.jumlahKeluar ? '×' + a.jumlahKeluar : '', a.picNamaKeluar].filter(String).join(' · ');
}

/** Rincian isian (judul pertanyaan → jawaban) untuk layar Admin. */
function rincianIsian_(f, a, jenis) {
  const out = [];
  pertanyaanAtur_(f, jenis).forEach(function (q) {
    if (q.section) { out.push([q.section, '', 1]); return; }
    if (a[q.key]) out.push([q.title, a[q.key]]);
  });
  if (f.kind === 'persediaan' && f.arah === 'masuk') {
    for (let n = 2; n <= FP_MASUK_MAKS; n++) {
      if (!a['_b' + n + '_nama']) continue;
      out.push(['Barang Masuk — jenis ke-' + n, '', 1]);
      jenisLainAtur_(jenis, n).forEach(function (q) { if (a[q.key]) out.push([q.title, a[q.key]]); });
    }
  }
  if (a.__fileUrl) out.push(['Lampiran PDF BAST ke Penyedia/Muzaki', a.__fileUrl]);
  return out;
}

/* ===================== ATUR FORMULIR (Admin pusat / daerah, masing-masing gudang) ===================== */
/*
 * Admin bisa menyesuaikan Formulir BARDANG untuk gudangnya sendiri (tersimpan di sheet FORMULIR_ATUR gudang itu):
 *   - judul & teks bantuan setiap pertanyaan,
 *   - wajib / tidak wajib, tampil / disembunyikan (kecuali pertanyaan inti yang dibutuhkan pencatatan),
 *   - daftar pilihan (lokasi, satuan, kategori, divisi, direktorat, jabatan, keperluan),
 *   - pertanyaan tambahan sendiri (jawabannya ikut tercatat & tercetak di Keterangan).
 * Google Form pusat tidak ikut berubah (ubah langsung di editor Google Form).
 */
const ATUR_SHEET = 'FORMULIR_ATUR';
const ATUR_HEADERS = ['Formulir', 'Pengaturan', 'Diubah Oleh', 'Diubah Pada'];
const ATUR_MAKS_TAMBAHAN = 20;
/** Pertanyaan inti: selalu tampil & wajib, karena dibutuhkan untuk mencatat data dan membuat nomor BAST. */
const FORMULIR_INTI = {
  'persediaan-masuk': ['tanggal', 'kode', 'sumber', 'nama', 'qty', 'satuan'],
  'persediaan-keluar': ['tanggal', 'pemohon', '_barang1', '_qty1'],
  'diwakilkan-keluar': ['tanggal', 'pemohon', '_barang1', '_qty1', '_pjNama', '_tujuanAmbil', '_jenisPengambil', '_relawan', 'picTelp'],
  'titipan-masuk': ['tanggal', 'statusBarang', 'nama', 'jumlah', 'satuan', 'pemilik'],
  'titipan-keluar': ['_barang', 'tanggalKeluar', 'status']
};
const TIPE_TAMBAHAN = { text: 'Teks singkat', paragraph: 'Paragraf', choice: 'Pilihan', date: 'Tanggal', number: 'Angka' };

function aturSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(ATUR_SHEET);
  if (sh) return sh;
  try { sh = ss.insertSheet(ATUR_SHEET); }
  catch (e) { sh = ss.getSheetByName(ATUR_SHEET); if (sh) return sh; throw e; }
  sh.getRange(1, 1, 1, ATUR_HEADERS.length).setValues([ATUR_HEADERS]).setFontWeight('bold').setBackground('#E3EFE8');
  sh.setFrozenRows(1);
  return sh;
}

/** Pengaturan satu formulir { q: {key: {title, help, wajib, sembunyi, opsi}}, tambahan: [...] } (kosong = bawaan). */
function bacaAturFormulir_(jenis) {
  const k = '_atur_' + jenis;
  if (MEMO_[k]) return MEMO_[k];
  let cfg = { q: {}, tambahan: [] };
  const sh = ss_().getSheetByName(ATUR_SHEET);
  if (sh) {
    sh.getDataRange().getValues().slice(1).forEach(function (r) {
      if (String(r[0]).trim() !== jenis) return;
      try { const x = JSON.parse(String(r[1] || '{}')); cfg = { q: x.q || {}, tambahan: Array.isArray(x.tambahan) ? x.tambahan : [] }; } catch (e) { /* pakai bawaan */ }
    });
  }
  MEMO_[k] = cfg;
  return cfg;
}

function intiFormulir_(jenis, key) { return (FORMULIR_INTI[jenis] || []).indexOf(key) >= 0; }

/** Daftar pertanyaan setelah diatur Admin: urutan bawaan, yang disembunyikan dibuang, pertanyaan tambahan sebelum Keterangan. */
function pertanyaanAtur_(f, jenis) {
  const cfg = bacaAturFormulir_(jenis);
  const out = [];
  formulirPertanyaan_(f).forEach(function (q0) {
    if (q0.section) { out.push(q0); return; }
    const q = Object.assign({}, q0);
    const c = cfg.q[q.key] || {};
    const inti = intiFormulir_(jenis, q.key);
    if (c.sembunyi && !inti) return;
    if (c.title) q.title = c.title;
    if (typeof c.help === 'string') q.help = c.help;
    if (typeof c.wajib === 'boolean') q.wajib = inti ? true : c.wajib;
    if (q.pilihan && Array.isArray(c.opsi) && c.opsi.length) q.opsiAtur = c.opsi;
    out.push(q);
  });
  const tambahan = (cfg.tambahan || []).map(function (t) {
    return { key: 'x_' + t.id, title: t.title, type: TIPE_TAMBAHAN[t.type] ? t.type : 'text', help: t.help || '',
      options: t.type === 'choice' ? (t.opsi || []) : null, wajib: !!t.wajib, tambahan: true };
  });
  if (tambahan.length) {
    const iKet = out.map(function (q) { return q.key; }).lastIndexOf(f.kind === 'titipan' && f.arah === 'keluar' ? '_ketKeluar' : 'keterangan');
    const posisi = iKet >= 0 ? iKet : out.length;
    Array.prototype.splice.apply(out, [posisi, 0, { section: 'Pertanyaan tambahan', help: '' }].concat(tambahan));
  }
  return out;
}

/** Pertanyaan jenis barang ke-n (Barang Masuk): pilihan ikut pengaturan pertanyaan yang sama di jenis pertama. */
function jenisLainAtur_(jenis, n) {
  const cfg = bacaAturFormulir_(jenis);
  return fpMasukJenisQuestions_(n).map(function (q0) {
    const q = Object.assign({}, q0);
    const c = cfg.q[String(q.key).replace(/^_b\d+_/, '')] || {};
    if (q.pilihan && Array.isArray(c.opsi) && c.opsi.length) q.opsiAtur = c.opsi;
    return q;
  });
}

/** Data untuk layar Atur formulir: pertanyaan bawaan + pengaturan sekarang. */
function formulirAturInfo_(user, p) {
  need_(user, ['Admin']);
  const f = formulirCfg_(p.jenis);
  return {
    jenis: p.jenis, judul: f.judul, grup: f.grup, tipe: TIPE_TAMBAHAN, maksTambahan: ATUR_MAKS_TAMBAHAN,
    pertanyaan: formulirPertanyaan_(f).filter(function (q) { return !q.section && !/^_(barang|qty)[2-9]$/.test(q.key); }).map(function (q) {
      const spec = formulirSpec_(f, q, null);
      return { key: q.key, title: q.title, help: q.help || '', type: q.type, wajibAsal: formulirWajib_(f, q), inti: intiFormulir_(p.jenis, q.key),
        bisaOpsi: !!q.pilihan, opsiAsal: q.pilihan ? pilihan_(q.pilihan) : (spec.opsi || null) };
    }),
    barangTambahan: f.kind === 'persediaan' && f.arah === 'keluar',
    atur: bacaAturFormulir_(p.jenis)
  };
}

/** Simpan pengaturan satu formulir (dibersihkan & dibatasi). atur kosong = kembali ke bawaan. */
function formulirAturSimpan_(user, p) {
  need_(user, ['Admin']);
  const f = formulirCfg_(p.jenis);
  const masuk = p.atur || {};
  const kenal = {};
  formulirPertanyaan_(f).forEach(function (q) { if (!q.section) kenal[q.key] = q; });
  const teks = function (v, maks) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, maks); };
  const daftar = function (v) {
    const arr = Array.isArray(v) ? v : String(v || '').split(/\r?\n/);
    return arr.map(function (x) { return teks(x, 150); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 200);
  };
  const cfg = { q: {}, tambahan: [] };
  Object.keys(masuk.q || {}).forEach(function (key) {
    if (!kenal[key]) return;
    const c = masuk.q[key] || {}, o = {};
    const inti = intiFormulir_(p.jenis, key);
    if (teks(c.title, 150) && teks(c.title, 150) !== kenal[key].title) o.title = teks(c.title, 150);
    if (typeof c.help === 'string' && teks(c.help, 500) !== String(kenal[key].help || '')) o.help = teks(c.help, 500);
    if (typeof c.wajib === 'boolean' && !inti && c.wajib !== formulirWajib_(f, kenal[key])) o.wajib = c.wajib;
    if (c.sembunyi && !inti) o.sembunyi = true;
    if (kenal[key].pilihan && c.opsi != null) {
      const op = daftar(c.opsi);
      if (op.length && op.join('|') !== pilihan_(kenal[key].pilihan).join('|')) o.opsi = op;
    }
    if (Object.keys(o).length) cfg.q[key] = o;
  });
  const ids = {};
  (Array.isArray(masuk.tambahan) ? masuk.tambahan : []).slice(0, ATUR_MAKS_TAMBAHAN).forEach(function (t) {
    const title = teks(t && t.title, 150);
    if (!title) return;
    let id = String(t.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 12) || Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    while (ids[id]) id = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    ids[id] = true;
    const type = TIPE_TAMBAHAN[t.type] ? t.type : 'text';
    const opsi = type === 'choice' ? daftar(t.opsi) : [];
    if (type === 'choice' && opsi.length < 2) throw new Error('Pertanyaan tambahan "' + title + '": isi minimal 2 pilihan (satu per baris).');
    cfg.tambahan.push({ id: id, title: title, type: type, opsi: opsi, wajib: !!t.wajib, help: teks(t.help, 300) });
  });
  const sh = aturSheet_();
  const v = sh.getDataRange().getValues();
  let row = 0;
  for (let i = 1; i < v.length; i++) if (String(v[i][0]).trim() === p.jenis) { row = i + 1; break; }
  const isi = [p.jenis, JSON.stringify(cfg), user.username, new Date()];
  if (row) sh.getRange(row, 1, 1, isi.length).setValues([isi]); else sh.appendRow(isi);
  delete MEMO_['_atur_' + p.jenis];
  log_(user, 'ATUR FORMULIR', p.jenis, Object.keys(cfg.q).length + ' pertanyaan diubah, ' + cfg.tambahan.length + ' pertanyaan tambahan');
  return formulirAturInfo_(user, p);
}

/* ===================== SHEET ISIAN_FORMULIR ===================== */
function isianSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(ISIAN_SHEET);
  if (sh) return sh;
  try { sh = ss.insertSheet(ISIAN_SHEET); }
  catch (e) { sh = ss.getSheetByName(ISIAN_SHEET); if (sh) return sh; throw e; }
  sh.getRange(1, 1, 1, ISIAN_HEADERS.length).setValues([ISIAN_HEADERS]).setFontWeight('bold').setBackground('#E3EFE8');
  sh.setFrozenRows(1);
  return sh;
}

function bacaIsian_() {
  const v = isianSheet_().getDataRange().getValues();
  const ix = idx_(v[0] || []);
  const out = [];
  for (let i = 1; i < v.length; i++) {
    const r = v[i];
    const id = String(get_(r, ix, 'ID') || '').trim();
    if (!id) continue;
    out.push({
      _row: i + 1, id: id, waktu: metaStr_(get_(r, ix, 'Waktu')), jenis: String(get_(r, ix, 'Formulir') || ''),
      email: String(get_(r, ix, 'Email') || ''), verif: String(get_(r, ix, 'Email Terverifikasi') || '') === 'Ya',
      status: String(get_(r, ix, 'Status') || ''), nomor: String(get_(r, ix, 'Nomor') || ''), ringkasan: String(get_(r, ix, 'Ringkasan') || ''),
      pesan: String(get_(r, ix, 'Pesan') || ''), statusEmail: String(get_(r, ix, 'Status Email') || ''),
      oleh: String(get_(r, ix, 'Diproses Oleh') || ''), pada: metaStr_(get_(r, ix, 'Diproses Pada')), data: String(get_(r, ix, 'Data') || '{}')
    });
  }
  return out;
}

/** Tulis satu isian (baris baru bila _row kosong). */
function tulisIsian_(o) {
  const sh = isianSheet_();
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim(); });
  const val = {
    'ID': o.id, 'Waktu': o.waktuDate || o.waktu, 'Formulir': o.jenis, 'Email': safe_(o.email), 'Email Terverifikasi': o.verif ? 'Ya' : 'Tidak',
    'Status': o.status, 'Nomor': safe_(o.nomor || ''), 'Ringkasan': safe_(String(o.ringkasan || '').slice(0, 500)),
    'Pesan': safe_(String(o.pesan || '').slice(0, 1000)), 'Status Email': safe_(o.statusEmail || ''),
    'Diproses Oleh': safe_(o.oleh || ''), 'Diproses Pada': o.padaDate || o.pada || '', 'Data': o.data
  };
  const row = head.map(function (h) { return Object.prototype.hasOwnProperty.call(val, h) ? val[h] : ''; });
  if (o._row) sh.getRange(o._row, 1, 1, row.length).setValues([row]);
  else { sh.appendRow(row); o._row = sh.getLastRow(); }
}

/* ===================== KIRIM FORMULIR (tanpa login) ===================== */
function formulirKirim_(p) {
  const f = formulirCfg_(p.jenis);
  // Kiriman ganda dari layar yang sama (klik dua kali / jaringan mengulang) dijawab dengan hasil pertama, tidak dicatat dua kali
  const cacheK = CacheService.getScriptCache();
  const kirimId = String(p.kirimId || '').replace(/[^\w-]/g, '').slice(0, 60);
  const kunciKirim = kirimId ? 'fkid_' + (daerahAktif_() || 'pusat') + '_' + kirimId : '';
  if (kunciKirim) {
    const ada = cacheK.get(kunciKirim);
    if (ada === 'proses') throw new Error('Isian ini sedang dikirim. Tunggu sebentar.');
    if (ada) return JSON.parse(ada);
    cacheK.put(kunciKirim, 'proses', 600);
  }
  try {
    const hasil = formulirKirimInti_(f, p);
    if (kunciKirim) cacheK.put(kunciKirim, JSON.stringify(hasil), 3600);
    return hasil;
  } catch (e) {
    if (kunciKirim) cacheK.remove(kunciKirim);
    throw e;
  }
}

function formulirKirimInti_(f, p) {
  // Email: dari akun Google yang login, atau diketik pengisi (harus email terdaftar)
  let email = emailLoginFormulir_();
  const verif = !!email;
  if (!verif) {
    email = String(p.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Isi email Anda dengan benar. Dokumen PDF dikirim ke email ini.');
    if (!emailDiizinkan_(email)) throw new Error('Email ' + email + ' tidak terdaftar. Formulir hanya untuk email ' + teksDaftarEmail_() + '.');
  }
  const a = formulirBersihkan_(f, p.a || {}, p.jenis);
  if (f.relawan) relawanKePengambil_(a, email); // nama PJ + pengambil non-pegawai → data pengambil Barang Keluar biasa
  // Batas pengiriman agar tidak dibanjiri: 8 isian / 10 menit per email, 60 isian / 10 menit per gudang
  const cache = CacheService.getScriptCache();
  const kEmail = 'fk_' + (daerahAktif_() || 'pusat') + '_' + email, kAll = 'fk_' + (daerahAktif_() || 'pusat');
  const nE = Number(cache.get(kEmail) || 0), nA = Number(cache.get(kAll) || 0);
  if (nE >= 8 || nA >= 60) throw new Error('Terlalu banyak isian dalam waktu singkat. Coba lagi 10 menit lagi.');
  cache.put(kEmail, String(nE + 1), 600);
  cache.put(kAll, String(nA + 1), 600);
  a._jenis = f.kind === 'persediaan' ? (f.arah === 'masuk' ? FP_JENIS.masuk : FP_JENIS.keluar) : (f.arah === 'masuk' ? FORM_JENIS.masuk : FORM_JENIS.keluar);

  // Lampiran PDF BAST ke Penyedia/Muzaki (opsional, hanya Barang Masuk persediaan)
  if (p.file && p.file.data && f.kind === 'persediaan' && f.arah === 'masuk') {
    const bytes = Utilities.base64Decode(String(p.file.data));
    if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Lampiran maksimal 10 MB.');
    if (bytes.length < 5 || bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) throw new Error('Lampiran harus file PDF.');
    const parent = lampiranFolder_();
    const it = parent.getFoldersByName('Unggahan Formulir');
    const folder = it.hasNext() ? it.next() : parent.createFolder('Unggahan Formulir');
    const file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', ('Lampiran ' + (a.kode || '') + ' ' + (a.nama || '') + '.pdf').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 150)));
    try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain */ }
    a.__file = file.getId();
    a.__fileUrl = file.getUrl();
  }

  const o = {
    id: Utilities.getUuid(), waktuDate: new Date(), jenis: p.jenis, email: email, verif: verif, status: ISIAN_STATUS.tunggu,
    nomor: '', ringkasan: ringkasIsian_(f, a), pesan: '', statusEmail: '', oleh: '', data: JSON.stringify(a)
  };
  tulisIsian_(o);
  log_({ username: 'formulir' }, 'ISIAN FORMULIR', f.kind, f.judul + ' — ' + email + (verif ? '' : ' (email diketik)') + ' — ' + o.ringkasan);

  // SETUJUI OTOMATIS: semua isian dari email terdaftar langsung dicatat, Admin tidak perlu menekan Setujui
  try {
    isianProses_(o, 'otomatis');
    if (/^Gagal/.test(o.statusEmail || '')) antriIsian_(o.id, 'pdf'); // email PDF dicoba ulang otomatis
    return { status: o.status, nomor: o.nomor, statusEmail: o.statusEmail, email: email };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    if (typeof galatSementara_ === 'function' && galatSementara_(msg)) {
      // Gangguan sementara (server sibuk, kuota): isian tersimpan & diproses ulang otomatis setiap 10 menit
      o.status = ISIAN_STATUS.tunggu; o.pesan = 'Diproses ulang otomatis (gangguan sementara: ' + msg + ')'; tulisIsian_(o);
      antriIsian_(o.id, 'data');
      return { status: o.status, pesan: 'Isian Anda tersimpan dan akan tercatat otomatis dalam beberapa menit (server sedang sibuk). Dokumen PDF dikirim ke ' + email + ' setelah tercatat.' };
    }
    o.status = ISIAN_STATUS.tolak; o.pesan = msg; o.oleh = 'sistem'; o.padaDate = new Date(); tulisIsian_(o);
    throw new Error('Isian belum bisa dicatat: ' + msg + ' Perbaiki isian lalu kirim lagi.');
  }
}

/**
 * Catat satu isian ke data gudang (sekali saja: aman diulang karena setiap baris data menyimpan ID isiannya),
 * lalu beri tahu admin dan kirim PDF ke email pengisi. Mengubah o (status, nomor, status email) dan menulisnya ke sheet.
 */
function isianProses_(o, oleh) {
  const f = formulirCfg_(o.jenis);
  // Satu isian diproses satu per satu (juga bersama Google Form): dua Admin yang menekan Setujui bersamaan,
  // atau kiriman ganda, tidak pernah membuat data dobel.
  const lock = LockService.getUserLock();
  if (!lock.tryLock(30000)) throw new Error('Server sedang sibuk memproses isian lain. Coba lagi sebentar.');
  let hasil = null;
  const respId = 'WEB-' + o.id;
  try {
    invalidate_();
    const kini = bacaIsian_().filter(function (x) { return x.id === o.id; })[0];
    if (kini && kini.status === ISIAN_STATUS.ok) { Object.assign(o, kini); return o; } // sudah tercatat oleh proses lain
    if (kini) o._row = kini._row;
    let a = {};
    try { a = JSON.parse(o.data || '{}'); } catch (e) { throw new Error('Data isian rusak.'); }
    hasil = f.kind === 'persediaan'
      ? fpProsesData_(a, a.__file ? [a.__file] : [], respId, o.email, ISIAN_PENCATAT)
      : gfProsesData_(a, respId, o.email, ISIAN_PENCATAT);
    o.status = ISIAN_STATUS.ok;
    o.nomor = hasil.nomor || '';
    o.pesan = '';
    o.oleh = oleh || '';
    o.padaDate = new Date();
    o.statusEmail = 'Mengirim…';
    tulisIsian_(o);
  } finally { lock.releaseLock(); }
  // Pemberitahuan & PDF di luar kunci (lama), agar isian lain tidak menunggu
  if (typeof notifFormBaru_ === 'function') {
    try { notifFormBaru_(f.kind === 'titipan' ? 'titipan' : 'persediaan', respId, hasil, o.email); }
    catch (e) { log_({ username: 'formulir' }, 'GAGAL NOTIF', f.kind, e && e.message ? e.message : e); }
  }
  kirimPdfIsian_(o);
  return o;
}

/** Kirim PDF (BAST / Surat Perintah) isian yang sudah tercatat ke email pengisi. Tidak melempar galat: hasil di o.statusEmail. */
function kirimPdfIsian_(o, emailLain) {
  const f = formulirCfg_(o.jenis);
  const email = String(emailLain || o.email || '').trim();
  const respId = 'WEB-' + o.id;
  if (!email) { o.statusEmail = 'Tanpa email'; tulisIsian_(o); return; }
  try {
    if (f.kind === 'persediaan') fpKirimRespons_(respId, email); else gfKirimRespons_(respId, email);
    o.statusEmail = 'Terkirim ke ' + email + ' (' + Utilities.formatDate(new Date(), tz_(), 'dd/MM HH:mm') + ')';
  } catch (err) {
    o.statusEmail = 'Gagal: ' + (err && err.message ? err.message : err);
  }
  tulisIsian_(o);
}

/* ===================== MENU ISIAN FORMULIR (Admin) ===================== */
function isianCari_(id) {
  const o = bacaIsian_().filter(function (x) { return x.id === String(id || ''); })[0];
  if (!o) throw new Error('Isian tidak ditemukan (muat ulang halaman).');
  return o;
}

function isianList_(user) {
  need_(user, ['Admin']);
  // Isian formulir khusus (Pengambilan Diwakilkan) tampil di menunya sendiri
  const items = bacaIsian_().filter(function (o) { return !(FORMULIR_WEB[o.jenis] && FORMULIR_WEB[o.jenis].khusus); }).reverse().slice(0, 500).map(function (o) {
    const f = FORMULIR_WEB[o.jenis] || { judul: o.jenis, grup: '' };
    let a = {};
    try { a = JSON.parse(o.data || '{}'); } catch (e) { a = {}; }
    return {
      id: o.id, waktu: o.waktu, jenis: o.jenis, judul: f.judul, grup: f.grup, email: o.email, verif: o.verif, status: o.status,
      nomor: o.nomor, ringkasan: o.ringkasan, pesan: o.pesan, statusEmail: o.statusEmail, oleh: o.oleh, pada: o.pada,
      rincian: FORMULIR_WEB[o.jenis] ? rincianIsian_(f, a, o.jenis) : []
    };
  });
  return { items: items, links: linkFormulirWeb_(), daerah: daerahAktif_(), instansi: getSettings_().INSTANSI || '' };
}

/** Menu admin "Pengambilan Diwakilkan": isian formulir diwakilkan + status serah terima + link formulirnya. */
function diwakilkanList_(user) {
  need_(user, ['Admin']);
  const jenis = 'diwakilkan-keluar', f = FORMULIR_WEB[jenis];
  const serah = {};
  try { readAll_('keluar').forEach(function (r) { if (r.noFpb) serah[r.noFpb] = r.serah || 'Tercatat'; }); } catch (e) { /* abaikan */ }
  const items = bacaIsian_().filter(function (o) { return o.jenis === jenis; }).reverse().slice(0, 500).map(function (o) {
    let a = {};
    try { a = JSON.parse(o.data || '{}'); } catch (e) { a = {}; }
    return {
      id: o.id, waktu: o.waktu, jenis: o.jenis, judul: f.judul, grup: f.grup, email: o.email, verif: o.verif, status: o.status,
      nomor: o.nomor, ringkasan: o.ringkasan, pesan: o.pesan, statusEmail: o.statusEmail, oleh: o.oleh, pada: o.pada,
      untuk: a._jenisPengambil || '', pj: a._pjNama || '', noSp: a.noSppb || '',
      tujuanAmbil: a._tujuanAmbil === TUJUAN_DISTRIBUSI ? 'Distribusi' : 'Pribadi', disalurkan: a._tujuanAmbil === TUJUAN_DISTRIBUSI ? (a.tujuan || '') : '', penerima: String(a._relawan || '').split(/\n+/).map(function (s) { return s.trim(); }).filter(String),
      serah: o.nomor ? (serah[o.nomor] || '') : '', rincian: rincianIsian_(f, a, jenis)
    };
  });
  const link = linkFormulirWeb_(true).filter(function (l) { return l.jenis === jenis; })[0];
  return { items: items, link: link ? link.url : '', jenisPejabat: JENIS_PEJABAT, jenisNonPegawai: JENIS_NONPEGAWAI };
}

function isianSetujui_(user, p) {
  need_(user, ['Admin']);
  const o = isianCari_(p.id);
  if (o.status === ISIAN_STATUS.ok) throw new Error('Isian ini sudah disetujui.');
  try {
    isianProses_(o, user.username);
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    o.pesan = 'Belum bisa dicatat: ' + msg;
    tulisIsian_(o);
    throw new Error(msg);
  }
  if (/^Gagal/.test(o.statusEmail || '')) antriIsian_(o.id, 'pdf');
  log_(user, 'SETUJUI ISIAN', o.jenis, (o.nomor || o.id) + ' — ' + o.email);
  return { status: o.status, nomor: o.nomor, statusEmail: o.statusEmail };
}

function isianTolak_(user, p) {
  need_(user, ['Admin']);
  const o = isianCari_(p.id);
  if (o.status === ISIAN_STATUS.ok) throw new Error('Isian yang sudah tercatat tidak bisa ditolak. Hapus datanya di menu Barang Masuk / Keluar / Non-Persediaan bila perlu.');
  const alasan = String(p.alasan || '').trim().slice(0, 500);
  if (!alasan) throw new Error('Tulis alasan penolakan. Alasan ini dikirim ke email pengisi.');
  o.status = ISIAN_STATUS.tolak; o.pesan = alasan; o.oleh = user.username; o.padaDate = new Date();
  tulisIsian_(o);
  const f = FORMULIR_WEB[o.jenis];
  if (o.email && emailDiizinkan_(o.email) && typeof kirimPenolakan_ === 'function' && f) kirimPenolakan_(f.kind, o.email, alasan);
  log_(user, 'TOLAK ISIAN', o.jenis, o.email + ' — ' + alasan);
  return true;
}

function isianKirimUlang_(user, p) {
  need_(user, ['Admin']);
  const o = isianCari_(p.id);
  if (o.status !== ISIAN_STATUS.ok) throw new Error('PDF hanya untuk isian yang sudah disetujui.');
  const email = String(p.email || o.email || '').trim();
  if (typeof wajibEmailKantor_ === 'function') wajibEmailKantor_(email);
  kirimPdfIsian_(o, email);
  if (/^Gagal/.test(o.statusEmail)) throw new Error(o.statusEmail);
  log_(user, 'KIRIM ULANG PDF', o.jenis, (o.nomor || o.id) + ' → ' + email);
  return { statusEmail: o.statusEmail };
}

/* ===================== ANTRIAN OTOMATIS (gangguan sementara & email PDF gagal) ===================== */
/*
 * Isian yang belum bisa dicatat karena gangguan sementara, atau yang email PDF-nya gagal, masuk antrian
 * (Script Properties, untuk pusat & semua daerah). Trigger prosesAntrianIsian (setiap 10 menit, terpasang sendiri)
 * mencobanya lagi. Bila antrian kosong, trigger langsung selesai (hampir tanpa biaya kuota).
 */
const ANTRIAN_ISIAN = 'ISIAN_ANTRIAN';
const ANTRIAN_MAKS_DATA = 12;   // ± 2 jam
const ANTRIAN_MAKS_PDF = 10;

function bacaAntrian_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(ANTRIAN_ISIAN) || '[]'); } catch (e) { return []; }
}
function tulisAntrian_(list) {
  const props = PropertiesService.getScriptProperties();
  if (!list.length) props.deleteProperty(ANTRIAN_ISIAN);
  else props.setProperty(ANTRIAN_ISIAN, JSON.stringify(list.slice(-300)));
}

/** Masukkan satu isian ke antrian (jenis 'data' = belum tercatat, 'pdf' = email PDF belum terkirim). */
function antriIsian_(id, jenis) {
  const d = daerahAktif_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const list = bacaAntrian_().filter(function (x) { return !(x.id === id && x.d === d && x.j === jenis); });
    list.push({ d: d, id: id, j: jenis, n: 0, t: Date.now() });
    tulisAntrian_(list);
  } finally { lock.releaseLock(); }
  pasangTriggerAntrianIsian_();
}

function pasangTriggerAntrianIsian_() {
  try {
    if (ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'prosesAntrianIsian'; })) return;
    ScriptApp.newTrigger('prosesAntrianIsian').timeBased().everyMinutes(10).create();
  } catch (e) { log_({ username: 'sistem' }, 'GAGAL TRIGGER', 'formulir', e && e.message ? e.message : e); }
}

/** Dipanggil otomatis setiap 10 menit. Boleh juga dijalankan manual dari editor. */
function prosesAntrianIsian() {
  const mulai = Date.now();
  const awal = bacaAntrian_();
  if (!awal.length) return 'antrian kosong';
  const selesai = {}, ubah = {};
  const kunci = function (x) { return x.d + '|' + x.id + '|' + x.j; };
  awal.forEach(function (x) {
    if (Date.now() - mulai > 4 * 60 * 1000) return; // sisanya putaran berikutnya
    try {
      if (x.d) pakaiDaerah_(x.d); else kembaliPusat_();
      invalidate_();
      const o = bacaIsian_().filter(function (y) { return y.id === x.id; })[0];
      if (!o) { selesai[kunci(x)] = true; return; }
      if (x.j === 'data') {
        if (o.status === ISIAN_STATUS.ok || o.status === ISIAN_STATUS.tolak) { selesai[kunci(x)] = true; return; }
        try {
          isianProses_(o, 'otomatis (antrian)');
          selesai[kunci(x)] = true;
          if (/^Gagal/.test(o.statusEmail || '')) ubah['pdf|' + x.d + '|' + x.id] = { d: x.d, id: x.id, j: 'pdf', n: 0, t: Date.now() };
        } catch (err) {
          const msg = err && err.message ? err.message : String(err);
          const sementara = typeof galatSementara_ === 'function' && galatSementara_(msg);
          if (sementara && x.n + 1 < ANTRIAN_MAKS_DATA) { ubah[kunci(x)] = Object.assign({}, x, { n: x.n + 1 }); return; }
          // Ditolak (mis. stok sudah habis) atau terlalu lama gagal: pengisi & admin diberi tahu
          o.status = ISIAN_STATUS.tolak; o.pesan = msg; o.oleh = 'sistem'; o.padaDate = new Date(); tulisIsian_(o);
          const f = FORMULIR_WEB[o.jenis];
          if (f && o.email && emailDiizinkan_(o.email) && typeof kirimPenolakan_ === 'function') kirimPenolakan_(f.kind, o.email, msg);
          if (typeof notifAdmin_ === 'function') notifAdmin_('Isian formulir tidak bisa dicatat', (f ? f.judul : o.jenis) + '\nEmail: ' + o.email + '\nAlasan: ' + msg);
          selesai[kunci(x)] = true;
        }
      } else {
        if (o.status !== ISIAN_STATUS.ok || !/^Gagal|^Mengirim/.test(o.statusEmail || '')) { selesai[kunci(x)] = true; return; }
        kirimPdfIsian_(o);
        if (/^Gagal/.test(o.statusEmail) && x.n + 1 < ANTRIAN_MAKS_PDF) ubah[kunci(x)] = Object.assign({}, x, { n: x.n + 1 });
        else selesai[kunci(x)] = true;
      }
    } catch (e) {
      // Daerah nonaktif / galat lain: dicoba lagi sampai batas, lalu dibuang
      if (x.n + 1 < ANTRIAN_MAKS_DATA) ubah[kunci(x)] = Object.assign({}, x, { n: x.n + 1 }); else selesai[kunci(x)] = true;
    } finally { kembaliPusat_(); }
  });
  // Tulis ulang antrian (isian baru yang masuk selama proses tetap ada)
  const lock = LockService.getScriptLock();
  if (lock.tryLock(20000)) {
    try {
      const kini = bacaAntrian_().filter(function (x) { return !selesai[kunci(x)]; })
        .map(function (x) { return ubah[kunci(x)] || x; });
      Object.keys(ubah).forEach(function (k) {
        const x = ubah[k];
        if (!kini.some(function (y) { return kunci(y) === kunci(x); })) kini.push(x);
      });
      tulisAntrian_(kini);
    } finally { lock.releaseLock(); }
  }
  return 'diproses: ' + Object.keys(selesai).length + ', masih antri: ' + bacaAntrian_().length;
}

/* ===================== PINTU API ===================== */
/** Aksi tanpa login. null = bukan aksi formulir. */
function apiPublikTambahan_(action, p) {
  if (action === 'formulirInfo') return { data: formulirInfo_(p) };
  if (action === 'formulirKirim') return { data: formulirKirim_(p) };
  return null;
}

/** Aksi Admin di menu Isian Formulir. null = bukan aksi isian. */
function apiIsian_(user, action, p) {
  switch (action) {
    case 'isianList': return { data: isianList_(user) };
    case 'diwakilkanList': return { data: diwakilkanList_(user) };
    case 'isianSetujui': return { data: isianSetujui_(user, p) };
    case 'isianTolak': return { data: isianTolak_(user, p) };
    case 'isianKirimUlang': return { data: isianKirimUlang_(user, p) };
    case 'formulirAturInfo': return { data: formulirAturInfo_(user, p) };
    case 'formulirAturSimpan': return { data: formulirAturSimpan_(user, p) };
    default: return null;
  }
}
