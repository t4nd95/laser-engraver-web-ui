/* G-code ayrıştırıcı ve takım yolu önizlemesi (3 katmanlı canvas: yol, ilerleme, lazer kafası). */
window.LE = window.LE || {};

LE.parseGcode = (lines, rapidRate = 6000) => {
  const seg = []; // [x0,y0,x1,y1,type(0 boş,1 kesim),s,lineIdx]
  let x = 0, y = 0, abs = true, mo = 0, s = 0, f = 0, laser = false;
  let cut = 0, rap = 0, time = 0, smax = 1;
  const bx = [Infinity, Infinity, -Infinity, -Infinity];
  const re = /([A-Z])([-+]?\d*\.?\d+)/g;
  const add = (nx, ny, li) => {
    const on = mo !== 0 && laser && s > 0, len = Math.hypot(nx - x, ny - y);
    if (len > 0) {
      seg.push(x, y, nx, ny, on ? 1 : mo === 0 ? 0 : 2, s, li);
      if (on) { cut += len; time += len / (f || 1000) * 60; bx[0] = Math.min(bx[0], x, nx); bx[1] = Math.min(bx[1], y, ny); bx[2] = Math.max(bx[2], x, nx); bx[3] = Math.max(bx[3], y, ny); }
      else { rap += len; time += len / (mo === 0 ? rapidRate : (f || 1000)) * 60; }
    }
    x = nx; y = ny;
  };
  for (let li = 0; li < lines.length; li++) {
    const l = lines[li]; if (!l || l[0] === '$') continue;
    const w = {}; let m;
    re.lastIndex = 0;
    while ((m = re.exec(l))) {
      const k = m[1], v = parseFloat(m[2]);
      if (k === 'G') { if (v === 90) abs = true; else if (v === 91) abs = false; else if (v <= 3 && Number.isInteger(v)) mo = v; }
      else if (k === 'M') { if (v === 3 || v === 4) laser = true; else if (v === 5) laser = false; }
      else w[k] = v;
    }
    if ('S' in w) { s = w.S; smax = Math.max(smax, s); }
    if ('F' in w) f = w.F;
    if (!('X' in w) && !('Y' in w)) continue;
    const nx = 'X' in w ? (abs ? w.X : x + w.X) : x, ny = 'Y' in w ? (abs ? w.Y : y + w.Y) : y;
    if ((mo === 2 || mo === 3) && ('I' in w || 'J' in w)) {
      const cx = x + (w.I || 0), cy = y + (w.J || 0), r = Math.hypot(x - cx, y - cy);
      let a0 = Math.atan2(y - cy, x - cx), a1 = Math.atan2(ny - cy, nx - cx);
      if (mo === 2) { if (a1 >= a0) a1 -= 2 * Math.PI; } else if (a1 <= a0) a1 += 2 * Math.PI;
      const n = Math.max(4, Math.ceil(Math.abs(a1 - a0) * r / 0.5));
      for (let i = 1; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; add(i === n ? nx : cx + r * Math.cos(a), i === n ? ny : cy + r * Math.sin(a), li); }
    } else add(nx, ny, li);
  }
  if (!isFinite(bx[0])) { bx[0] = bx[1] = 0; bx[2] = bx[3] = 0; }
  return { seg: Float32Array.from(seg), n: seg.length / 7, box: bx, cut, rap, time, smax };
};

LE.Preview = class {
  constructor(wrap) {
    this.wrap = wrap;
    [this.base, this.prog, this.head] = wrap.querySelectorAll('canvas');
    this.area = [400, 400]; this.job = null; this.done = 0; this.drawnSeg = 0;
    this.hx = 0; this.hy = 0; this.hon = false;
    this.k = 1; this.ox = 0; this.oy = 0;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(wrap);
    this.bind();
  }
  /* CSS değişkenini (light-dark dahil) çözümlenmiş renge çevirir */
  col(v) {
    if (!this.probe) { this.probe = document.createElement('i'); this.probe.style.display = 'none'; this.wrap.appendChild(this.probe); }
    this.probe.style.color = `var(${v})`;
    return getComputedStyle(this.probe).color || '#000';
  }
  resize() {
    const r = this.wrap.getBoundingClientRect(), d = devicePixelRatio || 1;
    if (!r.width || !r.height) return;
    const first = !this.W;
    this.W = r.width; this.H = r.height;
    for (const c of [this.base, this.prog, this.head]) { c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); c.getContext('2d').setTransform(d, 0, 0, d, 0, 0); }
    if (first || !this.user) this.fit(!!this.job); else this.redraw();
  }
  setArea(w, h) { this.area = [w, h]; this.redraw(); }
  setJob(job, raster) { this.raster = raster || null; this.user = false; this.job = job; this.done = 0; this.fit(!!job); }
  fit(toJob) {
    if (!this.W) return;
    let [x0, y0, x1, y1] = [0, 0, this.area[0], this.area[1]];
    if (toJob && this.job && this.job.box[2] > this.job.box[0]) [x0, y0, x1, y1] = this.job.box;
    const pad = 28, w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
    this.k = Math.min((this.W - pad * 2) / w, (this.H - pad * 2) / h);
    this.ox = (this.W - w * this.k) / 2 - x0 * this.k;
    this.oy = (this.H + h * this.k) / 2 + y0 * this.k;
    this.redraw();
  }
  X(x) { return this.ox + x * this.k; }
  Y(y) { return this.oy - y * this.k; }
  redraw() { if (!this.W) return; this.drawBase(); this.drawnSeg = 0; this.prog.getContext('2d').clearRect(0, 0, this.W, this.H); this.drawProg(); this.drawHead(); }
  drawBase() {
    const c = this.base.getContext('2d'), k = this.k;
    c.clearRect(0, 0, this.W, this.H);
    c.fillStyle = this.col('--panel'); c.fillRect(0, 0, this.W, this.H);
    // ızgara
    const stepMinor = k * 1 > 8 ? 1 : k * 5 > 8 ? 5 : 10, stepMajor = stepMinor === 1 ? 10 : 50;
    const xa = Math.floor(-this.ox / k / stepMinor) * stepMinor, xb = (this.W - this.ox) / k;
    const ya = Math.floor((this.oy - this.H) / k / stepMinor) * stepMinor, yb = this.oy / k;
    c.lineWidth = 1;
    for (const [st, colr] of [[stepMinor, '--grid'], [stepMajor, '--grid2']]) {
      c.strokeStyle = this.col(colr); c.beginPath();
      for (let x = Math.ceil(xa / st) * st; x <= xb; x += st) { const px = Math.round(this.X(x)) + .5; c.moveTo(px, 0); c.lineTo(px, this.H); }
      for (let y = Math.ceil(ya / st) * st; y <= yb; y += st) { const py = Math.round(this.Y(y)) + .5; c.moveTo(0, py); c.lineTo(this.W, py); }
      c.stroke();
    }
    // çalışma alanı
    c.strokeStyle = this.col('--cobalt-ink'); c.setLineDash([6, 4]); c.lineWidth = 1.2;
    c.strokeRect(this.X(0), this.Y(this.area[1]), this.area[0] * k, this.area[1] * k); c.setLineDash([]);
    // eksen etiketleri
    c.fillStyle = this.col('--mute'); c.font = '12px "IBM Plex Mono", monospace';
    const lab = Math.max(stepMajor, Math.ceil(60 / k / stepMajor) * stepMajor);
    c.textAlign = 'center'; c.textBaseline = 'top';
    for (let x = Math.ceil(xa / lab) * lab; x <= xb; x += lab) c.fillText(x, this.X(x), Math.min(this.H - 16, Math.max(4, this.Y(0) + 4)));
    c.textAlign = 'right'; c.textBaseline = 'middle';
    for (let y = Math.ceil(ya / lab) * lab; y <= yb; y += lab) if (y) c.fillText(y, Math.max(26, Math.min(this.W - 4, this.X(0) - 4)), this.Y(y));
    // orijin
    c.strokeStyle = this.col('--laser'); c.lineWidth = 1.5; c.beginPath();
    c.moveTo(this.X(0) - 8, this.Y(0)); c.lineTo(this.X(0) + 8, this.Y(0)); c.moveTo(this.X(0), this.Y(0) - 8); c.lineTo(this.X(0), this.Y(0) + 8); c.stroke();
    if (!this.job) return;
    const s = this.job.seg, n = this.job.n;
    // malzeme levhası: iş sınırlarının etrafında açık renkli yüzey
    const [bx0, by0, bx1, by1] = this.job.box, m = 2;
    if (bx1 > bx0) { c.fillStyle = this.col('--sheet'); c.fillRect(this.X(bx0 - m), this.Y(by1 + m), (bx1 - bx0 + 2 * m) * k, (by1 - by0 + 2 * m) * k); }
    // boş geçişler
    c.strokeStyle = this.col('--rapid'); c.lineWidth = 0.8; c.setLineDash([3, 3]); c.beginPath();
    for (let i = 0; i < n; i++) { const o = i * 7; if (s[o + 4] === 0) { c.moveTo(this.X(s[o]), this.Y(s[o + 1])); c.lineTo(this.X(s[o + 2]), this.Y(s[o + 3])); } }
    c.stroke(); c.setLineDash([]);
    // raster iş: işlenmiş bitmap birebir çizilir (küçültürken yumuşatılır, büyütürken piksel net)
    if (this.raster) {
      const R = this.raster;
      c.imageSmoothingEnabled = k * R.pitch < 1; c.imageSmoothingQuality = 'high';
      c.drawImage(R.canvas, this.X(R.x), this.Y(R.y + R.h), R.w * k, R.h * k);
      c.imageSmoothingEnabled = true;
      return;
    }
    // kesim: güce göre 6 opaklık kademesi
    c.strokeStyle = this.col('--cut'); c.lineWidth = Math.max(1, Math.min(3, k * 0.1)); c.lineCap = 'butt';
    const B = 6, sm = this.job.smax || 1;
    for (let b = 0; b < B; b++) {
      c.globalAlpha = 0.25 + 0.75 * (b + 1) / B; c.beginPath();
      for (let i = 0; i < n; i++) { const o = i * 7; if (s[o + 4] === 1 && Math.min(B - 1, Math.floor(s[o + 5] / sm * B - 1e-6)) === b) { c.moveTo(this.X(s[o]), this.Y(s[o + 1])); c.lineTo(this.X(s[o + 2]), this.Y(s[o + 3])); } }
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  /* İlerleme: onaylanan satıra kadar olan kesimleri vurgular (artımlı çizim) */
  setDone(lineIdx) { if (lineIdx < this.done) { this.done = lineIdx; this.redraw(); } else { this.done = lineIdx; this.drawProg(); } }
  drawProg() {
    if (!this.job) return;
    const c = this.prog.getContext('2d'), s = this.job.seg;
    c.strokeStyle = this.col('--done'); c.lineWidth = this.raster ? Math.max(1, this.k * this.raster.pitch) : Math.max(1.6, Math.min(3, this.k * 0.1));
    c.globalAlpha = this.raster ? 0.6 : 1; c.beginPath();
    let i = this.drawnSeg;
    for (; i < this.job.n; i++) { const o = i * 7; if (s[o + 6] >= this.done) break; if (s[o + 4] === 1) { c.moveTo(this.X(s[o]), this.Y(s[o + 1])); c.lineTo(this.X(s[o + 2]), this.Y(s[o + 3])); } }
    c.stroke(); c.globalAlpha = 1; this.drawnSeg = i;
  }
  setHead(x, y, on) { this.hx = x; this.hy = y; this.hon = on; this.drawHead(); }
  drawHead() {
    if (!this.W) return;
    const c = this.head.getContext('2d'); c.clearRect(0, 0, this.W, this.H);
    const x = this.X(this.hx), y = this.Y(this.hy);
    if (this.hon) { c.fillStyle = 'rgba(224,38,43,.22)'; c.beginPath(); c.arc(x, y, 14, 0, 7); c.fill(); }
    c.strokeStyle = this.hon ? '#e0262b' : this.col('--cobalt-ink'); c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, 7, 0, 7); c.moveTo(x - 13, y); c.lineTo(x - 3, y); c.moveTo(x + 3, y); c.lineTo(x + 13, y); c.moveTo(x, y - 13); c.lineTo(x, y - 3); c.moveTo(x, y + 3); c.lineTo(x, y + 13); c.stroke();
    if (this.hon) { c.fillStyle = '#e0262b'; c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill(); }
  }
  bind() {
    const w = this.wrap; let drag = null;
    w.addEventListener('wheel', e => {
      e.preventDefault(); this.user = true;
      const r = w.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const z = Math.exp(-e.deltaY * 0.0015), wx = (mx - this.ox) / this.k, wy = (this.oy - my) / this.k;
      this.k = Math.min(200, Math.max(0.2, this.k * z));
      this.ox = mx - wx * this.k; this.oy = my + wy * this.k; this.redraw();
    }, { passive: false });
    w.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY, this.ox, this.oy]; this.user = true; w.setPointerCapture(e.pointerId); });
    w.addEventListener('pointermove', e => {
      const r = w.getBoundingClientRect();
      this.onCursor?.((e.clientX - r.left - this.ox) / this.k, (this.oy - (e.clientY - r.top)) / this.k);
      if (!drag) return;
      this.ox = drag[2] + e.clientX - drag[0]; this.oy = drag[3] + e.clientY - drag[1];
      cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(() => this.redraw());
    });
    w.addEventListener('pointerup', () => { drag = null; });
    w.addEventListener('pointerleave', () => this.onCursor?.(null));
  }
};
