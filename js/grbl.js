/* GRBL 1.1 denetleyici sürücüsü: karakter sayma akış protokolü, durum ayrıştırma,
   gerçek zamanlı komutlar, hata/alarm açıklamaları. */
window.LE = window.LE || {};

LE.ERR = {
  1: 'G-code komut harfi bekleniyordu', 2: 'Sayısal değer eksik veya hatalı', 3: "Tanınmayan '$' komutu",
  4: 'Negatif değere izin verilmiyor', 5: 'Referanslama (homing) etkin değil ($22=1 gerekli)',
  6: 'Adım darbesi en az 3 µs olmalı', 7: 'EEPROM okunamadı, varsayılanlar yüklendi',
  8: "'$' komutu yalnızca Idle durumunda kullanılabilir", 9: 'Alarm veya jog sırasında G-code kilitli',
  10: 'Yazılım limiti için homing etkin olmalı', 11: 'Satır uzunluğu sınırı aşıldı', 12: 'Adım hızı sınırı aşıldı',
  13: 'Güvenlik kapısı açık', 14: 'Başlangıç satırı fazla uzun', 15: 'Jog hedefi makine sınırları dışında',
  16: 'Geçersiz jog komutu', 17: 'Lazer modu PWM çıkışı gerektirir', 20: 'Desteklenmeyen G-code komutu',
  21: 'Aynı modal gruptan birden fazla komut', 22: 'İlerleme hızı (F) tanımlanmamış', 23: 'Tamsayı değer gerekli',
  24: 'Aynı blokta eksen kullanan birden fazla komut', 25: 'Tekrarlanan G-code kelimesi', 26: 'Eksen kelimesi bulunamadı',
  27: 'Geçersiz satır numarası', 28: 'Gerekli değer eksik', 29: 'G59.x desteklenmiyor', 30: 'G53 yalnızca G0/G1 ile kullanılabilir',
  31: 'Blokta kullanılmayan eksen kelimesi', 32: 'G2/G3 için düzlem ekseni yok', 33: 'Hareket hedefi geçersiz',
  34: 'Yay yarıçapı hesaplanamadı', 35: 'G2/G3 ofset kelimesi eksik', 36: 'Blokta kullanılmayan değer kelimesi',
  37: 'G43.1 takım ofseti ekseni yok', 38: 'Takım numarası sınırı aşıldı'
};
LE.ALM = {
  1: 'Donanım limit anahtarı tetiklendi. Konum kaybolmuş olabilir, yeniden referanslayın.',
  2: 'Yazılım limiti: hedef makine çalışma alanının dışında.',
  3: 'Hareket sırasında sıfırlandı. Konum kaybolmuş olabilir, yeniden referanslayın.',
  4: 'Prob başlangıçta temas hâlinde.', 5: 'Prob hareket sonunda temas etmedi.',
  6: 'Referanslama sıfırlama ile iptal edildi.', 7: 'Referanslama sırasında güvenlik kapısı açıldı.',
  8: 'Referanslama: limit anahtarından ayrılamadı.', 9: 'Referanslama: limit anahtarı bulunamadı.'
};

LE.cleanLine = l => l.replace(/\(.*?\)/g, '').replace(/;.*$/, '').trim().toUpperCase();

LE.Grbl = class {
  constructor() {
    this.t = null; this.ev = {}; this.RX = 127;
    this.wco = [0, 0, 0]; this.ov = [100, 100, 100]; this.settings = {};
    this.reset();
  }
  on(e, f) { (this.ev[e] = this.ev[e] || []).push(f); return this; }
  emit(e, ...a) { (this.ev[e] || []).forEach(f => f(...a)); }
  reset() { this.q = []; this.inflight = []; this.used = 0; this.job = null; this.needReset = false; this.homed = false; }
  get connected() { return !!this.t; }

  async connect(t, baud) {
    t.onLine = l => this.line(l);
    t.onClose = () => this.closed();
    t.onError = e => this.emit('sys', 'Seri port hatası: ' + e.message, 'er');
    await t.open(baud);
    this.t = t; this.reset(); this.lastStatus = performance.now();
    this.poll = setInterval(() => { this.rt('?'); }, 200);
    this.emit('connect');
  }
  async disconnect() {
    const t = this.t; if (!t) return;
    clearInterval(this.poll); this.t = null;
    try { await t.close(); } catch (e) {}
  }
  closed() {
    if (this.poll) clearInterval(this.poll);
    this.t = null; this.reset();
    this.emit('disconnect');
  }

  /* Gerçek zamanlı komut: kuyruğu atlar, hemen gönderilir */
  rt(c) { if (this.t) this.t.write(typeof c === 'number' ? c : c); }

  /* Kuyruğa satır ekle */
  send(line) {
    const l = LE.cleanLine(line);
    if (!l || !this.t) return false;
    this.q.push(l); this.pump(); return true;
  }
  pump() {
    if (!this.t) return;
    for (;;) {
      let l, job = false;
      if (this.job && this.job.paused && !this.q.length) break;
      if (this.q.length) l = this.q[0];
      else if (this.job && !this.job.paused && this.job.next < this.job.lines.length) { l = this.job.lines[this.job.next]; job = true; }
      else break;
      const len = l.length + 1;
      if (this.used + len > this.RX && this.inflight.length) break;
      if (job) this.job.next++; else this.q.shift();
      this.inflight.push({ l, len, job }); this.used += len;
      this.t.write(l + '\n');
      this.emit('tx', l, job);
    }
  }
  ack(err) {
    const c = this.inflight.shift();
    if (c) this.used -= c.len;
    if (c && !err && c.l === '$H') { this.homed = true; this.emit('homed'); }
    if (c && c.job && this.job) {
      this.job.acked++;
      if (err) this.job.errors++;
      this.emit('progress', this.job);
    }
    if (err) this.emit('error', err, c ? c.l : '');
    /* İş sırasında hata: GRBL o satırı atlar ve devam eder; iş bozulmasın diye
       akış durdurulur, makine feed hold ile bekletilir. Devam veya İptal kullanıcıya kalır. */
    if (err && c && c.job && this.job && !this.job.paused && err !== 9) {
      this.job.paused = true; this.rt('!');
      this.emit('jobpause', err, c.l);
    }
    this.pump();
    if (this.job && this.job.acked >= this.job.lines.length) {
      const j = this.job; this.job = null; this.emit('jobdone', j);
    }
  }
  line(l) {
    if (l[0] === '<') { this.lastStatus = performance.now(); return this.emit('status', this.parse(l), l); }
    if (l === 'ok') { this.emit('rx', l, 'ok'); return this.ack(0); }
    if (l.startsWith('error:')) { this.emit('rx', l, 'er'); return this.ack(+l.slice(6)); }
    if (l.startsWith('ALARM:')) {
      this.emit('rx', l, 'er');
      /* Alarmda GRBL her satırı error:9 ile reddeder: işi hemen sonlandır, boşuna gönderme. */
      const j = this.job; this.job = null; this.q = [];
      this.emit('alarm', +l.slice(6));
      if (j) this.emit('jobabort', j);
      return;
    }
    if (/^\[MSG:Reset to continue\]/i.test(l)) { this.needReset = true; this.emit('rx', l, 'er'); return; }
    if (/^Grbl /.test(l)) {
      const hadJob = this.job;
      this.reset();
      this.emit('rx', l, 'ok'); this.emit('welcome', l);
      if (hadJob) this.emit('jobabort', hadJob);
      return;
    }
    const m = l.match(/^\$(\d+)=([-\d.]+)/);
    if (m) { this.settings[m[1]] = +m[2]; this.emit('setting', +m[1], +m[2]); }
    this.emit('rx', l, '');
  }
  parse(s) {
    const parts = s.slice(1, -1).split('|');
    const st = { state: parts[0], acc: '', pins: '', bf: null };
    for (const p of parts.slice(1)) {
      const i = p.indexOf(':'); const k = p.slice(0, i), v = p.slice(i + 1);
      const n = v.split(',').map(Number);
      if (k === 'MPos') st.mpos = n; else if (k === 'WPos') st.wpos = n;
      else if (k === 'WCO') this.wco = n; else if (k === 'Ov') this.ov = n;
      else if (k === 'FS') { st.feed = n[0]; st.s = n[1]; } else if (k === 'F') st.feed = n[0];
      else if (k === 'Bf') st.bf = n; else if (k === 'A') st.acc = v; else if (k === 'Pn') st.pins = v;
    }
    if (st.mpos && !st.wpos) st.wpos = st.mpos.map((v, i) => v - (this.wco[i] || 0));
    if (st.wpos && !st.mpos) st.mpos = st.wpos.map((v, i) => v + (this.wco[i] || 0));
    st.wco = this.wco; st.ov = this.ov;
    this.state = st.state;
    return st;
  }

  startJob(lines, name) {
    const clean = lines.map(LE.cleanLine).filter(Boolean);
    this.job = { name, lines: clean, next: 0, acked: 0, errors: 0, start: Date.now() };
    this.emit('jobstart', this.job);
    this.pump();
    return this.job;
  }
  /* Kuyruk ve iş boşaltılır (cihaza gitmemiş satırlar). */
  clearQueue() { const j = this.job; this.job = null; this.q = []; return j; }
  /* Durum raporunda istenen duruma gelene kadar bekle (en çok ms) */
  waitState(test, ms) {
    return new Promise(res => {
      const t0 = performance.now();
      const iv = setInterval(() => {
        const s = this.state || '';
        if (!this.t || test(s) || performance.now() - t0 > ms) { clearInterval(iv); res(test(s)); }
      }, 50);
    });
  }
  waitWelcome(ms) {
    return new Promise(res => {
      const f = () => { clearTimeout(to); this.ev.welcome = (this.ev.welcome || []).filter(x => x !== f); res(true); };
      const to = setTimeout(() => { this.ev.welcome = (this.ev.welcome || []).filter(x => x !== f); res(false); }, ms);
      this.on('welcome', f);
    });
  }
  /* İş iptali. Hareket hâlindeyken doğrudan sıfırlama GRBL'de ALARM 3'e (kilit) yol açar.
     Bu yüzden önce feed hold (!) ile yavaşlayıp durması beklenir (Hold:0), sonra 0x18 gönderilir:
     konum korunur, kilit oluşmaz. immediate=true (acil durdurma) beklemeden sıfırlar. */
  async abort(immediate = false) {
    const j = this.clearQueue();
    if (j) this.emit('jobabort', j);
    const s = (this.state || '').split(':')[0];
    if (!immediate && s === 'Jog') { this.rt(0x85); await this.waitState(x => !/^Jog/.test(x), 3000); }
    else if (!immediate && (s === 'Run' || this.state === 'Hold:1' || s === 'Home')) {
      if (s !== 'Home') { this.rt('!'); await this.waitState(x => x === 'Hold:0' || x.startsWith('Idle') || x.startsWith('Alarm'), 4000); }
    }
    this.rt(0x18);
  }
  resume() {
    if (this.job && this.job.paused) { this.job.paused = false; this.rt('~'); this.pump(); return; }
    this.rt('~');
  }
  /* Kilit açma: kritik alarmda (limit) GRBL önce sıfırlama ister, sonra  kabul eder. */
  async unlock() {
    if (this.needReset) { this.rt(0x18); await this.waitWelcome(4000); }
    this.send('');
  }
};
