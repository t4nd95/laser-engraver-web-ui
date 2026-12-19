/* Görsel hazırlama: arka plan kaldırma, kırpma, ton ayarı, lazer önizlemesi ve boyut önerileri.
   LE.Prep.open(bitmap, ctx) -> Promise<{canvas, w, h} | null> */
window.LE = window.LE || {};
LE.Prep = (() => {
  const $ = s => document.querySelector(s);
  const MAXPX = 1200;
  let orig = null, base = null, out = null, view = 'after', resolve = null, ctx = {}, sel = 1, raf = 0;
  const opt = () => ({
    bg: $('#pBg').checked, tol: +$('#pTol').value, crop: $('#pCrop').checked,
    white: 255 - +$('#pWhite').value, bri: +$('#pBri').value, con: +$('#pCon').value, auto: $('#pAuto').checked, sharp: +$('#pSharp').value
  });

  /* Orijinali çalışma boyutuna indir, RGBA verisini sakla */
  function load(bmp) {
    const k = Math.min(1, MAXPX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0, w, h);
    return { w, h, d: x.getImageData(0, 0, w, h).data, canvas: c };
  }

  /* Kenar piksellerinden arka plan rengini ve tekdüzeliğini tahmin et */
  function border(b) {
    const { w, h, d } = b, px = [];
    const take = i => { if (d[i + 3] > 20) px.push([d[i], d[i + 1], d[i + 2]]); };
    for (let x = 0; x < w; x++) { take(x * 4); take(((h - 1) * w + x) * 4); }
    for (let y = 0; y < h; y++) { take(y * w * 4); take((y * w + w - 1) * 4); }
    if (!px.length) return { col: [255, 255, 255], std: 0, transparent: true };
    const med = [0, 1, 2].map(i => px.map(p => p[i]).sort((a, b) => a - b)[px.length >> 1]);
    const std = Math.sqrt(px.reduce((s, p) => s + (p[0] - med[0]) ** 2 + (p[1] - med[1]) ** 2 + (p[2] - med[2]) ** 2, 0) / px.length / 3);
    return { col: med, std, transparent: false };
  }

  /* Kenarlardan taşma doldurma ile arka planı maskele (1 = arka plan) */
  function bgMask(b, col, tol) {
    const { w, h, d } = b, m = new Uint8Array(w * h), q = new Int32Array(w * h);
    // Kenara duyarlı doldurma: piksel arka plan rengine yakın olmalı VE komşusundan
    // keskin bir geçişle ayrılmamalı. Böylece konunun içindeki açık tonlara (ten, beyaz gömlek) taşmaz.
    const t2 = (tol * 3) ** 2, step = 4 + tol * 0.35; let qh = 0, qt = 0;
    const near = i => { const o = i * 4; if (d[o + 3] < 20) return true; const r = d[o] - col[0], g = d[o + 1] - col[1], bl = d[o + 2] - col[2]; return r * r + g * g + bl * bl <= t2; };
    const smooth = (i, j) => { const a = i * 4, c = j * 4; return Math.abs(d[a] - d[c]) <= step && Math.abs(d[a + 1] - d[c + 1]) <= step && Math.abs(d[a + 2] - d[c + 2]) <= step; };
    const seed = i => { if (!m[i] && near(i)) { m[i] = 1; q[qt++] = i; } };
    const push = (i, from) => { if (!m[i] && near(i) && smooth(from, i)) { m[i] = 1; q[qt++] = i; } };
    for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (qh < qt) {
      const i = q[qh++], x = i % w;
      if (x > 0) push(i - 1, i); if (x < w - 1) push(i + 1, i);
      if (i >= w) push(i - w, i); if (i < w * (h - 1)) push(i + w, i);
    }
    return m;
  }

  /* Ayrılabilir kutu bulanıklığı (yarıçap r) */
  function blur(src, w, h, r) {
    const t = new Float32Array(w * h), o = new Float32Array(w * h), k = 2 * r + 1;
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { t[y * w + x] = s / k; s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += t[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / k; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
    return o;
  }

  /* Hazırlanmış gri görüntü: arka plan beyaz, ton ayarlı, isteğe bağlı kırpılmış */
  function process() {
    const o = opt(), b = base, { w, h, d } = b;
    const m = o.bg ? bgMask(b, ctx.bgCol, o.tol) : null;
    const c = o.con >= 0 ? 1 + o.con / 50 : 1 + o.con / 110;
    const n = w * h, f = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = d[i * 4 + 3] / 255;
      f[i] = a * (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) + (1 - a) * 255;
    }
    // Otomatik seviye: konu piksellerinin %1–%99 aralığını tüm tona yay
    if (o.auto) {
      const hist = new Uint32Array(256); let cnt = 0;
      for (let i = 0; i < n; i++) if (!(m && m[i])) { hist[Math.max(0, Math.min(255, f[i] | 0))]++; cnt++; }
      let lo = 0, hi = 255, acc = 0;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cnt * 0.01) { lo = v; break; } }
      acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= cnt * 0.01) { hi = v; break; } }
      if (hi - lo > 10) { const s = 255 / (hi - lo); for (let i = 0; i < n; i++) f[i] = (f[i] - lo) * s; }
    }
    for (let i = 0; i < n; i++) f[i] = (f[i] - 128) * c + 128 + o.bri * 1.28;
    // Keskinleştirme (unsharp mask, 2 geçişli kutu bulanıklığı)
    if (o.sharp > 0) {
      const r = Math.max(1, Math.round(Math.max(w, h) / 500)), bl = blur(blur(f, w, h, r), w, h, r), amt = o.sharp / 40;
      for (let i = 0; i < n; i++) f[i] += amt * (f[i] - bl[i]);
    }
    const g = new Uint8ClampedArray(n);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < n; i++) {
      // Kâğıt beyazı: çok açık tonlar tamamen beyaz olur, arka planda dağınık nokta kalmaz
      g[i] = m && m[i] ? 255 : f[i] > o.white ? 255 : f[i];
      if (g[i] < 245) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (!o.crop || x1 < 0) { x0 = 0; y0 = 0; x1 = w - 1; y1 = h - 1; }
    else { const p = Math.round(Math.max(w, h) * 0.01); x0 = Math.max(0, x0 - p); y0 = Math.max(0, y0 - p); x1 = Math.min(w - 1, x1 + p); y1 = Math.min(h - 1, y1 + p); }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const cx = cv.getContext('2d'), id = cx.createImageData(cw, ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const v = g[(y + y0) * w + x + x0], o4 = (y * cw + x) * 4;
      id.data[o4] = id.data[o4 + 1] = id.data[o4 + 2] = v; id.data[o4 + 3] = 255;
    }
    cx.putImageData(id, 0, 0);
    return cv;
  }

  /* Görsele göre üç boyut önerisi (uzun kenar ~40 / ~80 / ~150 mm, alana sığacak şekilde) */
  function sizes(aspect) {
    const [AW, AH] = ctx.area;
    const wide = aspect <= 1;
    return [['Küçük', 40], ['Orta', 80], ['Büyük', 150]].map(([n, L]) => {
      const W0 = wide ? L : L / aspect, H0 = wide ? L * aspect : L;
      const k = Math.min(1, AW / W0, AH / H0);
      const long = Math.max(5, Math.floor(L * k / 5) * 5);
      return wide ? { n, W: long, H: Math.max(1, Math.round(long * aspect)) } : { n, W: Math.max(1, Math.round(long / aspect)), H: long };
    });
  }
  const est = (W, H) => { const res = +$('#iRes').value || 10, f = +$('#iF').value || 2000; return W * H * res / f * 1.2; };
  const mins = m => m < 1 ? '< 1 dk' : m < 60 ? `~${Math.round(m)} dk` : `~${Math.floor(m / 60)} sa ${Math.round(m % 60)} dk`;

  function renderSizes() {
    const a = out.height / out.width, list = sizes(a);
    // Elle girilen boyutta oran değişirse (ör. kırpma) genişlik sabit kalır, yükseklik orana uyar
    if (sel < 0 && $('#pLock').checked) $('#pH').value = Math.round(+$('#pW').value * a * 10) / 10;
    $('#pSizes').innerHTML = list.map((s, i) => `<button type="button" data-i="${i}" class="${i === sel ? 'on' : ''}"><b>${s.n}</b><span>${s.W} × ${s.H}</span><small>${mins(est(s.W, s.H))}</small></button>`).join('');
    $('#pSizes').querySelectorAll('button').forEach(b => b.onclick = () => { sel = +b.dataset.i; const s = list[sel]; $('#pW').value = s.W; $('#pH').value = s.H; renderSizes(); draw(); });
    if (sel >= 0) { $('#pW').value = list[sel].W; $('#pH').value = list[sel].H; }
  }

  function draw() {
    const pv = $('#pvCanvas'), box = pv.parentElement.getBoundingClientRect();
    const W = +$('#pW').value || 50, H = +$('#pH').value || 50;
    let src;
    if (view === 'before') src = base.canvas;
    else {
      // Gerçek çıktı çözünürlüğü (çok büyükse sınırla): lazerin kazıyacağı piksellerin aynısı
      const res = Math.min(+$('#iRes').value || 10, Math.sqrt(4e6 / (W * H)));
      src = LE.Gen.processImage(out, { widthMm: W, heightMm: H, res, mode: $('#iMode').value, threshold: +$('#iTh').value, invert: $('#iInv').checked }).canvas;
    }
    const k = Math.min((box.width - 24) / src.width, (box.height - 24) / src.height);
    const dpr = devicePixelRatio || 1;
    pv.width = Math.round(src.width * k * dpr); pv.height = Math.round(src.height * k * dpr);
    pv.style.width = src.width * k + 'px'; pv.style.height = src.height * k + 'px';
    const x = pv.getContext('2d');
    // Küçültürken yumuşatma açık (gözün göreceği ortalama ton), büyütürken piksel piksel net
    x.imageSmoothingEnabled = view === 'before' || k * dpr < 1; x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff'; x.fillRect(0, 0, pv.width, pv.height);
    x.drawImage(src, 0, 0, pv.width, pv.height);
    $('#pvInfo').textContent = view === 'before' ? `${orig.width} × ${orig.height} piksel` : `${W} × ${H} mm · ${mins(est(W, H))}`;
  }
  function update() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { out = process(); renderSizes(); draw(); });
  }

  function bind() {
    ['#pBg', '#pTol', '#pCrop', '#pBri', '#pCon', '#pAuto', '#pSharp', '#pWhite'].forEach(s => $(s).addEventListener('input', update));
    ['#iMode', '#iTh', '#iInv', '#iRes', '#iF'].forEach(s => $(s).addEventListener('input', () => { renderSizes(); draw(); }));
    $('#pW').addEventListener('input', () => { sel = -1; if ($('#pLock').checked) $('#pH').value = Math.round(+$('#pW').value * out.height / out.width * 10) / 10; renderSizes(); draw(); });
    $('#pH').addEventListener('input', () => { sel = -1; if ($('#pLock').checked) $('#pW').value = Math.round(+$('#pH').value * out.width / out.height * 10) / 10; renderSizes(); draw(); });
    $('#pvMode').querySelectorAll('button').forEach(b => b.onclick = () => { view = b.dataset.v; $('#pvMode').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); draw(); });
    $('#pBri').addEventListener('dblclick', e => { e.target.value = 0; update(); });
    $('#pCon').addEventListener('dblclick', e => { e.target.value = 0; update(); });
    const dlg = $('#dlgPrep');
    dlg.addEventListener('close', () => {
      if (!resolve) return;
      const r = resolve; resolve = null;
      r(dlg.returnValue === 'ok' ? { canvas: out, w: +$('#pW').value, h: +$('#pH').value } : null);
    });
    new ResizeObserver(() => { if (dlg.open && out) draw(); }).observe($('#pvCanvas').parentElement);
  }
  let bound = false;

  return {
    open(bmp, c) {
      if (!bound) { bind(); bound = true; }
      ctx = c; const fresh = orig !== bmp;
      orig = bmp; base = load(bmp);
      const bd = border(base); ctx.bgCol = bd.col;
      if (fresh) {
        // Otomatik ilk ayarlar: düz zeminli görsellerde arka planı kaldır, logo/çizimde eşikleme seç
        // Fotoğraflarda arka plan kaldırma ve kırpma kapalı başlar: görsel ve boyutu olduğu gibi kalır
        $('#pBg').checked = false; $('#pCrop').checked = false; $('#pTol').value = 10;
        $('#pBri').value = 0; $('#pCon').value = 0; sel = 1;
        // Logo/çizim tespiti: az sayıda baskın renk varsa (renk histogramı) logo kabul et
        const d = base.d, n = base.w * base.h, hist = new Map(); let tot = 0;
        for (let i = 0; i < n; i += 5) { const o = i * 4; if (d[o + 3] < 20) continue; const key = (d[o] >> 4) << 8 | (d[o + 1] >> 4) << 4 | (d[o + 2] >> 4); hist.set(key, (hist.get(key) || 0) + 1); tot++; }
        const top = [...hist.values()].sort((a, b) => b - a).slice(0, 8).reduce((a, b) => a + b, 0);
        const logo = tot > 0 && top / tot > 0.85;
        $('#pAuto').checked = !logo; $('#pSharp').value = logo ? 0 : 40; $('#pWhite').value = logo ? 0 : 14;
        if (logo && (bd.transparent || bd.std < 28)) $('#pBg').checked = true;
        $('#iMode').value = logo ? 'threshold' : 'jarvis'; $('#iMode').dispatchEvent(new Event('change'));
        $('#pHint').textContent = logo ? 'Logo/çizim olarak algılandı: siyah-beyaz' + ($('#pBg').checked ? ', düz arka plan kaldırıldı.' : '.') : 'Fotoğraf olarak algılandı: otomatik seviye, keskinleştirme ve Jarvis dithering uygulandı. Arka plan beyazsa kaldırmaya gerek yoktur; "Beyaz temizleme" zemindeki noktaları siler.';
      }
      out = process(); renderSizes();
      $('#dlgPrep').showModal();
      requestAnimationFrame(draw);
      return new Promise(r => { resolve = r; });
    }
  };
})();
