/**
 * ============================================================
 *  DOKUMEN CETAK BARANG PERSEDIAAN
 *  - Berita Acara Serah Terima Barang Gudang (Lampiran II Internal Memo)
 *  - Surat Perintah Pengambilan Barang       (Lampiran I Internal Memo)
 * ============================================================
 *  Isi dan susunan kalimat mengikuti file Word form resmi (tidak diubah).
 *  Bagian yang kosong tetap dicetak sebagai titik-titik seperti di form asli.
 *
 *  dokumenData_ dan dokumenParts_ sengaja ditulis "mandiri" (tidak memakai
 *  fungsi/konstanta lain) karena kodenya juga dikirim ke browser lewat
 *  dokumenClientJs_() — jadi tampilan di aplikasi, PDF, dan email selalu sama.
 */

/**
 * Data awal dokumen dari baris Barang Masuk / Barang Keluar (rows = barang dengan No. BAST/FPB yang sama),
 * atau dari satu baris Barang Non-Persediaan (mod 'titipan', arah 'masuk' / 'keluar').
 */
function dokumenData_(mod, rows, jenis, st, arah) {
  st = st || {};
  rows = rows || [];
  var r = rows[0] || {};
  var s = function (v) { return v == null ? '' : String(v); };
  // Tanda sumber barang (sama dengan label barcode): "PENYEDIA: PT X", "MUZAKI: …", "DONATUR: …", "TITIPAN: … · PIC penitip: …"
  var tandaSumber = function (asal, sumber, pic) {
    asal = s(asal); sumber = s(sumber).trim(); pic = s(pic).trim();
    var jenis = /^Titipan/i.test(asal) ? 'TITIPAN' : /Donatur/i.test(asal) ? 'DONATUR'
      : /^Pengumpulan|Muzaki/i.test(asal) ? 'MUZAKI' : /^Pengadaan|Penyedia/i.test(asal) ? 'PENYEDIA' : '';
    if (!jenis && !sumber) return '';
    return (jenis || 'SUMBER') + (sumber ? ': ' + sumber : '') + (jenis === 'TITIPAN' && pic ? ' · PIC penitip: ' + pic : '');
  };
  // Kode serah terima (barcode di BAST): keluar "BA-DURT/012/BK/XII/2026" → "BK26-012", masuk → "BM26-…"
  var ambil = function (no, awal) { var m = s(no).trim().match(/\/(\d{1,5})\/(?:[A-Z][A-Z0-9-]*\/)?[IVX]+\/(\d{4})\s*$/); return m ? awal + m[2].slice(2) + '-' + m[1] : ''; };
  var gudang = 'Gudang ' + (st.INSTANSI || 'BAZNAS');
  var petugas = { nama: s(st.TTD1_NAMA), jab: s(st.TTD1_JABATAN), unit: gudang };
  if (jenis === 'sppb') {
    return {
      jenis: 'sppb',
      nomor: s(r.noSppb) || s(r.noFpb), // No. Surat Perintah diisi user (data lama: No. BAST/FPB)
      // Barcode Surat Perintah = "SP-" + kode serah terima, agar sistem bisa membedakannya dari BAST saat difoto
      kodeAmbil: ambil(r.noFpb, 'BK') ? 'SP-' + ambil(r.noFpb, 'BK') : '',
      pemberi: { nama: s(r.sppbNama), biro: s(r.sppbBiro) },
      penerima: { nama: s(r.pic), nia: s(r.picNia), jabatan: s(r.picJabatan), telp: s(r.picTelp) },
      tanggal: s(r.tanggal),
      keperluan: s(r.keperluan),
      tanggalSurat: s(r.sppbTanggal) || s(r.createdAt).slice(0, 10),
      items: rows.map(function (x) { return { nama: s(x.nama), jumlah: s(x.qty), satuan: s(x.satuan), ket: s(x.keterangan) }; })
    };
  }
  if (mod === 'titipan') {
    // Barang non-persediaan: satu baris. Masuk = BAST saja; keluar = BAST + Surat Perintah (nomor = No. Surat Perintah isian user)
    var kel = arah === 'keluar';
    var t = function (k) { return kel && s(r[k + 'Keluar']) ? s(r[k + 'Keluar']) : s(r[k]); };
    var it1 = [{ nama: t('nama'), jumlah: kel && Number(r.jumlahKeluar) ? s(r.jumlahKeluar) : s(r.jumlah), satuan: t('satuan'), kondisi: t('kondisi'), ket: s(r.keterangan) }];
    if (jenis === 'sppb') {
      return {
        jenis: 'sppb',
        nomor: s(r.noSppb) || s(r.noBastKeluar), // No. Surat Perintah diisi user (data lama: No. BAST Keluar)
        pemberi: { nama: s(r.sppbNama), biro: s(r.sppbBiro) },
        penerima: { nama: t('picNama'), nia: s(r.picNiaKeluar), jabatan: s(r.picJabatanKeluar), telp: s(r.picTelpKeluar) },
        tanggal: s(r.tanggalKeluar),
        keperluan: s(r.keperluan),
        tanggalSurat: s(r.sppbTanggal) || s(r.createdAt).slice(0, 10),
        items: it1
      };
    }
    var pem = kel
      ? { nama: t('picNama'), jab: [s(r.picNiaKeluar), t('picJabatan')].filter(String).join(' / '), unit: t('pemilik') }
      : { nama: s(r.picNama), jab: s(r.picJabatan), unit: s(r.pemilik) };
    return {
      jenis: 'bast',
      arah: kel ? 'keluar' : 'masuk',
      nomor: s(kel ? r.noBastKeluar : r.noBast),
      tanggal: s(kel ? r.tanggalKeluar : r.tanggal),
      status: s(r.statusBarang),
      p1: kel ? petugas : pem,
      p2: kel ? pem : petugas,
      dasar: { sppb: { on: kel, no: kel ? (s(r.noSppb) || s(r.noBastKeluar)) : '' }, penyedia: { on: false, no: '' }, muzaki: { on: false, no: '' } },
      // Barang non-persediaan: tanda status + pemilik + PIC yang menitipkan
      tanda: [s(r.statusBarang || 'Barang Titipan').toUpperCase() + (s(r.pemilik) ? ': ' + s(r.pemilik) : ''), s(r.picNama) ? 'PIC penitip: ' + s(r.picNama) : '']
        .filter(String).join(' · '),
      items: it1
    };
  }
  var masuk = mod === 'masuk';
  var asal = s(r.asal);
  var titip = masuk && /^Titipan/i.test(asal);
  var muzaki = masuk && !titip && (asal.indexOf('Pengumpulan') === 0 || (!asal && !!r.divisi));
  var pihak = masuk
    ? { nama: s(r.pic), jab: s(r.picJabatan), unit: s(r.sumber) }
    : { nama: s(r.pic), jab: [s(r.picNia), s(r.picJabatan)].filter(String).join(' / '), unit: s(r.pemohon) };
  return {
    jenis: 'bast',
    arah: masuk ? 'masuk' : 'keluar',
    nomor: s(masuk ? r.noBast : r.noFpb),
    kodeAmbil: masuk ? ambil(r.noBast, 'BM') : ambil(r.noFpb, 'BK'),
    tanggal: s(r.tanggal),
    p1: masuk ? pihak : petugas,
    p2: masuk ? petugas : pihak,
    status: titip ? 'Barang Titipan' : '',
    tanda: masuk ? tandaSumber(r.asal, r.sumber, r.pic) : '',
    dasar: {
      sppb: { on: !masuk, no: masuk ? '' : (s(r.noSppb) || s(r.noFpb)) },
      // " #2", " #3" = jenis barang ke-n dari dokumen donatur yang sama; yang dicetak nomor dokumennya saja
      penyedia: { on: masuk && !muzaki && !titip, no: masuk && !muzaki && !titip ? s(r.kode).replace(/\s+#\d+$/, '') : '' },
      muzaki: { on: muzaki, no: muzaki ? s(r.kode).replace(/\s+#\d+$/, '') : '' }
    },
    items: rows.map(function (x) {
      // Barang keluar: sumber tiap barang ikut tercatat di Keterangan (asal/sumber/pic dilengkapi pemanggil dari Master Barang)
      var tk = masuk ? '' : tandaSumber(x.asal, x.sumber, x.pic);
      return { nama: s(x.nama), jumlah: s(x.qty), satuan: s(x.satuan), kondisi: s(x.kondisi), ket: [s(x.keterangan), tk].filter(String).join(' — ') };
    })
  };
}

/** Susun dokumen: { css, body }. Semua CSS di bawah kelas .dok. */
function dokumenParts_(d) {
  d = d || {};
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var D = function (n) { return new Array(n + 1).join('.'); };
  var str = function (v) { return String(v == null ? '' : v).trim(); };
  var esc = function (v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var or = function (v, n) { v = str(v); return v ? esc(v) : D(n); };
  var lines = function (v) { return esc(str(v)).replace(/\n/g, '<br>'); };
  function terbilang(n) {
    var a = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
    n = Math.floor(Number(n) || 0);
    if (n < 12) return a[n];
    if (n < 20) return terbilang(n - 10) + ' belas';
    if (n < 100) return terbilang(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + terbilang(n % 10) : '');
    if (n < 200) return 'seratus' + (n > 100 ? ' ' + terbilang(n - 100) : '');
    if (n < 1000) return terbilang(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + terbilang(n % 100) : '');
    if (n < 2000) return 'seribu' + (n > 1000 ? ' ' + terbilang(n - 1000) : '');
    if (n < 1000000) return terbilang(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + terbilang(n % 1000) : '');
    return String(n);
  }
  function tgl(iso) {
    var m = str(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
  }
  function tglPanjang(iso) { var t = tgl(iso); return t ? t.d + ' ' + BULAN[t.m - 1] + ' ' + t.y : ''; }
  function angka(v) {
    v = str(v);
    if (!v || isNaN(Number(v))) return esc(v);
    var p = String(Number(v)).split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
  }
  var box = function (on) { return '<span class="dk-bx">' + (on ? 'X' : '&nbsp;') + '</span>'; };
  var STATUS = ['Barang Titipan', 'Transit/Sementara', 'Kebutuhan Kegiatan', 'Langsung Diserahkan', 'Lainnya'];
  var statusIs = function (o) { var v = str(d.status); return v === o || (o === 'Barang Titipan' && v === 'Dititipkan'); };
  var lamp = function (no) {
    // Hanya BAST barang keluar yang memakai baris Lampiran Internal Memo
    if (no !== 'II' || d.arah !== 'keluar') return '';
    return '<div class="dk-lamp"><b>Lampiran ' + no + ' Internal Memo</b><br>Nomor: [@NomorND]<br>Tanggal: [@TanggalND]</div>';
  };
  // Kepala dokumen: barcode di kanan atas; tanpa baris Lampiran, barcode berdiri di barisnya sendiri
  var kepala = function (no) {
    var l = lamp(no);
    if (l) return bc + l;
    return bc ? '<div style="overflow:hidden;margin:0 0 2pt">' + bc + '</div>' : '';
  };
  var items = (d.items || []).filter(function (x) { return x && str(x.nama); });
  var rowsN = Math.max(5, items.length);
  // Barcode "Kode serah terima" di kanan atas BAST: dipindai saat barang diambil / diserahkan di gudang
  var bc = '';
  if (str(d.kodeAmbil) && (/^data:image\/png;base64,/.test(str(d.barcodeImg)) || /^[1-4]+$/.test(str(d.pola)))) {
    var bars = '';
    if (/^data:image\/png;base64,/.test(str(d.barcodeImg))) {
      bars = '<img src="' + str(d.barcodeImg) + '" alt="" style="display:block;width:42mm;height:9mm">';
    } else {
      var pl = str(d.pola), bx = 10, bd = '', bt = 20;
      for (var bj = 0; bj < pl.length; bj++) bt += Number(pl.charAt(bj));
      for (var bi = 0; bi < pl.length; bi++) { var bw = Number(pl.charAt(bi)); if (bi % 2 === 0) bd += 'M' + bx + ' 0h' + bw + 'v40h-' + bw + 'z'; bx += bw; }
      bars = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + bt + ' 40" preserveAspectRatio="none" shape-rendering="crispEdges" style="display:block;width:42mm;height:9mm"><path d="' + bd + '" fill="#000"/></svg>';
    }
    bc = '<div class="dk-bc"><div class="dk-bc-bar">' + bars + '</div><div class="dk-bc-t">' + (/^SP-/.test(str(d.kodeAmbil)) ? 'Kode surat perintah' : 'Kode serah terima') + ': <b>' + esc(d.kodeAmbil) + '</b></div>' +
      (str(d.tanda) ? '<div class="dk-bc-t dk-bc-s">' + esc(d.tanda) + '</div>' : '') + '</div>';
  } else if (str(d.tanda)) {
    bc = '<div class="dk-bc"><div class="dk-bc-t dk-bc-s">' + esc(d.tanda) + '</div></div>';
  }

  var css =
    '.dok{font-family:Arial,Helvetica,sans-serif;font-size:10pt;line-height:1.2;color:#000;text-align:left}' +
    '.dok p{margin:0 0 5pt}' +
    '.dok b{font-weight:bold}' +
    '.dok .dk-just{text-align:justify}' +
    '.dok .dk-lamp{font-size:10pt;line-height:1.25;margin:0 0 12pt}' +
    '.dok .dk-title{text-align:center;font-weight:bold;font-size:12.5pt;letter-spacing:.2pt;margin:0 0 4pt}' +
    '.dok .dk-no{text-align:center;margin:0 0 10pt}' +
    '.dok table{border-collapse:collapse;width:100%;table-layout:fixed;margin:0}' +
    '.dok table{display:table!important}.dok tr{display:table-row!important}.dok td,.dok th{display:table-cell!important}' +
    '.dok div,.dok p{background:none!important;border-radius:0!important}' +
    '.dok tr,.dok tbody tr:hover{background:none!important}' +
    '.dok td,.dok th{border:0!important;padding:0.8pt 0!important;background:none!important;position:static!important;' +
    'font-size:10pt!important;color:#000!important;font-weight:normal;line-height:1.2;text-align:left;vertical-align:top;white-space:normal;word-wrap:break-word}' +
    '.dok .dk-kv{margin:0 0 5pt}' +
    '.dok .dk-opt td{padding:0 0 1.5pt!important}' +
    '.dok .dk-opt td.dk-b{width:5.5mm}' +
    '.dok .dk-grid{margin:3pt 0 8pt}' +
    '.dok .dk-grid th,.dok .dk-grid td{border:0.75pt solid #000!important;padding:2pt 5pt!important}' +
    '.dok .dk-grid th{font-weight:bold!important;text-align:center;vertical-align:middle;padding:3pt 5pt!important}' +
    '.dok .dk-grid td{height:6mm}' +
    '.dok .dk-grid td.dk-c{text-align:center}' +
    '.dok .dk-grid tr{page-break-inside:avoid}' +
    '.dok .dk-ttd{page-break-inside:avoid}' +
    '.dok .dk-ttd td{text-align:center}' +
    '.dok .dk-ttd td.dk-sp{height:17mm}' +
    '.dok .dk-bx{display:inline-block;width:8.5pt;height:8.5pt;border:0.75pt solid #000;font-size:7.5pt;line-height:8.5pt;text-align:center;font-weight:bold;vertical-align:-1pt}' +
    '.dok .dk-sign{margin-left:90mm;page-break-inside:avoid}' +
    '.dok .dk-sign .dk-sp{height:18mm}' +
    '.dok .dk-bc{float:right;text-align:center;margin:0 0 4pt 8pt}.dok .dk-bc-bar{line-height:0}' +
    '.dok .dk-bc-t{font-size:7pt;line-height:1.2;margin-top:1pt}' +
    '.dok .dk-bc{max-width:62mm}.dok .dk-bc-s{font-weight:bold;font-size:7.5pt}';

  var body;
  if (d.jenis === 'sppb') {
    var pm = d.pemberi || {}, pn = d.penerima || {};
    var kv = function (rows) {
      return '<table class="dk-kv"><colgroup><col style="width:50mm"><col style="width:4mm"><col></colgroup>' +
        rows.map(function (x) { return '<tr><td>' + x[0] + '</td><td>:</td><td>' + x[1] + '</td></tr>'; }).join('') + '</table>';
    };
    var trs = '';
    for (var i = 0; i < rowsN; i++) {
      var it = items[i] || {};
      trs += '<tr><td class="dk-c">' + (i + 1) + '</td><td>' + esc(str(it.nama)) + '</td><td class="dk-c">' + angka(it.jumlah) +
        '</td><td class="dk-c">' + esc(str(it.satuan)) + '</td><td>' + lines(it.ket) + '</td></tr>';
    }
    body = kepala('I') +
      '<div class="dk-title">SURAT PERINTAH PENGAMBILAN BARANG</div>' +
      '<div class="dk-no">Nomor: ' + or(d.nomor, 45) + '</div>' +
      '<p>Yang bertanda tangan di bawah ini:</p>' +
      kv([['Nama', or(pm.nama, 70)], ['Jabatan', 'Direktur/Kepala Biro ' + or(pm.biro, 45)]]) +
      '<p style="margin-top:10pt">dengan ini memerintahkan kepada:</p>' +
      kv([['Nama', or(pn.nama, 70)], ['NIA', or(pn.nia, 70)], ['Jabatan', or(pn.jabatan, 70)], ['Nomor Telepon', or(pn.telp, 70)]]) +
      '<p style="margin-top:10pt">untuk mengambil barang di Gudang BAZNAS pada tanggal ' + (tglPanjang(d.tanggal) || D(35)) + '</p>' +
      '<p>dengan rincian sebagai berikut:</p>' +
      '<table class="dk-grid"><colgroup><col style="width:10mm"><col style="width:65mm"><col style="width:22mm"><col style="width:23mm"><col style="width:40mm"></colgroup>' +
      '<tr><th>No</th><th>Jenis Barang</th><th>Jumlah</th><th>Satuan</th><th>Keterangan</th></tr>' + trs + '</table>' +
      '<p>Keperluan: ' + (str(d.keperluan) ? lines(d.keperluan) : D(110)) + '</p>' +
      '<p class="dk-just">Yang bersangkutan ditugaskan untuk menandatangani Berita Acara Serah Terima (BAST) atas barang tersebut bersama petugas gudang.</p>' +
      '<p class="dk-just">Demikian Surat Perintah ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.</p>' +
      '<div class="dk-sign" style="margin-top:12pt">' +
      '<div>Jakarta, ' + (tglPanjang(d.tanggalSurat) || D(30)) + '</div>' +
      '<div>Direktur/Kepala Biro ' + or(pm.biro, 25) + '</div>' +
      '<div class="dk-sp"></div>' +
      '<div>(' + or(pm.nama, 40) + ')</div></div>';
  } else {
    var t = tgl(d.tanggal);
    var kalimat = t
      ? 'Pada hari ini ' + HARI[new Date(t.y, t.m - 1, t.d).getDay()] + ' tanggal ' + t.d + ' bulan ' + t.m + ' tahun ' + t.y
      : 'Pada hari ini ' + D(18) + ' tanggal ' + D(8) + ' bulan ' + D(18) + ' tahun ' + D(14);
    var party = function (n, p, sebutan, akhir) {
      p = p || {};
      return '<table class="dk-kv"><colgroup><col style="width:7mm"><col style="width:43mm"><col style="width:4mm"><col></colgroup>' +
        '<tr><td>' + n + '</td><td>Nama</td><td>:</td><td>' + or(p.nama, 70) + '</td></tr>' +
        '<tr><td></td><td>NIA/Jabatan</td><td>:</td><td>' + or(p.jab, 70) + '</td></tr>' +
        '<tr><td></td><td>Unit Kerja/Instansi</td><td>:</td><td>' + or(p.unit, 70) + '</td></tr>' +
        '<tr><td></td><td colspan="3">selanjutnya disebut <b>' + sebutan + '</b> (' + akhir + ')</td></tr></table>';
    };
    var ds = d.dasar || {}, sp = ds.sppb || {}, pv = ds.penyedia || {}, mz = ds.muzaki || {};
    var dasarNo = function (x) { return x.on && str(x.no) ? esc(str(x.no)) : D(22); };
    var opt = function (on, teks) { return '<tr><td class="dk-b">' + box(on) + '</td><td>' + teks + '</td></tr>'; };
    var trs2 = '';
    for (var j = 0; j < rowsN; j++) {
      var b = items[j] || {};
      trs2 += '<tr><td class="dk-c">' + (j + 1) + '</td><td>' + esc(str(b.nama)) + '</td><td class="dk-c">' + angka(b.jumlah) + '</td><td class="dk-c">' +
        esc(str(b.satuan)) + '</td><td class="dk-c">' + esc(str(b.kondisi)) + '</td><td>' + lines(b.ket) + '</td></tr>';
    }
    var p1 = d.p1 || {}, p2 = d.p2 || {};
    body = kepala('II') +
      '<div class="dk-title">BERITA ACARA SERAH TERIMA BARANG GUDANG</div>' +
      '<div class="dk-no">Nomor: ' + or(d.nomor, 45) + '</div>' +
      '<p class="dk-just">' + kalimat + ', bertempat di Gudang BAZNAS, kami yang bertanda tangan di bawah ini:</p>' +
      party('1.', p1, 'PIHAK PERTAMA', 'yang menyerahkan') +
      party('2.', p2, 'PIHAK KEDUA', 'yang menerima') +
      '<table class="dk-kv"><colgroup><col style="width:40mm"><col style="width:4mm"><col></colgroup>' +
      '<tr><td>Jenis Serah Terima</td><td>:</td><td style="white-space:nowrap">' +
      box(d.arah === 'keluar') + ' Pengambilan barang dari gudang&nbsp;&nbsp;&nbsp; ' + box(d.arah === 'masuk') + ' Pemasukan barang ke gudang</td></tr>' +
      '<tr><td>Status Barang</td><td>:</td><td>' + STATUS.map(function (o) {
        return '<span style="white-space:nowrap">' + box(statusIs(o)) + ' ' + o + '</span>';
      }).join(' &nbsp; ') + '</td></tr>' +
      '<tr><td>Dokumen Dasar</td><td>:</td><td><table class="dk-opt"><colgroup><col style="width:5.5mm"><col></colgroup>' +
      opt(sp.on, 'Nomor Surat Perintah Pengambilan Barang <i>(apabila pengambilan barang)</i>: ' + dasarNo(sp)) +
      opt(pv.on, 'Nomor BAST dengan Penyedia <i>(apabila bersumber dari proses pengadaan)</i>: ' + dasarNo(pv)) +
      opt(mz.on, 'Nomor BAST dengan Muzaki <i>(apabila bersumber dari pengumpulan)</i>: ' + dasarNo(mz)) +
      '</table></td></tr></table>' +
      '<p class="dk-just" style="margin-top:6pt">PIHAK PERTAMA menyerahkan kepada PIHAK KEDUA, dan PIHAK KEDUA menerima dari PIHAK PERTAMA, barang dengan rincian sebagai berikut:</p>' +
      '<table class="dk-grid"><colgroup><col style="width:10mm"><col style="width:54mm"><col style="width:19mm"><col style="width:20mm"><col style="width:24mm"><col style="width:33mm"></colgroup>' +
      '<tr><th>No</th><th>Jenis Barang</th><th>Jumlah</th><th>Satuan</th><th>Kondisi</th><th>Keterangan</th></tr>' + trs2 + '</table>' +
      '<p class="dk-just">Dengan ditandatanganinya Berita Acara Serah Terima ini, tanggung jawab atas barang tersebut beralih dari PIHAK PERTAMA kepada PIHAK KEDUA.</p>' +
      '<p class="dk-just">Demikian Berita Acara Serah Terima ini dibuat dalam rangkap 2 (dua) untuk dipergunakan sebagaimana mestinya.</p>' +
      '<table class="dk-ttd" style="margin-top:10pt"><tr><td>PIHAK PERTAMA,</td><td>PIHAK KEDUA,</td></tr>' +
      '<tr><td class="dk-sp"></td><td class="dk-sp"></td></tr>' +
      '<tr><td>(' + or(p1.nama, 40) + ')</td><td>(' + or(p2.nama, 40) + ')</td></tr>' +
      '<tr><td>NIA/Jabatan: ' + esc(str(p1.jab)) + '</td><td>NIA/Jabatan: ' + esc(str(p2.jab)) + '</td></tr></table>';
  }
  return { css: css, body: body };
}

/** Dokumen HTML lengkap (dipakai untuk membuat PDF di server). */
function dokumenHtml_(d) {
  const p = dokumenParts_(d);
  return '<html><head><meta charset="utf-8"><style>@page{size:A4;margin:14mm 20mm}body{margin:0}' + p.css +
    '</style></head><body><div class="dok">' + p.body + '</div></body></html>';
}

/** Kode yang disisipkan ke Index.html agar browser memakai template yang sama. */
function dokumenClientJs_() {
  return 'window.dokumenData = ' + dokumenData_.toString() + ';\nwindow.dokumenParts = ' + dokumenParts_.toString() + ';';
}

function namaDokumen_(mod, jenis, nomor, arah) {
  const judul = jenis === 'sppb' ? 'Surat Perintah Pengambilan Barang'
    : mod === 'titipan' ? 'BAST ' + (arah === 'keluar' ? 'Keluar' : 'Masuk') + ' Non-Persediaan'
      : 'BAST ' + (mod === 'masuk' ? 'Masuk' : 'Keluar');
  return (judul + (nomor ? ' - ' + nomor : '') + '.pdf').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 180);
}

/**
 * PDF dokumen. Dibuat dari Google Dokumen template (salinan file Word form resmi) sehingga bentuknya
 * persis sama dengan form aslinya. Bila template tidak bisa dipakai, memakai versi HTML sebagai cadangan.
 */
function dokumenPdf_(d, name) {
  if (d && d.kodeAmbil && !d.pola && typeof code128Pola_ === 'function') { try { d.pola = code128Pola_(d.kodeAmbil); } catch (e) { /* tanpa barcode */ } }
  try {
    const pdf = pdfDariTemplate_(d, name);
    if (pdf) return pdf;
  } catch (e) {
    log_(null, 'GAGAL TEMPLATE', 'dokumen', name + ' — ' + (e && e.message ? e.message : e));
  }
  // Cadangan HTML: barcode sebagai gambar PNG (lebih pasti tercetak daripada SVG)
  if (d && d.kodeAmbil && typeof barcodePng_ === 'function') {
    try { d.barcodeImg = 'data:image/png;base64,' + Utilities.base64Encode(barcodePng_(d.kodeAmbil).blob.getBytes()); } catch (e) { /* pakai SVG */ }
  }
  return HtmlService.createHtmlOutput(dokumenHtml_(d)).getBlob().getAs('application/pdf').setName(name);
}

/** Ambil ID Google Dokumen dari isian Pengaturan (boleh ID saja atau link lengkap). */
function templateDokumenId_(jenis) {
  const v = String(getSettings_()[jenis === 'sppb' ? 'TEMPLATE_SPPB_ID' : 'TEMPLATE_BAST_ID'] || '').trim();
  const m = v.match(/\/d\/([\w-]{20,})/) || v.match(/^([\w-]{20,})$/);
  return m ? m[1] : '';
}

/** Isian penanda {{...}} di template. Bagian kosong diisi titik-titik seperti form aslinya. */
function nilaiTemplate_(d, baris) {
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const D = function (n) { return new Array(n + 1).join('.'); };
  const str = function (v) { return String(v == null ? '' : v).replace(/\s*\n\s*/g, ' ').trim(); };
  const or = function (v, n) { v = str(v); return v || D(n); };
  const ck = function (on) { return on ? '☒' : '☐'; };
  const tgl = function (iso) { const m = str(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? { y: +m[1], m: +m[2], d: +m[3] } : null; };
  const panjang = function (iso) { const t = tgl(iso); return t ? t.d + ' ' + BULAN[t.m - 1] + ' ' + t.y : ''; };
  const angka = function (v) {
    v = str(v);
    if (!v || isNaN(Number(v))) return v;
    const p = String(Number(v)).split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : '');
  };
  const items = (d.items || []).filter(function (x) { return x && str(x.nama); });
  const o = { NOMOR: or(d.nomor, 45) };
  for (let i = 1; i <= baris; i++) {
    const it = items[i - 1] || {};
    o['B' + i + '_NAMA'] = str(it.nama); o['B' + i + '_JML'] = angka(it.jumlah); o['B' + i + '_SAT'] = str(it.satuan);
    o['B' + i + '_KOND'] = str(it.kondisi); o['B' + i + '_KET'] = str(it.ket);
  }
  if (d.jenis === 'sppb') {
    const pm = d.pemberi || {}, pn = d.penerima || {};
    o.PM_NAMA = or(pm.nama, 70); o.PM_BIRO = or(pm.biro, 45);
    o.PN_NAMA = or(pn.nama, 70); o.PN_NIA = or(pn.nia, 70); o.PN_JAB = or(pn.jabatan, 70); o.PN_TELP = or(pn.telp, 70);
    o.TGL_AMBIL = panjang(d.tanggal) || D(35);
    o.KEPERLUAN = or(d.keperluan, 110);
    o.TGL_SURAT = panjang(d.tanggalSurat) || D(30);
    o.PM_BIRO2 = or(pm.biro, 25); o.PM_NAMA2 = or(pm.nama, 40);
    return o;
  }
  const t = tgl(d.tanggal);
  o.HARI = t ? HARI[new Date(t.y, t.m - 1, t.d).getDay()] : D(18);
  o.TGL = t ? String(t.d) : D(8);
  o.BULAN = t ? String(t.m) : D(8);
  o.TAHUN = t ? String(t.y) : D(10);
  const p1 = d.p1 || {}, p2 = d.p2 || {};
  o.P1_NAMA = or(p1.nama, 70); o.P1_JAB = or(p1.jab, 70); o.P1_UNIT = or(p1.unit, 70);
  o.P2_NAMA = or(p2.nama, 70); o.P2_JAB = or(p2.jab, 70); o.P2_UNIT = or(p2.unit, 70);
  o.CK_AMBIL = ck(d.arah === 'keluar'); o.CK_MASUK = ck(d.arah === 'masuk');
  const status = str(d.status);
  [['TITIPAN', 'Barang Titipan'], ['TRANSIT', 'Transit/Sementara'], ['KEGIATAN', 'Kebutuhan Kegiatan'],
    ['LANGSUNG', 'Langsung Diserahkan'], ['LAINNYA', 'Lainnya']].forEach(function (x) {
    o['CK_' + x[0]] = ck(status === x[1] || (x[0] === 'TITIPAN' && status === 'Dititipkan'));
  });
  const ds = d.dasar || {};
  [['SPPB', ds.sppb], ['PENYEDIA', ds.penyedia], ['MUZAKI', ds.muzaki]].forEach(function (x) {
    const v = x[1] || {};
    o['CK_' + x[0]] = ck(v.on);
    o['NO_' + x[0]] = v.on && str(v.no) ? str(v.no) : D(22);
  });
  o.TTD1_NAMA = or(p1.nama, 40); o.TTD2_NAMA = or(p2.nama, 40);
  o.TTD1_JAB = str(p1.jab); o.TTD2_JAB = str(p2.jab);
  return o;
}

function terbilangDok_(n) {
  const a = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  n = Math.floor(Number(n) || 0);
  if (n < 12) return a[n];
  if (n < 20) return terbilangDok_(n - 10) + ' belas';
  if (n < 100) return terbilangDok_(Math.floor(n / 10)) + ' puluh' + (n % 10 ? ' ' + terbilangDok_(n % 10) : '');
  if (n < 200) return 'seratus' + (n > 100 ? ' ' + terbilangDok_(n - 100) : '');
  if (n < 1000) return terbilangDok_(Math.floor(n / 100)) + ' ratus' + (n % 100 ? ' ' + terbilangDok_(n % 100) : '');
  if (n < 2000) return 'seribu' + (n > 1000 ? ' ' + terbilangDok_(n - 1000) : '');
  if (n < 1000000) return terbilangDok_(Math.floor(n / 1000)) + ' ribu' + (n % 1000 ? ' ' + terbilangDok_(n % 1000) : '');
  return String(n);
}

/** Salin template, isi penanda, ubah ke PDF, lalu buang salinannya. null bila template belum diatur. */
function pdfDariTemplate_(d, name) {
  const id = templateDokumenId_(d.jenis);
  if (!id) return null;
  const copy = DriveApp.getFileById(id).makeCopy('(sementara) ' + name.replace(/\.pdf$/, ''), lampiranFolder_());
  try {
    const doc = DocumentApp.openById(copy.getId());
    const body = doc.getBody();
    const n = (d.items || []).filter(function (x) { return x && String(x.nama || '').trim(); }).length;
    // Lebih dari 5 barang: tambah baris tabel (salinan baris ke-5)
    if (n > 5) {
      const found = body.findText('\\{\\{B5_NAMA\\}\\}');
      if (found) {
        let row = found.getElement();
        while (row && row.getType() !== DocumentApp.ElementType.TABLE_ROW) row = row.getParent();
        if (row) {
          const table = row.getParent().asTable();
          for (let i = 6; i <= n; i++) {
            const r = table.appendTableRow(row.copy());
            r.getCell(0).replaceText('^5$', String(i));
            r.replaceText('\\{\\{B5_', '{{B' + i + '_');
          }
        }
      }
    }
    const nilai = nilaiTemplate_(d, Math.max(5, n));
    Object.keys(nilai).forEach(function (k) {
      body.replaceText('\\{\\{' + k + '\\}\\}', String(nilai[k]).replace(/\$/g, ''));
    });
    // Kepala dokumen + barcode Kode serah terima (QC.gs). Gagal = dokumen tetap dibuat tanpa barcode.
    if (typeof kepalaDokumen_ === 'function') {
      const pakaiLampiran = d.jenis !== 'sppb' && d.arah === 'keluar';
      try { kepalaDokumen_(doc, d.kodeAmbil || '', pakaiLampiran, d.tanda || ''); } catch (eB) {
        log_(null, 'GAGAL BARCODE DOKUMEN', 'dokumen', name + ' — ' + (eB && eB.message ? eB.message : eB));
        try { if (d.kodeAmbil) kepalaDokumen_(doc, '', pakaiLampiran, d.tanda || ''); } catch (eC) { /* abaikan */ }
      }
    }
    doc.saveAndClose();
    let pdf = copy.getAs('application/pdf');
    // Pastikan 1 halaman: rapatkan bertahap bila PDF lebih dari 1 halaman
    for (let tahap = 1; tahap <= 5 && typeof rapatkanDokumen_ === 'function' && jumlahHalamanPdf_(pdf) > 1; tahap++) {
      try {
        const d2 = DocumentApp.openById(copy.getId());
        rapatkanDokumen_(d2, tahap);
        d2.saveAndClose();
        pdf = copy.getAs('application/pdf');
      } catch (eR) { log_(null, 'GAGAL RAPIKAN DOKUMEN', 'dokumen', name + ' — ' + (eR && eR.message ? eR.message : eR)); break; }
    }
    return pdf.setName(name);
  } finally {
    try { copy.setTrashed(true); } catch (e) { /* abaikan */ }
  }
}

/**
 * Jalankan SEKALI dari editor (pilih cobaTemplateDokumen lalu Run) untuk memberi izin Google Dokumen
 * dan mencoba template. Hasil contoh PDF disimpan di folder lampiran; link-nya ada di Execution log.
 */
function cobaTemplateDokumen() {
  const st = getSettings_();
  const rows = [{ nama: 'Contoh barang', qty: 2, satuan: 'unit', kondisi: 'Baik', noFpb: 'BA-DURT/001/BK/XI/2026', noSppb: 'SP/001/DIR/XI/2026', tanggal: '2026-11-27',
    pic: 'Nama Pengambil', picNia: '12345', picJabatan: 'Staf', picTelp: '0812', pemohon: 'Divisi Contoh',
    sppbNama: 'Nama Direktur', sppbBiro: 'Contoh', keperluan: 'Contoh keperluan', sppbTanggal: '2026-11-27' }];
  rows[0].noBast = 'BA-DURT/001/BM/XI/2026';
  [['keluar', 'bast'], ['keluar', 'sppb'], ['masuk', 'bast']].forEach(function (x) {
    const j = x[1];
    if (!templateDokumenId_(j)) { Logger.log('Template ' + j + ' belum diatur di Pengaturan.'); return; }
    const d = dokumenData_(x[0], rows, j, st);
    if (d.kodeAmbil && !d.pola) d.pola = code128Pola_(d.kodeAmbil);
    const pdf = pdfDariTemplate_(d, 'CONTOH ' + j.toUpperCase() + ' ' + x[0] + '.pdf');
    const f = lampiranFolder_().createFile(pdf);
    Logger.log('Contoh ' + j.toUpperCase() + ' ' + x[0] + ' (' + jumlahHalamanPdf_(pdf) + ' halaman): ' + f.getUrl());
  });
}

/** Id semua baris yang memakai No. BAST/FPB yang sama (satu BAST bisa berisi beberapa barang). */
function grupDokumen_(mod, ex) {
  const key = mod === 'masuk' ? 'noBast' : 'noFpb';
  if (!ex[key]) return [ex.id];
  return readAll_(mod).filter(function (r) { return r[key] === ex[key]; }).map(function (r) { return r.id; });
}

/** Simpan PDF ke Google Drive dan catat link-nya di semua baris grup. File lama dipindahkan ke sampah. */
function simpanDokumenPdf_(mod, ids, jenis, blob) {
  const parent = lampiranFolder_();
  const folderName = mod === 'titipan' ? 'BAST Barang Non-Persediaan' : 'Dokumen Barang Persediaan';
  const it = parent.getFoldersByName(folderName);
  const file = (it.hasNext() ? it.next() : parent.createFolder(folderName)).createFile(blob);
  try { file.setSharing(DriveApp.Access.DOMAIN_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { /* kebijakan domain */ }
  const m = MODULES[mod];
  // jenis: 'sppb' / 'bast' (persediaan) atau langsung nama kolom, mis. 'pdfMasuk' / 'pdfKeluar' (non-persediaan)
  const key = jenis === 'sppb' ? 'pdfSppb' : jenis === 'bast' ? 'pdfBast' : jenis;
  const label = m.fields.filter(function (f) { return f.key === key; })[0].label;
  const lama = {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('Server sedang sibuk, coba lagi.');
  try {
    invalidate_();
    ensureHead_(m, sheet_(m.sheet));
    readAll_(mod).filter(function (r) { return ids.indexOf(r.id) >= 0; }).forEach(function (r) {
      if (r[key]) lama[r[key]] = true;
      const o = {}; o[label] = file.getUrl();
      putRow_(m.sheet, r._row, o);
    });
    invalidate_();
  } finally { lock.releaseLock(); }
  Object.keys(lama).forEach(function (u) {
    const x = String(u).match(/\/d\/([\w-]+)/);
    if (x && x[1] !== file.getId()) { try { DriveApp.getFileById(x[1]).setTrashed(true); } catch (e) { /* abaikan */ } }
  });
  return file.getUrl();
}

/** Dari layar Cetak: buat PDF (selalu diunduh), dan simpan ke Drive bila pengguna boleh mengubah data. */
function dokPdf_(user, p) {
  const mod = ['masuk', 'keluar', 'titipan'].indexOf(p.module) >= 0 ? p.module : 'masuk';
  const jenis = p.jenis === 'sppb' && mod === 'keluar' ? 'sppb' : 'bast';
  const arah = mod === 'titipan' ? (p.arah === 'keluar' ? 'keluar' : 'masuk') : '';
  const d = p.data || {};
  d.jenis = jenis;
  const blob = dokumenPdf_(d, namaDokumen_(mod, jenis, d.nomor, arah));
  let url = '';
  if (p.simpan && CAN_WRITE.indexOf(user.role) >= 0 && p.id) {
    invalidate_();
    const ex = readAll_(mod).filter(function (r) { return r.id === String(p.id); })[0];
    if (!ex) throw new Error('Data tidak ditemukan (mungkin sudah dihapus).');
    if (mod === 'titipan') url = simpanDokumenPdf_(mod, [ex.id], arah === 'keluar' ? 'pdfKeluar' : 'pdfMasuk', blob);
    else url = simpanDokumenPdf_(mod, grupDokumen_(mod, ex), jenis, blob);
    log_(user, 'SIMPAN PDF', mod, blob.getName());
  }
  return { url: url, name: blob.getName(), data: Utilities.base64Encode(blob.getBytes()) };
}
