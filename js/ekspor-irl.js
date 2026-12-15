/* Ekspor Excel susunan IRL (P-0247): lembar "Ringkas per Perkara" (satu baris per perkara), "Rincian IRL" (per invoice/surat,
   36 kolom asli dengan urutan asli), dan "Keterangan". Dibuat di peramban dari brankas yang terbuka; tidak ada yang dikirim.
   Sel hanya diisi dari data yang benar-benar ada; tidak ada nilai yang ditebak atau disalin dari perkara lain.
   Penulis .xlsx tanpa pustaka: ZIP tanpa kompresi + teks inline (Excel tidak pernah menghitungnya sebagai rumus). */
'use strict';
window.EKSPOR_IRL = (function () {
  const D = window.DATA;
  const KOLOM = ['No', 'Vendor', 'Tujuan', 'Nomor invoice', 'Tanggal Invoice', 'Bank Distribution', 'Bank pembayaran yang diajukan',
    'Rekening pembayaran yang diajukan', 'Nilai invoice (Rp penuh)', 'Pengajuan pembayaran (Rp penuh)', 'Realisasi Bayar (Rp)', 'Tanggal Realisasi Bayar',
    'Berita Acara Pekerjaan', 'Catatan', 'Departemen', 'Wil Ops Keu', 'No Proyek', 'Proyek', 'No. File Surat (DATA)', 'No. Surat Vendor', 'Tgl. Surat',
    'Tgl. Terima Surat', 'Asal Surat', 'Perihal', 'Dossier', 'O/T/D', 'Tindak Lanjut (DATA)', 'Jumlah Surat Vendor (DATA)', 'Basis Pengajuan',
    'Sisa Hutang Vendor per Dokumen (Rp)', 'Proyek per Dokumen Drive', 'Sumber Dokumen Drive 1', 'Sumber Dokumen Drive 2', 'Status Data', 'Flag Verifikasi',
    'Surat Folder 2 terkait (No. File)'];
  const UANG = new Set(['Nilai invoice (Rp penuh)', 'Pengajuan pembayaran (Rp penuh)', 'Realisasi Bayar (Rp)', 'Sisa Hutang Vendor per Dokumen (Rp)',
    'Nilai tuntutan (aplikasi, Rp)', 'Telah dibayar (aplikasi, Rp)', 'Saldo terbuka (aplikasi, Rp)']);
  const TANGGAL = new Set(['Tanggal Invoice', 'Tanggal Realisasi Bayar', 'Tgl. Surat', 'Tgl. Terima Surat', 'Tenggat tanggapan (aplikasi)']);
  // Saldo per vendor/dokumen yang bisa berulang di tiap invoice: di lembar Ringkas didaftar, TIDAK dijumlahkan.
  const TANPA_JUMLAH = new Set(['Sisa Hutang Vendor per Dokumen (Rp)']);
  const REKENING = 'Rekening pembayaran yang diajukan';
  // Kolom tambahan diletakkan SETELAH 36 kolom IRL, supaya susunan aslinya tidak bergeser.
  const TAMBAHAN_RINGKAS = ['Tingkat (aplikasi)', 'Status (aplikasi)', 'Tenggat tanggapan (aplikasi)', 'Nilai tuntutan (aplikasi, Rp)',
    'Telah dibayar (aplikasi, Rp)', 'Saldo terbuka (aplikasi, Rp)', 'Jumlah baris rincian', 'Sel nilai berupa teks (tidak dijumlahkan)'];
  const TAMBAHAN_RINCI = ['No perkara di lembar Ringkas', 'Asal baris'];
  const MAKS_SEL = 32767, PEMISAH = ' ; ';

  const teks = v => (v === null || v === undefined ? '' : String(v).trim());
  const kunci = h => teks(h).toLowerCase().replace(/\s+/g, ' ');
  const kunciNo = s => teks(s).toLowerCase().replace(/\s+/g, '');   // tanda baca dipertahankan: 1/11 bukan 11/1
  const INDEKS = new Map(KOLOM.map((k, i) => [kunci(k), i]));

  // ------------------------------------------------------------------ jenis sel: number | {tgl: 'yyyy-mm-dd'} | string
  const BULAN = 'jan(?:uari|uary)?|feb(?:ruari|ruary)?|mar(?:et|ch)?|apr(?:il)?|mei|may|jun[ei]?|jul[iy]?|agu(?:stus)?|agt|aug(?:ust)?|sep(?:t|tember)?|o[kc]t(?:ober)?|nov(?:ember)?|de[sc](?:ember)?';
  const TGL_SAJA = new RegExp(`^(\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[\\s\\-/.]+(?:${BULAN})\\.?[\\s\\-/.]+\\d{4}|\\d{1,2}[/-]\\d{1,2}[/-]\\d{4})$`, 'i');
  /** Teks uang -> angka hanya bila bentuknya pasti (1.500.000,50 / 1,500,000.50 / 1500000 / Rp …,-). Selain itu null = tetap teks. */
  function uangPasti(v) {
    const t = teks(v).replace(/^rp\.?\s*/i, '').replace(/\s*,-+$/, '');
    if (/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(t)) return Number(t.replace(/\./g, '').replace(',', '.'));
    if (/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(t)) return Number(t.replace(/,/g, ''));
    return null;
  }
  function selTanggal(v) {
    const t = typeof v === 'number' || TGL_SAJA.test(teks(v)) ? D.tglExcel(v) : '';
    return D.tglSah(t) && t >= '1900-03-01' ? { tgl: t } : null;
  }
  function sel(kol, v) {
    if (teks(v) === '') return '';
    if (kol === REKENING) return teks(v);   // selalu teks: angka > 15 digit dibulatkan Excel
    const tgl = TANGGAL.has(kol) && selTanggal(v);
    if (tgl) return tgl;
    if (typeof v === 'number') return v;
    const uang = UANG.has(kol) ? uangPasti(v) : null;
    return uang === null ? teks(v) : uang;
  }
  const tglPendek = t => t.split('-').reverse().join('-');
  const tampil = v => (v && v.tgl ? tglPendek(v.tgl) : teks(v));

  // ------------------------------------------------------------------ baris rincian
  /** Satu baris register sumber -> 36 sel; kolom di luar susunan IRL (dan judul kembar yang isinya berbeda) dicatat di `asing`.
      null = bukan baris IRL. */
  function dariRincian(x, asing) {
    const b = KOLOM.map(() => '');
    for (const [k, v] of Object.entries(x)) {
      const i = INDEKS.get(kunci(k)), isi = i === undefined ? teks(v) : sel(KOLOM[i], v);
      if (isi === '') continue;
      if (i !== undefined && b[i] === '') b[i] = isi;
      else if (i === undefined || tampil(b[i]) !== tampil(isi)) asing.add(teks(k));
    }
    return b.some(v => v !== '') ? b : null;
  }
  const susun = o => KOLOM.map(k => sel(k, o[k]));
  const dariSurat = (r, s) => ({ 'Vendor': r.rekanan, 'Proyek': r.proyek, 'No. Surat Vendor': s.noSurat, 'Tgl. Surat': s.tgl, 'Asal Surat': s.pengirim });
  /** Isian yang berlaku untuk perkara (bukan per surat): hanya di satu baris, supaya jumlah tidak berlipat. */
  const dariPerkara = r => ({ 'No. File Surat (DATA)': r.noAgenda, 'Tgl. Terima Surat': r.tglTerima, 'Perihal': r.perihal, 'Catatan': r.ket, 'Flag Verifikasi': r.verifikasi,
    'Realisasi Bayar (Rp)': r.dibayar || '', 'Tindak Lanjut (DATA)': r.tindakLanjut.map(t => [t.tgl && tglPendek(t.tgl), t.noSurat, t.uraian].filter(Boolean).join(' ')).join(PEMISAH) });
  const I_NO = KOLOM.indexOf('No. Surat Vendor'), I_TGL = KOLOM.indexOf('Tgl. Surat'), I_ASAL = KOLOM.indexOf('Asal Surat');
  /** Surat dianggap sudah tercantum hanya bila nomornya sama dan tanggalnya tidak bertentangan; ragu = tetap ditampilkan. */
  function suratSama(b, s) {
    const tgl = b[I_TGL].tgl, beda = (x, y) => !!x && !!y && x !== y;
    if (s.noSurat) return tampil(b[I_NO]).split(/[;,|\n]/).map(kunciNo).includes(kunciNo(s.noSurat)) && !beda(tgl, s.tgl);
    return !!s.tgl && tgl === s.tgl && !beda(kunciNo(b[I_ASAL]), kunciNo(s.pengirim));
  }
  const sudahAda = (baris, s) => baris.some(b => suratSama(b, s));
  /** Surat yang belum tercantum di baris IRL. Baris IRL tanpa tanggal hanya mewakili satu surat per nomor. */
  function suratBelumAda(irl, surat) {
    const dipakai = new Set();
    return surat.filter(s => {
      const i = irl.findIndex((b, n) => suratSama(b, s) && !dipakai.has(n + '|' + kunciNo(s.noSurat)));
      if (i >= 0 && !irl[i][I_TGL].tgl) dipakai.add(i + '|' + kunciNo(s.noSurat));
      return i < 0;
    });
  }
  function rincianPerkara(r, asing) {
    const irl = (r.rincian || []).map(x => dariRincian(x, asing)).filter(Boolean);
    const utama = { noSurat: r.noSurat, tgl: r.tglSurat, pengirim: r.asalSurat }, umum = dariPerkara(r);
    if (irl.length) delete umum['Realisasi Bayar (Rp)'];   // sudah ada di baris IRL; nilai perkara tampil di kolom "aplikasi"
    const surat = suratBelumAda(irl, r.surat || []);
    const iUtama = surat.findIndex(s => kunciNo(s.noSurat) === kunciNo(r.noSurat) && s.tgl === r.tglSurat);
    const baris = irl.map(b => ({ b, asal: 'Rincian IRL' })).concat(surat.map((s, i) => ({ asal: 'Surat di aplikasi',
      b: susun(i === iUtama ? { ...dariSurat(r, { ...s, pengirim: r.asalSurat || s.pengirim }), ...umum } : dariSurat(r, s)) })));
    return iUtama >= 0 ? baris : baris.concat(barisCatatan(r, umum, !baris.length || !!(r.noSurat || r.tglSurat) && !sudahAda(irl, utama) ? utama : null));
  }
  /** Isian perkara yang belum punya baris (surat utama dikoreksi, semua surat sudah di baris IRL, atau tanpa surat) -> baris sendiri. */
  function barisCatatan(r, umum, surat) {
    if (!surat && Object.values(umum).every(v => teks(v) === '')) return [];
    return [{ asal: 'Catatan perkara', b: susun({ ...dariSurat(r, surat || {}), ...umum }) }];
  }

  // ------------------------------------------------------------------ baris ringkas
  const jumlah = a => Math.round(a.reduce((s, n) => s + n, 0) * 100) / 100;
  /** Nilai satu kolom dari beberapa baris: uang dijumlahkan, lainnya nilai berbeda didaftar. */
  function padatkan(kol, nilai) {
    const isi = (kol === REKENING ? nilai.flatMap(v => teks(v).split(/\s*[;,|\n]\s*/)) : nilai).filter(v => v !== '');
    if (UANG.has(kol) && !TANPA_JUMLAH.has(kol)) { const n = isi.filter(v => typeof v === 'number'); if (n.length) return jumlah(n); }
    const beda = [...new Map(isi.map(v => [tampil(v), v])).values()], tulis = v => (UANG.has(kol) && typeof v === 'number' ? v.toLocaleString('id-ID') : tampil(v));
    return beda.length <= 1 ? (beda[0] === undefined ? '' : beda[0]) : beda.map(tulis).join(PEMISAH);
  }
  const selTeksUang = baris => baris.reduce((s, b) => s + KOLOM.filter((k, i) => UANG.has(k) && typeof b[i] === 'string' && b[i] !== '').length, 0);
  function barisRingkas(r, no, rinci, samar) {
    const b = KOLOM.map((k, i) => (i === 0 ? no : padatkan(k, rinci.map(x => x.b[i]))));
    for (const [k, v] of [['Vendor', r.rekanan], ['Proyek', r.proyek]]) { const i = KOLOM.indexOf(k); if (b[i] === '') b[i] = samar(k, v); }   // dari catatan perkara itu sendiri
    const adaNilai = r.nilaiTuntutan || r.saldo || r.dibayar;
    return b.concat([r.tingkat, r.status, sel('Tenggat tanggapan (aplikasi)', r.tenggat), r.nilaiTuntutan || '', r.dibayar || '', adaNilai ? D.saldoTerbuka(r) : '', rinci.length, selTeksUang(rinci.map(x => x.b)) || '']);
  }

  // ------------------------------------------------------------------ penyamaran rekening
  // Kolom nomor dokumen, tanggal, dan uang: hanya nomor rekening yang dikenal, atau bila selnya sendiri menyebut rekening.
  const KETAT = new Set(['No', 'Nomor invoice', 'No Proyek', 'No. File Surat (DATA)', 'No. Surat Vendor', 'Berita Acara Pekerjaan', 'Dossier', 'Jumlah Surat Vendor (DATA)',
    'Sumber Dokumen Drive 1', 'Sumber Dokumen Drive 2', 'Surat Folder 2 terkait (No. File)', ...UANG, ...TANGGAL]);
  const DERET = /(?<![\d•])\d(?:[\s./\u2010-\u2014\u2212-]{0,3}\d)+/g;
  // Bukan rekening: nilai Rp, tanggal, angka berpemisah ribuan.
  const BUKAN = /\brp\.?\s*-?\d[\d.,]*|(?<!\d)(?:(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|1[0-2])[-/.](?:\d{4}|\d\d)|\d{4}[-/.]\d{1,2}[-/.]\d{1,2})(?!\d)|(?<![\d.])\d{1,3}(?:\.\d{3})+(?:,\d+)?(?![\d.])/gi;
  const KATA_REK = /\b(?:no\.?\s?)?rek(?!an|ap|o)|\ba\/c\b|\bacc(?:ount|t)?\b|\bva\b/i, KATA_BANK = /\b(?:bank|bca|bni|bri|btn|bsi|mandiri|cimb|permata|danamon|transfer|trf)\b/i;
  const TGL_RAPAT = /^(?:19|20)\d\d(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])$/, TAHUN = /(?:^|\D)(?:19|20)\d\d(?:\D|$)/;
  const digit = s => s.replace(/\D/g, ''), ekor = s => '••••' + digit(s).slice(-4), tanpaNol = n => n.replace(/^0+/, '');
  /** Nomor di kolom rekening semua baris yang diekspor (>= 8 digit, bukan tanggal), tanpa nol di depan. */
  function nomorDikenal(baris) {
    const kenal = new Set(), iRek = KOLOM.indexOf(REKENING);
    const catat = t => { const n = digit(t); if (n.length >= 8 && !TGL_RAPAT.test(n)) kenal.add(tanpaNol(n)); };
    for (const b of baris) for (const m of tampil(b[iRek]).replace(BUKAN, '|').matchAll(DERET)) {
      const bagian = m[0].split(/\s+/).filter(x => digit(x).length >= 8);
      (bagian.length ? bagian : [m[0]]).concat(m[0].match(/\d{8,}/g) || []).forEach(catat);
    }
    // Nomor berpemisah titik ribuan (555.000.111.222) ikut dikenal; tanggal tidak.
    for (const b of baris) for (const m of tampil(b[iRek]).matchAll(/(?<![\d.])\d{1,3}(?:\.\d{3}){2,}(?![\d.])/g)) catat(m[0]);
    return kenal;
  }
  /** Samarkan nomor dikenal di dalam satu deret angka, apa pun pemisahnya. Waktu linear: hanya panjang yang dikenal yang dicoba. */
  function samarDikenal(m, kenal, panjang) {
    const pos = [...m.matchAll(/\d+/g)].map(x => [x.index, x.index + x[0].length]), n = digit(m), batas = [0];
    for (const [a, z] of pos) batas.push(batas[batas.length - 1] + z - a);
    const akhir = new Map(batas.map((b, i) => [b, i]));
    let keluar = '', sampai = 0;
    for (let i = 0; i < pos.length; i++) {
      const nol = (/^0*/.exec(n.slice(batas[i], batas[i] + 4)) || [''])[0].length;
      const p = panjang.find(x => akhir.has(batas[i] + nol + x) && kenal.has(n.substr(batas[i] + nol, x)));
      if (p === undefined) continue;
      const j = akhir.get(batas[i] + nol + p) - 1;
      keluar += m.slice(sampai, pos[i][0]) + ekor(n.substr(batas[i] + nol, p)); sampai = pos[j][1]; i = j;
    }
    return keluar + m.slice(sampai);
  }
  /** Deret angka yang tampak seperti nomor rekening (9+ digit; 7+ bila selnya menyebut rekening/bank). */
  function samarDugaan(m, kata) {
    const kira = x => digit(x).length, dokumen = x => TGL_RAPAT.test(digit(x)) || (!kata && x.includes('/') && TAHUN.test(x));
    const perBagian = min => m.replace(/\S+/g, x => (kira(x) >= min && !dokumen(x) ? ekor(x) : x));
    if (m.split(/\s+/).some(x => kira(x) >= 9)) return perBagian(kata ? 7 : 9);
    if (kira(m) >= 9 && (kata || (kira(m) <= 18 && !TAHUN.test(m)))) return ekor(m);
    return kata ? perBagian(7) : m;
  }
  function samarBebas(t, kata) {
    let keluar = '', sampai = 0;
    const biasa = x => x.replace(DERET, m => samarDugaan(m, kata));
    for (const m of t.matchAll(BUKAN)) {
      const depan = t.slice(sampai, m.index), rekening = /^\d{1,3}(?:\.\d{3}){2,}$/.test(m[0]) && /\brek(?!an|ap|o)[^\d\n]{0,20}$/i.test(depan);
      keluar += biasa(depan) + (rekening ? ekor(m[0]) : m[0]); sampai = m.index + m[0].length;
    }
    return keluar + biasa(t.slice(sampai));
  }
  /** -> fungsi (kolom, nilai): kolom rekening, nomor yang dikenal di sel lain, dan dugaan nomor rekening di teks bebas. */
  function buatPenyamar(baris) {
    const bebas = kol => !KETAT.has(kol), apaAdanya = (kol, v) => v === '' || !!v.tgl || (typeof v === 'number' && UANG.has(kol));
    const kenal = nomorDikenal(baris), panjang = [...new Set([...kenal].map(n => n.length))].sort((a, b) => b - a);
    return (kol, v) => {
      if (apaAdanya(kol, v)) return v;
      if (kol === REKENING) return D.samarkan(kol, v);
      const asli = teks(v), kata = KATA_REK.test(asli) || ((bebas(kol) || UANG.has(kol)) && KATA_BANK.test(asli));
      let s = asli.replace(DERET, m => samarDikenal(m, kenal, panjang));
      if (kata || bebas(kol)) s = samarBebas(s, kata);
      return s === asli ? v : s;
    };
  }

  // ------------------------------------------------------------------ XML lembar
  const GAYA = { biasa: 0, judul: 1, teks: 2, petik: 3, uang: 4, tanggal: 5, bulat: 6, angka: 7, label: 8 };
  const BERPETIK = [GAYA.petik];
  // Diawali = + - @ (boleh didahului spasi/tab): diberi quotePrefix supaya tetap teks walau selnya diedit lagi di Excel.
  const BAHAYA = /^\s*[=+\-@]/;
  const STYLES = '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy"/></numFmts>'
    + '<fonts count="3"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3864"/></patternFill></fill></fills>'
    + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="9">'
    + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
    + '<xf numFmtId="49" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>'
    + ['49', '49" quotePrefix="1', '3', '164', '1', '0'].map(n => `<xf numFmtId="${n}" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`).join('')
    + '<xf numFmtId="49" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>'
    + '</cellXfs></styleSheet>';

  function huruf(i) { let s = ''; for (let n = i + 1; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }
  /** Teks sah untuk XML & Excel: karakter kendali dan surrogate yatim dibuang, pola _xHHHH_ dilindungi, panjang dibatasi. */
  function xmlTeks(v, potong) {
    // eslint-disable-next-line no-control-regex
    let s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
      .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_');
    if (s.length > MAKS_SEL) s = s.slice(0, MAKS_SEL - potong.length).replace(/[\uD800-\uDBFF]$/, '') + potong;
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  const serial = t => Math.round(Date.parse(t + 'T00:00:00Z') / 86400000) + 25569;
  function xmlSel(ref, kol, v, gaya, potong = ' … (dipotong: batas isi sel Excel)') {
    if (v === '') return `<c r="${ref}" s="${GAYA.teks}"/>`;
    if (v.tgl) return `<c r="${ref}" s="${GAYA.tanggal}"><v>${serial(v.tgl)}</v></c>`;
    if (typeof v === 'number') return `<c r="${ref}" s="${UANG.has(kol) ? GAYA.uang : Number.isInteger(v) ? GAYA.bulat : GAYA.angka}"><v>${v}</v></c>`;
    const s = gaya !== undefined ? gaya : BAHAYA.test(v) ? GAYA.petik : GAYA.teks;
    return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xmlTeks(v, potong)}</t></is></c>`;
  }
  function lebar(kol, nilai) {
    if (UANG.has(kol)) return 18;
    if (kol === 'No') return 6;
    const p = nilai.reduce((m, v) => Math.max(m, Math.min(45, tampil(v).length + 2)), 0);
    return Math.max(TANGGAL.has(kol) ? 13 : 14, p);
  }
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const KEPALA_KAKI = '<headerFooter><oddHeader>&amp;L&amp;"Calibri,Bold"RAHASIA&amp;C&amp;A</oddHeader><oddFooter>&amp;LBerkas tidak terenkripsi&amp;RHalaman &amp;P dari &amp;N</oddFooter></headerFooter>';
  function xmlTabel(judul, baris, potong) {
    const akhir = huruf(judul.length - 1) + (baris.length + 1);
    const kolom = judul.map((k, i) => `<col min="${i + 1}" max="${i + 1}" width="${lebar(k, baris.map(b => b[i]))}" customWidth="1"/>`).join('');
    const isi = baris.map((b, n) => `<row r="${n + 2}">${b.map((v, i) => xmlSel(huruf(i) + (n + 2), judul[i], v, undefined, potong)).join('')}</row>`).join('');
    return `<worksheet ${NS}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${akhir}"/>`
      + '<sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C2" sqref="C2"/></sheetView></sheetViews>'
      + `<sheetFormatPr defaultRowHeight="13.5"/><cols>${kolom}</cols><sheetData><row r="1" ht="42" customHeight="1">${judul.map((k, i) => xmlSel(huruf(i) + '1', '', k, GAYA.judul)).join('')}</row>${isi}</sheetData>`
      + `<autoFilter ref="A1:${akhir}"/><pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="8" orientation="landscape" fitToWidth="3" fitToHeight="0"/>${KEPALA_KAKI}</worksheet>`;
  }
  function xmlKeterangan(baris) {
    const isi = baris.map(([a, b], n) => `<row r="${n + 1}">${xmlSel('A' + (n + 1), '', a, GAYA.label)}${xmlSel('B' + (n + 1), b && b.uang !== undefined ? 'Realisasi Bayar (Rp)' : '', b && b.uang !== undefined ? b.uang : b)}</row>`).join('');
    return `<worksheet ${NS}><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="13.5"/><cols><col min="1" max="1" width="48" customWidth="1"/><col min="2" max="2" width="90" customWidth="1"/></cols><sheetData>${isi}</sheetData>`
      + `<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>${KEPALA_KAKI}</worksheet>`;
  }

  // ------------------------------------------------------------------ ZIP tanpa kompresi
  const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
  function crc32(d) { let c = 0xFFFFFFFF; for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(berkas) {
    const enc = new TextEncoder(), bagian = [], pusat = []; let posisi = 0;
    const kepala = (tanda, kolom) => { const b = new Uint8Array(kolom.reduce((s, [u]) => s + u, 4)), v = new DataView(b.buffer); v.setUint32(0, tanda, true); let o = 4;
      for (const [u, n] of kolom) { if (u === 2) v.setUint16(o, n, true); else v.setUint32(o, n, true); o += u; } return b; };
    for (const [nama, xml] of berkas) {
      const n = enc.encode(nama), d = enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + xml), c = crc32(d);
      // versi, bendera UTF-8, metode 0, jam, tanggal (1-1-2026), crc, ukuran zip, ukuran asli, panjang nama, ekstra
      const umum = [[2, 20], [2, 0x0800], [2, 0], [2, 0], [2, 0x5C21], [4, c], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
      bagian.push(kepala(0x04034b50, umum), n, d);
      pusat.push(kepala(0x02014b50, [[2, 20], ...umum, [2, 0], [2, 0], [2, 0], [4, 0], [4, posisi]]), n);
      posisi += 30 + n.length + d.length;
    }
    const uk = pusat.reduce((s, b) => s + b.length, 0);
    const semua = [...bagian, ...pusat, kepala(0x06054b50, [[2, 0], [2, 0], [2, berkas.length], [2, berkas.length], [4, uk], [4, posisi], [2, 0]])];
    const keluar = new Uint8Array(semua.reduce((s, b) => s + b.length, 0)); let o = 0;
    for (const b of semua) { keluar.set(b, o); o += b.length; }
    return keluar;
  }

  // ------------------------------------------------------------------ buku kerja
  const LEMBAR = ['Ringkas per Perkara', 'Rincian IRL', 'Keterangan'];
  function buku(isiLembar) {
    const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
    const JENIS = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    return zip([
      ['[Content_Types].xml', `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${JENIS}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${JENIS}styles+xml"/>${LEMBAR.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${JENIS}worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<workbook ${NS} xmlns:r="${REL}"><sheets>${LEMBAR.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${[0, 1].map(i => `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${LEMBAR[i]}'!$A:$B,'${LEMBAR[i]}'!$1:$1</definedName>`).join('')}</definedNames></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PKG}/relationships">${LEMBAR.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId9" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...isiLembar.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
    ]);
  }

  function keterangan(daftar, rinci, ringkas, asing, opsi) {
    const uang = KOLOM.filter(k => UANG.has(k) && !TANPA_JUMLAH.has(k)), i = k => KOLOM.indexOf(k), angkaDi = (rows, k) => jumlah(rows.map(b => b[i(k)]).filter(v => typeof v === 'number'));
    const kosong = KOLOM.filter((_, n) => rinci.every(b => b[n] === ''));
    return [
      ['RAHASIA', 'Berkas ini tidak terenkripsi. Simpan hanya di lokasi yang aman.'],
      ['Tanggal ekspor', { tgl: opsi.tanggal || D.hariIni() }],
      ['Nomor rekening', opsi.rekening ? 'LENGKAP: pengguna memilih menampilkan nomor rekening penuh' : 'TERSAMAR: 4 digit terakhir. Nomor rekening di teks bebas (catatan, perihal, tindak lanjut) disamarkan otomatis, sehingga nomor dokumen atau nilai panjang tanpa pemisah bisa ikut tersamar; periksa sebelum berkas dibagikan.'],
      ['Jumlah perkara', daftar.length], ['Jumlah baris rincian', rinci.length],
      ...uang.flatMap(k => [[`Jumlah ${k}, lembar Ringkas`, { uang: angkaDi(ringkas, k) }], [`Jumlah ${k}, lembar Rincian`, { uang: angkaDi(rinci, k) }]]),
      ['Sel nilai berupa teks (tidak ikut dijumlahkan)', selTeksUang(rinci)],
      ['Kolom kosong (tidak ada datanya untuk perkara di berkas ini)', kosong.join(PEMISAH) || 'tidak ada'],
      ['Kolom sumber di luar susunan IRL (tidak dimuat)', [...asing].join(PEMISAH) || 'tidak ada'],
      ['Cara membaca', 'Lembar Ringkas: satu baris per perkara; kolom uang adalah jumlah rinciannya (kecuali Sisa Hutang Vendor per Dokumen, yang didaftar karena bisa berulang di tiap invoice), kolom lain mendaftar nilai yang berbeda. Kolom berlabel "aplikasi" berasal dari catatan perkara. Lembar Rincian: satu baris per invoice atau surat, 36 kolom IRL dengan urutan aslinya. Baris "Surat di aplikasi" dan "Catatan perkara" berasal dari catatan aplikasi. Sel kosong berarti aplikasi tidak punya isian yang artinya sama.'],
    ];
  }

  /** Daftar perkara -> berkas .xlsx (Uint8Array). opsi: {rekening: true = nomor lengkap, tanggal: 'yyyy-mm-dd'} */
  function buat(daftar, opsi = {}) {
    const asing = new Set(), rinci = [], ringkas = [], isi = daftar.map(r => rincianPerkara(r, asing));
    // Disamarkan per sel SEBELUM diringkas, supaya kedua lembar memuat teks yang sama.
    const samar = opsi.rekening === true ? (_, v) => v : buatPenyamar(isi.flat().map(x => x.b));
    daftar.forEach((r, n) => {
      const baris = isi[n].map(x => ({ asal: x.asal, b: x.b.map((v, i) => samar(KOLOM[i], v)) }));
      ringkas.push(barisRingkas(r, n + 1, baris, samar));
      for (const x of baris) rinci.push(x.b.concat([n + 1, x.asal]));
    });
    const ket = keterangan(daftar, rinci, ringkas, new Set([...asing].map(k => samar('', k))), opsi);
    return buku([xmlTabel(KOLOM.concat(TAMBAHAN_RINGKAS), ringkas, ' … (dipotong, lihat lembar Rincian)'), xmlTabel(KOLOM.concat(TAMBAHAN_RINCI), rinci), xmlKeterangan(ket)]);
  }
  return Object.freeze({ KOLOM, BERPETIK, buat });
})();
