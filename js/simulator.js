/* GRBL 1.1h davranışını taklit eden yazılım simülatörü.
   Donanım olmadan arayüzü, akış (streaming) protokolünü ve güvenlik akışlarını test etmek için. */
window.LE = window.LE || {};
LE.SimTransport = class {
  constructor() {
    this.onLine = () => {}; this.onClose = () => {}; this.onError = () => {};
    this.speed = 20;
    this.settings = {
      0: 10, 1: 25, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 10: 1, 11: 0.010, 12: 0.002, 13: 0,
      20: 0, 21: 0, 22: 0, 23: 0, 24: 25, 25: 500, 26: 250, 27: 1, 30: 1000, 31: 0, 32: 1,
      100: 80, 101: 80, 102: 80, 110: 6000, 111: 6000, 112: 500, 120: 500, 121: 500, 122: 10,
      130: 400, 131: 400, 132: 50
    };
    this.pos = [0, 0, 0]; this.wco = [0, 0, 0];
  }
  static supported() { return true; }
  async open() {
    this.boot(false);
    this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 20);
  }
  close() { clearInterval(this.timer); this.onClose(); }
  out(l) { setTimeout(() => this.onLine(l), 0); }
  boot(wasMoving) {
    this.plan = []; this.rx = []; this.cur = null;
    this.abs = true; this.motion = 0; this.feed = 0; this.s = 0; this.spindle = 'M5';
    this.hold = false; this.ovF = 100; this.ovS = 100;
    this.alarm = wasMoving;
    this.out('');
    this.out("Grbl 1.1h ['$' for help]");
    if (wasMoving) { this.out('ALARM:3'); this.out("[MSG:'$H'|'$X' to unlock]"); }
  }
  state() {
    if (this.alarm) return 'Alarm';
    if (this.hold) return (this.plan.length ? 'Hold:0' : 'Hold:0');
    if (!this.plan.length) return 'Idle';
    const k = this.plan[0].kind;
    return k === 'jog' ? 'Jog' : k === 'home' ? 'Home' : 'Run';
  }
  status() {
    const f = v => v.toFixed(3);
    const m = this.plan[0];
    const rate = m && !this.hold ? Math.round(m.rate) : 0;
    const sNow = m && m.laser && !this.hold ? Math.round(m.s * this.ovS / 100) : 0;
    let r = `<${this.state()}|MPos:${this.pos.map(f).join(',')}|Bf:${15 - this.plan.length},${127 - this.rx.join('').length}|FS:${rate},${sNow}|WCO:${this.wco.map(f).join(',')}|Ov:${this.ovF},100,${this.ovS}`;
    if (this.spindle !== 'M5') r += '|A:' + (this.spindle === 'M3' ? 'S' : 'C');
    return r + '>';
  }
  write(d) {
    if (typeof d === 'number') return this.realtime(d);
    if (d === '?' || d === '!' || d === '~') return this.realtime(d.charCodeAt(0));
    for (const l of d.split('\n')) if (l.trim()) this.rx.push(l.trim());
  }
  realtime(c) {
    switch (c) {
      case 0x3F: this.out(this.status()); break;
      case 0x21: if (this.plan.length) this.hold = true; break;
      case 0x7E: this.hold = false; break;
      case 0x18: this.boot(this.plan.length > 0 && !this.hold && this.plan[0].kind !== 'jog'); break;
      case 0x85: if (this.plan.length && this.plan[0].kind === 'jog') this.plan = this.plan.filter(p => p.kind !== 'jog'); break;
      case 0x90: this.ovF = 100; break;
      case 0x91: this.ovF = Math.min(200, this.ovF + 10); break;
      case 0x92: this.ovF = Math.max(10, this.ovF - 10); break;
      case 0x99: this.ovS = 100; break;
      case 0x9A: this.ovS = Math.min(200, this.ovS + 10); break;
      case 0x9B: this.ovS = Math.max(10, this.ovS - 10); break;
    }
  }
  tick() {
    const now = performance.now();
    let dt = (now - this.last) / 1000 * this.speed;
    this.last = now;
    if (!this.hold) {
      while (dt > 0 && this.plan.length) {
        const m = this.plan[0];
        if (m.kind === 'dwell') { m.t -= dt; if (m.t > 0) dt = 0; else { dt = -m.t; this.plan.shift(); } continue; }
        const rate = m.kind === 'line' ? m.rate * this.ovF / 100 : m.rate;
        const d = [m.to[0] - this.pos[0], m.to[1] - this.pos[1], m.to[2] - this.pos[2]];
        const dist = Math.hypot(...d);
        const can = rate / 60 * dt;
        if (dist <= can || dist < 1e-6) {
          this.pos = m.to.slice();
          dt -= rate > 0 ? dist / (rate / 60) : dt;
          this.plan.shift();
          if (m.kind === 'home') { this.out('ok'); }
        } else {
          for (let i = 0; i < 3; i++) this.pos[i] += d[i] / dist * can;
          dt = 0;
        }
      }
    }
    // Planlayıcıda yer varsa gelen satırları işle (GRBL: 15 blok)
    while (this.rx.length && this.plan.length < 15 && !(this.plan[0] && this.plan[0].kind === 'home')) {
      this.exec(this.rx.shift());
    }
  }
  push(m) { this.plan.push(m); }
  exec(raw) {
    const l = raw.toUpperCase().replace(/\s+/g, '').replace(/\(.*?\)/g, '').replace(/;.*$/, '');
    if (!l) return this.out('ok');
    if (l[0] === '$') return this.sys(l);
    if (this.alarm) return this.out('error:9');
    const w = {}; const gs = []; const ms = [];
    const re = /([A-Z])([-+]?\d*\.?\d+)/g; let mm, n = 0;
    while ((mm = re.exec(l))) {
      n += mm[0].length;
      const k = mm[1], v = parseFloat(mm[2]);
      if (k === 'G') gs.push(v); else if (k === 'M') ms.push(v); else w[k] = v;
    }
    if (n !== l.length) return this.out('error:1');
    for (const g of gs) {
      if (g === 90) this.abs = true; else if (g === 91) this.abs = false;
      else if (g === 0 || g === 1 || g === 2 || g === 3) this.motion = g;
      else if (g === 4) { this.push({ kind: 'dwell', t: (w.P || 0) }); return this.out('ok'); }
      else if (g === 10 && w.L === 20) { ['X', 'Y', 'Z'].forEach((a, i) => { if (a in w) this.wco[i] = this.pos[i] - w[a]; }); return this.out('ok'); }
      else if (g === 92) { ['X', 'Y', 'Z'].forEach((a, i) => { if (a in w) this.wco[i] = this.pos[i] - w[a]; }); return this.out('ok'); }
      else if ([17, 21, 20, 54, 94, 40, 49, 80, 53].includes(g)) {}
      else return this.out('error:20');
    }
    for (const m of ms) { if (m === 3 || m === 4 || m === 5) this.spindle = 'M' + m; else if (![2, 30, 7, 8, 9].includes(m)) return this.out('error:20'); }
    if ('F' in w) this.feed = w.F;
    if ('S' in w) this.s = Math.min(w.S, this.settings[30]);
    if ('X' in w || 'Y' in w || 'Z' in w) {
      if (this.motion !== 0 && this.feed <= 0) return this.out('error:22');
      const end = this.plan.length ? this.plan[this.plan.length - 1].to || this.pos : this.pos;
      const to = ['X', 'Y', 'Z'].map((a, i) => a in w ? (this.abs ? w[a] + this.wco[i] : end[i] + w[a]) : end[i]);
      const rapid = this.motion === 0;
      this.push({ kind: 'line', to, rate: rapid ? this.settings[110] : this.feed, s: this.s, laser: !rapid && this.spindle !== 'M5' && this.s > 0 });
    }
    this.out('ok');
  }
  sys(l) {
    if (l === '$$') { Object.entries(this.settings).forEach(([k, v]) => this.out(`$${k}=${v}`)); return this.out('ok'); }
    if (l === '$I') { this.out('[VER:1.1h.20190825:SIM]'); this.out('[OPT:VL,15,128]'); return this.out('ok'); }
    if (l === '$G') { this.out(`[GC:G${this.motion} G54 G17 G21 G${this.abs ? 90 : 91} G94 ${this.spindle} M9 T0 F${this.feed} S${this.s}]`); return this.out('ok'); }
    if (l === '$#') { this.out(`[G54:${this.wco.map(v => v.toFixed(3)).join(',')}]`); return this.out('ok'); }
    if (l === '$X') { if (this.alarm) this.out('[MSG:Caution: Unlocked]'); this.alarm = false; return this.out('ok'); }
    if (l === '$H') { this.alarm = false; this.push({ kind: 'home', to: [0, 0, 0], rate: 3000 }); return; }
    if (l.startsWith('$J=')) {
      if (this.alarm) return this.out('error:9');
      const body = l.slice(3); const w = {}; let abs = true;
      const re = /([A-Z])([-+]?\d*\.?\d+)/g; let mm;
      while ((mm = re.exec(body))) { const k = mm[1], v = parseFloat(mm[2]); if (k === 'G') { if (v === 91) abs = false; if (v === 90) abs = true; } else w[k] = v; }
      if (!w.F) return this.out('error:16');
      const end = this.plan.length ? this.plan[this.plan.length - 1].to : this.pos;
      const to = ['X', 'Y', 'Z'].map((a, i) => a in w ? (abs ? w[a] + this.wco[i] : end[i] + w[a]) : end[i]);
      this.push({ kind: 'jog', to, rate: w.F, s: 0, laser: false });
      return this.out('ok');
    }
    const m = l.match(/^\$(\d+)=([-+]?\d*\.?\d+)$/);
    if (m) { this.settings[m[1]] = parseFloat(m[2]); return this.out('ok'); }
    this.out('error:3');
  }
};
