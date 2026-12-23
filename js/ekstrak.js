/* Pembacaan isi surat somasi dari teks hasil OCR, plus pemungutan suara antar-mesin OCR.
   Prinsip data krusial: setiap isian diberi status keyakinan; nilai uang dicocokkan dengan "terbilang" bila ada;
   tidak ada isian yang disimpan tanpa diperiksa manusia (lihat app.js, layar Verifikasi OCR). */
'use strict';
window.EKSTRAK = (function () {
  const D = window.DATA;
  const SATUAN = { nol: 0, satu: 1, se: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11 };
  const BESAR = { ribu: 1e3, juta: 1e6, miliar: 1e9, milyar: 1e9, triliun: 1e12, trilyun: 1e12 };

  /** "satu miliar dua ratus tiga puluh juta ... rupiah" -> 1230000000 (null bila tidak terbaca). */
  function terbilang(t) {
    const kata = String(t || '').toLowerCase().replace(/(se)(ratus|puluh|belas|ribu)/g, 'satu $2').replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
    const s = { total: 0, kelompok: 0, cur: 0, ada: false };
    for (const k of kata) if (!langkahTerbilang(s, k)) break;
    const n = s.total + s.kelompok + s.cur;
    return s.ada && n > 0 ? n : null;
  }
  /** Satu kata terbilang; false = kata bukan bilangan setelah bilangan dimulai (berhenti). */
  function langkahTerbilang(s, k) {
    if (k in SATUAN) { s.cur += SATUAN[k]; s.ada = true; return true; }
    if (k === 'belas') { s.cur += 10; return true; }
    if (k === 'puluh') { s.cur *= 10; return true; }
    if (k === 'ratus') { s.kelompok += s.cur * 100; s.cur = 0; return true; }
    if (k in BESAR) { s.total += (s.kelompok + s.cur) * BESAR[k]; s.kelompok = 0; s.cur = 0; return true; }
    return !s.ada || ['rupiah', 'koma', 'sen'].includes(k);
  }

  const RE_RP = /rp\.?\s*([0-9][0-9.,\s]{2,})/gi;
  function semuaNilai(teks) {
    const out = [];
    for (const m of String(teks).matchAll(RE_RP)) {
      const n = D.angka(m[1].replace(/\s+/g, '').replace(/[.,]-?$/, ''));
      if (n >= 1000) out.push({ n, i: m.index });
    }
    return out;
  }
  /** Nilai tuntutan: Rp yang diikuti terbilang yang cocok (paling kuat), jika tidak ada maka Rp terbesar. */
  function nilai(teks) {
    const t = String(teks), daftar = semuaNilai(t);
    for (const x of daftar) {
      const sesudah = t.slice(x.i, x.i + 400), m = /\(\s*([a-z\s]+rupiah)/i.exec(sesudah) || /terbilang\s*:?\s*([a-z\s]+rupiah)/i.exec(sesudah);
      const tb = m ? terbilang(m[1]) : null;
      if (tb !== null && Math.abs(tb - x.n) < 1) return { nilai: x.n, terbilangCocok: true };
    }
    if (!daftar.length) return { nilai: 0, terbilangCocok: false };
    return { nilai: Math.max(...daftar.map(x => x.n)), terbilangCocok: false };
  }

  const ambil = (re, t, i) => { const m = re.exec(t); return m ? m[i || 1].replace(/\s+/g, ' ').trim() : ''; };
  /** Bulan Romawi di nomor surat sering terbaca 1/l/| oleh OCR (VIII -> V111): segmen yang hanya berisi I V X 1 l | dirapikan. */
  const ROMAWI = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  function rapikanNomor(s) {
    return s.replace(/\s+/g, '').split('/').map(seg => {
      if (!/^[IVXl1|]{1,4}$/.test(seg) || !/[IVX]/.test(seg)) return seg;
      const r = seg.replace(/[1l|]/g, 'I');
      return ROMAWI.includes(r) ? r : seg;
    }).join('/');
  }
  function nomorSurat(t) { return rapikanNomor(ambil(/\b(?:nomor|no)\s*\.?\s*:\s*([A-Za-z0-9][A-Za-z0-9./\-\s]{3,60}?)(?:\n|\s{2,}|lampiran|perihal|hal\b)/i, t)); }
  function perihal(t) { return ambil(/\b(?:perihal|hal)\s*:\s*([^\n]{3,160})/i, t); }
  const potong = (t, i, j) => t.slice(Math.max(0, i), j).replace(/\s+/g, ' ').trim();
  /* Deret spasi dan baris kosong dipadatkan (dua spasi = batas kolom), supaya pola di bawah tidak melambat pada teks yang jahat. */
  const padat = t => t.replace(/\r\n?/g, '\n').replace(/[^\S\n]{2,}/g, '  ').replace(/(?:[^\S\n]*\n){3,}/g, '\n\n');
  const POLA_TGL = '((?:(?<!\\d)\\d{1,2}[\\s.\\-]+(?:jan(?:uari)?|feb(?:ruari)?|mar(?:et)?|apr(?:il)?|mei|juni?|juli?|agu(?:stus|st|s)?|agt|sept?(?:ember)?|okt(?:ober)?|no[vp](?:ember)?|des(?:ember)?)[\\s.\\-]+|(?<![\\d/.\\-])\\d{1,2}[/.\\-]\\d{1,2}[/.\\-])\\d{4}(?!\\.?\\d))';
  const isoDari = teks => { const v = D.tglTeks(teks.replace(/\s+/g, ' ').replace(/^(\d+)\.(\d+)\./, '$1/$2/').replace(/nop/i, 'Nov')); return D.tglSah(v) ? v : ''; };
  /* Letak tanggal surat: "Kota, tanggal" atau "Tanggal :"; tanggal rujukan (kontrak, invoice, ...) dan tenggat diturunkan (P-0339). */
  const KOTA = /(?:^|\s)[A-Z][A-Za-z]{2,}\s*,\s*(?:tanggal\s+)?$/, HARI = /\b(?:senin|selasa|rabu|kamis|jum.?at|sabtu|minggu)\s*,\s*(?:tanggal\s+)?$/i;
  const KEPALA = /(?:^\s*|\s{2})[A-Z][A-Za-z]{2,}(?:\s[A-Z][A-Za-z]+){0,2}\s*,\s*(?:tanggal\s+)?$/, DI_KOTA = /\bdi\s+[A-Za-z]+(?:\s[A-Za-z]+)?\s*,\s*(?:tanggal\s+)?$/i;
  const LABEL_TGL = /^\s*(?:tanggal|tgl)\.?(?:\s+surat)?\s*:\s*$/i;
  const RUJUKAN = /\b(?:kontrak|perjanjian|spk|invoice|faktur|tagihan|kwitansi|berita\s+acara|bast|addendum|adendum|po|ditandatangani)\b.*$/i;
  const SAMBUNG = /(?:\b(?:nomor|no|npwp)\s*[.:]?|\b(?:ter)?tanggal|\btgl\.?|lambatnya|\blambat|\blama|\btempo|\bsebelum|\bsampai\s+dengan|\bhingga|\bhari\s+[a-z'’]+\s*,?)\s*$/i;
  function skorTanggal(t, i, j) {
    const dekat = t.slice(Math.max(0, i - 80), i), baris = dekat.slice(dekat.lastIndexOf('\n') + 1), habis = /^[ \t.]*(?:\n|$)/.test(t.slice(j, j + 40));
    const kota = KOTA.test(baris) && !HARI.test(baris), kepala = kota && KEPALA.test(baris), berkepala = kota || LABEL_TGL.test(baris);
    const nilai = [[berkepala, 3], [habis, 1], [habis && !baris.trim(), 1], [!kepala && RUJUKAN.test(baris), -3], [DI_KOTA.test(baris), -3], [!berkepala && SAMBUNG.test(dekat), -3]];
    return nilai.reduce((n, [ya, b]) => n + (ya ? b : 0), 0);
  }
  const TANPA_POLA = 'Tanggal surat dipilih tanpa pola “Kota, tanggal”; cocokkan dengan dokumen.';
  /** Tanggal surat -> {tgl, lain: [{tgl, kutipan}], catatan}. Hanya tanggal rujukan yang ada = dikosongkan, calonnya tetap ditampilkan. */
  function tanggal(t) {
    const calon = [];
    for (const m of t.matchAll(new RegExp(POLA_TGL, 'gi'))) {
      const j = m.index + m[0].length, tgl = isoDari(m[1]);
      if (tgl) calon.push({ tgl, skor: skorTanggal(t, m.index, j), kutipan: potong(t, m.index - 40, j) });
    }
    if (!calon.length) { const v = isoDari(t); return { tgl: v, yakin: false, lain: [], catatan: v ? [TANPA_POLA] : [] }; }
    const p = calon.reduce((a, b) => (b.skor > a.skor ? b : a)), tgl = p.skor < 0 ? '' : p.tgl;
    return { tgl, yakin: p.skor >= 3, lain: calon.filter(c => c.tgl !== tgl).map(({ tgl: v, kutipan }) => ({ tgl: v, kutipan })),
      catatan: tgl ? [p.skor < 3 && TANPA_POLA, calon.some(c => c.tgl !== tgl && c.skor === p.skor) && 'Ada lebih dari satu tanggal yang mungkin tanggal surat; cocokkan dengan dokumen.'].filter(Boolean) : [] };
  }
  function rekanan(t) {
    const kuasa = ambil(/kuasa\s+(?:hukum\s+)?(?:dari|untuk)\s+((?:PT|CV)\.?\s+[A-Z][A-Za-z0-9.&\s]{2,60}?)(?:[,(\n]|\s+berdasarkan|\s+yang)/i, t);
    if (kuasa) return kuasa;
    const sendiri = D.kunciNama((window.IDENTITAS_AKTIF || window.IDENTITAS || {}).perusahaan || '').split(' ')[0] || '\u0000';
    for (const m of String(t).matchAll(/\b((?:PT|CV)\.?\s+[A-Z][A-Za-z0-9.&]*(?:\s+[A-Z][A-Za-z0-9.&]*){0,5})/g)) {
      if (!D.kunciNama(m[1]).startsWith(sendiri)) return m[1].replace(/\s+/g, ' ').trim();
    }
    return '';
  }
  function proyek(t) { return ambil(/\bproyek\s+([A-Z][^\n,.;]{3,100}?)(?=\s+(?:sebesar|senilai|dengan|yang|sejumlah|berdasarkan|dan)\b|[\n,.;]|$)/i, t); }
  /* Tenggat (P-0339): semua calon dikumpulkan, lalu dinilai dari kalimatnya, supaya lama pekerjaan atau pasal kontrak tidak dianggap tenggat somasi. */
  const PEMICU = '\\b(?:(?:dalam\\s+(?:(?:jangka|tempo|tenggang)\\s+)?waktu|dalam\\s+tempo|dalam|selambat\\s*-?\\s*lambatnya|paling\\s+(?:lama|lambat))\\s+){1,3}';
  const KATA_BILANGAN = '((?:(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|seratus|ratus)\\s+){1,6})';
  const KURUNG = '(?:\\(([^()]{1,40})\\)\\s*)?';
  /* Kesalahan baca OCR yang lazim: "keria", "ker-/ja", "kerj a", "hari hari kerja", "hari (kerja)". */
  const JENIS = '(?:\\s+hari)?(?:[\\s\\-/(]{0,4}(k\\s?er\\s?-?\\s?[ji1l]\\s?a|ka[l1i]\\s?-?\\s?en\\s?-?\\s?d[ea]r)(?![a-z]))?';
  const RE_HARI = new RegExp(`${PEMICU}(?:(\\d{1,3})\\s*${KURUNG}|${KATA_BILANGAN})(?:har[il1](?![a-z])${JENIS}|[x×]\\s*24\\s*${KURUNG}jam\\b|(minggu|jam)\\b(?!\\s+(?:kerja|operasional)))`, 'gi');
  const RE_SAMPAI = new RegExp(`\\b(?:selambat\\s*-?\\s*lambatnya|paling\\s+(?:lambat|lama)|sebelum(?=\\s+(?:tanggal|tgl)))\\s+(?:pada\\s+)?(?:(?:hari\\s+)?(?:senin|selasa|rabu|kamis|jum.?at|sabtu|minggu)\\s*,?\\s*)?(?:(?:tanggal|tgl)\\s*[.:]?\\s*)?${POLA_TGL}`, 'gi');
  const BATAS_KALIMAT = /[A-Za-z0-9)]{2}(?<!\b(?:PT|CV|No|NO|Rp|RP|Jl|JL|Bpk|Ir|Tn|Ny|Sdr|Yth|Tbk|Dr|Drs))[.;](?=\s+[A-Z(])|\n\s*\n(?=\s*[A-Z])/;
  /* Diisi hanya bila kalimatnya sendiri menuntut (skor > 0): dari "kami", kepada "Saudara", atau dihitung sejak surat ini.
     Bunyi pasal atau kesepakatan yang dikutip dikosongkan dan ditampilkan sebagai "waktu lain" (keputusan Master 22-12). */
  const BOBOT = [
    [/\b(?:sejak|setelah|sesudah|terhitung|dari|mulai)\b[^.]{0,60}\b(?:surat|somasi|teguran|peringatan)\b(?!\s+(?:perintah|perjanjian|pesanan|jalan|permohonan|tagihan|penawaran|kuasa))/i, 4],
    [/(?<!setelah\s)\bkami\b(?![\s\S]{0,20}\b(?:telah|sudah|pernah)\b)[\s\S]{0,160}\b(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|menunggu|tunggu|(?:mem)?beri(?:kan)?|(?:ber)?harap(?:kan)?|(?:meng)?ingatkan|tegaskan|persilakan)\b/i, 5],
    [/\bkami\s+(?:akan|menempuh|mengajukan|menggugat|melaporkan|daftarkan)\b/i, 4],
    [/\b(?:(?:me)?minta|diminta|mohon|dimohon|menuntut|mendesak|memperingatkan|menegur|agar|segera|kesempatan|tunggu|diberi(?:kan)?)\b|\b(?:harus|persilakan)\b[^.]{0,60}\b(?:melunasi|membayar|dilunasi|dibayar|terima)\b/i, 3],
    [/\bdengan\s+ini\b/i, 3],
    [/\b(?:saudara|anda|bapak|ibu)\b[^.]{0,60}\b(?:tidak|wajib|harus|belum)\b/i, 3],
    [/\b(?:kontrak|perjanjian|spk|klausul|disepakati|pihak\s+(?:pertama|kedua)|pasal(?!\s+\d+[^,;]{0,40}\bKUH)|pemeliharaan|garansi|retensi|pelaksanaan|dilaksanakan|melaksanakan|diselesaikan|pengerjaan|(?<!(?:telah|sudah)\s)jatuh\s+tempo)\b/i, -3],
    [/\b(?:berjanji|menjanjikan|(?:sejak|melalui)\s+(?:surat|rapat|somasi)\s+tersebut|(?:dalam|pada)\s+(?:surat|rapat|somasi)\s+tersebut\s+(?:saudara|anda|bapak|ibu|kami)|(?:namun|tetapi|tapi)\s+tidak|(?:saudara|anda|bapak|ibu)\s+mohon\s+maaf|mohon\s+maaf\s+(?:atas\s+keterlambatan|dan\s+(?:meminta|berjanji)))\b/i, -8],
    [/\b(?:sejak|setelah|sesudah|terhitung|dari)\b[^.]{0,40}\b(?:invoice|faktur|tagihan|kwitansi|berita\s+acara|bast|serah\s+terima)\b/i, -3]
  ];
  /* "dalam 90 hari terakhir", "3 kali dalam satu minggu": bukan tenggat. */
  const BUKAN_BATAS = (t, i, j) => /^\s+(?:ini|terakhir|belakangan)\b/i.test(t.slice(j, j + 20)) || /\b(?:kali|hari|jam)\s*$/i.test(t.slice(Math.max(0, i - 8), i));
  /* Alasan di depan ("berjanji ... namun tidak ditepati, maka kami menuntut ...") tidak ikut menilai tuntutannya. */
  const ALASAN = /^[\s\S]*\b(?:berjanji|menjanjikan|(?:namun|tetapi|tapi)\s+tidak)\b[\s\S]*?(?=(?<!\b(?:setelah|sesudah|ketika|saat|sejak|(?:pada|di)\s+bulan\s+[a-z]+)\s)\bkami\s+(?:[a-z]+\s+)?(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|(?:mem)?beri(?:kan)?)\b|\bmohon\b(?!\s+maaf))/i;
  function skorTenggat(t, i, j) {
    const kalimat = t.slice(Math.max(0, i - 200), i).split(BATAS_KALIMAT).pop().replace(ALASAN, '') + ' ' + t.slice(j - 2, j + 120).split(BATAS_KALIMAT)[0];
    return BOBOT.reduce((n, [re, b]) => n + (re.test(kalimat) ? b : 0), 0);
  }
  /* Kronologi (P-0354): calon di klausa berpenanda lampau tidak dipilih, berapa pun bobotnya. Klausa = sesudah poros terakhir di kalimatnya. */
  const POROS = /;|\b(?:maka|sehingga|karenanya|karena\s+itu|untuk\s+itu|(?:dengan|bersama)\s+ini)\b|\b(?:namun|tetapi|tapi)\b[^,;]*,(?=\s*kami\b)/i;
  const BULAN_LAIN = '(?<!\\b(?:tunggakan|tagihan|sewa|termin|invoice|faktur|periode|angsuran|cicilan)(?:\\s+(?!(?:tersebut|itu|ini)\\b)[a-z]+){0,3}\\s+)bulan\\s+(?!ini\\b)[a-z]+';
  const WAKTU_LAMPAU = `(?:lalu|kemudian|sebelumnya|terdahulu|${BULAN_LAIN}(?:\\s+\\d{4})?|(?:pada|sejak)\\s+(?:tanggal\\s+)?${POLA_TGL})`;
  const KAMI_MINTA = 'kami\\s+(?:[a-z]+\\s+)?(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|(?:mem)?beri(?:kan)?)\\b';
  const LAMPAU = [
    new RegExp(`\\b${WAKTU_LAMPAU}\\s+kami\\b(?!\\s+(?:belum|tidak)\\b)|^\\s*(?:(?:pada|sejak|di|awal|akhir|dalam|mulai)\\s+)*${WAKTU_LAMPAU}\\s*,\\s*kami\\b`, 'i'),
    /\bkami\s+(?:telah|sudah|pernah|kemudian)\s+(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|(?:mem)?beri(?:kan)?)\b/i,
    new RegExp('(?<!\\b(?:berdasarkan|merujuk|mengingat|menindaklanjuti)\\b[^;]*)(?<!\\b(?:sehubungan|sesuai|berkaitan|berkenaan|sebagaimana|di[a-z]+|ter[a-z]+)\\s+)\\b(?:dalam|pada|melalui|lewat|dengan)\\s+(?:surat(?!\\s+(?:perintah|perjanjian|pesanan|tagihan|kuasa))|somasi|teguran|peringatan)\\b' +
      `(?!(?:\\s+\\S+){0,5}?\\s+ini\\b)[\\s\\S]*\\b(?:${KAMI_MINTA}|(?<!\\b(?:surat|somasi|teguran|peringatan)\\s+)(?:kami|saudara|anda|bapak|ibu)\\b)`, 'i'),
    /(?<!\b(?:menindaklanjuti|karena|mengingat|dengan)\s+)\bsomasi\s+(?:I{1,3}|pertama|kedua|ketiga)\s+kami\b/i,
    new RegExp(`^(?![\\s\\S]*\\b${KAMI_MINTA})[\\s\\S]*\\b(?:saudara|anda|bapak|ibu)\\b[\\s\\S]*\\b(?:berjanji|menjanjikan|meminta|memohon|mohon\\s+(?:diberi|maaf|kelonggaran|penundaan|waktu))\\b`, 'i')
  ];
  /* Seperti BATAS_KALIMAT, tetapi dua huruf terakhir kalimat tidak ikut hilang ("abaikan." menjadi "abaik"). */
  const BATAS_UTUH = new RegExp(BATAS_KALIMAT.source.replace('[A-Za-z0-9)]{2}', '(?<=[A-Za-z0-9)]{2})'));
  /** Kalimat pertama utuh; BATAS_KALIMAT memakan dua huruf terakhirnya ("surat ini." menjadi "surat i", terbaca Surat I). */
  const kalimatPertama = s => { const m = BATAS_KALIMAT.exec(s); return m ? s.slice(0, m.index + 2) : s; };
  const kalimatSebelum = (t, i) => t.slice(Math.max(0, i - 300), i).split(BATAS_KALIMAT).pop();
  const SEJAK_SURAT_INI = /^[^.,;]{0,20}\b(?:sejak|setelah|sesudah|terhitung|dari)\b[^.,;]{0,40}\b(?:surat|somasi|teguran|peringatan)(?:\s+[a-z]+)?\s+ini\b/i;
  const lampau = (t, i, j) => { const klausa = kalimatSebelum(t, i).split(POROS).pop(); return !SEJAK_SURAT_INI.test(t.slice(j, j + 90)) && LAMPAU.some(re => re.test(klausa)); };
  /* Pengaman (P-0354), sengaja lebar dan tidak membaca bobot: kata ini hanya memunculkan peringatan, tidak mengosongkan. */
  const KATA_LAMPAU = new RegExp(`\\b(?:lalu|kemudian|sebelumnya|terdahulu|telah|sudah|pernah|berjanji|menjanjikan|(?:waktu|saat|kesempatan|ketika)\\s+itu|(?:somasi|surat|teguran|peringatan|rapat)\\s+tersebut|(?:surat|teguran|peringatan|so(?:m|rn)asi)\\s+(?:ke-?\\s?\\d|I{1,3}|pertama|kedua|ketiga)|so(?:m|rn)asi\\s+kami|${BULAN_LAIN})\\b`, 'i');
  /* Waktu dalam bentuk apa pun; yang tidak menjadi calon tetap dikutip di peringatan. */
  const WAKTU_APA_PUN = new RegExp(`(?:\\b\\d{1,3}\\s*${KURUNG}|\\b${KATA_BILANGAN})(?:har[il1]|hr|minggu|bulan|jam)\\b|\\bse(?:minggu|bulan|pekan)\\b|\\b(?:sampai(?:\\s+dengan)?|hingga|selambat\\S*|paling\\s+(?:lambat|lama)|batas\\s+akhir[^.]{0,30}|sebelum)\\s+(?:pada\\s+)?(?:tanggal\\s+|tgl\\.?\\s*)?(?:\\d|akhir)`, 'gi');
  /* Lama garansi, jadwal, atau keterlambatan dan rentang "3 sampai 9" bukan waktu tanggapan; kata pemberian waktu di antaranya membatalkan pengecualian ini. */
  const LAMA_BIASA = /\b(?:(?:ber)?garansi|pemeliharaan|pelaksanaan|jadwal|(?:ke)?terlambat(?:an)?|telat|(?:me|ter)nunggak|tertunggak|(?:ber)?umur)\b(?![^.;]*\b(?:beri\w*|waktu|tempo|tenggat|tenggang|batas|dalam|paling|sampai|hingga|sebelum|pembayaran|pelunasan|cicilan|minta|mohon|lunas\w*|bayar|hanya|cukup)\b)[^.,;]{0,40}$/i;
  const BATAS_TERSIRAT = /^\s*(?:kerja|kalender)?\s*(?:lagi|saja|sejak|terhitung|setelah|sesudah)\b/i;
  const RENTANG = (t, i, j) => !/^\d*\s*(?:\([^)]*\)\s*)?(?:hari|minggu|bulan|jam)\b/i.test(t.slice(j, j + 40)) && /\d\s*$/.test(t.slice(Math.max(0, i - 4), i)) && /^(?:sampai|hingga)/i.test(t.slice(i, j)) && !/^\d*\s*(?:jan|feb|mar|apr|mei|jun|jul|ag|sep|okt|oct|nov|des|dec|[/.-])/i.test(t.slice(j, j + 12));
  const lamaBiasa = (t, i, j) => (LAMA_BIASA.test(t.slice(Math.max(0, i - 80), i)) && !BATAS_TERSIRAT.test(t.slice(j, j + 30))) || RENTANG(t, i, j);
  const waktuTakDikenali = (t, calon) => Array.from(t.matchAll(WAKTU_APA_PUN), m => ({ i: m.index, j: m.index + m[0].length }))
    .filter(({ i, j }) => !BUKAN_BATAS(t, i, j) && !lamaBiasa(t, i, j) && !calon.some(c => i < c.j && j > c.i)).map(({ i, j }) => ({ kutipan: potong(t, i, j + 25), takDikenali: true }));
  const nilaiTenggat = c => [c.hari, c.jenis, c.tgl].join('|');
  /* Kronologi sering diikuti tuntutan tanpa waktu; j - 2 supaya titik tepat sesudah waktunya terbaca sebagai akhir kalimat. */
  const RE_KAMI_MINTA = new RegExp(KAMI_MINTA, 'i');
  const adaPermintaanSesudah = (t, { kutipan, j }) => Boolean(kutipan) && !SEJAK_SURAT_INI.test(t.slice(j, j + 90)) && RE_KAMI_MINTA.test(t.slice(j - 2).split(BATAS_KALIMAT).slice(1).join(' '));
  /* Dua tingkat (P-0354 lanjutan): tenggat yang terisi hanya diam bila suratnya memberi bukti bahwa waktu itu berlaku sekarang. */
  /* Kata tuntutannya harus dekat dengan "dengan ini"; "dengan ini kami lampirkan permintaan kasir ..." bukan bukti. */
  const DENGAN_INI = /\b(?:(?:dengan|bersama)\s+ini|(?:melalui|lewat|dengan|dalam)\s+(?:surat|somasi|teguran|peringatan)(?:\s+[a-z]+)?\s+ini)\b[\s,]*(?:[a-z.]+\s+){0,4}?(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|(?:mem)?beri(?:kan)?|mengharapkan)\b(?![\s\S]*\bbahwa\b)/i;
  const SYARAT = /\b(?:apabila|jika|bila|bilamana|kalau|jikalau|seandainya|andaikata|dalam\s+hal)\b/i;
  const SEMULA = /\b(?:semula|awalnya|mulanya|tadinya|dahulu|dulu)\b/i;
  const MENUNTUT = /\b(?:(?:me)?minta|mohon|menuntut|mendesak|memperingatkan|menegur|wajib|harus|harap|agar|segera)\b/i;
  const SANGKALAN = /\b(?:tidak(?!\s+(?:mengurangi|menghapus|menghilangkan|mengesampingkan|akan|perlu)\b)|tak|belum|tanpa\s+(?:hasil|jawaban|kabar|tanggapan|balasan)|nihil|kosong|bungkam|diam|macet|gagal|gugur|hangus|percuma|sia-sia|(?:di)?cabut|batal|(?:di|mem)batalkan|menunggak|(?:di|meng)?abai(?:kan)?|terlampaui|terlewati|berlalu|berakhir|habis|dihentikan|ditolak|(?:kelonggaran|keringanan|kesempatan|tawaran|waktu)\b[^.]{0,40}\b(?:di)?tarik|(?:menarik|mencabut|membatalkan)\s+(?:kembali\s+)?(?:kelonggaran|keringanan|kesempatan|tawaran|waktu)|(?:sudah|telah|pun)\s+lewat|lewat(?=\s*[.,;]|\s+begitu)|ternyata)\b/i;
  /* "Pesanan baru tidak kami layani", "tagihan itu belum dibayar": bukan sangkalan atas waktunya, cukup lunak. */
  const SANGKALAN_LEMAH = /\btidak\s+kami\s+(?!terima\s+(?:jawab|balas|tanggap|kabar|bayar))[a-z]+|\b(?:tagihan|utang|hutang|kewajiban|invoice|faktur)\b[^.]{0,40}\bbelum\s+(?:juga\s+)?(?:dibayar|dilunasi)\b/gi;
  const TUNTUT_LAGI = /\b(?:kami\s+(?:tuntut|tagih)|(?:wajib|harus)(?!\s+(?:(?:saudara|anda|bapak|ibu)\s+)?(?:ditransfer|disetor|dikirim|tanggung|ditanggung|menanggung)\b)|segera|menuntut|mendesak|menagih|menghendaki|memperingatkan|menegur|lunasi|bayarlah|bereskan|(?:(?:me)?minta|mohon)(?!\s+(?:bukti|perhatian|konfirmasi|maaf|kerja\s?sama)\b))\b/i;
  /** Kalimat sesudah tenggat sampai salam penutup; kalimat bersyarat dan penutup tidak ikut dinilai. */
  const kalimatSesudah = (t, j) => t.slice(j - 2, j + 1500).split(/\b(?:hormat\s+kami|salam)\b/i)[0].split(BATAS_UTUH).slice(1).filter(k => !SYARAT.test(k) && !/^\s*(?:demikian|atas\s+(?:perhatian|kerja))\b/i.test(k));
  /** Sisa surat tidak menyangkal waktu itu dan tidak menuntut lagi. */
  function sisaBersih(t, { j }, buang) {
    const ekor = kalimatPertama(t.slice(j - 2, j + 200)).slice(2).split(SYARAT)[0];
    return ![ekor, ...kalimatSesudah(t, j)].some((k, n) => SANGKALAN.test(k.replace(buang, '')) || (n > 0 && TUNTUT_LAGI.test(k)));
  }
  const bersyarat = (awal, ekor) => SYARAT.test(awal) && /\bkami\s+(?:akan|menempuh|mengajukan|menggugat|melaporkan)\b(?!\s+(?:mengenakan|menghitung|membebankan)\b)/i.test(ekor);
  /* Tanggal menurut perdamaian, kesepakatan, atau jadwal cicilan bukan tenggat surat ini. */
  const MENURUT_JANJI = /\b(?:menurut|sesuai|berdasarkan|dalam)\b[^.;]{0,30}\b(?:perdamaian|kesepakatan|persetujuan|perjanjian|jadwal|kontrak)\b|\b(?:angsuran|cicilan)\b/i;
  const tanggalBaru = (p, tg, kalimat) => Boolean(tg.yakin && p.tgl > tg.tgl) && !MENURUT_JANJI.test(kalimat) && /\bkami\b|\b(?:wajib|harus|harap|mohon)\b/i.test(kalimat) && MENUNTUT.test(kalimat);
  const SEKARANG = /\b(?:kini|sekarang|seketika|hari\s+ini\s+juga)\b/i;
  /** Kalimat sesudahnya menyangkal waktu itu, atau menuntut pembayaran seketika. */
  const disangkal = (t, p) => kalimatSesudah(t, p.j).some(k => SANGKALAN.test(k.replace(SANGKALAN_LEMAH, '')) || (SEKARANG.test(k) && TUNTUT_LAGI.test(k)));
  function berbukti(t, p, tg, bersih) {
    const awal = kalimatSebelum(t, p.i), ekor = ekorKalimat(t, p);
    if (berlakuKini(t, p)) return true;
    if (SEMULA.test(awal) || KATA_LAMPAU.test(awal) || dikutip(t, p)) return false;
    return (!disangkal(t, p) && ((DENGAN_INI.test(awal) && !SANGKALAN.test(ekor.split(SYARAT)[0])) || bersyarat(awal, ekor))) || (bersih && tanggalBaru(p, tg, awal + ' ' + ekor));
  }
  /** -> {merah, lunak}: alasan tambahan untuk tenggat yang terisi tanpa bukti. */
  function nilaiBukti(t, p, tg) {
    if (!p.kutipan) return { merah: [], lunak: [] };
    if (berbukti(t, p, tg, sisaBersih(t, p, ''))) return { merah: [], lunak: [] };
    return sisaBersih(t, p, SANGKALAN_LEMAH) ? { merah: [], lunak: [`Surat tidak menyebut jelas bahwa “${p.kutipan}” dihitung dari surat ini.`] }
      : { merah: ['Sesudah kalimat tenggat ada sangkalan atau tuntutan lain; waktu itu mungkin sudah tidak berlaku.'], lunak: [] };
  }
  const SUDAH = /\b(?:telah|sudah)\b/gi;
  /* Bunyi surat lain yang dikutip bisa memuat "sejak surat ini" miliknya sendiri. */
  const KUTIPAN = /\b(?:berbunyi|bunyi(?:nya)?|kutipan|mengutip|salinan)\b|“[^”]*$|^[^"]*"(?:[^"]*"[^"]*")*[^"]*$/i;
  const KUTIPAN_BELAKANG = /\b(?:begitu(?:lah)?|demikian(?:lah)?|itulah)\s+(?:bunyi|isi|pesan|kata|ucapan)|\bsejak\b[^.]{0,40}\blisan\b/i;
  const ekorKalimat = (t, p) => kalimatPertama(t.slice(p.j - 2, p.j + 200)).slice(2);
  const dikutip = (t, p) => KUTIPAN.test(kalimatSebelum(t, p.i)) || KUTIPAN_BELAKANG.test(ekorKalimat(t, p));
  const berlakuKini = (t, p) => Boolean(p.kutipan) && SEJAK_SURAT_INI.test(t.slice(p.j, p.j + 90)) && !dikutip(t, p);
  const kalimatPenuh = (t, p) => kalimatSebelum(t, p.i) + ' ' + kalimatPertama(t.slice(p.i, p.j + 200));
  const sudahSaja = (t, p) => !KATA_LAMPAU.test(kalimatPenuh(t, p).replace(SUDAH, ''));
  const kataLampau = (t, p) => Boolean(p.kutipan) && KATA_LAMPAU.test(kalimatPenuh(t, p));
  /** Tenggat yang dihitung sejak surat ini: waktu lain yang tidak dikenali dan "sudah/telah" biasa cukup tingkat lunak. */
  function alasanLunak(takDikenali, p, t) {
    if (!berlakuKini(t, p)) return [];
    return [takDikenali.length > 0 && 'Ada waktu lain yang bentuknya tidak dikenali aplikasi.', kataLampau(t, p) && sudahSaja(t, p) && 'Kalimat tenggatnya juga memuat “sudah” atau “telah”.'].filter(Boolean);
  }
  function halLewat(t, p) {
    if (!p.kutipan) return false;
    return LAMPAU.some(re => re.test(kalimatSebelum(t, p.i))) || (kataLampau(t, p) && !(berlakuKini(t, p) && sudahSaja(t, p)));
  }
  /** Peringatan merah dari kalimat tenggatnya sendiri (P-0379). */
  const alasanKalimat = (t, p) => [p.beda && 'Angka dan terbilang tenggat berbeda; pastikan jumlah harinya.',
    dicabutKemudian(t, p) && 'Sesudah kalimat tenggat, waktu itu disebut dicabut atau tidak berlaku.'];
  function alasanPeriksa(calon, takDikenali, p, t) {
    return [...alasanKalimat(t, p), adaPermintaanSesudah(t, p) && 'Sesudah kalimat tenggat masih ada permintaan lain; waktu itu mungkin dari surat terdahulu.',
      takDikenali.length > 0 && !berlakuKini(t, p) && 'Ada waktu yang bentuknya tidak dikenali aplikasi.',
      new Set(calon.map(nilaiTenggat)).size > 1 && 'Surat memuat lebih dari satu waktu.',
      calon.some(c => c.lampau) && 'Ada waktu dari surat terdahulu, kronologi, atau janji; waktu itu tidak diisikan.',
      halLewat(t, p) && 'Kalimat tenggatnya juga menyebut hal yang sudah lewat.',
      /^sebelum/i.test(p.kutipan || '') && 'Surat menulis “sebelum tanggal”; pastikan apakah tanggal itu sendiri masih termasuk.'].filter(Boolean);
  }
  const SEJAK_TGL_SURAT = /^[^.]{0,30}\b(?:sejak|dari|setelah|mulai)\s+(?:tanggal\s+(?:di[a-z]+nya\s+)?(?<!diterimanya\s)(?:surat|somasi|teguran)(?![^.]{0,30}terima)|(?:surat|somasi|teguran)\s+(?:ini\s+)?di(?:buat|keluarkan|terbitkan))/i;
  function catatanTenggat(p, t) {
    return [p.beda, p.ubahan, p.skor <= 3 && 'Tenggat dibaca dari kalimat tanpa kata permintaan yang kuat; cocokkan dengan dokumen.',
      p.hari && SEJAK_TGL_SURAT.test(t.slice(p.j, p.j + 90)) && 'Surat menghitung tenggat sejak tanggal surat, sedangkan aplikasi menghitung sejak diterima; isi “Tenggat (tanggal)”.'];
  }
  /** Minggu dan jam menjadi hari; jam yang bukan kelipatan 24 tidak dibulatkan (0 = belum terbaca). */
  const keHari = (n, satuan) => (/minggu|pekan/.test(satuan) ? n * 7 : (n % 24 ? 0 : n / 24));
  const jenisHari = k => (!k ? 'tidak disebut' : /^k\s?e/i.test(k) ? 'hari kerja' : 'hari kalender');
  const KATA_ANGKA = /satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|belas|puluh|ratus/g;
  /** Terbilang dalam kurung; kata yang terpenggal disambung. utuh: semua katanya bilangan. */
  function bacaKurung(s) {
    const rapat = rapikan(s).toLowerCase().replace(/[^a-z]/g, '').replace(/(?:hari|kalender|kerja)+$/, ''), kata = rapat.match(KATA_ANGKA) || [];
    return { nilai: terbilang(kata.join(' ')), utuh: rapat !== '' && kata.join('') === rapat };
  }
  /** Angka dibandingkan dengan terbilangnya: beda = keduanya terbaca utuh dan tidak sama; kabur = terbilangnya rusak, walau bagian yang terbaca kebetulan sama ("5 (lima betas)"). */
  function cocokkanKurung(hari, kurung) {
    const { nilai, utuh } = bacaKurung(kurung), lain = nilai !== null && nilai !== hari;
    return { beda: lain && utuh ? `Angka dan terbilang tenggat berbeda: ${hari} dan “${potong(kurung, 0)}” (${nilai}).` : '', kabur: nilai !== null && !utuh };
  }
  function calonHari(m) {
    const hari = m[1] ? Number(m[1]) : terbilang(m[3]) || 0, satuan = (m[6] || '').toLowerCase(), jadi = satuan ? keHari(hari, satuan) : hari;
    return { hari: jadi, ubahan: satuan ? `“${potong(m[0], 0)}” dihitung ${jadi} hari.` : '', jenis: jenisHari(m[4]), tgl: '',
      ...(m[1] && m[2] ? cocokkanKurung(hari, m[2]) : { beda: '', kabur: false }) };
  }
  /** -> {hari, jenis: 'hari kerja'|'hari kalender'|'tidak disebut'|'', tgl, catatan, calon: semua waktu di surat, periksa: alasan peringatan}. */
  function tenggat(t, tg, kedua) {
    const biasa = pilihTenggat(t, tg, calonBiasa(t, t, skorTenggat));
    if (!kedua || biasa.hari || biasa.tgl) return biasa;
    const r = rapikan(t), baku = calonBiasa(r, t, skorLonggar), longgar = pilihTenggat(r, tg, baku.concat(calonLonggar(r, t, tg, baku)));
    if (!longgar.jelas) return biasa;
    return longgar.lunak.length ? longgar : { ...longgar, lunak: ['Susunan kalimat tenggatnya tidak lazim; cocokkan dengan surat.'] };
  }
  const calonTanggal = m => ({ hari: 0, jenis: '', tgl: isoDari(m[1]), beda: '' });
  /* Milik siapa waktu itu (P-0379): subjek terdekat sebelum waktunya menentukan; bila tidak ada, subjek pertama sesudahnya. */
  const gabung = (...re) => new RegExp(re.map(r => r.source).join('|'), 'gi'), isi = (pola, bagian) => new RegExp(pola.source.replace(/[A-Z]{4,}/g, k => bagian[k] || k), 'i');
  const BAGIAN = {
    PIHAK: /(?<!\b(?:rekening|ke|kepada|dari|melalui|oleh)\s+)(?:bank|pemasok|penyuplai|distributor|pabrik|asuransi|konsultan|pengawas|subkontraktor|kontraktor\s+lain|pemilik|pemerintah|dinas|notaris|pengadilan|kurir|ekspedisi|petugas|tim|teknisi|staf|karyawan|pekerja|panitia|bendahara|(?:kuasa\s+hukum|klien|direksi|kantor|pihak)\s+kami|pihak\s+(?:ketiga|lain))/.source,
    REKAN: /(?:bank(?!\s+garansi)|pemasok|penyuplai|distributor|pabrik|asuransi|notaris|ekspedisi|kurir|dinas|teknisi|penjamin|staf|petugas|karyawan|konsultan|(?:penyewa|pembeli|kontraktor|vendor|rekanan)\s+(?:baru|lain|pengganti)|kepolisian|polisi|kejaksaan|pemerintah(?!\s+desa)|kelurahan|kecamatan|auditor|akuntan|pengadilan|kantor\s+(?:pajak|pertanahan|lelang))(?!\s+(?:saudara|anda|bapak|ibu)\b)/.source,
    MODAL: /(?:wajib|harus|mesti|perlu|akan|hendak|sanggup|diminta(?:\s+(?:saudara|bapak|ibu|anda))?|diwajibkan|berjanji|berkewajiban|biasanya|berencana|dijadwalkan)/.source,
    /* "kami akan menunggu", "bank kami wajib dilakukan", "kami akan memberi waktu": bukan kewajiban subjeknya sendiri. */
    DITERIMA: /(?!\s+(?:sudah\s+|telah\s+)?(?:menerima|terima|mendapat|menunggu|menanti|tunggu|(?:mem)?beri(?:kan)?\s+(?:[a-z]+\s+){0,3}?(?:waktu|kesempatan|tempo|kelonggaran|tenggat|batas)|di(?!wajibkan|minta|tagih|tuntut)))/.source,
    HUKUM: /(?:tagih|gugat|tindak|lapor|tempuh|aju|bawa|tuntut|proses|serahkan|selesaikan)/.source,
    MENUNTUT: /(?:(?:me)?minta|mohon|(?:men|t)untut|mendesak|(?:men|t)agih|(?:mem)?peringatkan(?!\s+bahwa)|me(?:nso|nyo)masi|somasi|(?:men|t)egur|(?:mem)?beri(?:kan)?(?!\s+(?:jawaban|tanggapan|kabar|laporan|salinan|penjelasan|keterangan|klarifikasi))|harap(?:kan)?|mengharapkan|tunggu|menunggu|nantikan|menantikan|(?:meng)?ingatkan(?!\s+(?:kembali\s+)?bahwa)|imbau|mengimbau|persilakan)/.source
  };
  const WAKTU_LAIN = gabung(...[/\bPIHAK\b(?:\s+[a-z]+){0,3}?\s+MODAL\bDITERIMA/, /\bkami\s+(?:(?:juga|sendiri|pun|masih|sudah)\s+)?(?:MODAL|perkirakan|jadwalkan|usahakan|upayakan|targetkan|rencanakan)\bDITERIMA/,
    /\b(?:akan|hendak|dapat|bisa|segera|wajib|harus|perlu)\s+kami\s+(?!terima|pegang|dapatkan|peroleh|kuasai|tunggu|beri|HUKUM)[a-z]+/, /\bakan\s+(?:di(?!bayar|lunas|selesai|HUKUM)[a-z]+|rampung|selesai|terbit|berlangsung)\b/,
    /\b(?:harus|wajib|akan|mesti)\s+di[a-z]+\s+(?:oleh\s+)?(?:PIHAK|klien\s+kami)\b/, /\bkami\s+(?:[a-z]+\s+){0,2}?MENUNTUT\s+(?:waktu\s+)?(?:(?:agar|supaya)\s+(?!REKAN\s+(?:dari|pt|cv)\b))?(?:kepada\s+)?REKAN\b(?:\s+(?:agar|supaya)\b)?/,
    /* Pengirim yang meminta waktu, membayar, atau menuntut pihak ketiga. */
    /\bkami\s+(?:me)?(?:mohon|minta|harap(?:kan)?)\s+(?:diberi(?:kan)?\s+)?(?:waktu(?!\s+(?:pelunasan|pembayaran)\s+di(?:tepati|patuhi|penuhi|taati)\b)|kelonggaran|kesempatan|keringanan|tempo|(?:dapat|bisa)(?!\s+(?:menerima|terima)))\b/, /\bkami\s+(?:juga\s+)?diminta\s+[a-z]+/, /\b(?:pembayaran|pelunasan|sewa|uang)\s+(?:[a-z]+\s+)?dari\s+kami\b|\b(?:utang|hutang|pinjaman|kredit)\s+kami\b/,
    /(?:^\s*|(?<!\b(?:sebelum|setelah|sesudah)\b[^.;]{0,60})\bkepada\s+)REKAN\s*,?\s+kami\s+(?:MENUNTUT|(?:me)?wajibkan)\b/, /\bkami\s+(?:me)?wajibkan\s+REKAN\b/,
    /\b(?:meminta|menyurati|menugaskan|memerintahkan|mewajibkan|mendesak)\s+(?:kepada\s+)?(?:PIHAK|kami)\b/, /(?<!\byang\s)(?<!\b(?:surat|somasi|peringatan|teguran)\s+ini\s(?=berlaku\s+sejak\s+diterima\s*[;,]))\b(?:berlaku|bergaransi)\b/, /(?<!\batau\s)\bkami\s+segera\s+me(?!nerima|nunggu|HUKUM|nggugat|laporkan|nempuh|ngajukan|nuntut)[a-z]+/, /\b(?:menagih|menuntut|menegur|menyomasi)\s+kami\b/].map(p => isi(p, BAGIAN)));
  const WAKTU_PENERIMA = gabung(isi(/\bkami\s+(?:[a-z]+\s+){0,2}?(?:MENUNTUT|persilakan)\b/, BAGIAN), /(?<!\b(?:kepada|untuk|dari|milik|tagihan|pertanyaan|surat|pembayaran)\s)\b(?:saudara|saudari|anda|bapak|ibu|tuan|nyonya)\b/,
    /\b(?:agar|supaya|mohon|harap|dimohon|diminta|wajib|harus|mesti)\b/, SYARAT);
  /** "Mohon dicatat, ...", "Agar Saudara maklum, ...": pemberitahuan, bukan tuntutan. Panjangnya tetap. */
  const tanpaBasaBasi = s => s.replace(/\b(?:mohon|harap|agar|supaya)\s+(?:(?:saudara|bapak|ibu|anda)\s+)?(?:di(?:catat|ketahui|maklumi|perhatikan|pahami)|maklum|mengetahui|memaklumi|mencatat)\b/gi, x => ' '.repeat(x.length));
  const letak = (re, s) => Array.from(s.matchAll(re), m => ({ i: m.index, j: m.index + m[0].length }));
  /** -> 'lain' | 'penerima' | '' (tidak ada subjek yang dikenali). */
  function pemilikDi(asal, akhir) {
    const s = tanpaBasaBasi(asal), lain = letak(WAKTU_LAIN, s), penerima = letak(WAKTU_PENERIMA, s).filter(p => !lain.some(l => p.i < l.j && p.j > l.i));
    const a = akhir ? lain.at(-1) : lain[0], b = akhir ? penerima.at(-1) : penerima[0];
    if (!a || !b) return a ? 'lain' : b ? 'penerima' : '';
    return (a.i > b.i) === akhir ? 'lain' : 'penerima';
  }
  const LANGKAH_HUKUM = /\bkami\s+akan\s+(?:menempuh|mengajukan|menggugat|melaporkan|mendaftarkan|membawa|mengambil|menghentikan|melakukan|menyerahkan)\b/gi;
  const pemilikWaktu = (t, i, j) => pemilikDi(kalimatSebelum(t, i), true) || pemilikDi(ekorKalimat(t, { j }).replace(LANGKAH_HUKUM, ''), false);
  /* Penolakan hanya mengenai waktunya bila sesudah kata tolaknya tidak ada tuntutan baru ("..., sehingga Saudara wajib membayar"). */
  const TUNTUTAN_BARU = /(?:(?!\b(?:wajib|harus|mesti|sehingga|maka|karena[a-z]*|oleh\s+karena|tetapi|namun|melainkan|asal[a-z]*|kecuali|apabila|jika|bila|bilamana|kalau|tetap|mohon|agar|supaya|menuntut|tuntut|(?:me)?minta|mendesak|(?:me)?wajibkan|(?:mem)?peringatkan|menagih|menegur|menyomasi|bayarlah|lunasi(?:lah)?|cukup|dan\s+(?:kami\s+)?(?:(?:mem)?beri(?:kan)?|menunggu|tunggu))\b)[^.;]){0,80}$/;
  const INGKAR_AWAL = gabung(/\b(?:bukan(?:lah|nya)?(?:\s+lagi)?|tidak\s+lagi|alih-alih|tanpa\s+(?:harus\s+)?menunggu)\s*$/, isi(/\b(?:saudara|anda|bapak|ibu)\s+(?:tidak|tak)\s+(?:lagi\s+)?(?:wajib|harus|perlu|diwajibkan)\bSISA/, { SISA: TUNTUTAN_BARU.source }),
    isi(/\bkami\s+(?:(?:tidak|tak)\s+(?:[a-z]+\s+){0,2}?(?:(?:mem)?beri(?:kan)?|menerima|menyetujui|mengabulkan|setuju|sepakat|mengizinkan|menyanggupi|membolehkan|memperkenankan|membenarkan|menunggu|(?:me)?minta|menuntut)|menolak|keberatan|enggan|tolak|(?:men)?cabut|(?:mem)?batalkan|(?:men|t)arik)\b(?:\s+(?:bila|jika|apabila|kalau)\b)?SISA/, { SISA: TUNTUTAN_BARU.source }));
  const INGKAR_EKOR = /\b(?:(?:kami|dinyatakan|di)\s*(?:tolak|cabut|batalkan|tarik\s+kembali)|tidak\s+masuk\s+akal|tidak\s+(?:lagi\s+)?(?:berlaku|kami\s+(?:setujui|kabulkan|berikan))|(?<=^(?:(?!\b(?:sebab|karena|dan|serta|tetapi)\b)[^,;]){0,80})tidak\s+kami\s+(?:inginkan|kehendaki|harapkan|izinkan)|(?:tidak|belum)\s+(?:lagi\s+)?(?:dapat|bisa|mungkin)\s+(?:kami\s+|di)(?:terima|setujui|kabulkan|berikan|penuhi))\b/i;
  const WAKTU_DICABUT = /\b(?:waktu|tempo|kesempatan|tenggat|kelonggaran|keringanan|(?:tawaran|usul(?:an)?|permohonan|permintaan|janji)\s+(?:itu|tersebut|ini|demikian))\b[^.]{0,40}\b(?:kami\s+(?:tolak|cabut|batalkan|tarik)|di(?:tolak|cabut|batalkan)|tidak\s+(?:(?:lagi|dapat)\s+)?(?:berlaku|kami\s+(?:terima|setujui)))\b|\bkami\s+(?:menolak|mencabut|membatalkan|menarik)\b[^.]{0,40}\b(?:waktu|tempo|kesempatan|tenggat|kelonggaran|keringanan|(?:tawaran|usul(?:an)?|permohonan|permintaan|janji)\s+(?:itu|tersebut|ini|demikian))\b/i;
  /** "bukan dalam waktu 7 hari", "tawaran 14 hari itu kami tolak"; yang dicabut di kalimat sesudahnya tetap terisi, merah. */
  const diingkari = (t, i, j) => kalimatSebelum(t, i).search(INGKAR_AWAL) >= 0 || (!SYARAT.test(kalimatSebelum(t, i)) && INGKAR_EKOR.test(ekorKalimat(t, { j }).split(SYARAT)[0]));
  /** "Ralat: ... salah ketik", "ketentuan itu kami nyatakan gugur", "tidak ada tenggat dalam surat ini". */
  const WAKTU_GUGUR = gabung(isi(/\bralat\b(?:(?!\bbukan\b)[^.]){0,80}\b(?:waktu|tenggat|hari|batas)\b|\bWAKTU\s+(?:waktu\s+)?(?:itu|tersebut|tadi|ini|(?:di\s+atas|dimaksud))\s*,?\s*(?:ANTARA\s+){0,5}GUGUR\b|\b(?:tenggat|batas\s+waktu)\s+(?:tidak|belum)\s+(?:pernah\s+)?kami\s+(?:tetapkan|tentukan)\b/, {
    WAKTU: /(?:ketentuan|waktu|batas|jangka|tenggat|tempo|tanggal|permintaan|permohonan|usul(?:an)?|tawaran|pernyataan|penetapan|kesempatan|kalimat|frasa|angka)/.source, ANTARA: /(?:kami|telah|sudah|dengan\s+ini|juga|nyatakan|dinyatakan|dianggap|anggap|kini|sekarang|adalah|harus|dapat|mohon|saudara|dibaca|sebagai|maka|terpaksa|akhirnya|ternyata)/.source,
    GUGUR: /(?:gugur(?:kan)?|(?:di)?(?:hapus|batalkan|abaikan|cabut|tiadakan|tarik|anulir|tolak)|batal|keliru|salah(?:\s+(?:ketik|tulis))?|tidak\s+(?:jadi|(?:lagi\s+)?berlaku(?!\s+(?:untuk|bagi|terhadap))))/.source }),
  /\btidak\s+(?:memuat|menetapkan|menentukan)\s+(?:tenggat|batas\s+waktu)\b(?!\s+lain)|\btidak\s+ada\s+(?:tenggat|batas\s+waktu)\s+(?:dalam|di(?!\s+luar)|pada\s+(?:surat|somasi)|apa)\b/, /(?<!\b(?:jangan|tidak|tanpa)\s(?:[a-z-]+\s){0,2})\b(?:abaikan|coret|hapus)(?:lah)?\s+(?:saja\s+)?(?:tenggat|batas|waktu|kalimat)\b/);
  /** "Sesudah lewat waktu itu, keringanan kami cabut" justru menegaskan tenggatnya. */
  const AKIBAT = /^\W*(?:(?:sesudah|setelah)\b[^,]{0,80}\b(?:lewat|habis|berakhir|batas|waktu|tanggal|tenggat|itu|tersebut|membayar|melunasi|dibayar|dilunasi|pembayaran(?:nya)?|pelunasan(?:nya)?|lunas|diterima|selesai|diselesaikan|ditandatangani)\b|lewat|selewat|melewati)/i;
  const dicabutKemudian = (t, p) => Boolean(p.kutipan) && kalimatSesudah(t, p.j).some(k => !AKIBAT.test(k) && ((berlakuKini(t, p) && WAKTU_DICABUT.test(k)) || k.search(WAKTU_GUGUR) >= 0));
  /* Tanpa peringatan hanya bila kalimatnya jelas menuntut sesuatu dari penerima (P-0379). Daftar pihak lain tidak pernah lengkap,
     jadi yang tidak dikenali dianggap belum pasti; kata "wajib" saja tidak cukup. */
  const PENERIMA_JELAS = gabung(/\b(?:saudara|saudari|anda|bapak|ibu|tuan|nyonya|pt|cv|ud|kso|pihak\s+(?:pertama|kedua))\b/, /\b(?:kontraktor|penyewa|pembeli|penjual|debitur|peminjam|pengembang|tergugat)\b(?!\s+(?:lain|pengganti|baru|kami))/,
    isi(/\b(?:kami|saya)\s+(?:[a-z]+\s+){0,2}?(?:MENUNTUT|(?:me)?wajibkan|terima)\b/, BAGIAN), /\b(?:pembayaran|pelunasan|tanggapan|jawaban|bayarlah|lunasi|lunasilah)\b/,
    /\b(?:uang|tagihan|kewajiban|utang|hutang|tunggakan|sisa|denda|harga|biaya|ongkos|sewa|upah|faktur|jumlah|kerugian)\b[^.;]{0,60}\b(?:wajib|harus|mesti|agar|supaya|di(?:bayar|lunas)[a-z]*)\b/, /\bdi(?:bayar|lunas|selesaikan|kembalikan|kosongkan|perbaiki|tanggapi|jawab|penuhi|tindaklanjuti)[a-z]*\b/, SYARAT);
  const TUNTUTAN_JELAS = gabung(isi(/\b(?:kami|saya|pihak\s+(?:pertama|kedua))\s+(?:[a-z]+\s+){0,2}?(?:MENUNTUT|(?:me)?wajibkan|terima)\b/, BAGIAN), /\b(?:agar|supaya|mohon|harap|dimohon|diminta|diwajibkan|(?:mem|di)?beri(?:kan)?\s+(?:waktu|kesempatan)|wajib|harus|mesti|segera|tenggat|batas|kesempatan)\b/,
    /\b(?:pelunasan|pembayaran|bayar|bayarlah|lunasi|lunasilah)\b/, /\b(?:meminta|memperingatkan|mengingatkan|mewajibkan|menagih|menuntut)\s+(?:saudara|anda|bapak|ibu)\b/, SYARAT);
  /* "Kami minta kepolisian menindaklanjuti ...": yang diminta bukan penerima. Kata di antaranya tidak boleh menyebut penerima, uang, atau kata bantu. */
  const DIMINTA_LAIN = isi(/\bkami\s+(?:[a-z]+\s+){0,2}?MENUNTUT\s+(?:kepada\s+)?(?:(?!(?:saudara|saudari|anda|bapak|ibu|tuan|nyonya|pt|cv|ud|kso|pihak|perusahaan|agar|supaya|untuk|dengan|dapat|bisa|harus|wajib|akan|tidak|segera|kesempatan|waktu|tempo|pembayaran|pelunasan|pengembalian|tanggapan|jawaban|penjelasan|kiranya|sekali|lagi|kembali|dan|serta|kontraktor|penyewa|pembeli|penjual|debitur|peminjam|pengembang|tergugat|penerima|pemborong|developer|(?:pengurus|ahli\s+waris|panitia|pengelola|penyedia|pimpinan|manajemen|koperasi|yayasan)(?!\s+kami))\b|me|di)[a-z]+\s+){1,4}me[a-z]+/, BAGIAN);
  /* "PT X, pemasok kami, ...", "PT X selaku penjamin", "vendor lain", "pembayaran dari kami/bank", "kabar dari bank", "kami ... bila tidak membayar". */
  const SEBUTAN_LAIN = isi(/(?<!\b(?:saudara|saudari|anda|bapak|ibu)\s)\b(?:selaku|sebagai)\s+(?:penjamin|penanggung)\b|,\s*(?:mitra|rekanan|pemasok|rekan|vendor|penjamin|subkontraktor|distributor)\s+kami\b|\bkami\s+MENUNTUT\s+(?:(?:kesempatan|waktu)\s+)?(?:kepada\s+)?(?:penyewa|pembeli|vendor|kontraktor|rekanan|pemasok|kreditur|kreditor|pekerja|perusahaan|pihak|orang|toko)\s+(?:lain|baru)\b|\b(?:pembayaran|kabar|pencairan|persetujuan|jawaban|uang|dana)\s+dari\s+(?:kami|REKAN)\b|\b(?:menerima|menunggu|menanti)\s+(?:putusan|keputusan)\s+(?:pengadilan|hakim)\b|\bkami\s+terancam\b[^.;]{0,80}\b(?:bila|jika|apabila|kalau)\s+(?!saudara|anda|bapak|ibu)|\bkami\s+(?:[a-z]+\s+)?(?:menunggu|tunggu|menanti|menantikan)\s+(?:(?:hasil|laporan|keputusan|persetujuan)|(?:kabar|balasan|surat|transfer|kiriman)\s+dari)\b(?![^.;]*\b(?:saudara|anda|bapak|ibu)\b)|\bkami\s+(?:[a-z]+\s+)?MENUNTUT\s+(?:agar\s+|supaya\s+)?(?:kepada\s+)?REKAN\b|\bmenerima\s+pencairan\b|\bdari\s+kami\s+akan\s+(?:saudara|anda)\b|\bdibayar\s+oleh\s+REKAN\b(?![^.;]*\b(?:wajib|harus)\b)|\b(?:bapak|ibu)\s+(?:lurah|camat|bupati|hakim|notaris|kepala\s+desa)\b|\bhadir\s+(?:mendampingi|(?:di|dalam|pada)\s+(?:rapat|sidang|pengadilan))\b/, BAGIAN);
  /* Tepat sebelum waktunya: "kami mohon pelunasan diundur ...", "sewa berakhir ...", "uang muka Saudara segera kami proses ...". */
  const HAL_PENGIRIM = /\bkami\s+(?:mohon|minta|harap)\b[^.;]{0,60}\b(?:diundur|ditunda|diperpanjang|ditangguhkan|menunda\s+penagihan)\s*$|\b(?:berakhir|habis|kami\s+proses)\s*$/i;
  /* Tanpa kata syarat di depannya: "tidak bisa dalam waktu ...", "tidak dapat ditunda ...". */
  const TIDAK_BISA = /\b(?:tidak|tak)\s+(?:bisa|boleh|dapat|mungkin|mau)\s+(?:(?!(?:lagi|dan|wajib|harus)\b)[a-z]+\s+){0,2}$/i;
  const bukanUntukPenerima = (k, awal) => DIMINTA_LAIN.test(k) || SEBUTAN_LAIN.test(k) || USUL_PENERIMA.test(awal) || (HAL_PENGIRIM.test(awal) && !SYARAT.test(awal)) || (TIDAK_BISA.test(awal) && !SYARAT.test(awal));
  /** Usul atau permohonan penerima, bukan tenggat dari pengirim. */
  const USUL_PENERIMA = /\b(?:saudara|anda|bapak|ibu)\s+(?:[a-z]+\s+){0,2}?(?:meminta|mengusulkan|menawarkan|memohon|mengajukan|menjanjikan|berjanji)\b|\b(?:permohonan|permintaan|usul(?:an)?|tawaran|janji)\s+(?:saudara|anda|bapak|ibu)\b/i;
  const RAGU_INGKAR = /\b(?:jangan(?!\s+(?:meng)?abaikan)|bukan(?!\s+maksud)|anggap|batal|terlalu\s+(?:lama|panjang)|mustahil\s+bagi|seandainya|andaikata|tidak\s+(?:benar|harus|wajib|perlu)|seolah|mengira|tidak\s+ada\s+(?:lagi\s+)?(?:waktu|kesempatan|tempo)|(?:tidak|tak)\s+dapat\s+(?:kami\s+)?(?:di)?(?:terima|setujui|benarkan)|(?:tidak|bukan)\s+(?:lagi\s+)?(?:dalam|paling|selambat[a-z-]*))\b/i;
  /** "Pengembalian uang muka kami lakukan ...", "Penjamin wajib melunasi ...", "Janji membayar ... kami anggap tidak ada". */
  function takJelas(t, p) {
    const k = p.kutipan ? tanpaBasaBasi(kalimatPenuh(t, p)) : '';
    return Boolean(k) && (k.search(TUNTUTAN_JELAS) < 0 || k.search(PENERIMA_JELAS) < 0 || RAGU_INGKAR.test(k) || bukanUntukPenerima(k, tanpaBasaBasi(kalimatSebelum(t, p.i))));
  }
  const alasanTakJelas = (t, p) => [takJelas(t, p) && 'Belum jelas apakah tenggat itu untuk penerima surat; cocokkan dengan surat.', p.kabur && 'Terbilang tenggat tidak terbaca utuh; cocokkan angkanya dengan surat.'].filter(Boolean);
  /** Waktu yang tidak diisikan karena milik pihak lain atau ditolak: petugas diberi tahu, bukan dibiarkan kosong diam. */
  const adaDisisihkan = (calon, p) => !p.kutipan && calon.some(c => c.disisihkan) && 'Ada waktu yang tampaknya milik pihak lain atau ditolak, jadi tidak diisikan; pastikan dengan surat.';
  /** asli: teks sebelum dirapikan, untuk kutipan. */
  function jadikanCalon(t, asli, m, c, skor) {
    const i = m.index, j = i + m[0].length, nilai = c.hari || c.tgl ? skor(t, i, j) : 0;
    const disisihkan = nilai > 0 && (diingkari(t, i, j) || pemilikWaktu(t, i, j) === 'lain');
    return { ...c, i, j, lampau: lampau(t, i, j), lengkap: !/^(?:sebelum|dalam\s+(?!waktu|jangka|tempo|tenggang))/i.test(m[0]), skor: disisihkan ? 0 : nilai, disisihkan, kutipan: potong(asli, i, j) };
  }
  function calonBiasa(t, asli, skor) {
    return [...Array.from(t.matchAll(RE_HARI), m => [m, calonHari(m)]), ...Array.from(t.matchAll(RE_SAMPAI), m => [m, calonTanggal(m)])]
      .filter(([m]) => !BUKAN_BATAS(t, m.index, m.index + m[0].length)).map(([m, c]) => jadikanCalon(t, asli, m, c, skor));
  }

  /* Bacaan kedua (P-0354 tahap 3), hanya bila bacaan biasa tidak menghasilkan tenggat. Lebih longgar bentuknya, lebih ketat syaratnya: ragu = tetap kosong. */
  /** Salah baca OCR l/1 dan 0/O, "saya" menjadi "kami", dan "harus sudah" menjadi "harus" (bukan hal lampau); panjang teks tetap supaya letaknya sama dengan teks asli. */
  const rapikan = t => t.replace(/(?<=[a-z])1(?=[a-z])|(?<![a-z0-9])1(?=[a-z]{4})(?!1?(?:hari|minggu|bulan|pekan))|(?<=[a-z]{3})1(?![a-z0-9])/gi, 'l').replace(/(?<=(?<![\w.,])[1-9])O(?=\s*(?:\(|hari|jam|minggu|pekan))/g, '0')
    .replace(/\b([Ss])aya\b/g, (_, s) => (s === 'S' ? 'Kami' : 'kami')).replace(/(?<=\b(?:harus|mesti|wajib)\s+)(?:sudah|telah)\b|\b(?:sudah|telah)(?=\s+(?:harus|mesti|wajib)\b)/gi, x => ' '.repeat(x.length));
  const MENAGIH = /\b(?:wajib|berkewajiban|harus|mesti|mengharuskan|(?:me)?minta|mohon|menuntut|menagih|menghendaki|nantikan|menantikan|menunggu|tunggu|(?:mem)?beri(?:kan)?|menawarkan|(?:me)?(?:n|t)etapkan|gugatan|pengadilan|mempunyai)\b/i;
  /* Tanpa "sejak surat ini", kalimatnya harus tuntutan pengirim sendiri, bukan kelonggaran dari atau untuk pihak lain. */
  const TUNTUTAN_KAMI = /\b(?:wajib|harus|mesti|mengharuskan|mohon)\b|(?<!\b(?:klien|staf|petugas|pihak)\s)\bkami\s+(?:[a-z]+\s+){0,2}?(?:(?:me)?minta|menuntut|menagih|menghendaki|nantikan|menantikan|menunggu|tunggu|(?:mem)?beri(?:kan)?|(?:me)?(?:n|t)etapkan)\b/i;
  const KERINGANAN = /\b(?:keringanan|kelonggaran|penundaan)\b/i;
  const UANG = /\b[a-z]*(?:bayar|lunas|transfer|setor|serahkan|beres|tuntas|cairkan)[a-z]*\b|\b(?:uang|rekening|upah|tagihan|kewajiban|saldo|utang|hutang|tunggakan|pinjaman|ongkos|honor|kami\s+(?:terima|pegang))\b/i;
  function menagihUang(t, i, j) {
    const k = kalimatPenuh(t, { i, j });
    return MENAGIH.test(k) && UANG.test(k) && (SEJAK_SURAT_INI.test(t.slice(j, j + 90)) || (TUNTUTAN_KAMI.test(k) && !KERINGANAN.test(k)));
  }
  /* Kewajiban pengirim sendiri, atau waktu yang ditolak ("bukan 7 hari", "tidak memberi waktu", "kami tolak"). */
  const KAMI_WAJIB = /\bkami\s+(?:harus|wajib|mesti|tolak|menolak)\b/i, DITOLAK = /\b(?:bukan|tanpa|tidak\s+(?:(?:akan|bisa|dapat|lagi)\s+)?(?:mem)?beri(?:kan)?)\b[^.,;]{0,20}$/i;
  /** Kalimat yang juga menyebut kontrak, garansi, janji, atau tanggal faktur tidak dinaikkan nilainya. */
  function skorLonggar(t, i, j) {
    const k = kalimatPenuh(t, { i, j });
    return KAMI_WAJIB.test(k) || DITOLAK.test(kalimatSebelum(t, i)) || BOBOT.some(([re, b]) => b < 0 && re.test(k)) ? 0 : skorTenggat(t, i, j) + (menagihUang(t, i, j) || dariSuratIni(t, i, j) || BATASNYA.test(t.slice(i, j)) ? 3 : 0);
  }
  const RE_HARI_LONGGAR = new RegExp(`(?<![\\w.,/])(?:(\\d{1,3})\\s*${KURUNG}|${KATA_BILANGAN})(?:har[il1](?![a-z])${JENIS}|[x×]\\s*24\\s*${KURUNG}jam\\b|(minggu|pekan|jam)\\b(?!\\s+(?:kerja|operasional)))`, 'gi');
  const SEPEKAN = /\bse(?:minggu|pekan)\b/gi;
  const PEMICU_LONGGAR = /\b(?:dalam|tempo|tenggat|tenggang|jangka|waktu|kesempatan|batas(?:nya)?|lambat(?:nya)?|lama(?:nya)?|maksimal|maksimum|tersedia|tinggal|tunggu|menunggu)\b[\s:]*(?:(?:adalah|ialah|yaitu|hanya|selama|terakhir|waktu|pembayaran)\s+){0,3}$/i;
  /* Dihitung dari surat ini walau tuntutannya di kalimat lain. Kunjungan, kiriman, masa berlaku, dan urusan pihak lain bukan tenggat penerima. */
  const SEJAK_INI = /^[^.;]{0,60}\b(?:sejak|semenjak|setelah|sesudah|terhitung|dihitung|dari|mulai)\b[^.;]{0,60}\b(?:(?:surat|somasi|teguran|peringatan|penagihan|pemberitahuan)(?:\s+[a-z]+)?\s+ini|(?:surat|somasi)\s+diterima)\b/i;
  const BUKAN_TENGGAT = /\b(?:berlaku|berkunjung|kunjungan|datang|mendatangi|(?:me(?:ngi)?|di|ter)?kirim(?:kan)?|rapat|pertemuan|sidang|undangan|petugas|teknisi|kurir|pemasok|pabrik|bank|notaris|asuransi|pemilik|penawaran|salinan|lampiran|berkas|dokumen|kami\s+akan(?!\s+(?:menempuh|mengajukan|menggugat|melaporkan|mendaftarkan)))\b/i;
  /* Syarat positif: kalimatnya menyebut waktu yang diberikan, bukan sekadar kejadian sesudah surat ini. */
  const WAKTU_DIBERI = /\b(?:waktu(?:nya)?|jangka|tempo|tenggat|tenggang|kesempatan|batas(?:nya)?|lamanya|kasih|(?:mem|di)?beri(?:kan)?|(?:me|di)?sediakan|menyediakan|tersedia|memiliki|(?:mem)?punya[i]?|tinggal|tambah|(?:ter)?akhir(?:nya)?)\b/i;
  const dariSuratIni = (t, i, j) => SEJAK_INI.test(t.slice(j, j + 140)) && WAKTU_DIBERI.test(kalimatPenuh(t, { i, j })) && !BUKAN_TENGGAT.test(kalimatPenuh(t, { i, j })) && !dikutip(t, { i, j });
  const BATASNYA = /^(?:batas|paling\s+akhir)/i;
  const RE_SAMPAI_LONGGAR = new RegExp(`\\b(?:sampai(?:\\s+dengan)?|hingga|selambat(?:\\s*-?\\s*lambat)?nya|paling\\s+(?:lambat|lama|akhir)|per|terima\\s+pada|batas(?:nya|\\s+(?:akhir|waktu)(?:nya)?)(?:\\s+(?:adalah|ialah))?)\\s*:?\\s*(?:pada\\s+)?(?:(?:hari\\s+)?(?:senin|selasa|rabu|kamis|jum.?at|sabtu|minggu)\\s*,?\\s*)?(?:(?:tanggal|tgl)\\s*[.:]?\\s*)?${POLA_TGL}`, 'gi');
  /* "sewa 1 November sampai 28 Desember", "denda dihitung per 28 Desember": masa, bukan tenggat. */
  const MASA = /\b(?:periode|masa|berlaku|sejak|mulai|dari|dihitung|denda|bunga|sewa|\d{4})\b[^.;]{0,40}$/i;
  /* "1 4 (empat belas) hari", "dua pulvh satu hari", "3 (tiga) 24 jam", "7 atau 14 hari": yang tertangkap hanya potongan bilangannya. */
  const PENGGALAN = /\b(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|se?ratus)[a-z]*[\s-]+(?:\S+\s+){0,2}$|\b(?:atau|dan|lebih|kali|jam|hari|minggu|pekan|bulan|tahun)\s*$|\d\S*\s+(?:\S+\s+)?$/i;
  const DIDAHULUI_KATA = /(?:^|[a-z]{2}[,:.]?|\d{3}\.)\s*$/i;
  function bilanganUtuh(t, i) {
    const awal = t.slice(Math.max(0, i - 40), i), kalimat = awal.split(/[.;:]\s+|\n\s*\n/).pop();
    return DIDAHULUI_KATA.test(awal.replace(/\s*:\s*$/, ' ')) && !PENGGALAN.test(kalimat);
  }
  /* "dua minggu tiga hari": satuan berikutnya masih bagian dari waktu yang sama. */
  const BERSAMBUNG = new RegExp(`^\\s*(?:(?:dan|lebih|atau)\\s+)?(?:\\d{1,3}\\s*${KURUNG}|${KATA_BILANGAN})(?:hari|minggu|pekan|jam)\\b`, 'i');
  function hariLonggar(t, i, j) {
    const ekor = t.slice(j, j + 90);
    return bilanganUtuh(t, i) && !BERSAMBUNG.test(ekor) && !BUKAN_BATAS(t, i, j) && !lamaBiasa(t, i, j) && (dariSuratIni(t, i, j) || (menagihUang(t, i, j) && (SEJAK_SURAT_INI.test(ekor) || PEMICU_LONGGAR.test(t.slice(Math.max(0, i - 60), i)))));
  }
  const sesudahSurat = (tgl, tg) => Boolean(tg.yakin && tgl > tg.tgl);
  /* "Saldo per 31 Desember", "kantor libur hingga 28 Desember", "bayar segera": tanggalnya bukan batas bayar. */
  const SEGERA = /\b(?:segera|seketika|sekarang\s+juga)\b/i, SALDO = /\b(?:saldo|sebesar|rp)\b/i;
  const MENUNGGU = /\b(?:tunggu|menunggu|nantikan|menantikan|waktu|tempo|kesempatan|batas(?:nya)?|(?:mem)?beri(?:kan)?)\b/i;
  const UNTUK_LAIN = /^[^.;]{0,20}\buntuk\s+(?![a-z]*(?:bayar|lunas))/i;
  function batasBayar(t, i, j) {
    const awal = kalimatSebelum(t, i), kalimat = kalimatPenuh(t, { i, j }), kata = t.slice(i, j);
    if (SEGERA.test(kalimat) || UNTUK_LAIN.test(t.slice(j, j + 60))) return false;
    if (/^per/i.test(kata)) return /(?:^|[.\n])\s*$/.test(t.slice(Math.max(0, i - 5), i)) && !SALDO.test(kalimat);
    return !/^(?:sampai|hingga)/i.test(kata) || MENUNGGU.test(awal) || SYARAT.test(awal);
  }
  /* "Apabila sampai dengan tanggal ... belum dibayar, kami akan ..." */
  const BILA_BELUM = new RegExp(`${SYARAT.source}[^.;]{0,80}\\b(?:tidak|belum)\\b[^.;]{0,60}\\b[a-z]*(?:bayar|lunas)`, 'i');
  const tanggalLonggar = (t, i, j, tgl, tg) => sesudahSurat(tgl, tg) && batasBayar(t, i, j) && (menagihUang(t, i, j) || BATASNYA.test(t.slice(i, j)) || BILA_BELUM.test(kalimatPenuh(t, { i, j }))) && !MENURUT_JANJI.test(kalimatPenuh(t, { i, j })) && !MASA.test(kalimatSebelum(t, i));
  function calonLonggar(t, asli, tg, baku) {
    const hari = [...Array.from(t.matchAll(RE_HARI_LONGGAR), m => [m, calonHari(m)]), ...Array.from(t.matchAll(SEPEKAN), m => [m, { hari: 7, jenis: 'tidak disebut', tgl: '', beda: '' }])].filter(([m]) => hariLonggar(t, m.index, m.index + m[0].length));
    const tanggalan = Array.from(t.matchAll(RE_SAMPAI_LONGGAR), m => [m, calonTanggal(m)]).filter(([m, c]) => tanggalLonggar(t, m.index, m.index + m[0].length, c.tgl, tg));
    return [...hari, ...tanggalan].filter(([m]) => !baku.some(c => m.index < c.j && m.index + m[0].length > c.i)).map(([m, c]) => jadikanCalon(t, asli, m, c, skorLonggar));
  }
  /** Bacaan kedua dipakai hanya bila dihitung dari surat ini, bertanggal sesudah surat dan tidak disangkal, atau tanpa peringatan merah. */
  function jelas(t, p, tg, periksa) {
    if (!p.kutipan || p.beda || p.kabur || (p.tgl && !sesudahSurat(p.tgl, tg))) return false;
    const kuat = p.tgl ? !disangkal(t, p) && !halLewat(t, p) : berlakuKini(t, p) || dariSuratIni(t, p.i, p.j);
    return kuat || !periksa.length;
  }
  function pilihTenggat(t, tg, calon) {
    const [p = { hari: 0, jenis: '', tgl: '', beda: '' }] = calon.filter(c => c.skor > 0 && !c.lampau).sort((a, b) => b.lengkap - a.lengkap || b.skor - a.skor || b.i - a.i);
    const takDikenali = waktuTakDikenali(t, calon), bukti = nilaiBukti(t, p, tg), periksa = alasanPeriksa(calon, takDikenali, p, t).concat(bukti.merah, adaDisisihkan(calon, p) || []);
    const lain = new Set(calon.sort((a, b) => b.skor - a.skor || a.i - b.i).filter(c => c.hari !== p.hari || c.jenis !== p.jenis || c.tgl !== p.tgl).map(c => `Waktu lain di surat, tidak dipakai sebagai tenggat: “${c.kutipan}”.`));
    return { hari: p.hari, jenis: p.jenis, tgl: p.tgl, jelas: jelas(t, p, tg, periksa), calon: calon.concat(takDikenali), periksa, lunak: bukti.lunak.concat(alasanLunak(takDikenali, p, t), alasanTakJelas(t, p)), catatan: [...catatanTenggat(p, t), ...Array.from(lain).slice(0, 10), lain.size > 10 && `${lain.size - 10} waktu lain di surat tidak ditampilkan; periksa dokumennya.`].filter(Boolean) };
  }

  /** Tenggat yang disimpan. Hari kerja TIDAK dihitung otomatis (cara menghitungnya belum punya dasar tertulis): petugas mengisi tanggalnya.
      -> {tenggat: ISO|'', uraian: untuk riwayat, verifikasi: alasan bila tanggalnya belum ada} */
  function tetapkanTenggat({ hari, jenis, tgl, tglTerima }) {
    const n = hari >= 1 && hari <= 999 ? Math.trunc(hari) : 0, jenisJelas = ['hari kerja', 'hari kalender'].includes(jenis);
    const teksHari = `${n} ${jenisJelas ? jenis : 'hari'} sejak diterima`;
    if (D.tglSah(tgl)) return { tenggat: tgl, uraian: `tenggat menurut surat: ${n ? teksHari + ', ditetapkan ' : ''}${D.tglPanjang(tgl)}`, verifikasi: '' };
    if (!n) return { tenggat: '', uraian: '', verifikasi: 'tenggat tanggapan belum terbaca, isi manual' };
    const uraian = `tenggat menurut surat: ${teksHari}`;
    if (jenis === 'hari kerja') return { tenggat: '', uraian, verifikasi: `tenggat ${teksHari}: tanggalnya belum dipastikan (hari kerja tidak dihitung otomatis)` };
    if (!D.tglSah(tglTerima)) return { tenggat: '', uraian, verifikasi: `tenggat ${teksHari}: tanggal terima belum diisi` };
    return { tenggat: new Date(Date.parse(tglTerima + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10),
      uraian: uraian + (jenisJelas ? '' : ' (jenis hari tidak terbaca di surat, dihitung hari kalender)'), verifikasi: '' };
  }

  /** Satu teks -> isian. kedua: pakai juga bacaan kedua untuk tenggat yang kosong. */
  function bacaSurat(teks, kedua) {
    const t = String(teks || '');
    const nv = nilai(t), rapat = padat(t), tg = tanggal(rapat), tt = tenggat(rapat, tg, kedua);
    const mundur = tt.tgl && tg.tgl && tt.tgl < tg.tgl ? ['Tanggal tenggat lebih awal dari tanggal surat; periksa keduanya.'] : [];
    return { noSurat: nomorSurat(rapat), tglSurat: tg.tgl, perihal: perihal(t), rekanan: rekanan(t), proyek: proyek(t),
      tingkat: D.tebakTingkat(perihal(t) || t.slice(0, 3000)), nilaiTuntutan: nv.nilai, terbilangCocok: nv.terbilangCocok,
      tenggatHari: tt.hari, tenggatJenis: tt.jenis, tenggatTgl: tt.tgl, tenggatCalon: tt.calon, tenggatPeriksa: tt.periksa.concat(mundur), tenggatLunak: tt.lunak, tglLain: tg.lain, catatan: [...tt.catatan, ...mundur, ...tg.catatan] };
  }

  const KOLOM = ['noSurat', 'tglSurat', 'perihal', 'rekanan', 'proyek', 'tingkat', 'nilaiTuntutan', 'tenggatHari', 'tenggatJenis', 'tenggatTgl'];
  const kunciBanding = v => typeof v === 'number' ? String(Math.round(v)) : String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  /** Pemungutan suara antar-mesin: [{mesin, teks}] -> {isian, status per kolom, calon per kolom}.
      status: 'sepakat' (>=2 mesin sama, atau satu-satunya mesin + terbilang cocok), 'tunggal', 'beda', 'kosong', 'lain' (kolom tenggat yang memang tidak ada karena tenggatnya
      ditulis dalam bentuk lain). catatan: hal yang perlu diperiksa petugas; tglLain: tanggal lain di surat. */
  function pungutSuara(hasilMesin) {
    const bacaSemua = kedua => hasilMesin.map(h => ({ mesin: h.mesin, isi: bacaSurat(h.teks, kedua) })), biasa = bacaSemua(false);
    /* Bacaan kedua hanya bila semua mesin kosong; mesin yang rusak bacaannya tidak boleh mengalahkan yang membaca jelas. */
    const baca = biasa.some(b => b.isi.tenggatHari || b.isi.tenggatTgl) ? biasa : bacaSemua(true);
    const isian = {}, status = {}, calon = {};
    for (const k of KOLOM) {
      const urut = hitungSuara(baca, k);
      calon[k] = urut;
      isian[k] = urut.length ? urut[0].nilai : (k === 'nilaiTuntutan' || k === 'tenggatHari' ? 0 : '');
      status[k] = statusKolom(urut, baca.length);
    }
    const cocokTb = baca.some(b => b.isi.terbilangCocok && b.isi.nilaiTuntutan === isian.nilaiTuntutan);
    if (cocokTb && status.nilaiTuntutan !== 'beda') status.nilaiTuntutan = 'sepakat';
    utamakanJenisHari(isian, status, calon);
    tandaiTenggatLain(isian, status);
    return { isian, status, calon, terbilangCocok: cocokTb, mesin: baca.map(b => b.mesin), catatan: gabungCatatan(baca, b => b.isi.catatan), tenggat: gabungTenggat(baca), tglLain: gabungTanggal(baca, isian.tglSurat) };
  }
  /** Mesin yang tidak membaca jenis hari tidak boleh mengalahkan mesin yang membacanya. */
  function utamakanJenisHari(isian, status, calon) {
    const terbaca = calon.tenggatJenis.find(c => c.nilai !== 'tidak disebut');
    if (isian.tenggatJenis === 'tidak disebut' && terbaca) { isian.tenggatJenis = terbaca.nilai; status.tenggatJenis = 'beda'; }
  }
  function tandaiTenggatLain(isian, status) {
    if (!isian.tenggatHari && !isian.tenggatTgl) return;
    for (const k of ['tenggatHari', 'tenggatJenis', 'tenggatTgl']) if (status[k] === 'kosong') status[k] = 'lain';
  }
  /** Peringatan tenggat dari semua mesin beserta semua calonnya; bacaan yang berbeda antar-mesin juga diperingatkan. */
  function gabungTenggat(baca) {
    const beda = new Set(baca.map(b => [b.isi.tenggatHari, b.isi.tenggatJenis, b.isi.tenggatTgl].join('|'))).size > 1;
    return { periksa: [...(beda ? ['Mesin OCR membaca tenggat yang berbeda.'] : []), ...gabungCatatan(baca, b => b.isi.tenggatPeriksa)], lunak: gabungCatatan(baca, b => b.isi.tenggatLunak),
      calon: gabungCatatan(baca, b => b.isi.tenggatCalon.map(c => `“${c.kutipan}”${c.lampau ? ': surat terdahulu, kronologi, atau janji' : c.takDikenali ? ': tidak dikenali' : ''}`)) };
  }
  function gabungCatatan(baca, ambilBaris) {
    const m = new Map();
    for (const b of baca) for (const c of new Set(ambilBaris(b))) m.set(c, (m.get(c) || []).concat(b.mesin));
    return Array.from(m, ([c, mesin]) => (mesin.length < baca.length ? `${c} (${mesin.join(', ')})` : c));
  }
  function gabungTanggal(baca, terpilih) {
    const m = new Map();
    for (const b of baca) for (const x of b.isi.tglLain.concat(b.isi.tglSurat ? [{ tgl: b.isi.tglSurat, kutipan: '' }] : [])) if (x.tgl !== terpilih && !m.has(x.tgl)) m.set(x.tgl, x);
    return Array.from(m.values()).slice(0, 8);
  }
  function hitungSuara(baca, k) {
    const suara = new Map();
    for (const b of baca) {
      const v = b.isi[k];
      if (!v || (k === 'tingkat' && v === 'Lainnya')) continue;
      const kk = kunciBanding(v), s = suara.get(kk) || { nilai: v, mesin: [] };
      s.mesin.push(b.mesin); suara.set(kk, s);
    }
    return Array.from(suara.values()).sort((a, b) => b.mesin.length - a.mesin.length);
  }
  function statusKolom(urut, nMesin) {
    if (!urut.length) return 'kosong';
    if (urut.length > 1 && urut[0].mesin.length === urut[1].mesin.length) return 'beda';
    if (urut[0].mesin.length >= 2) return urut.length > 1 ? 'mayoritas' : 'sepakat';
    return nMesin > 1 && urut.length > 1 ? 'beda' : 'tunggal';
  }

  /* Tanda tenggat (P-0354) disimpan sebagai catatan baku di kolom verifikasi, tanpa kolom brankas baru. Netral = terisi otomatis dan belum dikonfirmasi; bukan peringatan. */
  const TANDA = { merah: 'Tenggat perlu diperiksa', lunak: 'Tenggat belum pasti', netral: D.TANDA_NETRAL };
  const tingkatTanda = c => Object.keys(TANDA).find(k => c.startsWith(TANDA[k] + ' ('));
  const tandaTenggat = (waktu, tingkat, alasan) => `${TANDA[tingkat]} (${waktu})${alasan ? ': ' + alasan : ''}`;
  const catatanVerif = v => String(v || '').split(' · ').filter(Boolean);
  /* Tanda hanya berlaku untuk tenggat bertanggal sama, atau untuk jumlah hari yang tanggalnya diisi petugas. Tanda lain tetap catatan biasa. */
  const tandaMilik = r => c => Boolean(tingkatTanda(c)) && (/\(\d+ hari\)/.test(c) || Boolean(r.tenggat && c.includes(`(${D.tglPanjang(r.tenggat)})`)));
  /** Tingkat tanda yang berlaku untuk tenggat perkara ini. */
  const statusTenggat = r => [...new Set(catatanVerif(r.verifikasi).filter(tandaMilik(r)).map(tingkatTanda))];
  const buangTandaTenggat = r => catatanVerif(r.verifikasi).filter(c => !tandaMilik(r)(c)).join(' · ');
  /** Satu golongan per perkara, yang terberat: merah > lunak (atau catatan lain) > netral; '' bila sudah terverifikasi. */
  function golonganVerif(r) {
    if (statusTenggat(r).includes('merah')) return 'merah';
    return D.tanpaTandaNetral(r.verifikasi) ? 'lunak' : r.verifikasi ? 'netral' : '';
  }
  const saringVerif = (r, pilih) => !pilih || (pilih === 'sudah' ? !r.verifikasi : pilih === 'perlu' ? Boolean(r.verifikasi) : golonganVerif(r) === pilih);
  /** Semua tanda di depan, supaya tidak terpotong oleh batas panjang kolom verifikasi. */
  function sisipTanda(verifikasi, tanda) {
    const semua = [...new Set([...tanda, ...catatanVerif(verifikasi)])];
    return [...semua.filter(tingkatTanda), ...semua.filter(c => !tingkatTanda(c))].join(' · ').slice(0, 4000);
  }
  /** Tanda dan catatan petugas dipisah supaya formulir ubah tidak bisa merusak tanda atau menelan catatan. */
  const pisahTanda = v => ({ tanda: catatanVerif(v).filter(tingkatTanda), catatan: catatanVerif(v).filter(c => !tingkatTanda(c)).join(' · ') });
  /** Isian formulir verifikasi yang masih sama dengan bacaan aplikasi. */
  const terisiOtomatis = (f, isian) => (f.tenggatTgl ? f.tenggatTgl === isian.tenggatTgl : Number(f.tenggatHari) === isian.tenggatHari);
  /** Tanda untuk tenggat yang disimpan; alasannya kalimat baku, tidak memuat kutipan surat. */
  function tandaUntuk(f, { isian, tenggat: { periksa, lunak } }, waktu) {
    const tanda = periksa.length ? [tandaTenggat(waktu, 'merah', periksa.join(' '))] : lunak.length ? [tandaTenggat(waktu, 'lunak', 'surat tidak menyebut jelas sejak kapan waktunya dihitung, atau memuat waktu lain')] : [];
    return terisiOtomatis(f, isian) ? [...tanda, tandaTenggat(waktu, 'netral')] : tanda;
  }

  return Object.freeze({ terbilang, nilai, bacaSurat, tetapkanTenggat, pungutSuara, tandaTenggat, tandaUntuk, statusTenggat, golonganVerif, saringVerif, buangTandaTenggat, pisahTanda, sisipTanda, KOLOM });
})();
