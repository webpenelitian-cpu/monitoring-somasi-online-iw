/* Mesin OCR peramban berbasis PaddleOCR PP-OCRv4 (deteksi DB + pengenalan CTC, Apache-2.0) lewat ONNX Runtime Web
   1.31.1 (MIT): CPU (WASM); WebGPU hanya bila sakelarnya dinyalakan (lihat pakaiGpu). Semua berkas (pustaka, model, kamus) disajikan dari folder
   vendor situs ini sendiri dan hashnya tercatat di vendor/SHA256SUMS; dokumen TIDAK pernah dikirim ke luar perangkat.
   Hasilnya ikut diadu dengan Tesseract.js oleh EKSTRAK.pungutSuara; manusia tetap wajib memverifikasi. */
'use strict';
self.OCR_PADDLE = (function () {
  // Di worker (js/ocr-paddle.js) alamat relatif dihitung dari folder js/, jadi vendor/ dirujuk dari akar situs.
  const DASAR = new URL(typeof document === 'undefined' ? '../vendor/' : 'vendor/', location.href).href, MAKS_SISI = 2000, MIN_SISI = 736, TINGGI_REC = 48, LEBAR_REC_MAKS = 1600;

  // ------------------------------------------------------------------ bagian murni (diuji tanpa model)
  const kali32 = v => Math.max(32, Math.round(v / 32) * 32);
  /** Ukuran masukan deteksi: sisi terpanjang ≤ 2000, sisi terpendek ≥ 736 (seperti RapidOCR), kelipatan 32. */
  function ukuranDet(w, h) {
    let s = Math.min(1, MAKS_SISI / Math.max(w, h));
    if (Math.min(w, h) * s < MIN_SISI) s = MIN_SISI / Math.min(w, h);
    const W = kali32(w * s), H = kali32(h * s);
    return { w: W, h: H, sx: W / w, sy: H / h };
  }
  /** Satu komponen terhubung (4-tetangga) mulai dari piksel p. -> {x0,y0,x1,y1,jumlah,n} */
  const tetangga = (q, x, y, W, H) => [x > 0 ? q - 1 : -1, x < W - 1 ? q + 1 : -1, y > 0 ? q - W : -1, y < H - 1 ? q + W : -1];
  function perluas(b, x, y) { b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); }
  function komponen(peta, mask, W, H, p, tumpuk) {
    const b = { x0: W, y0: H, x1: 0, y1: 0, jumlah: 0, n: 0 };
    tumpuk.length = 0; tumpuk.push(p); mask[p] = 0;
    while (tumpuk.length) {
      const q = tumpuk.pop(), x = q % W, y = (q - x) / W;
      b.jumlah += peta[q]; b.n++; perluas(b, x, y);
      for (const r of tetangga(q, x, y, W, H)) if (r >= 0 && mask[r]) { mask[r] = 0; tumpuk.push(r); }
    }
    b.x1++; b.y1++;
    return b;
  }
  /** Kotak teks dari peta probabilitas DB: ambang -> komponen -> skor rata-rata -> diperlebar (unclip). Urut atas-bawah. */
  function kotakDariPeta(peta, W, H, o) {
    const mask = new Uint8Array(W * H), tumpuk = [], out = [];
    for (let i = 0; i < mask.length; i++) mask[i] = peta[i] > o.ambang ? 1 : 0;
    for (let p = 0; p < mask.length; p++) {
      if (!mask[p]) continue;
      const b = komponen(peta, mask, W, H, p, tumpuk), w = b.x1 - b.x0, h = b.y1 - b.y0;
      if (Math.min(w, h) < 3 || b.jumlah / b.n < o.ambangKotak) continue;
      const d = (w * h * o.rasioUnclip) / (2 * (w + h));
      out.push({ x0: Math.max(0, b.x0 - d), y0: Math.max(0, b.y0 - d), x1: Math.min(W, b.x1 + d), y1: Math.min(H, b.y1 + d), skor: b.jumlah / b.n });
    }
    return out.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  }
  /** Dekode CTC rakus: indeks 0 = blank, 1..n = kamus, n+1 = spasi; ulangan berturut-turut digabung. */
  function dekodeCTC(logit, T, C, kamus) {
    let teks = '', jumlah = 0, n = 0, sebelum = -1;
    for (let t = 0; t < T; t++) {
      let maks = -Infinity, idx = 0;
      for (let c = 0; c < C; c++) { const v = logit[t * C + c]; if (v > maks) { maks = v; idx = c; } }
      if (idx !== 0 && idx !== sebelum) { teks += idx <= kamus.length ? kamus[idx - 1] : ' '; jumlah += maks; n++; }
      sebelum = idx;
    }
    return { teks, skor: n ? jumlah / n : 0 };
  }
  /** Kotak bertext -> baris: tumpang-tindih vertikal ≥ 50% = satu baris; kiri ke kanan; baris atas ke bawah. */
  function susunBaris(kotak) {
    const baris = [];
    for (const k of [...kotak].sort((a, b) => a.y0 - b.y0)) {
      const tinggi = k.y1 - k.y0;
      const b = baris.find(x => Math.min(x.y1, k.y1) - Math.max(x.y0, k.y0) >= 0.5 * Math.min(tinggi, x.y1 - x.y0));
      if (b) { b.isi.push(k); b.y0 = Math.min(b.y0, k.y0); b.y1 = Math.max(b.y1, k.y1); } else baris.push({ y0: k.y0, y1: k.y1, isi: [k] });
    }
    return baris.sort((a, b) => a.y0 - b.y0).map(b => b.isi.sort((x, y) => x.x0 - y.x0).map(x => x.teks).filter(Boolean).join(' ')).filter(Boolean).join('\n');
  }

  const BATAS_GPU = 20000, BATAS_GPU_DIAM = 30000, BATAS_SIAP = 120000, BATAS_HALAMAN = 90000;

  // ------------------------------------------------------------------ mesin (berjalan di Web Worker, berkas ini juga)
  // Inferensi ONNX (WASM 1 thread) memakan CPU puluhan detik: bila di thread utama halaman beku dan pengatur waktu tidak
  // berjalan (uji P-0226: CPU 6x lebih lambat -> tidak menjawab ±110 dari 138 dtk). Di worker halaman tetap tanggap dan
  // batas waktu benar-benar menghentikan pekerjaan (worker.terminate()).
  const DI_PEKERJA = typeof document === 'undefined' && typeof importScripts === 'function';
  let siap = null;
  async function unduh(nama) {
    const r = await fetch(DASAR + nama);
    if (!r.ok) throw new Error('Berkas mesin OCR tidak termuat: ' + nama);
    return r;
  }
  /** gpu: true -> hanya WebGPU, false -> hanya WASM. WebGPU dan WASM memakai satu modul ONNX: setelah WebGPU menggantung atau
      gagal, modul itu tidak bisa dipakai lagi, jadi cadangan CPU selalu di worker BARU (lihat jalankan; P-0264).
      Semua berkas diunduh dulu, supaya batas waktu WebGPU tidak termakan unduhan. */
  function siapkan(gpu) {
    return siap || (siap = (async () => {
      if (!self.ort) importScripts(DASAR + 'onnxruntime/ort.webgpu.min.js');
      const ort = self.ort, biner = nama => unduh(nama).then(r => r.arrayBuffer());
      const [wasm, modelDet, modelRec, teksKamus] = await Promise.all([biner('onnxruntime/ort-wasm-simd-threaded.asyncify.wasm'),
        biner('paddleocr/ch_PP-OCRv4_det_mobile.onnx'), biner('paddleocr/ch_PP-OCRv4_rec_mobile.onnx'), unduh('paddleocr/ppocr_keys_v1.txt').then(r => r.text())]);
      // Halaman tidak cross-origin isolated (GitHub Pages): tanpa SharedArrayBuffer -> 1 thread; sudah di worker -> tanpa proxy.
      ort.env.wasm.wasmPaths = DASAR + 'onnxruntime/'; ort.env.wasm.wasmBinary = wasm;
      ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false;
      if (gpu) self.postMessage({ tahap: 'gpu' });
      const ep = gpu ? 'webgpu' : 'wasm', sesi = model => ort.InferenceSession.create(new Uint8Array(model), { executionProviders: [ep], graphOptimizationLevel: 'all' });
      // Berurutan: ONNX Runtime menolak sesi WebGPU kedua selama yang pertama masih disiapkan.
      const det = await sesi(modelDet), rec = await sesi(modelRec);
      return { ort, ep, det: { s: det }, rec: { s: rec }, kamus: teksKamus.replace(/\r/g, '').split('\n').filter((x, i, a) => x !== '' || i < a.length - 1) };
    })().catch(e => { siap = null; throw e; }));
  }
  /** Gambar (ImageBitmap) -> tensor CHW ternormalisasi (x/255 - 0.5) / 0.5. */
  function tensor(ort, gambar, W, H, sx, sy, sw, sh) {
    const x = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    x.drawImage(gambar, sx, sy, sw, sh, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, n = W * H, f = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) f[k * n + i] = d[i * 4 + k] / 127.5 - 1;
    return new ort.Tensor('float32', f, [1, 3, H, W]);
  }
  async function deteksi(m, gambar) {
    const u = ukuranDet(gambar.width, gambar.height);
    const keluar = await m.det.s.run({ [m.det.s.inputNames[0]]: tensor(m.ort, gambar, u.w, u.h, 0, 0, gambar.width, gambar.height) });
    const peta = keluar[m.det.s.outputNames[0]].data;
    return kotakDariPeta(peta, u.w, u.h, { ambang: 0.3, ambangKotak: 0.5, rasioUnclip: 1.6 })
      .map(k => ({ x0: k.x0 / u.sx, y0: k.y0 / u.sy, x1: k.x1 / u.sx, y1: k.y1 / u.sy }));
  }
  async function kenali(m, gambar, k) {
    const w = k.x1 - k.x0, h = k.y1 - k.y0, W = Math.min(LEBAR_REC_MAKS, Math.max(16, Math.ceil(TINGGI_REC * w / h)));
    const keluar = await m.rec.s.run({ [m.rec.s.inputNames[0]]: tensor(m.ort, gambar, W, TINGGI_REC, k.x0, k.y0, w, h) });
    const o = keluar[m.rec.s.outputNames[0]];
    return dekodeCTC(o.data, o.dims[1], o.dims[2], m.kamus);
  }
  async function bacaHalaman(m, gambar, i, n, kabar) {
    const kotak = await deteksi(m, gambar);
    for (let j = 0; j < kotak.length; j++) {
      if (j % 20 === 0) kabar(`PaddleOCR halaman ${i}/${n}: membaca ${j + 1}/${kotak.length} baris…`);
      if (j % 5 === 0) self.postMessage({ tahap: 'jalan' });   // tanda diam untuk pengawas WebGPU; tidak dibacakan pembaca layar
      const r = await kenali(m, gambar, kotak[j]);
      kotak[j].teks = r.skor >= 0.5 ? r.teks : '';
    }
    return susunBaris(kotak);
  }
  /** Sisi worker: {gambar:[ImageBitmap], gpu, ke, dari} (satu halaman per kiriman; model tetap termuat) -> pesan {kabar}/{tahap:'gpu'|'halaman'|'jalan'} lalu {teks, ep} atau {galat}. */
  if (DI_PEKERJA) {
    self.onmessage = async ev => {
      const kabar = t => self.postMessage({ kabar: t });
      try {
        const { gambar: daftar, gpu, ke, dari } = ev.data, m = await siapkan(gpu), halaman = [];
        for (let i = 0; i < daftar.length; i++) {
          self.postMessage({ tahap: 'halaman' });
          kabar(`PaddleOCR (${m.ep === 'webgpu' ? 'GPU' : 'CPU'}) halaman ${ke + i}/${dari}: mendeteksi teks…`);
          halaman.push(await bacaHalaman(m, daftar[i], ke + i, dari, kabar));
          daftar[i].close();
        }
        self.postMessage({ teks: halaman.join('\n\f\n'), ep: m.ep });
      } catch (e) { self.postMessage({ galat: String((e && e.message) || e) }); }
    };
  }

  // ------------------------------------------------------------------ sisi halaman
  // Bawaan CPU: WebGPU tidak lebih cepat saat diukur dan pernah menggantung (15-12, P-0266). Sakelar: <html data-ocr-webgpu="1">.
  let pekerja = null, antre = Promise.resolve(), pakaiGpu = !DI_PEKERJA && !!navigator.gpu && document.documentElement.dataset.ocrWebgpu === '1', alasanGpu = '';
  function versiAset() {
    const v = ((document.querySelector('meta[name="versi-aset"]') || {}).content || '').replace(/[^\w]/g, '');
    return v ? '?v=' + v : '';
  }
  /** Satu halaman di worker dengan pengawas waktu di HALAMAN (worker yang terblokir tidak bisa menjalankan pengatur waktunya):
      BATAS_SIAP untuk unduhan dan CPU, BATAS_GPU sejak WebGPU mulai disiapkan, lalu
      BATAS_HALAMAN per halaman (CPU) atau BATAS_GPU_DIAM tanpa tanda 'jalan' (WebGPU bisa menggantung saat membaca).
      Lewat batas -> worker dihentikan (model dimuat ulang pada pemakaian berikutnya). */
  function putaran(gambar, gpu, ke, dari, kabar) {
    if (!pekerja) pekerja = new Worker('js/ocr-paddle.js' + versiAset());
    const w = pekerja;
    return new Promise((res, rej) => {
      let t = 0, tahapGpu = gpu && !!w.siap;
      const selesai = hasil => { clearTimeout(t); w.onmessage = w.onerror = null; w.siap = true; res(hasil); };
      const gagal = (pesan, salahGpu) => { clearTimeout(t); w.onmessage = w.onerror = null; w.terminate(); if (pekerja === w) pekerja = null; rej(Object.assign(new Error(pesan), { gpu: gpu && (salahGpu || tahapGpu) })); };
      const awasi = (ms, apa) => { clearTimeout(t); t = setTimeout(() => gagal(`${apa} melewati batas waktu ${Math.round(ms / 1000)} detik`), ms); };
      const perpanjang = () => { if (gpu) awasi(BATAS_GPU_DIAM, 'WebGPU'); };
      w.onmessage = ev => {
        const d = ev.data;
        if (d.kabar) kabar(d.kabar);
        else if (d.tahap === 'jalan') perpanjang();
        else if (d.tahap === 'gpu') { tahapGpu = true; awasi(BATAS_GPU, 'WebGPU'); }
        else if (d.tahap === 'halaman') { tahapGpu = true; awasi(batasHalaman, apa); }
        else if (d.galat) gagal(d.galat);
        else if ('teks' in d) selesai({ teks: d.teks, ep: d.ep });
      };
      w.onerror = ev => { ev.preventDefault(); gagal(ev.message || 'Worker PaddleOCR gagal'); };
      const batasHalaman = gpu ? BATAS_GPU_DIAM : BATAS_HALAMAN, apa = `PaddleOCR halaman ${ke}`;
      if (w.siap) awasi(batasHalaman, apa); else awasi(BATAS_SIAP, 'Memuat PaddleOCR');   // model sudah termuat: diam = macet, bukan unduhan
      try { w.postMessage({ gambar: [gambar], gpu, ke, dari }, [gambar]); } catch (e) { gambar.close(); gagal(String((e && e.message) || e), true); }
    });
  }
  /** Alasan singkat WebGPU tidak dipakai, untuk konsol dan catatan hasil. Worker hanya menerima gambar, jadi pesannya tidak
      memuat nama berkas atau isi dokumen; alamat dibuang dan panjangnya dibatasi. */
  function catatAlasan(e) {
    alasanGpu = String(e.message).split(/\b(?:blob:|[a-z][a-z0-9+.-]*:[\\/])/i)[0].replace(/\s+/g, ' ').trim().slice(0, 160) || 'tanpa keterangan';
    console.warn('PaddleOCR: WebGPU tidak dipakai: ' + alasanGpu);
  }
  /** Satu halaman: CPU, atau WebGPU dulu bila sakelarnya menyala; bila WebGPU-nya yang gagal, SATU kali lagi dengan CPU di worker baru, lalu halaman dan berkas
      berikutnya langsung CPU (selama halaman aplikasi terbuka). Gambar dibuat per halaman dan dipindah ke worker; bila perlu
      diulang, dibuat lagi dari kanvas pemanggil, jadi tidak pernah ada salinan semua halaman (P-0266).
      Unduhan yang gagal bukan salah WebGPU: tidak diulang, jadi batas 120 detik tidak berlipat. */
  async function satuHalaman(kanvas, ke, dari, kabar) {
    if (pakaiGpu) {
      try { return await putaran(await createImageBitmap(kanvas), true, ke, dari, kabar); } catch (e) {
        if (!e.gpu) throw e;
        pakaiGpu = false; catatAlasan(e); kabar('WebGPU tidak siap; PaddleOCR dilanjutkan dengan CPU…');
      }
    }
    return putaran(await createImageBitmap(kanvas), false, ke, dari, kabar);
  }
  async function jalankan(daftar, kabar) {
    const teks = [], ep = new Set();
    for (let i = 0; i < daftar.length; i++) { const h = await satuHalaman(daftar[i], i + 1, daftar.length, kabar); teks.push(h.teks); ep.add(h.ep); }
    return { teks: teks.join('\n\f\n'), ep: [...ep].join('+'), alasanGpu };
  }
  /** Baca satu atau beberapa kanvas halaman (jangan diubah sampai selesai). -> {teks, ep: 'webgpu'|'wasm'|'webgpu+wasm', alasanGpu} */
  function baca(daftarKanvas, kabar) {
    kabar = kabar || (() => {});
    kabar('Menyiapkan PaddleOCR peramban (unduhan pertama ±42 MB, lalu tersimpan di cache peramban)…');
    const giliran = antre.then(() => jalankan(daftarKanvas, kabar));
    antre = giliran.catch(() => {});
    return giliran;
  }
  return Object.freeze({ ukuranDet, kotakDariPeta, dekodeCTC, susunBaris, baca });
})();
