/* Uygulama katmanı: arayüz olayları, durum gösterimi, iş akışı ve güvenlik kontrolleri. */
{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const grbl = new LE.Grbl();
const prev = new LE.Preview($('#cv'));
const KEY = 'le.cfg.v1';
let cfg = {};
try { cfg = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
const userTransport = cfg.transport;
// js/ayarlar.js içindeki ortak varsayılanlar, tarayıcıda kayıtlı değer yoksa kullanılır
cfg = Object.assign({}, window.LE_AYAR || {}, cfg);
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

let st = { state: '', wpos: [0, 0, 0], mpos: [0, 0, 0], feed: 0, s: 0, acc: '', pins: '' };
let src = null, lines = [], parsed = null, gcode = '', jobName = '';
let lastAlarm = 0, autoFetch = false, transportKind = '', jobStarted = 0, hist = [], hi = -1, welcomeTimer = 0;

/* ---------- yardımcılar ---------- */
const pad = n => String(n).padStart(2, '0');
const hms = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' : '') + pad(m) + ':' + pad(s % 60); };
const logEl = $('#log');
function log(text, cls = '') {
  const d = new Date(), row = document.createElement('div');
  const t = document.createElement('time'); t.textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const sp = document.createElement('span'); sp.textContent = text; if (cls) sp.className = cls;
  row.append(t, sp);
  const stick = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 30;
  logEl.appendChild(row);
  while (logEl.childElementCount > 800) logEl.firstChild.remove();
  if (stick) logEl.scrollTop = logEl.scrollHeight;
}
let toastT = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }

const STATE_TR = { Idle: 'Hazır', Run: 'Çalışıyor', Hold: 'Duraklatıldı', Jog: 'Jog', Alarm: 'ALARM', Door: 'Kapı açık', Home: 'Referanslanıyor', Check: 'Kontrol modu', Sleep: 'Uyku' };
const base = s => (s || '').split(':')[0];

/* ---------- ayarlar ---------- */
const area = () => [cfg.areaW || 400, cfg.areaH || 400];
const bindVal = (id, key, def) => {
  const el = $(id);
  if (cfg[key] !== undefined) { if (el.type === 'checkbox') el.checked = cfg[key]; else el.value = cfg[key]; }
  else if (def !== undefined) el.value = def;
  el.addEventListener('change', () => { cfg[key] = el.type === 'checkbox' ? el.checked : (el.type === 'number' || el.type === 'range' ? +el.value : el.value); save(); });
};
[['#iRes', 'iRes'], ['#iMode', 'iMode'], ['#iTh', 'iTh'], ['#iSmin', 'iSmin'], ['#iSmax', 'iSmax'], ['#iF', 'iF'], ['#iInv', 'iInv'],
 ['#sW', 'sW'], ['#sPass', 'sPass'], ['#sS', 'sS'], ['#sF', 'sF'], ['#oX', 'oX'], ['#oY', 'oY'], ['#mX', 'mX'], ['#mY', 'mY'], ['#jogFeed', 'jogFeed'], ['#baud', 'baud']]
  .forEach(([i, k]) => bindVal(i, k));
const insideFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
$('#transport').value = userTransport || (LE.SerialTransport.supported() && !insideFrame ? (cfg.transport || 'serial') : 'sim');
$('#transport').addEventListener('change', e => { cfg.transport = e.target.value; save(); });
$('#iThV').textContent = $('#iTh').value;
$('#iTh').addEventListener('input', e => { $('#iThV').textContent = e.target.value; });

let step = cfg.step || 10;
$$('#steps button').forEach(b => { b.classList.toggle('on', +b.dataset.s === step); b.onclick = () => { step = +b.dataset.s; cfg.step = step; save(); $$('#steps button').forEach(x => x.classList.toggle('on', x === b)); }; });

$('#btnSettings').onclick = () => {
  $('#stW').value = area()[0]; $('#stH').value = area()[1]; $('#stS').value = cfg.smax || 1000; $('#stSim').value = cfg.simSpeed || 20;
  $('#dlgSettings').showModal();
};
$('#stReset').onclick = () => { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); };
$('#dlgSettings').addEventListener('close', () => {
  if ($('#dlgSettings').returnValue !== 'ok') return;
  cfg.areaW = +$('#stW').value; cfg.areaH = +$('#stH').value; cfg.smax = +$('#stS').value; cfg.simSpeed = +$('#stSim').value; save();
  prev.setArea(...area());
  if (grbl.t && grbl.t instanceof LE.SimTransport) grbl.t.speed = cfg.simSpeed;
  checkBounds();
});
prev.setArea(...area());

/* ---------- bağlantı ---------- */
$('#btnConn').onclick = async () => {
  if (grbl.connected) { if (grbl.job && !await confirmBox('Çalışan iş var. Bağlantı kesilirse iş yarıda kalır.')) return; await grbl.abort(); await grbl.disconnect(); return; }
  const kind = $('#transport').value, baud = +$('#baud').value;
  let t;
  if (kind === 'serial') {
    if (!LE.SerialTransport.supported()) {
      log('Web Serial bu tarayıcıda desteklenmiyor. Chrome veya Edge (masaüstü) kullanın ya da simülatörü seçin.', 'er');
      toast('Web Serial yok: Chrome/Edge gerekli veya simülatörü seçin'); return;
    }
    t = new LE.SerialTransport();
  } else { t = new LE.SimTransport(); t.speed = cfg.simSpeed || 20; }
  try {
    $('#btnConn').disabled = true;
    await grbl.connect(t, baud);
    transportKind = kind;
  } catch (e) {
    const msg = e.name === 'NotFoundError' ? 'Port seçilmedi.' : e.name === 'SecurityError' ? 'Bu sayfada seri port erişimi engelli (gömülü önizleme). Dosyayı Chrome\'da yerel olarak açın veya simülatörü kullanın.' : 'Bağlantı kurulamadı: ' + e.message;
    log(msg, 'er'); toast(msg);
  } finally { $('#btnConn').disabled = false; ui(); }
};
grbl.on('connect', () => {
  log(transportKind === 'sim' ? 'Simülatöre bağlanıldı (GRBL 1.1h taklidi).' : 'Seri porta bağlanıldı (' + $('#baud').value + ' baud). Denetleyici bekleniyor…', 'sy');
  clearTimeout(welcomeTimer);
  welcomeTimer = setTimeout(() => { if (grbl.connected && !st.state) { log('Karşılama mesajı gelmedi, yazılımsal sıfırlama gönderiliyor.', 'sy'); grbl.rt(0x18); } }, 2500);
  ui();
});
grbl.on('disconnect', () => { log('Bağlantı kapandı.', 'sy'); st.state = ''; setLaser(false); ui(); renderSafety(); });
grbl.on('welcome', l => {
  clearTimeout(welcomeTimer);
  autoFetch = true; grbl.send('$$');
});
grbl.on('setting', (k, v) => {
  if (k === 130) { cfg.areaW = v; prev.setArea(...area()); }
  if (k === 131) { cfg.areaH = v; prev.setArea(...area()); }
  if (k === 30) cfg.smax = v;
  if (k === 32 && v === 0) log('Uyarı: lazer modu kapalı ($32=0). Kazıma sırasında duraklamalarda yanık izi oluşabilir; $32=1 önerilir.', 'er');
  save();
});

/* ---------- gelen/giden mesajlar ---------- */
grbl.on('tx', (l, job) => { if (!job || $('#cJob').checked) log('> ' + l, 'tx'); });
grbl.on('rx', (l, k) => {
  if (autoFetch && /^\$\d+=/.test(l)) return;
  if (autoFetch && l === 'ok') { autoFetch = false; warned = {}; generate(); log(`Denetleyici ayarları okundu (${Object.keys(grbl.settings).length} değer). Çalışma alanı ${area()[0]}×${area()[1]} mm.`, 'ok'); checkBounds(); return; }
  if (l === 'ok' && grbl.job && !$('#cJob').checked) return;
  if (l === 'ok' && grbl.job) return log(l, 'ok');
  log(l, k);
});
grbl.on('error', (code, line) => log(`Hata ${code}: ${LE.ERR[code] || 'Bilinmeyen hata'}${line ? '  ← ' + line : ''}`, 'er'));
grbl.on('alarm', n => {
  lastAlarm = n;
  log(`ALARM ${n}: ${LE.ALM[n] || 'Bilinmeyen alarm'}`, 'er');
  showAlarm();
});

/* ---------- durum raporu ---------- */
const fx = v => (v ?? 0).toFixed(3);
let laserOn = false;
function setLaser(on) {
  laserOn = on;
  const k = $('#kLaser'); k.className = on ? 'laser-on' : ''; k.lastChild.textContent = on ? 'Lazer açık' : 'Lazer kapalı';
}
grbl.on('status', (s, raw) => {
  const prevState = st.state; st = s;
  if ($('#cStatus').checked) log(raw, 'sy');
  $('#wx').textContent = fx(s.wpos[0]); $('#wy').textContent = fx(s.wpos[1]);
  const b = base(s.state);
  $('#kFeed').textContent = Math.round(s.feed || 0);
  $('#ovF').textContent = s.ov[0] + '%'; $('#ovS').textContent = s.ov[2] + '%';
  // Lazer açık tahmini: hareket hâlinde ve S>0 ya da lazer modu kapalıyken M3/M4 aktif
  setLaser((s.s > 0 && (b === 'Run')) || (!!s.acc && /[SC]/.test(s.acc) && grbl.settings[32] === 0 && s.s > 0));
  prev.setHead(s.wpos[0], s.wpos[1], laserOn);
  if (prevState !== s.state) { ui(); if (b === 'Alarm') showAlarm(); else $('#alarm').hidden = true; }
  renderSafety();
});
function showAlarm() {
  $('#alarm').hidden = false;
  $('#alarmT').textContent = lastAlarm ? `Alarm ${lastAlarm}` : 'Makine kilitli';
  $('#alarmD').textContent = lastAlarm ? LE.ALM[lastAlarm] || '' : grbl.settings[22] === 1 ? 'Makine açılışta/sıfırlamada referans istiyor. Önce "Referansla" ($H) kullanın; yalnızca kilit açmak konumu bilinmez bırakır.' : 'Denetleyici alarm durumunda. Kilidi açın veya referanslayın.';
}
const unlock = () => {
  if (grbl.settings[22] === 1 && !grbl.homed) log('Uyarı: referanslama yapılmadan kilit açıldı. Makine konumu bilinmiyor; iş başlatmadan önce Referansla ($H) önerilir.', 'er');
  grbl.unlock(); lastAlarm = 0;
};
$('#alUnlock').onclick = unlock;
$('#alHome').onclick = () => { grbl.send('$H'); lastAlarm = 0; };

/* ---------- güvenlik paneli ---------- */
function renderSafety() {
  const c = grbl.connected, b = base(st.state);
  const age = c ? performance.now() - grbl.lastStatus : 0;
  const door = b === 'Door' || /D/.test(st.pins || '');
  const items = [
    ['Bağlantı', c ? (transportKind === 'sim' ? 'Simülatör' : 'USB') : 'Yok', c ? 'g' : ''],
    ['Kilit', b === 'Alarm' ? 'Alarm' : c ? 'Serbest' : '—', b === 'Alarm' ? 'r' : c ? 'g' : ''],
    ['Kapı', door ? 'Açık' : c ? 'Kapalı' : '—', door ? 'r' : c ? 'g' : ''],
    ['Lazer', laserOn ? 'Açık' : 'Kapalı', laserOn ? 'r' : 'g'],
    ['Yanıt', !c ? '—' : age > 2000 ? 'Yok' : 'Normal', !c ? '' : age > 2000 ? 'r' : 'g']
  ];
  $('#safe').innerHTML = items.map(([k, v, cl]) => `<li class="${cl}">${k} <b>${v}</b></li>`).join('');
}
setInterval(() => { if (grbl.connected) renderSafety(); }, 1000);

/* ---------- arayüz etkinlik durumu ---------- */
function ui() {
  const c = grbl.connected, b = base(st.state), run = !!grbl.job, alarm = b === 'Alarm';
  const badge = $('#stateBadge');
  badge.textContent = !c ? 'Bağlı değil' : st.state ? `${STATE_TR[b] || b}` : 'Bekleniyor…';
  badge.className = 'badge ' + (!c ? 'b-off' : alarm || b === 'Door' ? 'b-alarm' : b === 'Hold' ? 'b-hold' : b === 'Run' || b === 'Jog' || b === 'Home' ? 'b-run' : '');
  $('#connTxt').textContent = c ? 'Bağlantıyı kes' : 'Bağlan';
  $('#btnConn').classList.toggle('accent', !c);
  $('#transport').disabled = $('#baud').disabled = c;
  const busy = !c || run || alarm || b === 'Home';
  $$('#jog button').forEach(x => x.disabled = busy);
  $('#bHome').disabled = !c || run;
  $('#bUnlock').disabled = !c || run;
  $('#bZero').disabled = $('#bGoZero').disabled = busy;
  $('#bFrame').disabled = busy || !parsed || b !== 'Idle';
  $('#bStart').disabled = busy || !parsed || b !== 'Idle';
  $('#bPause').disabled = !c || b === 'Hold' || !(run || b === 'Run');
  $('#bResume').disabled = !c || (b !== 'Hold' && !(grbl.job && grbl.job.paused));
  $('#bStop').disabled = !c || !(run || b === 'Run' || b === 'Hold');
  $$('[data-ov]').forEach(x => x.disabled = !c);
  $$('[data-cmd]').forEach(x => x.disabled = !c || run);
  $('#file').disabled = run;
  $('#bCopy').disabled = $('#bSave').disabled = !gcode;
}

/* ---------- hareket ---------- */
const jog = (dx, dy) => {
  if ($('#jog button').disabled) return;
  const f = +$('#jogFeed').value || 1000, p = [];
  if (dx) p.push('X' + (dx * step)); if (dy) p.push('Y' + (dy * step));
  grbl.send(`$J=G91 G21 ${p.join(' ')} F${f}`);
};
$$('#jog [data-j]').forEach(b => b.onclick = () => { const [x, y] = b.dataset.j.split(',').map(Number); jog(x, y); });
$('#jogHome').onclick = () => grbl.send('G90 G0 X0 Y0');
$('#bHome').onclick = () => grbl.send('$H');
$('#bUnlock').onclick = unlock;
$('#bZero').onclick = () => { grbl.send('G10 L20 P1 X0 Y0'); log('İş sıfırı mevcut konuma ayarlandı (X0 Y0).', 'sy'); };
$('#bGoZero').onclick = () => grbl.send('G90 G0 X0 Y0');
$$('[data-ov]').forEach(b => b.onclick = () => grbl.rt(parseInt(b.dataset.ov, 16)));

const typing = () => { const a = document.activeElement; return a && (/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) || document.querySelector('dialog[open]'); };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { estop(); return; }
  if (typing()) return;
  const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1]}[e.key];
  if (m) { e.preventDefault(); if (!e.repeat) jog(...m); }
});

/* ---------- acil durdurma ---------- */
function estop() {
  if (!grbl.connected) { toast('Bağlantı yok'); return; }
  grbl.abort(true);
  log('ACİL DURDUR: kuyruk temizlendi, yazılımsal sıfırlama (0x18) gönderildi. Lazer kapatıldı.', 'er');
  toast('Acil durdurma uygulandı');
}
$('#estop').onclick = estop;

/* ---------- konsol ---------- */
$('#cmdForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#cmd').value.trim(); if (!v) return;
  if (!grbl.connected) { toast('Önce bağlanın'); return; }
  hist.unshift(v); hist = hist.slice(0, 50); hi = -1;
  if (v === '?' || v === '!' || v === '~') grbl.rt(v); else grbl.send(v);
  $('#cmd').value = '';
});
$('#cmd').addEventListener('keydown', e => {
  if (e.key === 'ArrowUp' && hi < hist.length - 1) { hi++; $('#cmd').value = hist[hi]; e.preventDefault(); }
  if (e.key === 'ArrowDown') { hi = Math.max(-1, hi - 1); $('#cmd').value = hi < 0 ? '' : hist[hi]; e.preventDefault(); }
});
$$('[data-cmd]').forEach(b => b.onclick = () => grbl.send(b.dataset.cmd));
$('#cClear').onclick = () => { logEl.textContent = ''; };
const con = $('#console');
$('#cToggle').onclick = () => { con.hidden = !con.hidden; if (!con.hidden) { logEl.scrollTop = logEl.scrollHeight; $('#cmd').focus(); } };
$('#cClose').onclick = () => { con.hidden = true; };

/* ---------- dosya yükleme ve G-code üretimi ---------- */
const drop = $('#drop');
['dragover', 'dragenter'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, () => drop.classList.remove('over')));
drop.addEventListener('drop', e => { e.preventDefault(); if (!grbl.job && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });
$('#file').addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });

async function loadFile(f) {
  const n = f.name.toLowerCase(), ext = n.split('.').pop();
  try {
    if (ext === 'svg' || f.type === 'image/svg+xml') {
      const text = await f.text();
      src = { type: 'svg', name: f.name, sp: LE.Gen.svgPaths(text) };
    } else if (f.type.startsWith('image/')) {
      const orig = await createImageBitmap(f);
      log(`Görsel yüklendi: ${f.name} (${orig.width} × ${orig.height} piksel). Hazırlama penceresi açıldı.`, 'sy');
      return prepImage({ type: 'image', name: f.name, orig });
    } else {
      const text = await f.text();
      src = { type: 'gcode', name: f.name };
      setGcode(text, f.name);
      showOpts(); log(`G-code yüklendi: ${f.name}`, 'sy'); return;
    }
    showOpts(); generate();
    log(`Dosya yüklendi: ${f.name}`, 'sy');
  } catch (e) { log('Dosya okunamadı: ' + e.message, 'er'); toast('Dosya okunamadı: ' + e.message); }
}
function showOpts() {
  $('#imgOpts').hidden = src?.type !== 'image';
  $('#svgOpts').hidden = src?.type !== 'svg';
  $('#commonOpts').hidden = !src || src.type === 'gcode';
}
/* Görsel hazırlama penceresi: onaylanırsa hazırlanmış görsel iş kaynağı olur */
async function prepImage(s) {
  const r = await LE.Prep.open(s.orig, { area: area() });
  if (!r) { if (src !== s) log('Görsel hazırlama iptal edildi; önceki iş korunuyor.', 'sy'); return; }
  s.img = r.canvas; s.aspect = r.canvas.height / r.canvas.width; src = s;
  $('#iW').value = r.w; $('#iH').value = r.h;
  $('#iSize').textContent = `${r.w} × ${r.h} mm`;
  showOpts(); generate();
}
$('#bPrep').onclick = () => { if (src?.type === 'image' && !grbl.job) prepImage(src); };
let genT = 0;
$$('#imgOpts input,#imgOpts select,#svgOpts input,#commonOpts input').forEach(el => el.addEventListener('change', () => { clearTimeout(genT); genT = setTimeout(generate, 150); }));

/* Denetleyici sınırları: GRBL hızı $110/$111 ile sessizce kırpar; süre tahmini yanlış çıkmasın diye burada kırpılır. */
let warned = {};
const warnOnce = (k, m) => { if (warned[k] === m) return; warned[k] = m; log(m, 'er'); };
function limitFeed(F) {
  const g = grbl.settings, mx = Math.min(g[110] || Infinity, g[111] || Infinity);
  if (isFinite(mx) && F > mx) { warnOnce('feed', `Hız ${F} mm/dk, makinenin azami hızı (${mx} mm/dk, $110/$111) üstünde; ${mx} mm/dk kullanılıyor.`); return mx; }
  return F;
}
/* Ayna: makinede eksen yönü ters ise yazı ters çıkar; iş kendi alanı içinde yansıtılır. */
function mirrored(img) {
  const mx = $('#mX').checked, my = $('#mY').checked;
  if (!mx && !my) return img;
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const x = c.getContext('2d'); x.translate(mx ? c.width : 0, my ? c.height : 0); x.scale(mx ? -1 : 1, my ? -1 : 1); x.drawImage(img, 0, 0);
  return c;
}
function mirrorSp(sp) {
  const mx = $('#mX').checked, my = $('#mY').checked;
  if (!mx && !my) return sp;
  const [x0, y0, x1, y1] = sp.box;
  return { box: sp.box, polys: sp.polys.map(pl => pl.map(([x, y]) => [mx ? x0 + x1 - x : x, my ? y0 + y1 - y : y])) };
}
function generate() {
  if (!src || src.type === 'gcode' || grbl.job) return;
  const ox = +$('#oX').value || 0, oy = +$('#oY').value || 0;
  const t0 = performance.now();
  try {
    if (src.type === 'image') {
      const o = { widthMm: +$('#iW').value, heightMm: +$('#iH').value, res: +$('#iRes').value || 10, mode: $('#iMode').value, threshold: +$('#iTh').value,
        invert: $('#iInv').checked, smin: +$('#iSmin').value, smax: Math.min(+$('#iSmax').value, cfg.smax || 1000), feed: +$('#iF').value, ox, oy };
      if (!(o.feed > 0)) throw new Error('Hız (mm/dk) geçerli bir sayı olmalı');
      o.feed = limitFeed(o.feed);
      const spm = Math.min(grbl.settings[100] || Infinity, grbl.settings[101] || Infinity);
      if (isFinite(spm) && o.res > spm) warnOnce('res', `Çizgi/mm (${o.res}) motor çözünürlüğünden (${spm.toFixed(2)} adım/mm, $100/$101) yüksek: satırlar üst üste biner, fazla yanar. En çok ${Math.floor(spm)} çizgi/mm önerilir.`);
      if (o.widthMm * o.res * o.heightMm * o.res > 9e6) throw new Error('Çözünürlük çok yüksek; boyutu veya çizgi/mm değerini düşürün');
      const bm = LE.Gen.processImage(mirrored(src.img), o);
      const th = $('#thumb'); th.width = bm.w; th.height = bm.h; th.getContext('2d').drawImage(bm.canvas, 0, 0);
      setGcode(LE.Gen.raster(bm, o), src.name, { canvas: bm.canvas, x: ox, y: oy, w: bm.w / o.res, h: bm.h / o.res, pitch: 1 / o.res });
    } else {
      const o = { widthMm: +$('#sW').value, s: Math.min(+$('#sS').value, cfg.smax || 1000), feed: +$('#sF').value, passes: Math.max(1, +$('#sPass').value), ox, oy };
      if (!(o.feed > 0) || !(o.widthMm > 0)) throw new Error('Hız ve genişlik geçerli sayılar olmalı');
      o.feed = limitFeed(o.feed);
      setGcode(LE.Gen.vector(mirrorSp(src.sp), o).gcode, src.name);
    }
    log(`G-code üretildi: ${lines.length} satır (${Math.round(performance.now() - t0)} ms).`, 'sy');
  } catch (e) { log('G-code üretilemedi: ' + e.message, 'er'); toast(e.message); }
}
function setGcode(text, name, raster) {
  gcode = text; jobName = name;
  lines = text.split(/\r?\n/).map(LE.cleanLine).filter(Boolean);
  parsed = LE.parseGcode(lines, grbl.settings[110] || 6000);
  prev.setJob(parsed, raster);
  const [x0, y0, x1, y1] = parsed.box;
  $('#jobName').textContent = name;
  $('#jobStats').textContent = `${(x1 - x0).toFixed(1)} × ${(y1 - y0).toFixed(1)} mm · yaklaşık ${hms(parsed.time)} · ${lines.length.toLocaleString('tr-TR')} satır`;
  setProgress(0);
  checkBounds(); ui();
}
/* İş koordinatlarında izinli alan. Yazılım limiti ($20=1) açıksa GRBL makine konumunu
   [-$130, 0] × [-$131, 0] aralığında tutar; iş sıfırı (WCO) bunu kaydırır. Dışına çıkan hedef ALARM 2 verir. */
function workLimits() {
  const g = grbl.settings, [W, H] = area();
  if (g[20] === 1 && g[130] > 0 && g[131] > 0) {
    const w = grbl.wco || [0, 0, 0];
    return { x0: -g[130] - w[0], y0: -g[131] - w[1], x1: -w[0], y1: -w[1], soft: true };
  }
  return { x0: 0, y0: 0, x1: W, y1: H, soft: false };
}
function checkBounds(quiet) {
  if (!parsed) return true;
  const [x0, y0, x1, y1] = parsed.box, L = workLimits(), e = 0.001;
  if (x1 > x0 && (x0 < L.x0 - e || y0 < L.y0 - e || x1 > L.x1 + e || y1 > L.y1 + e)) {
    if (!quiet) {
      log(`Uyarı: iş sınırları (${x0.toFixed(1)}, ${y0.toFixed(1)}) – (${x1.toFixed(1)}, ${y1.toFixed(1)}) mm, izinli alanın (${L.x0.toFixed(1)}, ${L.y0.toFixed(1)}) – (${L.x1.toFixed(1)}, ${L.y1.toFixed(1)}) mm dışına taşıyor${L.soft ? ' (yazılım limiti: ALARM 2 verir)' : ''}. Boyutu veya konumu (X/Y) küçültün.`, 'er');
      toast('İş çalışma alanının dışına taşıyor');
    }
    return false;
  }
  return true;
}
$('#bCopy').onclick = async () => { try { await navigator.clipboard.writeText(gcode); toast('G-code panoya kopyalandı'); } catch (e) { toast('Kopyalanamadı: tarayıcı izin vermedi'); } };
$('#bSave').onclick = () => {
  try {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([gcode], { type: 'text/plain' }));
    a.download = (jobName.replace(/\.[^.]+$/, '') || 'is') + '.nc'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch (e) { toast('İndirme engellendi; Kopyala düğmesini kullanın'); }
};
$('#fitJob').onclick = () => prev.fit(true);
$('#fitArea').onclick = () => prev.fit(false);
prev.onCursor = (x, y) => { $('#cursorPos').textContent = x == null ? '' : `X ${x.toFixed(1)}  Y ${y.toFixed(1)} mm`; };

/* ---------- iş kontrolü ---------- */
function confirmBox(msg) {
  return new Promise(res => {
    const d = document.createElement('dialog');
    d.innerHTML = '<form method="dialog"><h3>Emin misiniz?</h3><p></p><div class="row end"><button value="no" class="btn">Vazgeç</button><button value="yes" class="btn danger">Devam</button></div></form>';
    d.querySelector('p').textContent = msg;
    document.body.appendChild(d); d.showModal();
    d.addEventListener('close', () => { res(d.returnValue === 'yes'); d.remove(); });
  });
}
$('#bFrame').onclick = () => {
  if (!checkBounds()) return;
  const [x0, y0, x1, y1] = parsed.box;
  ['M5', 'G90 G21', `G0 X${x0.toFixed(3)} Y${y0.toFixed(3)}`, `G0 X${x1.toFixed(3)}`, `G0 Y${y1.toFixed(3)}`, `G0 X${x0.toFixed(3)}`, `G0 Y${y0.toFixed(3)}`].forEach(l => grbl.send(l));
  log('Çerçeve: iş sınırları lazer kapalıyken dolaşılıyor.', 'sy');
};
const dlg = $('#dlgSafety');
$('#bStart').onclick = async () => {
  if (!checkBounds()) return;
  if (grbl.settings[22] === 1 && !grbl.homed && transportKind !== 'sim' &&
      !await confirmBox('Makine bu oturumda referanslanmadı ($H). Konum yanlış olabilir; ilk harekette limit anahtarına çarpıp ALARM verebilir. Önce "Referansla" önerilir. Yine de devam edilsin mi?')) return;
  $$('.sc').forEach(c => c.checked = false); $('#dlgGo').disabled = true;
  dlg.showModal();
};
$$('.sc').forEach(c => c.addEventListener('change', () => { $('#dlgGo').disabled = !$$('.sc').every(x => x.checked); }));
dlg.addEventListener('close', () => {
  if (dlg.returnValue !== 'go') return;
  if (base(st.state) !== 'Idle') { toast('Makine hazır değil'); return; }
  if (!checkBounds()) return;
  prev.setDone(0); prev.redraw();
  grbl.startJob(lines, jobName);
  jobStarted = Date.now();
  log(`İş başlatıldı: ${jobName} (${lines.length} satır). Güvenlik kontrol listesi onaylandı.`, 'ok');
  ui();
});
$('#bPause').onclick = () => { grbl.rt('!'); log('Duraklatma (feed hold) gönderildi.', 'sy'); };
$('#bResume').onclick = () => { grbl.resume(); log('Devam (cycle start) gönderildi.', 'sy'); };
$('#bStop').onclick = async () => { if (await confirmBox('İş iptal edilecek: makine yavaşlayıp durduktan sonra denetleyici sıfırlanır (konum korunur).')) { await grbl.abort(); log('İş kullanıcı tarafından iptal edildi.', 'er'); } };

let raf = 0;
function setProgress(done) {
  const tot = lines.length || 1, frac = done / tot;
  $('#pBar').style.width = (frac * 100).toFixed(1) + '%';
  $('#pPct').textContent = (frac * 100).toFixed(1) + '%';
  $('#pLines').textContent = `${done.toLocaleString('tr-TR')} / ${lines.length.toLocaleString('tr-TR')} satır`;
}
grbl.on('progress', j => {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; if (!grbl.job) return; setProgress(grbl.job.acked); prev.setDone(grbl.job.acked); });
});
grbl.on('jobdone', j => {
  setProgress(j.acked); prev.setDone(j.acked);
  const dur = (Date.now() - j.start) / 1000;
  log(`İş tamamlandı: ${j.name} · süre ${hms(dur)} · ${j.errors} hata.`, j.errors ? 'er' : 'ok');
  toast('İş tamamlandı'); ui();
});
grbl.on('homed', () => { log('Referanslama tamamlandı; makine konumu biliniyor.', 'ok'); checkBounds(); });
grbl.on('jobpause', (code, line) => {
  log(`İş duraklatıldı: GRBL satırı reddetti (hata ${code}: ${LE.ERR[code] || 'bilinmeyen'}) ← ${line}. Devam ile sürdürebilir veya İptal edebilirsiniz.`, 'er');
  toast('Hata nedeniyle iş duraklatıldı'); ui();
});
grbl.on('jobabort', j => { log(`İş durduruldu: ${j.acked} / ${j.lines.length} satır işlendi.`, 'er'); ui(); });
grbl.on('jobstart', () => ui());
setInterval(() => {
  const j = grbl.job;
  if (!j) { if (!jobStarted) $('#pEl').textContent = '00:00'; return; }
  const el = (Date.now() - j.start) / 1000, frac = j.acked / j.lines.length;
  $('#pEl').textContent = hms(el);
  const sim = transportKind === 'sim' ? (cfg.simSpeed || 20) : 1;
  $('#pRem').textContent = hms(frac > 0.05 ? el * (1 - frac) / frac : Math.max(0, parsed.time / sim - el));
}, 500);

/* ---------- tema değişince yeniden çiz ---------- */
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => prev.redraw());
new MutationObserver(() => prev.redraw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

/* ---------- açılış: örnek iş ---------- */
try {
  src = { type: 'svg', name: 'ornek-kalibrasyon-deseni.svg', sp: LE.Gen.svgPaths(LE.Gen.sampleSVG) };
  showOpts(); generate();
} catch (e) { log('Örnek iş yüklenemedi: ' + e.message, 'er'); }
log('Arayüz hazır. Örnek bir kalibrasyon deseni yüklendi; kendi dosyanızı sağ panelden seçebilirsiniz.', 'sy');
if (!LE.SerialTransport.supported()) log('Bu tarayıcıda Web Serial yok. Gerçek makine için Chrome veya Edge (masaüstü) gerekir; şimdilik simülatörü kullanabilirsiniz.', 'sy');
else if (insideFrame) log('Gömülü önizlemede seri port erişimi engelli olabilir. Gerçek makine için index.html dosyasını Chrome\'da açın; burada simülatörü kullanın.', 'sy');
renderSafety(); ui();
}
