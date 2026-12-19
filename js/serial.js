/* Web Serial taşıyıcısı: tarayıcıdan USB seri porta satır bazlı erişim.
   Arayüz (SimTransport ile aynı): open(baud), write(str|byte), close(), onLine, onClose, onError */
window.LE = window.LE || {};
LE.SerialTransport = class {
  constructor() {
    this.port = null; this.reader = null; this.writer = null;
    this.buf = ''; this.keep = false;
    this.onLine = () => {}; this.onClose = () => {}; this.onError = () => {};
    this.enc = new TextEncoder();
  }
  static supported() { return 'serial' in navigator; }
  async open(baud) {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate: baud, bufferSize: 4096 });
    this.writer = this.port.writable.getWriter();
    this.keep = true;
    this.loop();
  }
  async loop() {
    const dec = new TextDecoder();
    while (this.keep && this.port && this.port.readable) {
      this.reader = this.port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.feed(dec.decode(value, { stream: true }));
        }
      } catch (e) {
        if (this.keep) this.onError(e);
        break;
      } finally {
        try { this.reader.releaseLock(); } catch (e) {}
      }
    }
    if (this.keep) { this.keep = false; this.onClose(); }
  }
  feed(t) {
    this.buf += t;
    const parts = this.buf.split('\n');
    this.buf = parts.pop();
    for (const p of parts) { const l = p.replace(/\r/g, '').trim(); if (l) this.onLine(l); }
  }
  write(d) {
    if (!this.writer) return Promise.resolve();
    const bytes = typeof d === 'number' ? new Uint8Array([d]) : this.enc.encode(d);
    return this.writer.write(bytes).catch(e => this.onError(e));
  }
  async close() {
    this.keep = false;
    try { await this.reader?.cancel(); } catch (e) {}
    try { this.writer?.releaseLock(); } catch (e) {}
    try { await this.port?.close(); } catch (e) {}
    this.port = null; this.writer = null;
    this.onClose();
  }
};
