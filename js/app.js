/* Pengendali antarmuka Monitoring Somasi: kunci/buka brankas, navigasi, CRUD, impor, OCR, laporan. */
'use strict';
(function () {
  // Cegah halaman dibingkai situs lain (clickjacking). Server lokal juga mengirim frame-ancestors 'none'.
  if (window.top !== window.self) { document.documentElement.hidden = true; throw new Error('Dibingkai: dihentikan'); }
  const S = window.SIMPAN, K = window.KRIPTO;
  // Modul isi aplikasi dimuat setelah layar kunci tampil (saat kolom sandi difokus / formulir dikirim), agar layar kunci ringan.
  let D = window.DATA, T = window.TAMPIL, janjiModul = null;
  const MODUL = ['js/data.js', 'js/xlsx.js', 'js/ekspor-irl.js', 'js/ekstrak.js', 'js/ocr.js', 'js/drive.js', 'js/grafik.js', 'js/tampilan.js', 'js/arsip.js', 'js/panduan.js'];
  // Penanda versi dari situs publik (diisi alat/bangun_online.py) agar peramban tidak memakai JS lama dari cache.
  const VERSI = ((document.querySelector('meta[name="versi-aset"]') || {}).content || '').replace(/[^\w]/g, '');
  function muatSatu(src) {
    if (VERSI) src += '?v=' + VERSI;
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Gagal memuat ' + src)); document.head.appendChild(s); });
  }
  function muatModul() {
    if (window.DATA && window.TAMPIL) { D = window.DATA; T = window.TAMPIL; return Promise.resolve(); }
    return janjiModul || (janjiModul = (async () => { for (const m of MODUL) await muatSatu(m); D = window.DATA; T = window.TAMPIL; })()
      .catch(e => { janjiModul = null; throw e; }));
  }
  const $ = s => document.querySelector(s);
  const pasang = (el, html) => window.HTML_AMAN.pasang(el, html);
  const MENU = [['ringkasan', '◆', 'Ringkasan Eksekutif'], ['grafik', '▤', 'Grafik & Risiko'], ['daftar', '☰', 'Daftar Somasi'], ['lokasi', '⌖', 'Lokasi Tagihan'], ['jampel', '⛨', 'Jaminan Pelaksanaan'], ['ocr', '⎙', 'Impor Scan (OCR)'],
    ['impor', '⇪', 'Impor Excel & Cadangan'], ['laporan', '▣', 'Laporan Manajemen'], ['tata-kelola', '⚖', 'Tata Kelola & Jejak Audit'], ['pengaturan', '⚙', 'Pengaturan'],
    ['panduan', '?', 'Panduan']];
  const st = { oleh: '', filter: { cari: '', status: '', tingkat: '', proyek: '', verifikasi: '' }, urut: { kol: 'saldo', naik: false }, imporBaris: null, lembar: [], galatImpor: [], antrian: [], ocrJalan: false, ocr: null, idleT: 0, blob: [], pulih: null, idlePasang: false, fArsip: { lokasi: {}, jampel: {} }, batasArsip: 200, imporArsip: null };
  const data = () => S.sesi.data;
  const kini = () => D.hariIni();

  // ------------------------------------------------------------------ identitas organisasi
  /** Identitas dari brankas (setelah dibuka) atau js/identitas.js; diterapkan ke elemen [data-identitas]. */
  function terapkanIdentitas(id) {
    window.IDENTITAS_AKTIF = Object.freeze(Object.assign({}, window.IDENTITAS || {}, id || {}));
    const I = window.IDENTITAS_AKTIF;
    document.querySelectorAll('[data-identitas]').forEach(el => {
      if (el.dataset.asli === undefined) el.dataset.asli = el.textContent;
      el.textContent = I[el.dataset.identitas] || el.dataset.asli;
    });
    document.title = 'Monitoring Somasi' + (I.logo ? ' · ' + I.logo.toUpperCase() : '');
  }
  const labelUnit = () => data().pengaturan.unit || (window.IDENTITAS_AKTIF || {}).perusahaan || 'Pemantauan somasi';
  terapkanIdentitas();

  // Tema terang/gelap: vendor/desain/tema.js (kunci simpan 'ms-tema', tombol #btn-tema, pintasan Alt+Shift+T).

  // ------------------------------------------------------------------ layar kunci
  let modeBuat = false;
  function galatKunci(pesan) { const e = $('#kunci-galat'); e.textContent = pesan || ''; e.hidden = !pesan; }
  /** Mode online: tombol Google; form kata sandi muncul setelah masuk. -> boleh lanjut */
  async function siapkanCloud() {
    const cloud = window.CLOUD.aktif();
    $('#kunci-cloud').hidden = !cloud;
    if (!cloud) return true;
    try { await window.CLOUD.init(); } catch (e) { galatKunci('Layanan online tidak terjangkau: ' + (e.message || e)); }
    const masuk = window.CLOUD.masuk();
    $('#cloud-akun').textContent = masuk ? window.CLOUD.email() : 'Belum masuk';
    $('#form-kunci').hidden = !masuk;
    return masuk;
  }
  async function siapkanKunci() {
    try { await siapkanMode(); } finally { $('.kunci-kartu').classList.add('siap'); }
  }
  async function siapkanMode() {
    if (!(await siapkanCloud())) return;
    let ada = false;
    try { ada = await S.adaBrankas(); } catch (e) { galatKunci(e.message); }
    modeBuat = !ada;
    $('#kunci-judul').textContent = ada ? 'Buka brankas data' : 'Buat brankas data baru';
    $('#lbl-sandi2').hidden = ada; $('#sandi2').required = !ada;
    $('#lbl-nama').hidden = false;
    $('#btn-buka').textContent = ada ? 'Buka' : 'Buat brankas';
    try { $('#nama-pengguna').value = localStorage.getItem('ms-nama') || ''; } catch { /* abaikan */ }
    if (window.CLOUD.masuk()) $('#nama-pengguna').value = window.CLOUD.email();
    $('#sandi').autocomplete = ada ? 'current-password' : 'new-password';
  }
  $('#btn-google').addEventListener('click', async () => {
    const b = $('#btn-google');
    if (b.disabled) return;
    galatKunci(''); b.disabled = true;
    try { await window.CLOUD.masukGoogle(); await siapkanKunci(); } catch (e) { galatKunci(pesanLogin(e)); } finally { b.disabled = false; }
  });
  function pesanLogin(e) {
    const k = (e && e.code) || '';
    if (k === 'auth/popup-blocked') return 'Jendela login Google diblokir peramban. Izinkan pop-up untuk situs ini, lalu klik lagi.';
    if (k === 'auth/popup-closed-by-user' || k === 'auth/cancelled-popup-request') return 'Login dibatalkan. Klik "Masuk dengan Google" sekali lagi.';
    return (e && e.message) || String(e);
  }

  async function kirimKunci(ev) {
    ev.preventDefault(); galatKunci('');
    const sandi = $('#sandi').value, nama = $('#nama-pengguna').value.trim();
    if (!nama) return galatKunci('Isi nama Anda untuk jejak audit.');
    const tombol = $('#btn-buka'); tombol.disabled = true; tombol.textContent = 'Memproses…';
    try {
      await muatModul();
      if (modeBuat) await buat(sandi); else await S.bukaBrankas(sandi);
      st.oleh = nama;
      try { localStorage.setItem('ms-nama', window.CLOUD.masuk() ? '' : nama); } catch { /* abaikan */ }
      await catat('buka-brankas', '', 'Brankas dibuka');
      await simpanSekarang();
      await S.ingatKunci(window.CLOUD.uid(), nama);
      masukAplikasi();
    } catch (e) { galatKunci(e.message || String(e)); } finally {
      tombol.disabled = false; tombol.textContent = modeBuat ? 'Buat brankas' : 'Buka';
      $('#sandi').value = ''; $('#sandi2').value = '';
    }
  }
  async function buat(sandi) {
    const cek = K.cekSandi(sandi);
    if (!cek.sah) throw new Error('Kata sandi lemah: ' + cek.masalah.join('; ') + '.');
    if (sandi !== $('#sandi2').value) throw new Error('Kedua kata sandi tidak sama.');
    await S.buatBrankas(sandi, $('#nama-pengguna').value.trim());
  }
  $('#form-kunci').addEventListener('submit', kirimKunci);

  function masukAplikasi() {
    $('#layar-kunci').hidden = true; $('#app').hidden = false;
    pasang($('#nav'), MENU.map(([id, ik, l]) => `<li><a href="#${id}"><span aria-hidden="true">${ik}</span>${T.esc(l)}</a></li>`).join(''));
    $('#pil-mode').textContent = S.sesi.cloud ? 'Online · ' + window.CLOUD.email() : 'Perangkat ini';
    $('#pil-mode').className = 'pil ' + (S.sesi.cloud ? 'ok' : '');
    $('#btn-keluar-akun').hidden = !window.CLOUD.masuk();
    terapkanIdentitas(data().pengaturan.identitas);
    $('#unit-label').textContent = labelUnit();
    $('#menit-kunci').textContent = data().pengaturan.kunciMenit;
    infoSimpan('Terbuka · ' + data().somasi.length + ' somasi');
    if (S.sesi.mundur) alert(`PERINGATAN: versi data yang dibuka (versi ${S.sesi.rev}) LEBIH LAMA dari yang pernah dibuka di perangkat ini (versi ${S.sesi.mundur}). Kemungkinan data dipulihkan ke versi lama. Periksa jejak audit dan laporkan ke administrator.`);
    mulaiIdle();
    if (!location.hash || location.hash === '#') location.hash = '#ringkasan'; else tampil();
  }

  /** lupakan=false hanya untuk pagehide (refresh/tutup tab): data dihapus dari memori, kunci non-extractable tetap diingat. */
  function kunciSekarang(alasan, lupakan = true) {
    S.kunciSesi(lupakan); st.ocr = null; st.imporBaris = null; st.lembar = []; st.galatImpor = []; st.antrian = []; st.pulih = null; st.filter = { cari: '', status: '', tingkat: '', proyek: '', verifikasi: '' };
    clearTimeout(st.idleT);
    st.blob.forEach(u => URL.revokeObjectURL(u)); st.blob = [];
    if ($('#dlg').open) $('#dlg').close();
    ['#isi', '#dlg-isi', '#dlg-kaki', '#nav'].forEach(s => $(s).replaceChildren());
    $('#app').hidden = true; $('#layar-kunci').hidden = false;
    terapkanIdentitas();
    galatKunci(alasan || '');
    siapkanKunci();
    $('#sandi').focus();
  }
  $('#btn-kunci').addEventListener('click', () => kunciSekarang('Brankas dikunci.'));
  $('#btn-keluar-akun').addEventListener('click', async () => {
    await S.lupakanKunci();
    try { await window.CLOUD.keluar(); } catch { /* tetap dikunci */ }
    kunciSekarang('Anda sudah keluar dari akun.');
  });
  /** Saat halaman dimuat: buka ulang brankas dengan kunci yang diingat (tanpa kata sandi), lalu pantau pergantian akun. */
  async function mulai() {
    await siapkanKunci();
    if (window.CLOUD.aktif()) window.CLOUD.pantauAkun(() => { S.lupakanKunci(); if (S.sesi.kunci) kunciSekarang('Akun berubah atau keluar; brankas dikunci.'); });
    try {
      if (!(await S.adaIngat())) return;
      await muatModul();   // DATA dkk. dibutuhkan untuk menormalkan isi brankas
      const oleh = await S.pulihkanSesi(window.CLOUD.uid());
      if (!oleh) return;
      st.oleh = oleh;
      masukAplikasi();
    } catch (e) { S.kunciSesi(); galatKunci(e.message || String(e)); }
  }

  // Kunci otomatis saat tidak aktif: kunci & data dihapus dari memori.
  function mulaiIdle() {
    const reset = () => {
      clearTimeout(st.idleT);
      if (!S.sesi.kunci) return;
      S.sentuh();
      st.idleT = setTimeout(() => kunciSekarang('Dikunci otomatis karena tidak ada aktivitas.'), (data().pengaturan.kunciMenit || 10) * 60000);
    };
    if (!st.idlePasang) { ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(e => document.addEventListener(e, reset, { passive: true })); st.idlePasang = true; }
    reset();
  }

  // ------------------------------------------------------------------ simpan & jejak
  function infoSimpan(t, kelas) { const e = $('#info-simpan'); e.textContent = t; e.className = kelas || ''; }
  async function catat(aksi, id, ringkas) { await K.tambahJejak(data().jejak, { oleh: st.oleh, aksi, id, ringkas }); }
  async function simpanSekarang() {
    infoSimpan('Menyimpan…');
    try {
      await S.simpan(); infoSimpan('Tersimpan terenkripsi · ' + new Date().toLocaleTimeString('id-ID'));
      if (S.sesi.ukuran > 800000) infoSimpan('Tersimpan. PERHATIAN: ukuran brankas mendekati batas 950 KB — arsipkan somasi selesai ke cadangan.', 'galat');
    } catch (e) {
      infoSimpan('GAGAL menyimpan: ' + (e.message || e), 'galat');
      alert('Gagal menyimpan: ' + (e.message || e));
      throw e;
    }
  }

  // ------------------------------------------------------------------ navigasi
  window.addEventListener('hashchange', () => { if (S.sesi.kunci) tampil(); });
  $('#menu-btn').addEventListener('click', () => {
    const b = $('#samping').classList.toggle('buka');
    $('#menu-btn').setAttribute('aria-expanded', String(b));
  });
  // Menu samping (ponsel) dapat ditutup dengan Escape atau ketukan di luar panel (tombol Menu tertutup panelnya saat terbuka).
  function tutupMenuSamping(fokus) {
    if (!$('#samping').classList.contains('buka')) return;
    $('#samping').classList.remove('buka'); $('#menu-btn').setAttribute('aria-expanded', 'false');
    if (fokus) $('#menu-btn').focus();
  }
  // Saat sebuah <dialog> terbuka, Escape milik dialog itu (menutup dialog saja), bukan milik menu samping.
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) tutupMenuSamping(true); });
  document.addEventListener('click', e => { if (!e.target.closest('#samping, #menu-btn')) tutupMenuSamping(false); });

  const HALAMAN = {
    ringkasan: () => pasang($('#isi'), T.ringkasan(data(), kini()) + window.ARSIP.ringkasanHtml(data(), kini())),
    lokasi: () => halamanArsip('lokasi'),
    jampel: () => halamanArsip('jampel'),
    grafik: () => pasang($('#isi'), T.grafik()),
    daftar: () => { pasang($('#isi'), T.daftar(data(), st.filter)); isiTabel(); },
    impor: () => pasang($('#isi'), T.impor(window.DRIVE.tersedia())),
    ocr: async () => { halamanOcr({ ada: false }); const lap = await window.OCR.statusLaptop(); if (lap.ada && location.hash === '#ocr') halamanOcr(lap); },
    laporan: () => pasang($('#isi'), T.laporan(data(), kini(), data().pengaturan.unit, st.oleh)),
    panduan: () => pasang($('#isi'), window.PANDUAN.halaman()),
    'tata-kelola': async () => pasang($('#isi'), T.tataKelola(data(), await K.periksaJejak(data().jejak))),
    pengaturan: () => pasang($('#isi'), T.pengaturan(data().pengaturan, S.sesi.cloud ? 'Online: amplop terenkripsi disimpan di Firestore (dokumen brankas/utama, riwayat versi tak dapat diubah) dan salinan terenkripsi di perangkat ini.' : 'Perangkat ini: amplop terenkripsi disimpan di IndexedDB profil peramban ini. Unduh cadangan secara berkala.')),
  };
  async function tampil() {
    const [hal, id] = location.hash.slice(1).split('/');
    if (hal === 'somasi' && id) { location.replace('#daftar'); bukaDetail(id); return; }
    const fn = HALAMAN[hal] ? hal : 'ringkasan';
    aturTombolPanduan(fn);
    const m = MENU.find(x => x[0] === fn);
    $('#judul').textContent = m[2]; document.title = m[2] + ' · Monitoring Somasi';
    document.querySelectorAll('#nav a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + fn ? 'page' : 'false'));
    $('#samping').classList.remove('buka');
    await HALAMAN[fn]();
    pasangGrafik();
    const bagian = fn === 'panduan' && id && $('#pd-' + id);
    if (bagian) { bagian.scrollIntoView({ block: 'start' }); bagian.focus({ preventScroll: true }); } else $('#isi').focus({ preventScroll: true });
  }
  /** Tombol "? Panduan" di bilah atas membuka bagian panduan untuk halaman yang sedang dibuka. */
  function aturTombolPanduan(fn) {
    const b = $('#btn-panduan'), bag = window.PANDUAN.bagianUntuk(fn);
    b.hidden = fn === 'panduan';
    b.setAttribute('href', '#panduan' + (bag ? '/' + bag : ''));
  }

  function pasangGrafik() {
    const s = D.ringkasan(data().somasi, kini()), G = window.GRAFIK, rp = D.ringkas;
    const buat = {
      cincin: () => G.cincin([{ label: 'Telah dibayar', nilai: s.dibayar }, { label: 'Saldo terbuka', nilai: s.saldo }], { judul: 'Komposisi pembayaran', format: rp }),
      proyek5: () => G.batang(s.perProyek.slice(0, 5).map(x => ({ label: x.label, nilai: x.nilai, ket: x.n + ' somasi' })), { judul: 'Saldo terbuka per proyek', format: rp }),
      proyek: () => G.batang(s.perProyek.map(x => ({ label: x.label, nilai: x.nilai, ket: x.n + ' somasi' })), { judul: 'Saldo terbuka per proyek', format: rp }),
      tingkat: () => G.batang(s.perTingkat.map(x => ({ label: x.label, nilai: x.nilai, ket: x.n + ' somasi' })), { judul: 'Saldo terbuka per tingkat', format: rp, kelas: 'seri-2' }),
      status: () => G.batang(s.perStatus.filter(x => x.n).map(x => ({ label: x.label, nilai: x.n })), { judul: 'Jumlah somasi per status', kelas: 'seri-2' }),
      disposisi: () => G.batang(s.perDisposisi.map(x => ({ label: x.label, nilai: x.n })), { judul: 'Somasi aktif per disposisi', kelas: 'seri-2' }),
      bulan: () => G.kolom(s.perBulan, { judul: 'Somasi masuk per bulan' }),
      matriks: () => G.matriks(s.matriks, { judul: 'Matriks risiko somasi aktif' }),
    };
    document.querySelectorAll('[data-grafik]').forEach(el => { const f = buat[el.dataset.grafik]; if (f) el.replaceChildren(f()); });
  }

  // ------------------------------------------------------------------ daftar
  function cocokFilter(r) {
    const f = st.filter, q = f.cari.toLowerCase();
    if (f.status && r.status !== f.status) return false;
    if (f.tingkat && r.tingkat !== f.tingkat) return false;
    if (f.proyek && r.proyek !== f.proyek) return false;
    if (f.verifikasi && (f.verifikasi === 'perlu') !== !!r.verifikasi) return false;
    return !q || [r.rekanan, r.asalSurat, r.proyek, r.perihal, r.noSurat, r.noAgenda, r.pic].join(' ').toLowerCase().includes(q);
  }
  function nilaiUrut(r, k) {
    if (k === 'saldo') return D.saldoTerbuka(r);
    if (k === 'risiko') return D.aktif(r) ? D.risiko(r, kini()).skor : -1;
    return r[k];
  }
  function isiTabel() {
    const { kol, naik } = st.urut;
    const baris = data().somasi.filter(cocokFilter).sort((a, b) => {
      const x = nilaiUrut(a, kol), y = nilaiUrut(b, kol);
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'id');
      return naik ? c : -c;
    });
    const t = $('#tabel-daftar'); if (t) pasang(t, T.tabelDaftar(baris, st.urut, kini()));
  }
  document.addEventListener('input', e => {
    const m = { 'f-cari': 'cari', 'f-status': 'status', 'f-tingkat': 'tingkat', 'f-proyek': 'proyek', 'f-verifikasi': 'verifikasi' }[e.target.id];
    if (m) { st.filter[m] = e.target.value; isiTabel(); return; }
    const ka = e.target.dataset && e.target.dataset.saringArsip, jenis = location.hash.slice(1).split('/')[0];
    if (ka && st.fArsip[jenis]) { st.fArsip[jenis][ka] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; st.batasArsip = 200; isiTabelArsip(jenis); }
  });

  // ------------------------------------------------------------------ Lokasi Tagihan & Jampel
  const A = () => window.ARSIP;
  function halamanArsip(jenis) {
    st.batasArsip = 200;
    pasang($('#isi'), A().halaman(jenis, data(), st.fArsip[jenis], kini()));
    isiTabelArsip(jenis);
  }
  function isiTabelArsip(jenis) {
    const t = $('#tabel-arsip');
    if (t) pasang(t, A().tabel(jenis, A().saring(jenis, data()[jenis], st.fArsip[jenis], kini()), kini(), data().somasi, st.batasArsip));
  }
  const cariArsip = (jenis, id) => data()[jenis].find(x => x.id === id);
  const judulArsip = (jenis, r) => (jenis === 'lokasi' ? `Berkas ${r.noReg || ''} · ${r.rekanan}` : `Jaminan ${r.noFile || ''} · ${r.rekanan}`);
  function lihatArsip(jenis, id) {
    const r = cariArsip(jenis, id);
    if (!r) return;
    bukaDialog(judulArsip(jenis, r), A().detail(jenis, r, kini(), data().somasi),
      `<button type="button" class="btn" data-aksi="arsip-hapus" data-jenis="${jenis}" data-id="${T.esc(id)}">Hapus</button><button type="button" class="btn" data-aksi="tutup-dialog">Tutup</button><button type="button" class="btn utama-btn" data-aksi="arsip-ubah" data-jenis="${jenis}" data-id="${T.esc(id)}">Ubah</button>`);
  }
  function formArsip(jenis, id) {
    const r = id ? cariArsip(jenis, id) : null;
    bukaDialog(r ? 'Ubah ' + judulArsip(jenis, r) : (jenis === 'lokasi' ? 'Tambah berkas tagihan' : 'Tambah jaminan'), A().form(jenis, r),
      `<button type="button" class="btn" data-aksi="tutup-dialog">Batal</button><button type="button" class="btn utama-btn" data-aksi="arsip-simpan" data-jenis="${jenis}" data-id="${T.esc(id || '')}">Simpan</button>`);
  }
  async function simpanArsip(jenis, id) {
    const f = Object.fromEntries(new FormData($('#form-arsip')).entries());
    if (!(f.rekanan || '').trim()) { alert('Isi nama rekanan.'); return; }
    const lama = id ? cariArsip(jenis, id) : null, r = A().dariForm(jenis, lama, f, st.oleh);
    const alasan = (f['alasan-ubah'] || '').trim().slice(0, 200);
    const uraian = (lama ? (A().bedaForm(jenis, lama, r) || 'perubahan isian') : 'data baru') + (alasan ? ' · alasan: ' + alasan : '');
    if (lama) { r.riwayat.push({ tgl: D.hariIni(), uraian, oleh: st.oleh, lokasi: '' }); Object.assign(lama, r); } else data()[jenis].push(r);
    await catat(`${jenis}-${lama ? 'ubah' : 'tambah'}`, r.id, `${judulArsip(jenis, r)}: ${uraian}`);
    await simpanSekarang();
    dlg.close(); tampil();
  }
  async function hapusArsip(jenis, id) {
    const r = cariArsip(jenis, id);
    if (!r) return;
    const alasan = prompt(`Hapus ${judulArsip(jenis, r)}? Tulis alasan penghapusan (wajib, dicatat di jejak audit):`);
    if (!alasan || !alasan.trim()) return;
    data()[jenis] = data()[jenis].filter(x => x.id !== id);
    await catat(`${jenis}-hapus`, id, `${judulArsip(jenis, r)} dihapus. Alasan: ${alasan.trim().slice(0, 200)}`);
    await simpanSekarang();
    dlg.close(); tampil();
  }

  // ------------------------------------------------------------------ dialog somasi
  const dlg = $('#dlg');
  function bukaDialog(judul, isi, kaki) {
    $('#dlg-judul').textContent = judul; pasang($('#dlg-isi'), isi); pasang($('#dlg-kaki'), kaki);
    if (!dlg.open) dlg.showModal();
  }
  function bukaDetail(id) {
    const r = data().somasi.find(x => x.id === id);
    if (!r) return;
    bukaDialog(r.rekanan || r.asalSurat || 'Somasi', T.detail(r, kini()),
      `<button type="button" class="btn hapus" data-aksi="hapus" data-id="${T.esc(id)}">Hapus</button><span class="sp"></span><button type="button" class="btn" data-aksi="tutup-dialog">Tutup</button><button type="button" class="btn utama-btn" data-aksi="ubah" data-id="${T.esc(id)}">Ubah / tambah tindak lanjut</button>`);
  }
  function bukaForm(r) {
    bukaDialog(r ? 'Ubah somasi' : 'Somasi baru', T.formSomasi(r || D.normal({})),
      `<button type="button" class="btn" data-aksi="tutup-dialog">Batal</button><button type="button" class="btn utama-btn" data-aksi="simpan-somasi" data-id="${T.esc(r ? r.id : '')}">Simpan</button>`);
  }
  function bacaForm(form) {
    const f = Object.fromEntries(new FormData(form).entries());
    for (const k of ['nilaiTuntutan', 'dibayar', 'saldo']) f[k] = D.angka(f[k]);
    return f;
  }
  function beda(lama, baru) {
    return ['rekanan', 'proyek', 'tingkat', 'status', 'nilaiTuntutan', 'dibayar', 'saldo', 'disposisi', 'pic', 'tenggat', 'posisi', 'kemungkinan', 'dampak']
      .filter(k => String(lama[k]) !== String(baru[k])).map(k => `${k}: ${lama[k] || '-'} → ${baru[k] || '-'}`).join('; ');
  }
  function catatanDariForm(lama, f) {
    const tetap = lama ? { id: lama.id, dibuat: lama.dibuat, tindakLanjut: lama.tindakLanjut.slice() } : { id: '', dibuat: '', tindakLanjut: [] };
    const r = D.normal(Object.assign({}, lama || {}, f, tetap, { diubah: new Date().toISOString() }));
    if (lama) r.verifikasi = window.EKSTRAK.sisipTanda(r.verifikasi, window.EKSTRAK.pisahTanda(lama.verifikasi).tanda);
    if (f['tl-uraian']) r.tindakLanjut.push({ tgl: D.tglSah(f['tl-tgl']) ? f['tl-tgl'] : D.hariIni(), uraian: f['tl-uraian'].slice(0, 600), noSurat: (f['tl-no'] || '').slice(0, 120) });
    if (f['sl-tgl'] || f['sl-no']) tambahSuratLanjutan(r, f);
    return tenggatDiketik(lama, r);
  }
  /** Tenggat yang diketik sendiri tidak bertanda netral. */
  function tenggatDiketik(lama, r) {
    if (lama && lama.tenggat !== r.tenggat) r.verifikasi = D.tanpaTandaNetral(r.verifikasi);
    return r;
  }
  /** Surat lanjutan dari formulir: masuk riwayat surat; nilai yang berbeda ditandai perlu verifikasi (tidak menimpa). */
  function tambahSuratLanjutan(r, f) {
    const nilai = D.angka(f['sl-nilai']);
    D.gabungSurat(r, [{ tgl: f['sl-tgl'], noSurat: f['sl-no'], tingkat: f['sl-tingkat'], nilai, tenggat: f['sl-tenggat'], pengirim: r.asalSurat, sumber: 'dicatat manual' }]);
    if (nilai && r.nilaiTuntutan && Math.round(nilai) !== Math.round(r.nilaiTuntutan)) D.tambahVerifikasi(r, `nilai surat ${f['sl-tgl'] || 'lanjutan'} (${D.rupiah(nilai)}) berbeda dari nilai tuntutan tercatat (${D.rupiah(r.nilaiTuntutan)})`);
  }
  async function simpanSomasi(id) {
    const form = $('#form-somasi'), f = bacaForm(form);
    if (!f.rekanan && !f.asalSurat) { alert('Isi nama rekanan atau pengirim.'); return; }
    const lama = id ? data().somasi.find(x => x.id === id) : null;
    const r = catatanDariForm(lama, f);
    const ringkasUbah = lama ? (beda(lama, r) || 'perubahan isian') : 'somasi baru ' + r.tingkat + ' ' + D.rupiah(r.nilaiTuntutan);
    if (lama) Object.assign(lama, r); else data().somasi.push(r);
    const tl = f['tl-uraian'] ? ' · TL: ' + f['tl-uraian'] : '';
    await catat(lama ? 'ubah' : 'tambah', r.id, `${r.rekanan || r.asalSurat}: ${ringkasUbah}${tl}`);
    await simpanSekarang();
    dlg.close(); tampil();
  }
  async function hapusSomasi(id) {
    const r = data().somasi.find(x => x.id === id);
    if (!r) return;
    const alasan = prompt(`Hapus somasi ${r.rekanan || r.asalSurat}? Tulis alasan penghapusan (wajib, dicatat di jejak audit):`);
    if (!alasan || !alasan.trim()) return;
    data().somasi = data().somasi.filter(x => x.id !== id);
    await catat('hapus', id, `${r.rekanan || r.asalSurat} (${r.tingkat}, ${D.rupiah(r.nilaiTuntutan)}) dihapus. Alasan: ${alasan.trim().slice(0, 200)}`);
    await simpanSekarang();
    dlg.close(); tampil();
  }

  // ------------------------------------------------------------------ impor excel
  const MAKS_MASSAL = 25;
  /** Upload massal Excel: semua berkas digabung dalam SATU pratinjau (pencocokan antarbaris berlaku lintas berkas). */
  async function bacaExcel(daftar) {
    daftar = Array.from(daftar).slice(0, MAKS_MASSAL);
    pasang($('#impor-hasil'), `<p class="ms-pesan info" role="status">Membaca ${daftar.length} berkas…</p>`);
    const hanya = $('#hanya-somasi').checked;
    st.lembar = []; st.galatImpor = [];
    for (const berkas of daftar) {
      try { st.lembar.push(...await lembarDari(berkas, hanya)); } catch (e) { st.galatImpor.push(`${berkas.name}: ${e.message || e}`); }
    }
    // Lembar berkolom nilai (mis. PAPARAN DIREKSI) dipakai secara bawaan; register surat campuran tanpa nilai harus dipilih sendiri.
    if (st.lembar.length && !st.lembar.some(l => l.pakai)) st.lembar.forEach(l => { l.pakai = true; });
    tampilRencana();
  }
  async function lembarDari(berkas, hanya) {
    if (!/\.xlsx$/i.test(berkas.name)) throw new Error('bukan berkas .xlsx');
    const lembar = await window.XLSX_MINI.baca(await berkas.arrayBuffer());
    return lembar.map(l => {
      const sumber = `Excel: ${berkas.name} › ${l.nama}`, a = A().dariTabel(l.rows, sumber);
      // Register Lokasi Tagihan / Jampel dikenali dari judul kolomnya; selain itu dibaca sebagai data somasi.
      if (a) return { nama: `${berkas.name} › ${l.nama}`, catatan: [], arsip: a, adaNilai: true, pakai: true };
      return Object.assign({ nama: `${berkas.name} › ${l.nama}` }, D.dariTabel(l.rows, sumber, hanya));
    }).filter(l => l.catatan.length || (l.arsip && l.arsip.catatan.length)).map(l => Object.assign(l, { pakai: l.arsip ? true : l.adaNilai }));
  }
  function tampilRencana() {
    const salin = data().somasi.map(r => D.normal(JSON.parse(JSON.stringify(r)))), baris = [];
    for (const l of st.lembar.filter(x => x.pakai)) for (const r of l.catatan) baris.push(rencanaImpor(salin, r));
    st.imporBaris = baris;
    st.imporArsip = rencanaArsip();
    const galat = st.galatImpor.length ? `<p class="ms-pesan galat" role="alert">Dilewati: ${st.galatImpor.map(T.esc).join('; ')}</p>` : '';
    pasang($('#impor-hasil'), galat + (st.lembar.length ? A().pratinjauHtml(st.imporArsip) + T.pratinjauImpor(baris, st.lembar) : '<p class="ms-pesan galat" role="alert">Tidak ada baris yang dikenali. Pastikan ada judul kolom seperti “Nama Rekanan”/“Rekanan”, “Proyek”, “Nilai”.</p>'));
    const tombol = $('[data-aksi="impor-terapkan"]'), nArsip = Object.values(st.imporArsip).flat().filter(b => ['baru', 'isi', 'perbarui'].includes(b.aksi)).length;
    if (tombol && nArsip) { tombol.disabled = false; tombol.textContent = tombol.textContent.replace(/\d+ perubahan/, m => (parseInt(m, 10) + nArsip) + ' perubahan'); }
  }
  /** Rencana Lokasi/Jampel dari semua lembar terpilih (kembar lintas lembar/berkas ikut terdeteksi). */
  function rencanaArsip() {
    const per = { lokasi: [], jampel: [] };
    for (const l of st.lembar.filter(x => x.pakai && x.arsip)) per[l.arsip.jenis].push(...l.arsip.catatan);
    return { lokasi: A().rencana('lokasi', data().lokasi, per.lokasi), jampel: A().rencana('jampel', data().jampel, per.jampel) };
  }
  /** Satu entri jejak audit per jenis per impor (ribuan baris tidak dicatat satu per satu; riwayat per data tetap disimpan). */
  async function terapkanArsip() {
    const hasil = [];
    for (const [jenis, xs] of Object.entries(st.imporArsip || {})) {
      const n = { baru: 0, isi: 0, perbarui: 0 };
      for (const b of xs) { const a = A().terapkan(jenis, data()[jenis], b); if (a) n[a]++; }
      if (!n.baru && !n.isi && !n.perbarui) continue;
      const sumber = [...new Set(xs.map(b => b.r.sumber))].slice(0, 5).join('; ');
      await catat(`${jenis}-impor`, '', `${n.baru} baru, ${n.isi} dilengkapi, ${n.perbarui} diperbarui (riwayat disimpan) · ${sumber}`);
      hasil.push(jenis === 'lokasi' ? `${n.baru + n.isi + n.perbarui} berkas lokasi` : `${n.baru + n.isi + n.perbarui} jaminan`);
    }
    st.imporArsip = null;
    return hasil;
  }
  const salinan = r => D.normal(JSON.parse(JSON.stringify(r)));
  /** Rencana per baris dihitung terhadap salinan, agar baris kembar dalam satu berkas juga tergabung. */
  function rencanaImpor(salin, r) {
    const calon = D.calonPasangan(salin, r);
    if (calon.length !== 1) { salin.push(salinan(r)); return { aksi: 'baru', r, kolom: [], ragu: calon.length > 1 ? calon.map(x => x.rekanan) : null }; }
    const p = calon[0], beda = D.selisih(p, r), kolom = D.isiKosong(p, salinan(r));
    return { aksi: kolom.length ? 'isi' : 'sama', r, kolom, beda, idPasangan: p.id };
  }
  async function terapkanSatu(b, n) {
    if (b.aksi === 'baru') {
      const r = salinan(b.r);
      if (b.ragu) r.ket = [r.ket, `[Impor ${D.hariIni()}] mirip ${b.ragu.length} data lain (${b.ragu.join('; ')}); periksa kemungkinan duplikat.`].filter(Boolean).join(' · ');
      data().somasi.push(r); n.baru++;
      return catat('impor-baru', r.id, `${r.rekanan}: ${r.tingkat} ${D.rupiah(r.nilaiTuntutan)} · ${r.sumber}`);
    }
    const p = data().somasi.find(x => x.id === b.idPasangan);
    if (!p) return null;
    const k = D.isiKosong(p, salinan(b.r));
    if (b.beda && b.beda.length) {
      p.ket = [p.ket, `[Impor ${D.hariIni()}] selisih dengan ${b.r.sumber}: ${b.beda.join('; ')} (tidak ditimpa)`].filter(Boolean).join(' · ').slice(0, 2000);
      D.tambahVerifikasi(p, `selisih dengan sumber impor: ${b.beda.join('; ')}`);
      k.push('ket'); n.beda++;
    }
    if (!k.length) return null;
    n.isi++; p.diubah = new Date().toISOString();
    return catat('impor-lengkapi', p.id, `${p.rekanan}: ${k.join(', ')}${b.beda && b.beda.length ? ' · SELISIH ' + b.beda.join('; ') : ''} · ${b.r.sumber}`);
  }
  async function terapkanImpor() {
    const n = { baru: 0, isi: 0, beda: 0 };
    for (const b of st.imporBaris || []) await terapkanSatu(b, n);
    const arsip = await terapkanArsip();
    st.imporBaris = null; st.lembar = [];
    await simpanSekarang();
    pasang($('#impor-hasil'), `<p class="ms-pesan ok" role="status">Impor selesai: ${n.baru} somasi baru, ${n.isi} dilengkapi${n.beda ? `, ${n.beda} selisih dicatat di keterangan untuk diperiksa` : ''}${arsip.length ? '; ' + arsip.join(', ') + ' diimpor/diperbarui' : ''}.</p>`);
  }

  // ------------------------------------------------------------------ cadangan
  function unduh(nama, isi, jenis) {
    const url = URL.createObjectURL(new Blob([isi], { type: jenis }));
    const a = document.createElement('a'); a.href = url; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  async function cadangan() {
    const amplop = await S.ekspor();
    await catat('unduh-cadangan', '', 'Cadangan terenkripsi diunduh'); await simpanSekarang();
    unduh(`cadangan-monitoring-somasi-${D.hariIni()}.json`, JSON.stringify(amplop), 'application/json');
  }
  async function pulihkan(berkas) {
    try {
      if (berkas.size > 30 * 1024 * 1024) throw new Error('Berkas cadangan terlalu besar.');
      st.pulih = { amplop: JSON.parse(await berkas.text()), nama: berkas.name };
      bukaDialog('Pulihkan cadangan', `<form id="form-pulih" class="form" autocomplete="off"><p class="lebar ms-pesan galat">Pemulihan MENGGANTI seluruh data saat ini dengan isi cadangan <b>${T.esc(berkas.name)}</b>.</p>
        <label class="lebar">Kata sandi brankas saat cadangan dibuat<input type="password" name="sandi" required autocomplete="off"></label></form>`,
        '<button type="button" class="btn" data-aksi="tutup-dialog">Batal</button><button type="submit" form="form-pulih" class="btn utama-btn">Pulihkan</button>');
    } catch (e) { alert('Pemulihan gagal: ' + (e.message || e)); }
  }
  async function kirimPulih(ev) {
    ev.preventDefault();
    const sandi = new FormData(ev.target).get('sandi'), p = st.pulih;
    try {
      await S.pulihkan(p.amplop, sandi);
      await catat('pulihkan-cadangan', '', `Dipulihkan dari ${p.nama}`); await simpanSekarang();
      st.pulih = null; dlg.close(); alert('Cadangan dipulihkan.'); location.hash = '#ringkasan';
    } catch (e) { alert('Pemulihan gagal: ' + (e.message || e)); }
  }

  // ------------------------------------------------------------------ OCR
  // Upload massal OCR: berkas masuk antrean, dibaca satu per satu di latar, lalu diverifikasi manusia SATU PER SATU.
  function kabarOcr(t, kelas) {
    const el = $('#ocr-kabar');
    if (el) pasang(el, t ? (kelas ? `<p class="ms-pesan ${kelas}" role="alert">${T.esc(t)}</p>` : `<p>${T.esc(t)}</p><div class="kemajuan" aria-busy="true"><i></i></div>`) : '');
  }
  function renderAntrian() {
    const el = $('#ocr-antrian');
    if (!el) return;
    el.hidden = !st.antrian.length;
    pasang(el, st.antrian.length ? T.antrian(st.antrian, !!st.ocr) : '');
  }
  function halamanOcr(lap) {
    pasang($('#isi'), T.ocr(lap, window.DRIVE.tersedia()));
    renderAntrian();
    if (st.ocr) tampilVerifikasi(st.ocr.item);
  }
  function tambahAntrian(berkas) {
    const sisa = MAKS_MASSAL - st.antrian.filter(x => !['tersimpan', 'dilewati', 'gagal'].includes(x.status)).length;
    const masuk = Array.from(berkas).slice(0, Math.max(0, sisa));
    masuk.forEach(b => st.antrian.push({ id: D.idBaru(), nama: b.name, berkas: b, status: 'menunggu', h: null, galat: '' }));
    if (berkas.length > masuk.length) kabarOcr(`Antrean penuh: ${berkas.length - masuk.length} berkas tidak dimasukkan (maks. ${MAKS_MASSAL} sekaligus).`, 'galat');
    renderAntrian();
    prosesAntrian();
  }
  async function prosesAntrian() {
    if (st.ocrJalan) return;
    st.ocrJalan = true;
    try {
      for (let x = st.antrian.find(a => a.status === 'menunggu'); x; x = st.antrian.find(a => a.status === 'menunggu')) {
        x.status = 'dibaca'; renderAntrian();
        try { x.h = await window.OCR.baca(x.berkas, t => kabarOcr(`${x.nama}: ${t}`)); x.status = 'siap'; } catch (e) { x.status = 'gagal'; x.galat = e.message || String(e); }
        if (!S.sesi.kunci) return;   // brankas dikunci saat OCR berjalan: antrean sudah dikosongkan
        renderAntrian();
        if (!st.ocr) tampilBerikut();
      }
    } finally { st.ocrJalan = false; if (!st.ocr) kabarOcr(''); }
  }
  function tampilBerikut() {
    const x = st.antrian.find(a => a.status === 'siap');
    if (x) tampilVerifikasi(x);
    else if (!st.antrian.some(a => ['menunggu', 'dibaca'].includes(a.status))) renderAntrian();
  }
  async function tampilVerifikasi(x) {
    if (!x || !$('#ocr-hasil')) return;
    st.ocr = { h: x.h, berkas: x.berkas, item: x };
    x.status = 'verifikasi';
    kabarOcr(`Verifikasi: ${x.nama}. Periksa setiap isian terhadap dokumen di sebelah kiri.`, 'info');
    pasang($('#ocr-hasil'), T.hasilOcr(x.h, x.nama));
    renderAntrian();
    try { await pratinjau(x.berkas); } catch { /* pratinjau gagal tidak menghalangi verifikasi */ }
  }
  function lewatiOcr() {
    if (st.ocr && st.ocr.item) st.ocr.item.status = 'dilewati';
    st.ocr = null; pasang($('#ocr-hasil'), ''); kabarOcr('');
    tampilBerikut(); renderAntrian();
  }
  async function tandaiTerverifikasi(b) {
    const r = data().somasi.find(x => x.id === b.dataset.id);
    if (!r || !confirm(`Tandai data ${r.rekanan || r.asalSurat} sudah dicocokkan dengan dokumen asli?`)) return;
    const catatan = r.verifikasi;
    r.verifikasi = ''; r.diubah = new Date().toISOString();
    await catat('verifikasi-selesai', r.id, `${r.rekanan || r.asalSurat}: diverifikasi oleh ${st.oleh}. Catatan sebelumnya: ${catatan}`);
    await simpanSekarang();
    bukaDetail(r.id); if (location.hash === '#daftar') isiTabel();
  }
  /** Hanya tanda tenggat yang dihapus; catatan verifikasi lain tetap (P-0354). */
  async function tenggatCocok(b) {
    const r = data().somasi.find(x => x.id === b.dataset.id);
    if (!r) return;
    const waktu = r.tenggat ? D.tglPanjang(r.tenggat) : '(tanggal belum diisi)';
    if (!confirm(`Tenggat ${waktu} sudah dicocokkan dengan surat aslinya?`)) return;
    r.verifikasi = window.EKSTRAK.buangTandaTenggat(r); r.diubah = new Date().toISOString();
    await catat('tenggat-dicocokkan', r.id, `${r.rekanan || r.asalSurat}: tenggat ${waktu} dicocokkan dengan surat oleh ${st.oleh}`);
    await simpanSekarang();
    bukaDetail(r.id); if (location.hash === '#daftar') isiTabel();
  }
  /** Tombol Google Drive: token diminta langsung di dalam klik (jendela izin Google), lalu Picker, lalu unduh. */
  function ambilDrive(jenis) {
    const kabar = jenis === 'excel' ? t => pasang($('#impor-hasil'), t ? `<p class="ms-pesan info" role="status">${T.esc(t)}</p>` : '') : t => kabarOcr(t);
    return window.DRIVE.ambil(jenis, kabar).then(berkas => {
      if (!berkas.length) { kabar(''); return null; }
      return jenis === 'excel' ? bacaExcel(berkas) : tambahAntrian(berkas);
    }).catch(e => {
      const pesan = /popup-blocked/.test(e && e.code) ? 'Jendela izin Google diblokir. Izinkan pop-up untuk situs ini.' : (e && e.message) || String(e);
      if (jenis === 'excel') pasang($('#impor-hasil'), `<p class="ms-pesan galat" role="alert">Google Drive: ${T.esc(pesan)}</p>`); else kabarOcr('Google Drive: ' + pesan, 'galat');
    });
  }
  async function pratinjau(berkas) {
    const tempat = $('#ocr-pratinjau');
    if (!/\.pdf$/i.test(berkas.name)) {
      const img = new Image(), u = URL.createObjectURL(berkas); st.blob.push(u); img.alt = 'Scan ' + berkas.name; img.src = u; tempat.replaceChildren(img); return;
    }
    const lib = await window.OCR.pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await berkas.arrayBuffer()), isEvalSupported: false, enableXfa: false }).promise;
    for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
      const hal = await doc.getPage(i), v1 = hal.getViewport({ scale: 1 }), vp = hal.getViewport({ scale: Math.min(1.6, 2400 / Math.max(v1.width, v1.height)) }), c = document.createElement('canvas');
      c.width = vp.width; c.height = vp.height; c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Halaman ${i}`);
      await hal.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      tempat.append(c);
    }
  }
  /** Tenggat dari aplikasi bertanda sampai petugas mencocokkannya; tanda netral hanya bila tenggat perkara memang dari surat ini (P-0354). */
  function tandaiTenggat(tujuan, tg, f, suara) {
    const E = window.EKSTRAK, waktu = tg.tenggat ? D.tglPanjang(tg.tenggat) : tg.uraian && `${Number(f.tenggatHari)} hari`, sama = tujuan.tenggat === tg.tenggat;
    if (!waktu) return;
    const tanda = E.tandaUntuk(f, suara, waktu);
    tujuan.verifikasi = sama ? E.sisipTanda(D.tanpaTandaNetral(tujuan.verifikasi), tanda) : E.sisipTanda(tujuan.verifikasi, catatanSaja(tanda));
  }
  const catatanSaja = tanda => tanda.filter(c => D.tanpaTandaNetral(c));
  const jejakTenggat = ({ periksa, lunak, calon }) => (periksa.length ? `; tenggat berperingatan (${calon.length} calon)` : lunak.length ? '; tenggat belum pasti' : '');
  async function simpanOcr(ev) {
    ev.preventDefault();
    if (!$('#ocr-setuju').checked) { alert('Centang pernyataan verifikasi terlebih dahulu.'); return; }
    const f = Object.fromEntries(new FormData($('#form-ocr')).entries()), h = st.ocr.h;
    const tg = window.EKSTRAK.tetapkanTenggat({ hari: Number(f.tenggatHari), jenis: f.tenggatJenis, tgl: f.tenggatTgl, tglTerima: f.tglTerima });
    if (!tg.tenggat && !confirm(`Simpan tanpa tenggat? ${tg.verifikasi}. Peringatan lewat tenggat tidak akan menyala sampai tanggalnya diisi; perkara ditandai perlu verifikasi.`)) return;
    const tidakSepakat = Object.entries(h.suara.status).filter(([, v]) => !['sepakat', 'mayoritas', 'lain'].includes(v)).map(([k]) => k);
    const r = D.normal({ rekanan: f.rekanan, noSurat: f.noSurat, tglSurat: f.tglSurat, tglTerima: f.tglTerima, perihal: f.perihal, proyek: f.proyek, tingkat: f.tingkat,
      nilaiTuntutan: D.angka(f.nilaiTuntutan), tenggat: tg.tenggat, verifikasi: tg.verifikasi, sumber: `OCR ${h.jalur}: ${st.ocr.berkas.name} · sha256 ${h.sha256}`,
      tindakLanjut: [{ tgl: f.tglTerima, uraian: 'Somasi diterima dan dicatat dari scan (OCR terverifikasi manusia)' + (tg.uraian ? '; ' + tg.uraian : ''), noSurat: f.noSurat }] });
    const tujuan = simpanSuratOcr(r);
    tandaiTenggat(tujuan, tg, f, h.suara);
    st.ocr.item.status = 'tersimpan'; st.ocr.item.idSomasi = tujuan.id; st.ocr.item.berkas = null; st.ocr.item.h = null;
    await catat(tujuan === r ? 'tambah-ocr' : 'ocr-surat-lanjutan', tujuan.id, `${r.rekanan}: ${r.tingkat} ${D.rupiah(r.nilaiTuntutan)} dari scan ${st.ocr.berkas.name}; diverifikasi ${st.oleh}; mesin: ${h.suara.mesin.join(', ')}${jejakTenggat(h.suara.tenggat)}${tidakSepakat.length ? '; dikoreksi/diperiksa manual: ' + tidakSepakat.join(', ') : ''}`);
    await simpanSekarang();
    st.ocr = null; pasang($('#ocr-hasil'), '');
    if (st.antrian.some(a => ['siap', 'menunggu', 'dibaca'].includes(a.status))) { tampilBerikut(); renderAntrian(); return; }
    location.hash = '#somasi/' + tujuan.id;
  }
  /** Tenggat surat yang digabung tidak boleh hilang diam-diam: mengisi yang kosong, atau ditandai bila berbeda (P-0339). */
  function satukanTenggat(p, r) {
    if (!r.tenggat || p.tenggat === r.tenggat) return;
    if (!p.tenggat) { p.tenggat = r.tenggat; return; }
    D.tambahVerifikasi(p, `tenggat surat ${r.noSurat || 'baru'} (${D.tglPanjang(r.tenggat)}) berbeda dari tenggat tercatat (${D.tglPanjang(p.tenggat)})`);
  }
  /** Surat hasil OCR: bila sudah ada perkara untuk utang yang sama (satu pasangan pasti), digabung sebagai surat lanjutan. */
  function simpanSuratOcr(r) {
    const p = D.cariPasangan(data().somasi, r);
    if (!p) { data().somasi.push(r); return r; }
    D.gabungSurat(p, r.surat);
    p.tindakLanjut.push(...r.tindakLanjut);
    if (r.verifikasi) D.tambahVerifikasi(p, r.verifikasi);
    satukanTenggat(p, r);
    if (r.nilaiTuntutan && p.nilaiTuntutan && Math.round(r.nilaiTuntutan) !== Math.round(p.nilaiTuntutan)) {
      D.tambahVerifikasi(p, `nilai surat ${r.tglSurat || 'baru'} (${D.rupiah(r.nilaiTuntutan)}) berbeda dari nilai tuntutan tercatat (${D.rupiah(p.nilaiTuntutan)})`);
    }
    p.diubah = new Date().toISOString();
    return p;
  }

  // ------------------------------------------------------------------ pengaturan
  async function simpanAtur(ev) {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target).entries()), p = data().pengaturan;
    p.unit = String(f.unit || '').slice(0, 120); p.kunciMenit = [5, 10, 15, 30].includes(Number(f.kunciMenit)) ? Number(f.kunciMenit) : 10;
    p.identitas = { perusahaan: String(f.perusahaan || '').slice(0, 120), logo: String(f.logo || '').slice(0, 6), tagline: String(f.tagline || '').slice(0, 80), pedoman: String(f.pedoman || '').slice(0, 160) };
    await catat('pengaturan', '', `Unit: ${p.unit || '-'}; kunci otomatis ${p.kunciMenit} menit; identitas: ${p.identitas.perusahaan || '-'}`); await simpanSekarang();
    terapkanIdentitas(p.identitas); $('#unit-label').textContent = labelUnit(); $('#menit-kunci').textContent = p.kunciMenit;
    alert('Pengaturan disimpan.');
  }
  async function gantiSandi(ev) {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target).entries()), cek = K.cekSandi(f.baru);
    try {
      if (!cek.sah) throw new Error('Kata sandi baru lemah: ' + cek.masalah.join('; '));
      if (f.baru !== f.baru2) throw new Error('Kata sandi baru tidak sama.');
      await catat('ganti-sandi', '', 'Kata sandi brankas diganti (garam baru, enkripsi ulang)');
      await S.gantiSandi(f.lama, f.baru);
      ev.target.reset(); alert('Kata sandi diganti. Sampaikan ke anggota lain lewat jalur aman.');
    } catch (e) { alert(e.message || e); }
  }

  // ------------------------------------------------------------------ delegasi peristiwa
  const AKSI = {
    'tutup-dialog': () => dlg.close(), tambah: () => bukaForm(null), csv: unduhCSV, irl: bukaEksporIrl, 'irl-unduh': unduhIrl,
    ubah: b => { const r = data().somasi.find(x => x.id === b.dataset.id); if (r) bukaForm(r); },
    'simpan-somasi': b => simpanSomasi(b.dataset.id), hapus: b => hapusSomasi(b.dataset.id),
    'impor-terapkan': terapkanImpor, 'impor-batal': () => { st.imporBaris = null; st.imporArsip = null; st.lembar = []; pasang($('#impor-hasil'), ''); },
    'arsip-lihat': b => lihatArsip(b.dataset.jenis, b.dataset.id), 'arsip-ubah': b => formArsip(b.dataset.jenis, b.dataset.id),
    'arsip-tambah': b => formArsip(b.dataset.jenis, ''), 'arsip-simpan': b => simpanArsip(b.dataset.jenis, b.dataset.id),
    'arsip-hapus': b => hapusArsip(b.dataset.jenis, b.dataset.id),
    'arsip-lagi': () => { st.batasArsip += 200; isiTabelArsip(location.hash.slice(1).split('/')[0]); },
    cadangan, cetak: () => window.print(), 'ocr-batal': lewatiOcr, 'ocr-tgl': b => { $('#o-tglSurat').value = b.dataset.v; },
    'tandai-terverifikasi': tandaiTerverifikasi, 'tenggat-cocok': tenggatCocok,
    // Buka/tutup nomor rekening pada tabel rincian ini saja; tidak disimpan (render ulang/kunci = tersamar lagi).
    rekening: b => {
      const r = data().somasi.find(x => x.id === b.dataset.id), wadah = b.closest('[data-rincian]');
      if (!r || !wadah) return;
      const tmp = document.createElement('div');
      pasang(tmp, T.rincian(r, b.getAttribute('aria-pressed') !== 'true', true));   // bagian tetap terbuka saat tombol dipakai
      const baru = tmp.firstElementChild;
      wadah.replaceWith(baru);
      baru.querySelector('[data-aksi="rekening"]').focus();
    },
    'drive-excel': () => ambilDrive('excel'), 'drive-scan': () => ambilDrive('scan'),
    'antrian-verifikasi': b => { if (!st.ocr) tampilVerifikasi(st.antrian.find(x => x.id === b.dataset.id)); },
    'antrian-bersihkan': () => { st.antrian = st.antrian.filter(x => !['tersimpan', 'dilewati', 'gagal'].includes(x.status)); renderAntrian(); },
  };
  async function unduhCSV() {
    if (!confirm('CSV berisi data RAHASIA tanpa enkripsi. Simpan hanya di lokasi yang aman. Lanjutkan?')) return;
    await catat('ekspor-csv', '', 'Daftar somasi diekspor ke CSV (tanpa enkripsi)'); await simpanSekarang();
    unduh(`monitoring-somasi-${D.hariIni()}.csv`, D.keCSV(data().somasi.filter(cocokFilter)), 'text/csv;charset=utf-8');
  }
  /** Ekspor Excel susunan IRL: rekening tersamar kecuali dinyalakan di dialog ini; pilihannya tidak disimpan. */
  function bukaEksporIrl() {
    const n = data().somasi.filter(cocokFilter).length;
    bukaDialog('Unduh Excel (susunan IRL)', T.eksporIrl(n), T.kakiEksporIrl(n));
  }
  async function unduhIrl() {
    const daftar = data().somasi.filter(cocokFilter), rekening = $('#irl-rekening').checked, tanggal = D.hariIni();
    const isi = window.EKSPOR_IRL.buat(daftar, { rekening, tanggal });
    await catat('ekspor-excel-irl', '', `${daftar.length} perkara diekspor ke Excel susunan IRL (tanpa enkripsi, nomor rekening ${rekening ? 'LENGKAP' : 'tersamar'})`); await simpanSekarang();
    unduh(`irl-somasi-${tanggal}-rekening-${rekening ? 'lengkap' : 'tersamar'}.xlsx`, isi, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    dlg.close();
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-aksi]'), u = e.target.closest('[data-urut]');
    if (b && AKSI[b.dataset.aksi]) { e.preventDefault(); Promise.resolve(AKSI[b.dataset.aksi](b)).catch(x => alert(x.message || x)); }
    if (u) { st.urut = { kol: u.dataset.urut, naik: st.urut.kol === u.dataset.urut ? !st.urut.naik : false }; isiTabel(); }
  });
  document.addEventListener('change', e => {
    if (e.target.classList.contains('pilih-lembar')) { st.lembar[Number(e.target.dataset.i)].pakai = e.target.checked; tampilRencana(); return; }
    const daftar = Array.from((e.target.files) || []);
    if (!daftar.length) return;
    if (e.target.id === 'berkas-xlsx') bacaExcel(daftar);
    else if (e.target.id === 'berkas-cadangan') pulihkan(daftar[0]);
    else if (e.target.id === 'berkas-scan') tambahAntrian(daftar);
    e.target.value = '';
  });
  document.addEventListener('submit', e => {
    const h = { 'form-ocr': simpanOcr, 'form-atur': simpanAtur, 'form-sandi': gantiSandi, 'form-pulih': kirimPulih }[e.target.id];
    if (h) Promise.resolve(h(e)).catch(x => alert(x.message || x));
  });
  // Seret-lepas ke panel upload: berkas diproses sama seperti tombol "Pilih dari perangkat".
  ['dragenter', 'dragover'].forEach(ev => document.addEventListener(ev, e => {
    const z = e.target.closest && e.target.closest('.unggah');
    if (!z) return;
    e.preventDefault(); z.classList.add('seret');
  }));
  document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('.unggah'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('seret'); });
  document.addEventListener('drop', e => {
    const z = e.target.closest && e.target.closest('.unggah');
    if (!z) return;
    e.preventDefault(); z.classList.remove('seret');
    const daftar = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (daftar.length) (z.dataset.unggah === 'excel' ? bacaExcel : tambahAntrian)(daftar);
  });
  window.addEventListener('pagehide', () => { if (S.sesi.kunci) kunciSekarang('Brankas dikunci saat halaman ditutup.', false); });
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });

  ['focusin', 'pointerdown'].forEach(e => $('#form-kunci').addEventListener(e, () => { muatModul().catch(() => {}); }, { once: true }));
  // Server laptop berhenti sendiri setelah 15 menit tanpa permintaan; selama jendela aplikasi terbuka, kirim detak
  // status tiap 5 menit agar server baru berhenti setelah jendela ditutup (aturan bersama no. 10).
  function mulaiDetakLaptop() {
    const token = (document.querySelector('meta[name="ocr-token"]') || {}).content || '';
    if (!token || !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return;
    setInterval(() => { fetch('/api/ocr/status', { headers: { 'X-OCR-Token': token }, cache: 'no-store' }).catch(() => {}); }, 5 * 60000);
  }
  mulaiDetakLaptop();
  mulai();
})();
