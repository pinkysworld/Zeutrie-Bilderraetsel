/*
 * Aufdeck-Mechanik: Das Bild liegt auf einer Leinwand, darüber eine Abdeckung aus
 * regelmäßigen Sechseck-Kacheln. Kacheln werden einzeln weich ausgeblendet.
 */
class Revealer {
  constructor(stage) {
    this.stage = stage;
    this.imgCanvas = document.createElement('canvas');
    this.coverCanvas = document.createElement('canvas');
    this.imgCanvas.className = this.coverCanvas.className = 'layer';
    stage.prepend(this.coverCanvas);
    stage.prepend(this.imgCanvas);

    this.colors = { bg: '#000000', cover: '#555555', cover2: '#555555', lines: '#222222' };
    this.img = null;
    this.K = 0;
    this.next = 0;
    this.fadeMs = 450;
    this.raf = 0;

    new ResizeObserver(() => {
      clearTimeout(this.resizeTimer);
      // war ausgeblendet: sofort zeichnen (kein kurzes verpixeltes Aufblitzen), sonst kurz bündeln
      if (this.hiddenLayout) this.layout();
      else this.resizeTimer = setTimeout(() => this.layout(), 60);
    }).observe(stage);
  }

  setColors(colors) {
    if (Object.keys(colors).every(k => this.colors[k] === colors[k])) return;
    Object.assign(this.colors, colors);
    // beim Ziehen im Farbwähler kommen viele Änderungen kurz hintereinander: einmal pro Bild neu zeichnen
    if (!this.colorRaf) this.colorRaf = requestAnimationFrame(() => { this.colorRaf = 0; this.layout(); });
  }

  /**
   * Neues Bild setzen, vollständig abgedeckt mit regelmäßigen Sechsecken (Spitze oben).
   * pieces: ungefähre Anzahl der Kacheln; edgeBias: 0 = rein zufällig, höher = Ränder zuerst, Mitte zuletzt.
   */
  setImage(img, { pieces = 50, edgeBias = 1 } = {}) {
    this.img = img;
    const aspect = img.naturalWidth / img.naturalHeight || 1;
    this.aspect = aspect;

    // Kachelgröße (und ggf. eine kleine Verschiebung des Rasters) so wählen, dass möglichst
    // genau `pieces` Kacheln entstehen. Die Anzahl springt stufenweise, daher viele Varianten prüfen.
    const s0 = Math.sqrt(aspect / (2.598 * pieces));
    const shifts = [[0, 0], [0.866, 0], [0, 0.75], [0.433, 0.75]];
    let size = s0, shift = shifts[0], cells = hexCells(aspect, s0, 0, 0), bestDiff = Infinity;
    for (const sh of shifts) {
      for (let i = 0; i <= 80; i++) {
        const sz = s0 * Math.pow(2.5, i / 80 - 0.5); // 0,63x bis 1,58x
        const c = hexCells(aspect, sz, sh[0], sh[1]);
        // symmetrisches Raster und Größe nahe am Richtwert bevorzugen
        const diff = Math.abs(c.length - pieces) + Math.abs(Math.log(sz / s0)) * 0.01 + (sh === shifts[0] ? 0 : 0.5);
        if (diff < bestDiff) { bestDiff = diff; size = sz; shift = sh; cells = c; }
      }
    }
    this.origin = { x: aspect / 2 + shift[0] * size, y: 0.5 + shift[1] * size };
    this.hexSize = size;
    this.cells = cells;
    this.K = cells.length;
    // Nachschlagetabelle (q, r) → Kachel
    let qMin = Infinity, qMax = -Infinity, rMin = Infinity, rMax = -Infinity;
    for (const c of cells) { qMin = Math.min(qMin, c.q); qMax = Math.max(qMax, c.q); rMin = Math.min(rMin, c.r); rMax = Math.max(rMax, c.r); }
    this.lut = { qMin: qMin - 2, rMin: rMin - 2, w: qMax - qMin + 5, h: rMax - rMin + 5 };
    this.lut.ids = new Int32Array(this.lut.w * this.lut.h).fill(-1);
    cells.forEach((c, i) => { this.lut.ids[(c.r - this.lut.rMin) * this.lut.w + (c.q - this.lut.qMin)] = i; });

    // leichte Helligkeitsunterschiede je Kachel
    this.shade = new Float32Array(this.K).map(() => 0.9 + Math.random() * 0.16);
    // Reihenfolge: gewichteter Zufall nach Abstand zur Bildmitte
    const maxD = Math.hypot(aspect / 2, 0.5);
    const key = cells.map(c => Math.hypot(c.x - aspect / 2, c.y - 0.5) / maxD * edgeBias + Math.random() * 0.55);
    this.order = Array.from({ length: this.K }, (_, i) => i).sort((a, b) => key[b] - key[a]);
    this.next = 0;
    this.alpha = new Float32Array(this.K).fill(1);
    this.target = new Float32Array(this.K).fill(1);
    this.imageData = null; // Abdeckung des vorigen Bildes nicht weiterverwenden
    this.layout();
  }

  clear() {
    this.img = null;
    this.K = 0;
    this.next = 0;
    this.layout();
  }

  revealNext() {
    if (this.next >= this.K) return false;
    this.target[this.order[this.next++]] = 0;
    this.animate();
    return true;
  }

  revealAll() {
    this.next = this.K;
    if (this.target) this.target.fill(0);
    this.animate();
  }

  get done() { return this.K > 0 && this.next >= this.K; }
  get covered() { return Math.max(0, this.K - this.next); }

  layout() {
    const rect = this.stage.getBoundingClientRect();
    // ausgeblendet (andere Ansicht): nichts zeichnen, beim Wiedereinblenden kommt ein neuer Durchlauf
    this.hiddenLayout = !rect.width || !rect.height;
    if (this.hiddenLayout) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(1, Math.round(rect.width * dpr));
    const H = Math.max(1, Math.round(rect.height * dpr));
    this.imgCanvas.width = W;
    this.imgCanvas.height = H;
    const g = this.imgCanvas.getContext('2d');
    g.fillStyle = this.colors.bg;
    g.fillRect(0, 0, W, H);

    // Abdeckung in geringerer Auflösung (schneller), per CSS hochskaliert
    const cs = Math.min(1, 1280 / Math.max(W, H));
    const cw = Math.max(1, Math.round(W * cs));
    const ch = Math.max(1, Math.round(H * cs));
    this.coverCanvas.width = cw;
    this.coverCanvas.height = ch;
    const cg = this.coverCanvas.getContext('2d');
    if (!this.img) { cg.clearRect(0, 0, cw, ch); this.imageData = null; return; }

    const iw = this.img.naturalWidth, ih = this.img.naturalHeight;
    const s = Math.min(W / iw, H / ih);
    const dw = iw * s, dh = ih * s, dx = (W - dw) / 2, dy = (H - dh) / 2;
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.img, dx, dy, dw, dh);

    const rx = Math.max(0, Math.floor(dx * cs));
    const ry = Math.max(0, Math.floor(dy * cs));
    const rw = Math.min(cw, Math.ceil((dx + dw) * cs)) - rx;
    const rh = Math.min(ch, Math.ceil((dy + dh) * cs)) - ry;
    this.buildCover(cw, ch, rx, ry, rw, rh);
    this.paint();
  }

  buildCover(cw, ch, rx, ry, rw, rh) {
    const K = this.K;
    const map = new Uint16Array(rw * rh);
    const { aspect, hexSize: size, cells, lut } = this;
    const SQ3 = Math.sqrt(3);
    const ox = this.origin.x, oy = this.origin.y;
    const nearest = (u, v) => {
      let best = 0, bd = Infinity;
      for (let i = 0; i < K; i++) {
        const d = (u - cells[i].x) ** 2 + (v - cells[i].y) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      return best;
    };
    for (let y = 0; y < rh; y++) {
      const v = (y + 0.5) / rh;
      const py = v - oy;
      for (let x = 0; x < rw; x++) {
        const u = (x + 0.5) / rw * aspect;
        const px = u - ox;
        // Pixel → Sechseck (axiale Koordinaten, gerundet über Würfelkoordinaten)
        const qf = (SQ3 / 3 * px - py / 3) / size;
        const rf = (2 / 3 * py) / size;
        const sf = -qf - rf;
        let q = Math.round(qf), r = Math.round(rf);
        const s = Math.round(sf);
        const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
        if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
        const li = (r - lut.rMin) * lut.w + (q - lut.qMin);
        let id = (q - lut.qMin >= 0 && q - lut.qMin < lut.w && r - lut.rMin >= 0 && r - lut.rMin < lut.h) ? lut.ids[li] : -1;
        if (id < 0) id = nearest(u, v); // schmaler Randstreifen: zur Nachbarkachel
        map[y * rw + x] = id;
      }
    }

    // Pixel je Teil sammeln und Grundfarben schreiben
    const counts = new Int32Array(K + 1);
    for (let i = 0; i < map.length; i++) counts[map[i] + 1]++;
    for (let i = 1; i <= K; i++) counts[i] += counts[i - 1];
    const offsets = counts.slice();
    const fill = counts.slice();
    const pix = new Int32Array(map.length);

    const img = new ImageData(cw, ch);
    const d = img.data;
    const c1 = hexToRgb(this.colors.cover);
    const c2 = hexToRgb(this.colors.cover2 || this.colors.cover);
    const lines = hexToRgb(this.colors.lines);
    const lineW = Math.max(1, Math.round(Math.max(rw, rh) / 700));

    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const mi = y * rw + x;
        const id = map[mi];
        let edge = false;
        for (let k = 1; k <= lineW && !edge; k++) {
          if ((x + k < rw && map[mi + k] !== id) || (x - k >= 0 && map[mi - k] !== id) ||
              (y + k < rh && map[mi + k * rw] !== id) || (y - k >= 0 && map[mi - k * rw] !== id)) edge = true;
        }
        const p = ((ry + y) * cw + rx + x) * 4;
        if (edge) {
          d[p] = lines[0]; d[p + 1] = lines[1]; d[p + 2] = lines[2];
        } else {
          // Farbverlauf diagonal von Farbe 1 (oben links) zu Farbe 2 (unten rechts)
          const t = (x / rw + y / rh) / 2;
          const sh = this.shade[id];
          d[p] = Math.min(255, (c1[0] + (c2[0] - c1[0]) * t) * sh);
          d[p + 1] = Math.min(255, (c1[1] + (c2[1] - c1[1]) * t) * sh);
          d[p + 2] = Math.min(255, (c1[2] + (c2[2] - c1[2]) * t) * sh);
        }
        pix[fill[id]++] = p + 3;
      }
    }
    this.imageData = img;
    this.offsets = offsets;
    this.pix = pix;
  }

  paint() {
    if (!this.imageData) return;
    const d = this.imageData.data;
    for (let c = 0; c < this.K; c++) {
      const a = Math.round(this.alpha[c] * 255);
      for (let j = this.offsets[c], e = this.offsets[c + 1]; j < e; j++) d[this.pix[j]] = a;
    }
    this.coverCanvas.getContext('2d').putImageData(this.imageData, 0, 0);
  }

  animate() {
    if (this.raf) return;
    let last = performance.now();
    const step = now => {
      const delta = (now - last) / this.fadeMs;
      last = now;
      let moving = false;
      for (let c = 0; c < this.K; c++) {
        const a = this.alpha[c], t = this.target[c];
        if (a !== t) {
          this.alpha[c] = a > t ? Math.max(t, a - delta) : Math.min(t, a + delta);
          moving = true;
        }
      }
      this.paint();
      this.raf = moving ? requestAnimationFrame(step) : 0;
    };
    this.raf = requestAnimationFrame(step);
  }
}

/** Alle Sechsecke (Spitze oben, Mitte des Bildes = Mitte einer Kachel), die sichtbar genug im Bild liegen. */
function hexCells(aspect, size, shiftX = 0, shiftY = 0) {
  const SQ3 = Math.sqrt(3);
  const ox = aspect / 2 + shiftX * size, oy = 0.5 + shiftY * size;
  const margin = 0.4 * size; // Kacheln, deren Mitte weiter außerhalb liegt, wären nur Splitter
  const rMax = Math.ceil((0.5 + size) / (1.5 * size)) + 2;
  const qMax = Math.ceil((aspect / 2 + size) / (SQ3 * size)) + rMax + 2;
  const cells = [];
  for (let r = -rMax; r <= rMax; r++) {
    for (let q = -qMax; q <= qMax; q++) {
      const x = ox + size * SQ3 * (q + r / 2);
      const y = oy + size * 1.5 * r;
      if (x >= -margin && x <= aspect + margin && y >= -margin && y <= 1 + margin) cells.push({ q, r, x, y });
    }
  }
  return cells;
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x555555;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
