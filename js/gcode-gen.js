/* G-code üreticileri: raster (görsel) ve vektör (SVG). Birimler mm, mutlak koordinat.
   Lazer modu ($32=1) ve dinamik güç (M4) varsayılır. */
window.LE = window.LE || {};
LE.Gen = {};

LE.Gen.KERNELS = {
  dither: [[[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]], 16],
  jarvis: [[[1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5], [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1]], 48],
  atkinson: [[[1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]], 8]
};
const f3 = v => (Math.round(v * 1000) / 1000).toString();

/* ---------- Raster: görsel -> tarama satırları ---------- */
LE.Gen.processImage = (img, o) => {
  const w = Math.max(1, Math.round(o.widthMm * o.res));
  const h = Math.max(1, Math.round(o.heightMm * o.res));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const p = new Float32Array(w * h); // 0 = boş, 1 = tam güç
  for (let i = 0; i < w * h; i++) {
    let g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    if (o.invert) g = 255 - g;
    p[i] = g;
  }
  if (o.mode === 'threshold') {
    for (let i = 0; i < p.length; i++) p[i] = p[i] < o.threshold ? 1 : 0;
  } else if (LE.Gen.KERNELS[o.mode]) {
    // Hata dağıtmalı dithering, kıvrımlı (serpantin) tarama ile
    const [K, div] = LE.Gen.KERNELS[o.mode], bias = o.threshold - 128;
    for (let y = 0; y < h; y++) {
      const rev = y & 1;
      for (let s = 0; s < w; s++) {
        const xx = rev ? w - 1 - s : s, i = y * w + xx;
        const old = p[i] - bias, nw = old < 128 ? 0 : 255, e = (old - nw) / div;
        p[i] = nw === 0 ? 1 : 0;
        for (const [dx, dy, k] of K) {
          const nx = xx + (rev ? -dx : dx), ny = y + dy;
          if (nx >= 0 && nx < w && ny < h) p[ny * w + nx] += e * k;
        }
      }
    }
  } else {
    const k = o.threshold / 128; // parlaklık çarpanı
    for (let i = 0; i < p.length; i++) p[i] = Math.max(0, Math.min(1, 1 - Math.min(255, p[i] * k) / 255));
  }
  // Önizleme bitmap'i
  const out = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = 255 - Math.round(p[i] * 255);
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = p[i] > 0 ? 255 : 0;
  }
  x.putImageData(out, 0, 0);
  return { w, h, p, canvas: c };
};

LE.Gen.raster = (bm, o) => {
  const { w, h, p } = bm, r = o.res, L = [];
  const S = v => v <= 0 ? 0 : Math.round(o.smin + v * (o.smax - o.smin));
  L.push('; Lazer kazıma web arayüzü - raster iş', `; ${w}x${h} piksel, ${r} çizgi/mm, yöntem: ${o.mode}`,
    'G90 G21', `G0 X${f3(o.ox)} Y${f3(o.oy)}`, `M4 S0`, `G1 F${o.feed}`);
  let dir = 1;
  for (let y = 0; y < h; y++) {
    const row = p.subarray(y * w, y * w + w);
    let a = 0, b = w - 1;
    while (a < w && S(row[a]) === 0) a++;
    if (a >= w) continue;
    while (b > a && S(row[b]) === 0) b--;
    const Y = o.oy + (h - 1 - y + 0.5) / r;
    if (dir > 0) {
      L.push(`G0 X${f3(o.ox + a / r)} Y${f3(Y)}`);
      let i = a;
      while (i <= b) { const s = S(row[i]); let j = i; while (j + 1 <= b && S(row[j + 1]) === s) j++; L.push(`G1 X${f3(o.ox + (j + 1) / r)} S${s}`); i = j + 1; }
    } else {
      L.push(`G0 X${f3(o.ox + (b + 1) / r)} Y${f3(Y)}`);
      let i = b;
      while (i >= a) { const s = S(row[i]); let j = i; while (j - 1 >= a && S(row[j - 1]) === s) j--; L.push(`G1 X${f3(o.ox + j / r)} S${s}`); i = j - 1; }
    }
    dir = -dir;
  }
  L.push('M5 S0', `G0 X${f3(o.ox)} Y${f3(o.oy)}`, '; iş sonu');
  return L.join('\n');
};

/* ---------- Vektör: SVG -> konturlar ---------- */
const rdp = (pts, eps) => {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1e-9;
  let max = 0, idx = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + b[0] * a[1] - b[1] * a[0]) / len;
    const dd = len < 1e-6 ? Math.hypot(pts[i][0] - a[0], pts[i][1] - a[1]) : d;
    if (dd > max) { max = dd; idx = i; }
  }
  if (max <= eps) return [a, b];
  return rdp(pts.slice(0, idx + 1), eps).slice(0, -1).concat(rdp(pts.slice(idx), eps));
};

LE.Gen.svgPaths = (text, o) => {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.nodeName.toLowerCase() !== 'svg') throw new Error('SVG dosyası okunamadı');
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:1000px;height:1000px;visibility:hidden;pointer-events:none';
  const svg = document.importNode(doc.documentElement, true);
  svg.querySelectorAll('script,foreignObject').forEach(n => n.remove());
  if (!svg.getAttribute('width') && !svg.getAttribute('viewBox')) svg.setAttribute('width', '1000');
  host.appendChild(svg); document.body.appendChild(host);
  try {
    const els = [...svg.querySelectorAll('path,line,polyline,polygon,rect,circle,ellipse')].filter(e => !e.closest('defs,clipPath,mask,symbol'));
    const bb = svg.getBBox();
    const diag = Math.hypot(bb.width, bb.height) || 1;
    const inv = svg.getScreenCTM().inverse();
    const polys = [];
    for (const el of els) {
      let L = 0; try { L = el.getTotalLength(); } catch (e) { continue; }
      if (!(L > 0)) continue;
      const M = inv.multiply(el.getScreenCTM());
      const step = diag / 1500, n = Math.min(40000, Math.max(2, Math.ceil(L / step))), st = L / n;
      let cur = [], prev = null;
      for (let i = 0; i <= n; i++) {
        const q = el.getPointAtLength(Math.min(L, i * st));
        if (prev && Math.hypot(q.x - prev.x, q.y - prev.y) > st * 2.5) { if (cur.length > 1) polys.push(cur); cur = []; }
        const t = new DOMPoint(q.x, q.y).matrixTransform(M);
        cur.push([t.x, t.y]); prev = q;
      }
      if (cur.length > 1) polys.push(cur);
    }
    if (!polys.length) throw new Error('SVG içinde çizilebilir şekil bulunamadı');
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const pl of polys) for (const [x, y] of pl) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    return { polys, box: [x0, y0, x1, y1] };
  } finally { host.remove(); }
};

LE.Gen.vector = (sp, o) => {
  const [x0, y0, x1, y1] = sp.box;
  const k = o.widthMm / ((x1 - x0) || 1);
  let polys = sp.polys.map(pl => rdp(pl.map(([x, y]) => [o.ox + (x - x0) * k, o.oy + (y1 - y) * k]), 0.02));
  // En yakın komşu sıralaması: boş geçişleri kısalt
  const ordered = []; let at = [o.ox, o.oy];
  const left = polys.slice();
  while (left.length) {
    let bi = 0, bd = Infinity, rev = false;
    left.forEach((pl, i) => {
      const a = Math.hypot(pl[0][0] - at[0], pl[0][1] - at[1]);
      const z = pl[pl.length - 1], b = Math.hypot(z[0] - at[0], z[1] - at[1]);
      if (a < bd) { bd = a; bi = i; rev = false; }
      if (b < bd) { bd = b; bi = i; rev = true; }
    });
    let pl = left.splice(bi, 1)[0]; if (rev) pl = pl.slice().reverse();
    ordered.push(pl); at = pl[pl.length - 1];
  }
  const L = ['; Lazer kazıma web arayüzü - vektör iş', `; ${ordered.length} kontur, ${o.passes} geçiş`, 'G90 G21', 'M4 S0'];
  for (let pass = 0; pass < o.passes; pass++) {
    if (o.passes > 1) L.push(`; geçiş ${pass + 1}`);
    for (const pl of ordered) {
      L.push(`G0 X${f3(pl[0][0])} Y${f3(pl[0][1])}`);
      pl.slice(1).forEach(([x, y], i) => L.push(i === 0 ? `G1 X${f3(x)} Y${f3(y)} S${o.s} F${o.feed}` : `G1 X${f3(x)} Y${f3(y)}`));
    }
  }
  L.push('M5 S0', `G0 X${f3(o.ox)} Y${f3(o.oy)}`, '; iş sonu');
  return { gcode: L.join('\n'), aspect: ((y1 - y0) || 1) / ((x1 - x0) || 1) };
};

/* Örnek iş: kalibrasyon deseni (açılışta gösterilir) */
LE.Gen.sampleSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">
<rect x="2" y="2" width="116" height="76" rx="4"/>
<circle cx="30" cy="40" r="22"/><circle cx="30" cy="40" r="14"/><circle cx="30" cy="40" r="6"/>
<path d="M60 18h44M60 28h36M60 38h44M60 48h28"/>
<polygon points="62,72 74,56 86,72"/>
<path d="M92 72 q8 -18 18 0"/>
<path d="M8 40h44M30 18v44"/>
</svg>`;
