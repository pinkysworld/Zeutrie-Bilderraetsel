(() => {
  'use strict';

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  /* ================= Einstellungen ================= */
  const PRESETS = {
    holz:  { bg: '#2b211b', panel: '#3a2d25', accent: '#c8873a', text: '#f5ede4', cover: '#6b4a33', lines: '#2b211b' },
    nacht: { bg: '#0f1420', panel: '#1a2233', accent: '#4fa3ff', text: '#e8eef8', cover: '#2a3550', lines: '#0f1420' },
    hell:  { bg: '#f1ede7', panel: '#ffffff', accent: '#b5562b', text: '#2a2522', cover: '#8d8a86', lines: '#f1ede7' },
    gruen: { bg: '#14231c', panel: '#1f3329', accent: '#7cc46a', text: '#eef6ea', cover: '#3d5c48', lines: '#14231c' },
  };
  const DEFAULTS = {
    title: 'Zeutrie-Bilderrätsel',
    duration: 25,
    pieces: 20,
    shape: 'shards',
    advance: 'auto',
    pauseAfter: 6,
    shuffle: true,
    loop: false,
    showSolution: true,
    showTimer: true,
    colors: { ...PRESETS.holz },
  };
  const STORAGE_KEY = 'zeutrie-bilderraetsel-settings';

  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return { ...DEFAULTS, ...s, colors: { ...DEFAULTS.colors, ...(s.colors || {}) } };
    } catch {
      return { ...DEFAULTS, colors: { ...DEFAULTS.colors } };
    }
  }
  let settings = loadSettings();
  const saveSettings = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

  function applyLook() {
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(settings.colors)) root.setProperty('--' + k, v);
    root.setProperty('--accent-text', readableOn(settings.colors.accent));
    $('#appTitle').textContent = settings.title || DEFAULTS.title;
    document.title = settings.title || DEFAULTS.title;
    revealer.setColors({ bg: settings.colors.bg, cover: settings.colors.cover, lines: settings.colors.lines });
  }

  function readableOn(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.4 ? '#1a1a1a' : '#ffffff';
  }

  /* ================= Ansichten ================= */
  const revealer = new Revealer($('#stage'));
  let currentView = 'game';
  let imagesDirty = true;

  function showView(view) {
    currentView = view;
    document.body.dataset.view = view;
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
    if (view !== 'game' && ['running', 'revealed'].includes(game.state)) pause();
    if (view === 'game' && imagesDirty) buildPlaylist();
    if (view === 'images') renderImages();
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => showView(b.dataset.goto)));

  /* ================= Spiel ================= */
  const game = {
    state: 'empty', // empty | ready | running | paused | revealed | end
    pausedFrom: null,
    list: [],
    pos: 0,
    elapsed: 0,
    wait: 0,
    url: null,
    rec: null,
    loadSeq: 0,
  };
  let images = [];

  function setState(s) {
    game.state = s;
    document.body.dataset.state = s;
    updateControls();
  }

  function shuffleArray(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  async function buildPlaylist() {
    imagesDirty = false;
    images = await DB.allImages();
    game.list = images.map(r => r.id);
    if (settings.shuffle) shuffleArray(game.list);
    game.pos = 0;
    hideSolution();
    if (!game.list.length) {
      revealer.clear();
      setState('empty');
      updateHud();
      return;
    }
    if (await loadCurrent()) setState('ready');
  }

  async function loadCurrent() {
    const seq = ++game.loadSeq;
    const rec = images.find(r => r.id === game.list[game.pos]);
    if (!rec) return false;
    const url = URL.createObjectURL(rec.blob);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { /* wird unten geprüft */ }
    if (seq !== game.loadSeq) { URL.revokeObjectURL(url); return false; }
    if (game.url) URL.revokeObjectURL(game.url);
    game.url = url;
    game.rec = rec;
    hideSolution();
    revealer.setImage(img, { pieces: clampInt(settings.pieces, 4, 120), shape: settings.shape });
    game.elapsed = 0;
    game.wait = 0;
    updateHud();
    return true;
  }

  function start() {
    if (game.state === 'empty') return;
    game.elapsed = 0;
    game.wait = 0;
    setState('running');
  }

  function pause() {
    if (game.state !== 'running' && game.state !== 'revealed') return;
    game.pausedFrom = game.state;
    setState('paused');
  }

  function resume() {
    if (game.state !== 'paused') return;
    setState(game.pausedFrom || 'running');
    if (game.state === 'revealed') showSolution();
  }

  function onRevealed() {
    revealer.revealAll();
    setState('revealed');
    game.wait = 0;
    showSolution();
  }

  async function goNext() {
    if (!game.list.length) return;
    if (game.pos < game.list.length - 1) {
      game.pos++;
    } else if (settings.loop) {
      if (settings.shuffle) shuffleArray(game.list);
      game.pos = 0;
    } else {
      hideSolution();
      $('#endInfo').textContent = `${game.list.length} ${game.list.length === 1 ? 'Bild' : 'Bilder'} wurden aufgedeckt.`;
      setState('end');
      return;
    }
    if (await loadCurrent()) start();
  }

  async function goPrev() {
    if (!game.list.length || game.pos === 0) return;
    game.pos--;
    if (await loadCurrent()) start();
  }

  async function restart() {
    if (settings.shuffle) shuffleArray(game.list);
    game.pos = 0;
    if (await loadCurrent()) start();
  }

  function playPressed() {
    switch (game.state) {
      case 'ready': start(); break;
      case 'running': pause(); break;
      case 'paused': resume(); break;
      case 'revealed': settings.advance === 'auto' ? pause() : goNext(); break;
      case 'end': restart(); break;
    }
  }

  function revealPressed() {
    if (['ready', 'running', 'paused'].includes(game.state)) onRevealed();
  }

  function showSolution() {
    const title = game.rec && game.rec.title && game.rec.title.trim();
    if (!settings.showSolution || !title) return;
    $('#solutionText').textContent = title;
    $('#solution').classList.add('show');
  }
  function hideSolution() { $('#solution').classList.remove('show'); }

  function updateControls() {
    const s = game.state;
    const has = game.list.length > 0;
    const play = $('#btnPlay');
    const labels = {
      empty: '▶ Start', ready: '▶ Start', running: '⏸ Pause', paused: '▶ Weiter',
      revealed: settings.advance === 'auto' ? '⏸ Pause' : 'Nächstes Bild ⏭', end: '↻ Von vorn',
    };
    play.textContent = labels[s];
    play.disabled = !has;
    $('#btnPrev').disabled = !has || game.pos === 0 || s === 'end';
    $('#btnNext').disabled = !has || s === 'end';
    $('#btnReveal').disabled = !['ready', 'running', 'paused'].includes(s);
  }

  function updateHud() {
    const n = game.list.length;
    $('#counter').textContent = n ? `Bild ${Math.min(game.pos + 1, n)} von ${n}` : 'Keine Bilder';
    const total = clampInt(settings.duration, 3, 300) * 1000;
    let text = '';
    let progress = 0;
    const from = game.state === 'paused' ? game.pausedFrom : game.state;
    if (from === 'running' || game.state === 'ready') {
      progress = game.elapsed / total;
      if (settings.showTimer) text = `${Math.max(0, Math.ceil((total - game.elapsed) / 1000))} s`;
    } else if (from === 'revealed') {
      progress = 1;
      if (settings.advance === 'auto') {
        const left = Math.max(0, Math.ceil((settings.pauseAfter * 1000 - game.wait) / 1000));
        text = `weiter in ${left} s`;
      }
    } else if (game.state === 'end') {
      progress = 1;
    }
    $('#timer').textContent = text;
    $('#progressBar').style.width = `${Math.min(100, progress * 100)}%`;
    updateControls();
  }

  // Taktgeber
  let lastTick = performance.now();
  function tick() {
    const now = performance.now();
    const dt = Math.min(now - lastTick, 1500); // nach Ruhezustand keinen großen Sprung machen
    lastTick = now;
    if (game.state === 'running' && revealer.K) {
      const total = clampInt(settings.duration, 3, 300) * 1000;
      game.elapsed = Math.min(total, game.elapsed + dt);
      const interval = total / revealer.K;
      const shouldBe = Math.min(revealer.K, Math.floor(game.elapsed / interval + 1e-6));
      while (revealer.next < shouldBe) revealer.revealNext();
      if (revealer.done) onRevealed();
      updateHud();
    } else if (game.state === 'revealed' && settings.advance === 'auto') {
      game.wait += dt;
      if (game.wait >= settings.pauseAfter * 1000) {
        game.wait = 0;
        goNext();
      }
      updateHud();
    }
  }
  setInterval(tick, 100);

  $('#btnPlay').addEventListener('click', playPressed);
  $('#btnBigStart').addEventListener('click', start);
  $('#btnReveal').addEventListener('click', revealPressed);
  $('#btnNext').addEventListener('click', goNext);
  $('#btnPrev').addEventListener('click', goPrev);
  $('#btnRestart').addEventListener('click', restart);

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'f' || e.key === 'F') { toggleFullscreen(); e.preventDefault(); return; }
    if (currentView !== 'game') return;
    if (e.key === ' ') { playPressed(); e.preventDefault(); }
    else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === 'PageDown') { if (game.state !== 'end') goNext(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { goPrev(); e.preventDefault(); }
    else if (e.key === 'a' || e.key === 'A') revealPressed();
  });

  // Vollbild
  function toggleFullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      if (currentView !== 'game') showView('game');
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) req.call(el);
    }
  }
  const onFs = () => document.body.classList.toggle('fullscreen', !!(document.fullscreenElement || document.webkitFullscreenElement));
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  $('#btnFullscreen').addEventListener('click', toggleFullscreen);

  /* ================= Bilderverwaltung ================= */
  let thumbUrls = [];

  async function renderImages() {
    images = await DB.allImages();
    thumbUrls.forEach(u => URL.revokeObjectURL(u));
    thumbUrls = [];
    const grid = $('#imageGrid');
    grid.textContent = '';
    $('#imageCount').textContent = images.length ? `(${images.length})` : '';
    $('#btnExport').disabled = $('#btnDeleteAll').disabled = !images.length;

    images.forEach((rec, idx) => {
      const li = document.createElement('li');
      li.className = 'image-card';
      const img = document.createElement('img');
      const url = URL.createObjectURL(rec.thumb || rec.blob);
      thumbUrls.push(url);
      img.src = url;
      img.alt = rec.title || '';
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'meta';
      const pos = document.createElement('div');
      pos.className = 'pos';
      pos.textContent = `#${idx + 1} · ${rec.width}×${rec.height}`;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = rec.title || '';
      input.placeholder = 'Lösung / Titel';
      input.setAttribute('aria-label', 'Titel des Bildes');
      input.addEventListener('change', async () => {
        rec.title = input.value.trim();
        await DB.putImages([rec]);
        imagesDirty = true;
      });

      const actions = document.createElement('div');
      actions.className = 'actions';
      const mk = (label, title, fn, disabled) => {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = label;
        b.title = title;
        b.disabled = !!disabled;
        b.addEventListener('click', fn);
        actions.appendChild(b);
        return b;
      };
      mk('◀', 'Nach vorne', () => move(idx, -1), idx === 0);
      mk('▶', 'Nach hinten', () => move(idx, 1), idx === images.length - 1);
      mk('Löschen', 'Bild löschen', async () => {
        if (!confirm(`Bild „${rec.title || 'ohne Titel'}“ löschen?`)) return;
        await DB.deleteImage(rec.id);
        imagesDirty = true;
        renderImages();
      }).classList.add('danger');

      meta.append(pos, input, actions);
      li.append(img, meta);
      grid.appendChild(li);
    });
    updateStorageInfo();
  }

  async function move(idx, dir) {
    const j = idx + dir;
    if (j < 0 || j >= images.length) return;
    [images[idx], images[j]] = [images[j], images[idx]];
    images.forEach((r, i) => { r.order = i; });
    await DB.putImages(images);
    imagesDirty = true;
    renderImages();
  }

  async function updateStorageInfo() {
    if (!navigator.storage || !navigator.storage.estimate) return;
    const { usage = 0, quota = 0 } = await navigator.storage.estimate();
    const mb = v => (v / 1024 / 1024).toFixed(v > 1024 * 1024 * 100 ? 0 : 1);
    $('#storageInfo').textContent = quota ? `Belegter Speicher: ${mb(usage)} MB von etwa ${mb(quota)} MB` : '';
  }

  async function decodeFile(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file); } catch { /* Ersatzweg unten */ }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function scaleToBlob(src, maxSide, type, quality, background) {
    const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
    const s = Math.min(1, maxSide / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    const g = c.getContext('2d');
    if (background) { g.fillStyle = background; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res, rej) => c.toBlob(b => (b ? res({ blob: b, width: c.width, height: c.height }) : rej(new Error('Bild konnte nicht umgewandelt werden'))), type, quality));
  }

  function titleFromName(name) {
    return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  async function addFiles(files, titles) {
    const list = Array.from(files).filter(f => !f.type || f.type.startsWith('image/'));
    if (!list.length) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const status = $('#uploadStatus');
    const existing = await DB.allImages();
    let order = existing.reduce((m, r) => Math.max(m, r.order), -1) + 1;
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      status.textContent = `Verarbeite Bild ${i + 1} von ${list.length} …`;
      try {
        const src = await decodeFile(f);
        const full = await scaleToBlob(src, 1920, 'image/jpeg', 0.9, '#ffffff');
        const thumb = await scaleToBlob(src, 400, 'image/jpeg', 0.8, '#ffffff');
        if (src.close) src.close();
        await DB.addImage({
          title: titles ? titles[i] : titleFromName(f.name || ''),
          order: order++,
          blob: full.blob,
          thumb: thumb.blob,
          width: full.width,
          height: full.height,
          added: Date.now(),
        });
      } catch (err) {
        console.warn(err);
        failed.push(f.name || `Bild ${i + 1}`);
      }
    }
    const ok = list.length - failed.length;
    status.textContent = `${ok} ${ok === 1 ? 'Bild' : 'Bilder'} hinzugefügt.` +
      (failed.length ? ` Nicht lesbar: ${failed.join(', ')} (Format wird vom Browser evtl. nicht unterstützt, z. B. HEIC – bitte als JPG speichern).` : '');
    imagesDirty = true;
    renderImages();
  }

  $('#fileInput').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, () => dz.classList.remove('drag')));
  dz.addEventListener('drop', e => { e.preventDefault(); addFiles(e.dataTransfer.files); });
  // Dateien, die versehentlich neben die Ablagefläche fallen, nicht im Browser öffnen
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());

  $('#btnDeleteAll').addEventListener('click', async () => {
    if (!confirm(`Wirklich alle ${images.length} Bilder löschen? Das lässt sich nicht rückgängig machen – vorher ggf. eine Sicherung speichern.`)) return;
    await DB.clearImages();
    imagesDirty = true;
    renderImages();
  });

  /* ---------- Sicherung (Export / Import) ---------- */
  const blobToDataUrl = blob => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });

  $('#btnExport').addEventListener('click', async () => {
    const btn = $('#btnExport');
    btn.disabled = true;
    btn.textContent = 'Wird erstellt …';
    try {
      const list = await DB.allImages();
      const logo = await DB.getAsset('logo');
      const parts = ['{"app":"zeutrie-bilderraetsel","version":1,"settings":', JSON.stringify(settings),
        ',"logo":', JSON.stringify(logo ? await blobToDataUrl(logo) : null), ',"images":['];
      for (let i = 0; i < list.length; i++) {
        parts.push((i ? ',' : '') + JSON.stringify({ title: list[i].title || '', data: await blobToDataUrl(list[i].blob) }));
      }
      parts.push(']}');
      const url = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `zeutrie-bilderraetsel-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      btn.textContent = 'Sicherung speichern';
      btn.disabled = false;
    }
  });

  $('#importInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const status = $('#uploadStatus');
    try {
      status.textContent = 'Sicherung wird gelesen …';
      const data = JSON.parse(await file.text());
      if (data.app !== 'zeutrie-bilderraetsel' || !Array.isArray(data.images)) throw new Error('Keine gültige Sicherungsdatei');
      if (data.settings && confirm('Auch Einstellungen und Farben aus der Sicherung übernehmen?')) {
        settings = { ...DEFAULTS, ...data.settings, colors: { ...DEFAULTS.colors, ...(data.settings.colors || {}) } };
        saveSettings();
        fillSettingsForm();
        applyLook();
        if (data.logo) await setLogo(await (await fetch(data.logo)).blob());
      }
      const blobs = [];
      const titles = [];
      for (const im of data.images) {
        blobs.push(new File([await (await fetch(im.data)).blob()], 'bild.jpg', { type: 'image/jpeg' }));
        titles.push(im.title || '');
      }
      await addFiles(blobs, titles);
    } catch (err) {
      status.textContent = 'Sicherung konnte nicht geladen werden: ' + err.message;
    }
  });

  /* ================= Einstellungsformular ================= */
  const getPath = (obj, path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), obj);
  function setPath(obj, path, val) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], obj)[last] = val;
  }

  function fillSettingsForm() {
    $$('[data-setting]').forEach(el => {
      const v = getPath(settings, el.dataset.setting);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v;
    });
  }

  $$('[data-setting]').forEach(el => {
    const handler = () => {
      const key = el.dataset.setting;
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number') {
        v = parseInt(el.value, 10);
        if (Number.isNaN(v)) return;
        v = clampInt(v, +el.min, +el.max);
      } else v = el.value;
      setPath(settings, key, v);
      saveSettings();
      if (key.startsWith('colors.') || key === 'title') applyLook();
      if (key === 'shuffle') imagesDirty = true;
      updateHud();
    };
    el.addEventListener(el.type === 'color' || el.type === 'text' ? 'input' : 'change', handler);
    if (el.type === 'number') el.addEventListener('blur', () => { el.value = getPath(settings, el.dataset.setting); });
  });

  $$('[data-preset]').forEach(b => b.addEventListener('click', () => {
    settings.colors = { ...PRESETS[b.dataset.preset] };
    saveSettings();
    fillSettingsForm();
    applyLook();
  }));

  $('#btnResetSettings').addEventListener('click', () => {
    if (!confirm('Alle Einstellungen und Farben auf die Standardwerte zurücksetzen? Die Bilder bleiben erhalten.')) return;
    settings = { ...DEFAULTS, colors: { ...DEFAULTS.colors } };
    saveSettings();
    fillSettingsForm();
    applyLook();
    imagesDirty = true;
  });

  /* ---------- Logo ---------- */
  let logoUrl = null;
  async function setLogo(blob) {
    if (blob) await DB.setAsset('logo', blob); else await DB.deleteAsset('logo');
    showLogo(blob);
  }
  function showLogo(blob) {
    if (logoUrl) URL.revokeObjectURL(logoUrl);
    logoUrl = blob ? URL.createObjectURL(blob) : null;
    const el = $('#logo');
    el.hidden = !blob;
    if (blob) el.src = logoUrl;
  }
  $('#logoInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const src = await decodeFile(f);
      const { blob } = await scaleToBlob(src, 400, 'image/png');
      await setLogo(blob);
    } catch {
      alert('Das Logo konnte nicht gelesen werden.');
    }
  });
  $('#btnLogoRemove').addEventListener('click', () => setLogo(null));

  /* ================= Hilfsfunktionen & Start ================= */
  function clampInt(v, min, max) {
    v = Math.round(Number(v));
    if (!Number.isFinite(v)) v = min;
    return Math.min(max, Math.max(min, v));
  }

  fillSettingsForm();
  applyLook();
  DB.getAsset('logo').then(showLogo).catch(() => {});
  buildPlaylist().catch(err => {
    console.error(err);
    alert('Der Bildspeicher des Browsers ist nicht verfügbar (z. B. im privaten Modus). Bitte die Seite in einem normalen Browserfenster öffnen.');
  });
})();
