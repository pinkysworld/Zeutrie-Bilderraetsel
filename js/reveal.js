/*
 * Aufdeck-Mechanik: Das Bild liegt auf einer Leinwand, darüber eine Abdeckung aus
 * Teilen (Scherben, Waben oder Kacheln). Teile werden einzeln weich ausgeblendet.
 */
class Revealer {
  constructor(stage) {
    this.stage = stage;
    this.imgCanvas = document.createElement('canvas');
    this.coverCanvas = document.createElement('canvas');
    this.imgCanvas.className = this.coverCanvas.className = 'layer';
    stage.prepend(this.coverCanvas);
    stage.prepend(this.imgCanvas);

    this.colors = { bg: '#000000', cover: '#555555', lines: '#222222' };
    this.img = null;
    this.K = 0;
    this.next = 0;
    this.fadeMs = 450;
    this.raf = 0;

    new ResizeObserver(() => {
      clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => this.layout(), 60);
    }).observe(stage);
  }

  setColors(colors) {
    Object.assign(this.colors, colors);
    this.layout();
  }

  /** Neues Bild setzen, vollständig abgedeckt. */
  setImage(img, { pieces = 20, shape = 'shards' } = {}) {
    this.img = img;
    this.shape = shape;
    const aspect = img.naturalWidth / img.naturalHeight || 1;
    const rows = Math.max(1, Math.round(Math.sqrt(pieces / aspect)));
    const cols = Math.max(1, Math.round(pieces / rows));
    this.rows = rows;
    this.cols = cols;
    this.K = rows * cols;

    // Zellmittelpunkte (normiert 0..1)
    this.seeds = new Float32Array(this.K * 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        let x, y;
        if (shape === 'hex') {
          x = (c + (r % 2 ? 0.75 : 0.25)) / cols;
          y = (r + 0.5) / rows;
        } else {
          x = (c + 0.5 + (Math.random() - 0.5) * 0.85) / cols;
          y = (r + 0.5 + (Math.random() - 0.5) * 0.85) / rows;
        }
        this.seeds[i * 2] = x;
        this.seeds[i * 2 + 1] = y;
      }
    }
    // leichte Helligkeitsunterschiede je Teil
    this.shade = new Float32Array(this.K).map(() => 0.86 + Math.random() * 0.24);
    // zufällige Aufdeck-Reihenfolge
    this.order = Array.from({ length: this.K }, (_, i) => i);
    for (let i = this.K - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    this.next = 0;
    this.alpha = new Float32Array(this.K).fill(1);
    this.target = new Float32Array(this.K).fill(1);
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

  layout() {
    const rect = this.stage.getBoundingClientRect();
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
    const { K, cols, rows, seeds } = this;
    const map = new Uint16Array(rw * rh);

    if (this.shape === 'tiles') {
      for (let y = 0; y < rh; y++) {
        const r = Math.min(rows - 1, (y * rows / rh) | 0);
        for (let x = 0; x < rw; x++) {
          map[y * rw + x] = r * cols + Math.min(cols - 1, (x * cols / rw) | 0);
        }
      }
    } else {
      // Voronoi: nur Mittelpunkte in benachbarten Rasterzellen prüfen
      const sx = new Float32Array(K), sy = new Float32Array(K);
      for (let i = 0; i < K; i++) { sx[i] = seeds[i * 2] * rw; sy[i] = seeds[i * 2 + 1] * rh; }
      for (let y = 0; y < rh; y++) {
        const gr = Math.min(rows - 1, (y * rows / rh) | 0);
        const r0 = Math.max(0, gr - 2), r1 = Math.min(rows - 1, gr + 2);
        for (let x = 0; x < rw; x++) {
          const gc = Math.min(cols - 1, (x * cols / rw) | 0);
          const c0 = Math.max(0, gc - 2), c1 = Math.min(cols - 1, gc + 2);
          let best = 0, bestD = Infinity;
          for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
              const i = r * cols + c;
              const ddx = x - sx[i], ddy = y - sy[i];
              const d = ddx * ddx + ddy * ddy;
              if (d < bestD) { bestD = d; best = i; }
            }
          }
          map[y * rw + x] = best;
        }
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
    const cover = hexToRgb(this.colors.cover);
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
          const sh = this.shade[id];
          d[p] = Math.min(255, cover[0] * sh);
          d[p + 1] = Math.min(255, cover[1] * sh);
          d[p + 2] = Math.min(255, cover[2] * sh);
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

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const n = m ? parseInt(m[1], 16) : 0x555555;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
