(() => {
  'use strict';
  // App-Hüllen: Android stellt window.ZeutrieNative bereit; Android und Windows laden die Seite von app.zeutrie.invalid
  const nativeApp = window.ZeutrieNative || null;
  const inApp = !!nativeApp || /\.invalid$/.test(location.hostname);
  const store = inApp ? 'die App' : 'der Browser';
  if (nativeApp) document.documentElement.classList.add('native-app');
  if (inApp) {
    document.querySelectorAll('[data-app-text]').forEach(el => { el.textContent = el.dataset.appText; });
    if (nativeApp) document.querySelectorAll('[data-android-text]').forEach(el => { el.textContent = el.dataset.androidText; });
  }

  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  /* ================= Einstellungen ================= */
  const PRESETS = {
    zeutrie: { name: 'Rot-Gelb', bg: '#1e1412', panel: '#2c1d19', accent: '#f4a51c', text: '#fbefe3', cover: '#d32f2f', cover2: '#fbc02d', lines: '#4a1a0e' },
    holz:    { name: 'Holz', bg: '#2b211b', panel: '#3a2d25', accent: '#c8873a', text: '#f5ede4', cover: '#5a3d29', cover2: '#8a6040', lines: '#2b211b' },
    nacht:   { name: 'Nacht', bg: '#0f1420', panel: '#1a2233', accent: '#4fa3ff', text: '#e8eef8', cover: '#22304d', cover2: '#3b4f78', lines: '#0f1420' },
    hell:    { name: 'Hell', bg: '#f1ede7', panel: '#ffffff', accent: '#b5562b', text: '#2a2522', cover: '#e0503a', cover2: '#f6c445', lines: '#f1ede7' },
    gruen:   { name: 'Grün', bg: '#14231c', panel: '#1f3329', accent: '#7cc46a', text: '#eef6ea', cover: '#2f6b3f', cover2: '#a7c957', lines: '#14231c' },
  };
  const COLOR_KEYS = ['bg', 'panel', 'accent', 'text', 'cover', 'cover2', 'lines'];
  const presetColors = key => Object.fromEntries(COLOR_KEYS.map(k => [k, PRESETS[key][k]]));

  const DEFAULTS = {
    v: 3,
    title: 'Zeutrie-Bilderrätsel',
    duration: 25,
    difficulty: 'medium',
    pieces: 50,
    advance: 'auto',
    pauseAfter: 6,
    shuffle: true,
    loop: false,
    showSolution: true,
    showTimer: true,
    sound: true,
    teams: 0,
    teamNames: '',
    colors: presetColors('zeutrie'),
  };
  // Schwierigkeitsgrade: Kachelzahl, Reihenfolge (0 = zufällig, höher = Mitte zuletzt), Tempo-Kurve (>1 = anfangs langsamer)
  const LEVELS = {
    easy:   { name: 'Leicht', pieces: 30, edgeBias: 0, curve: 0.85 },
    medium: { name: 'Mittel', pieces: 50, edgeBias: 1, curve: 1.25 },
    hard:   { name: 'Schwer', pieces: 80, edgeBias: 2.5, curve: 1.6 },
    custom: { name: 'Eigene Anzahl', pieces: null, edgeBias: 1, curve: 1.25 },
  };
  const level = () => {
    const l = LEVELS[settings.difficulty] || LEVELS.medium;
    return { ...l, pieces: l.pieces || clampInt(settings.pieces, 10, 150) };
  };
  const STORAGE_KEY = 'zeutrie-bilderraetsel-settings';
  const SCORE_KEY = 'zeutrie-bilderraetsel-scores';
  const SOLUTION_DELAY = 1300; // erst das ganze Bild, dann der Titel

  const mergeSettings = s => ({ ...DEFAULTS, ...s, v: DEFAULTS.v, colors: { ...DEFAULTS.colors, ...((s && s.colors) || {}) } });
  function loadSettings() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      // Version 1 hatte andere Standardwerte (20 Scherben, Holzfarben): auf die neuen Vorgaben umstellen
      if (!s.v || s.v < 2) { delete s.pieces; delete s.colors; }
      delete s.shape; // gibt es nicht mehr: immer Sechsecke
      return mergeSettings(s);
    } catch { return mergeSettings({}); }
  }
  let settings = loadSettings();
  const saveSettings = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* Speicher voll */ } };

  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function applyLook() {
    const c = settings.colors;
    const root = document.documentElement.style;
    for (const k of COLOR_KEYS) root.setProperty('--' + k, c[k]);
    root.setProperty('--accent-text', luminance(c.accent) > 0.179 ? '#1a120c' : '#ffffff');
    root.setProperty('--danger', luminance(c.panel) > 0.35 ? '#b3261e' : '#ff8a80');
    document.querySelector('meta[name="theme-color"]').content = c.bg;
    const title = settings.title || DEFAULTS.title;
    $$('.app-title').forEach(el => { el.textContent = title; });
    document.title = title;
    revealer.setColors({ bg: c.bg, cover: c.cover, cover2: c.cover2, lines: c.lines });
    $$('.preset').forEach(b => {
      const p = PRESETS[b.dataset.preset];
      b.classList.toggle('active', COLOR_KEYS.every(k => p[k].toLowerCase() === (c[k] || '').toLowerCase()));
    });
  }

  /* ================= Ansichten ================= */
  const revealer = new Revealer($('#stage'));
  let currentView = 'game';
  let imagesDirty = false;  // Bilder geändert (Titel, Reihenfolge, hinzugefügt, gelöscht)
  let playlistDirty = true; // Spiel komplett neu aufbauen (Start, Zufallsreihenfolge, Zurücksetzen)
  let shapeDirty = false;   // Schwierigkeit/Kachelzahl geändert

  const pendingSaves = new Set();
  const flushSaves = () => Promise.all([...pendingSaves].map(fn => fn()));

  async function showView(view) {
    // offene Eingabe abschließen (löst change/blur aus, bevor die Ansicht verschwindet)
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches('input, select')) document.activeElement.blur();
    currentView = view;
    document.body.dataset.view = view;
    $$('.tab').forEach(t => {
      const on = t.dataset.view === view;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on);
    });
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + view; });
    // nur pausieren, wenn noch eine Uhr läuft (nicht bei fertiger Lösung im Modus „per Button“)
    const timerRunning = game.state === 'running' ||
      (game.state === 'revealed' && (settings.advance === 'auto' || !game.solutionShown));
    if (view !== 'game' && timerRunning) pause(true);
    if (view === 'game') {
      await flushSaves();
      if (playlistDirty) await buildPlaylist();
      else if (imagesDirty) await refreshImages();
      // neue Schwierigkeit sofort anwenden, aber kein schon gelöstes Bild wieder verdecken
      if (shapeDirty && (game.state === 'ready' || (game.state === 'paused' && game.pausedFrom === 'running'))) {
        if (await loadCurrent()) setState('ready');
      }
      shapeDirty = false;
      // inzwischen auf „per Button“ umgestellt: fertige Lösung nicht als „angehalten“ stehen lassen
      if (game.state === 'paused' && game.pausedFrom === 'revealed' && settings.advance === 'manual' && game.solutionShown) resume();
    }
    if (view === 'images') renderImages();
  }
  $$('.tab').forEach(t => t.addEventListener('click', () => showView(t.dataset.view)));
  $$('[data-goto]').forEach(b => b.addEventListener('click', () => showView(b.dataset.goto)));

  /* ================= Dialog ================= */
  function ask(text, buttons) {
    const dlg = $('#dialog');
    $('#dialogText').textContent = text;
    const box = $('#dialogButtons');
    box.textContent = '';
    buttons.forEach(b => {
      const el = document.createElement('button');
      el.className = 'btn' + (b.style ? ' ' + b.style : '');
      el.value = b.value;
      el.textContent = b.label;
      box.appendChild(el);
    });
    dlg.returnValue = '';
    return new Promise(resolve => {
      dlg.addEventListener('close', () => resolve(dlg.returnValue || null), { once: true });
      dlg.showModal();
      const primary = box.querySelector('.primary') || box.lastElementChild;
      if (primary) primary.focus();
    });
  }
  const confirmDlg = (text, okLabel, danger) =>
    ask(text, [{ label: 'Abbrechen', value: 'no' }, { label: okLabel, value: 'yes', style: danger ? 'danger' : 'primary' }])
      .then(v => v === 'yes');
  const info = text => ask(text, [{ label: 'OK', value: 'ok', style: 'primary' }]);

  /* ================= Spiel ================= */
  const game = {
    state: 'empty', // empty | ready | running | paused | revealed | end
    pausedFrom: null,
    list: [],
    pos: 0,
    fresh: true,
    elapsed: 0,
    wait: 0,
    solutionShown: false,
    stopValue: 0,
    lastSecond: null,
    url: null,
    rec: null,
    loadSeq: 0,
    busy: false,
    scored: false,
    broken: new Set(), // Bilder, die sich nicht laden ließen
  };
  let images = [];

  function setState(s) {
    game.state = s;
    document.body.dataset.state = s;
    document.body.dataset.welcome = (s === 'ready' && game.pos === 0 && game.fresh) ? '1' : '0';
    updateHud();
    wake();
    updateWakeLock();
  }

  // Bildschirm während des Spiels wach halten (bei automatischem Ablauf berührt niemand Maus oder Tastatur)
  let wakeLock = null;
  let wakeLockBusy = false;
  async function updateWakeLock() {
    if (!('wakeLock' in navigator) || wakeLockBusy) return;
    wakeLockBusy = true;
    try {
      for (;;) {
        const want = document.visibilityState === 'visible' && ['running', 'revealed', 'paused'].includes(game.state);
        if (want === !!wakeLock) break;
        if (want) {
          const lock = await navigator.wakeLock.request('screen');
          lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
          wakeLock = lock;
        } else {
          const lock = wakeLock;
          wakeLock = null;
          await lock.release();
        }
      }
    } catch { /* nicht erlaubt (z. B. Energiesparmodus): dann eben ohne */ }
    finally { wakeLockBusy = false; }
  }
  document.addEventListener('visibilitychange', () => updateWakeLock());

  function shuffleArray(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /**
   * Bilder neu einlesen, ohne ein angefangenes Spiel abzubrechen: gelöschte Bilder fallen heraus,
   * neue kommen hinten dazu, die Position bleibt erhalten.
   */
  async function refreshImages() {
    imagesDirty = false;
    const fresh = await DB.allImages();
    const ids = new Set(fresh.map(r => r.id));
    const same = game.list.length === ids.size && game.list.every(id => ids.has(id));
    const started = game.list.length > 0 && !['empty', 'end'].includes(game.state) && !(game.state === 'ready' && game.fresh);
    if (!same && !started) return buildPlaylist();
    const kept = game.list.filter(id => ids.has(id));
    if (started && !kept.length) return buildPlaylist(); // komplett neue Sammlung: neues Spiel
    images = fresh;
    const curId = game.list[game.pos];
    if (!started) {
      if (!settings.shuffle && game.state === 'ready') game.list = images.map(r => r.id); // geänderte Reihenfolge
    } else {
      const before = game.list.slice(0, game.pos).filter(id => ids.has(id)).length;
      const known = new Set(kept);
      const added = images.map(r => r.id).filter(id => !known.has(id) && !game.broken.has(id));
      if (settings.shuffle) shuffleArray(added);
      let list = kept.concat(added);
      let pos = ids.has(curId) ? list.indexOf(curId) : before;
      if (!settings.shuffle) {
        // feste Reihenfolge: noch kommende Bilder so sortieren wie unter „Bilder“
        const rank = new Map(images.map((r, i) => [r.id, i]));
        const keepUpTo = ids.has(curId) ? pos + 1 : pos;
        list = list.slice(0, keepUpTo).concat(list.slice(keepUpTo).sort((a, b) => rank.get(a) - rank.get(b)));
      }
      game.list = list;
      if (pos >= list.length) {
        // das gelöschte Bild war das letzte: nicht auf ein schon gelöstes Bild zurückspringen
        if (settings.loop) pos = 0;
        else { game.pos = list.length - 1; updateWelcome(); showEnd(); return; }
      }
      game.pos = pos;
      updateWelcome();
    }
    if (game.list[game.pos] !== curId) {
      // aktuelles Bild gelöscht oder anderes erstes Bild: neu laden
      if (await loadCurrent()) setState('ready');
      return;
    }
    if (game.rec) game.rec = images.find(r => r.id === game.rec.id) || game.rec;
    // Lösung auf einem schon gelösten Bild an einen geänderten oder neu eingetragenen Titel anpassen
    const solved = game.state === 'revealed' || (game.state === 'paused' && game.pausedFrom === 'revealed');
    if (solved && game.solutionShown) {
      const t = solutionTitle();
      if (t) { $('#solutionText').textContent = t; $('#solution').classList.add('show'); } else hideSolution();
    }
    updateHud();
  }

  async function buildPlaylist() {
    imagesDirty = false;
    playlistDirty = false;
    images = await DB.allImages();
    game.list = images.map(r => r.id);
    if (settings.shuffle) shuffleArray(game.list);
    game.pos = 0;
    game.fresh = true;
    hideSolution();
    updateWelcome();
    if (!game.list.length) {
      revealer.clear();
      setState('empty');
      return;
    }
    if (await loadCurrent()) setState('ready');
  }

  function updateWelcome() {
    const n = game.list.length;
    $('#welcomeSub').textContent = n
      ? `${n} ${n === 1 ? 'Rätselbild' : 'Rätselbilder'} · ${level().name === 'Eigene Anzahl' ? level().pieces + ' Kacheln' : level().name} · je ${settings.duration} Sekunden`
      : '';
  }

  async function loadCurrent() {
    const seq = ++game.loadSeq;
    const rec = images.find(r => r.id === game.list[game.pos]);
    if (!rec) return false;
    const url = URL.createObjectURL(rec.blob);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { /* unten geprüft */ }
    if (seq !== game.loadSeq) { URL.revokeObjectURL(url); return false; }
    if (!img.naturalWidth) {
      URL.revokeObjectURL(url);
      await info(`Das Bild „${rec.title || 'ohne Titel'}“ konnte nicht geladen werden und wird übersprungen.`);
      game.broken.add(rec.id);
      game.list.splice(game.pos, 1);
      if (!game.list.length) { revealer.clear(); setState('empty'); return false; }
      if (game.pos >= game.list.length) {
        // war das letzte Bild: nicht auf ein schon gelöstes Bild zurückspringen
        if (!settings.loop) { game.pos = game.list.length - 1; showEnd(); return false; }
        game.pos = 0;
      }
      return loadCurrent();
    }
    if (game.url) URL.revokeObjectURL(game.url);
    game.url = url;
    game.rec = rec;
    hideSolution();
    const lv = level();
    revealer.setImage(img, { pieces: lv.pieces, edgeBias: lv.edgeBias });
    game.elapsed = 0;
    game.wait = 0;
    game.stopValue = 0;
    game.scored = false;
    game.lastSecond = null;
    updateHud();
    return true;
  }

  const totalMs = () => clampInt(settings.duration, 3, 300) * 1000;

  /** Wie viele Kacheln nach `elapsed` ms offen sein sollen: die erste sofort, danach leicht beschleunigend. */
  function targetCount(elapsed) {
    const K = revealer.K;
    if (K <= 1) return K;
    const p = Math.min(1, elapsed / totalMs());
    return Math.min(K, 1 + Math.floor((K - 1) * Math.pow(p, level().curve) + 1e-6));
  }

  function start() {
    if (game.state === 'empty' || !revealer.K) return;
    AudioFX.unlock();
    game.fresh = false;
    game.elapsed = 0;
    game.wait = 0;
    setState('running');
    advanceReveal();
  }

  function pause(silent) {
    if (game.state !== 'running' && game.state !== 'revealed') return;
    game.pausedFrom = game.state;
    if (game.state === 'running') {
      game.stopValue = revealer.covered;
      if (!silent) AudioFX.stop();
    }
    setState('paused');
  }

  function resume() {
    if (game.state !== 'paused') return;
    if (game.pausedFrom === 'running') game.stopValue = 0; // falsch geraten: Punktwert läuft weiter mit
    setState(game.pausedFrom || 'running');
  }

  function onRevealed(byButton) {
    if (byButton && !game.stopValue) game.stopValue = revealer.covered;
    if (!byButton) game.stopValue = 0; // Zeit abgelaufen: keine Punkte mehr
    revealer.revealAll();
    game.wait = 0;
    game.solutionShown = false;
    // Ohne Lösungstext gleich den Abschlussklang, keine stumme Wartezeit
    if (!solutionTitle()) { game.solutionShown = true; AudioFX.fanfare(); }
    setState('revealed');
  }

  function solutionTitle() {
    const t = game.rec && game.rec.title && game.rec.title.trim();
    return settings.showSolution && t ? t : '';
  }
  const solutionDelay = () => (solutionTitle() ? SOLUTION_DELAY : 0);

  /** Bildwechsel nacheinander ausführen: solange ein Bild lädt, zählen weitere Klicks nicht. */
  async function busy(fn) {
    if (game.busy) return;
    game.busy = true;
    try { await fn(); } finally { game.busy = false; }
  }

  const goNext = () => busy(async () => {
    if (!game.list.length || game.state === 'end') return;
    if (game.pos < game.list.length - 1) {
      game.pos++;
    } else if (settings.loop) {
      if (settings.shuffle) shuffleArray(game.list);
      game.pos = 0;
    } else {
      showEnd();
      return;
    }
    if (await loadCurrent()) start();
  });

  const goPrev = () => busy(async () => {
    if (!game.list.length || game.pos === 0 || game.state === 'end') return;
    game.pos--;
    if (await loadCurrent()) setState('ready');
  });

  const restart = () => busy(async () => {
    // Neue Runde: Punkte der letzten Runde behalten oder auf 0 setzen?
    if (teamList().some((_, i) => scores[i] > 0)) {
      const choice = await ask('Neue Runde: Wie soll es mit dem Punktestand weitergehen?', [
        { label: 'Punkte behalten', value: 'keep' },
        { label: 'Punkte auf 0 setzen', value: 'reset', style: 'primary' },
      ]);
      if (!choice) return;
      if (choice === 'reset') { scores = []; scoreHistory = []; saveScores(); renderTeams(); }
    }
    if (settings.shuffle) shuffleArray(game.list);
    else game.list = images.map(r => r.id); // geänderte Reihenfolge übernehmen
    game.pos = 0;
    game.fresh = true;
    if (await loadCurrent()) setState('ready');
  });

  function showEnd() {
    game.loadSeq++; // ein noch ladendes Bild nicht mehr starten
    hideSolution();
    const n = game.list.length;
    $('#endInfo').textContent = `Alle ${n} ${n === 1 ? 'Bild wurde' : 'Bilder wurden'} aufgedeckt.`;
    const rank = $('#ranking');
    rank.textContent = '';
    const teams = teamList();
    rank.hidden = !teams.length;
    if (teams.length) {
      const list = teams.map((name, i) => ({ name, pts: scores[i] || 0 })).sort((a, b) => b.pts - a.pts);
      const top = list[0].pts;
      let place = 0;
      list.forEach((t, i) => {
        if (i === 0 || t.pts !== list[i - 1].pts) place = i + 1; // Gleichstand = gleicher Platz
        const li = document.createElement('li');
        li.textContent = `${place}. ${t.name}: ${t.pts} ${t.pts === 1 ? 'Punkt' : 'Punkte'}`;
        if (top > 0 && t.pts === top) li.classList.add('winner');
        rank.appendChild(li);
      });
    }
    AudioFX.fanfare();
    setState('end');
  }

  function playPressed() {
    AudioFX.unlock();
    switch (game.state) {
      case 'ready': start(); break;
      case 'running': pause(); break;
      case 'paused': resume(); break;
      case 'revealed': settings.advance === 'auto' ? pause() : goNext(); break;
      case 'end': restart(); break;
    }
  }

  const canReveal = () => ['ready', 'running'].includes(game.state) || (game.state === 'paused' && game.pausedFrom === 'running');
  const canHint = () => game.state === 'paused' && game.pausedFrom === 'running' && revealer.covered > 1;

  function revealPressed() { if (canReveal()) onRevealed(true); }

  function hintPressed() {
    if (!canHint()) return;
    revealer.revealNext();
    AudioFX.plop();
    game.stopValue = revealer.covered;
    // Zeit passend nachziehen, damit beim Weiterlaufen kein Sprung entsteht
    const K = revealer.K, n = revealer.next;
    game.elapsed = Math.max(game.elapsed, totalMs() * Math.pow((n - 1) / (K - 1), 1 / level().curve));
    updateHud();
  }

  function showSolution() {
    game.solutionShown = true;
    AudioFX.fanfare();
    const title = solutionTitle();
    if (!title) return;
    $('#solutionText').textContent = title;
    $('#solution').classList.add('show');
  }
  function hideSolution() { $('#solution').classList.remove('show'); }

  function advanceReveal() {
    const target = targetCount(game.elapsed);
    let added = false;
    while (revealer.next < target) { revealer.revealNext(); added = true; }
    if (added) AudioFX.plop();
    if (revealer.done) onRevealed(false);
  }

  function updateControls() {
    const s = game.state;
    const has = game.list.length > 0;
    const play = $('#btnPlay');
    const labels = {
      empty: '▶ Start', ready: '▶ Start', running: '⏸ Anhalten', paused: '▶ Weiter',
      revealed: settings.advance === 'auto' ? '⏸ Anhalten' : 'Nächstes Bild ⏭', end: '↻ Von vorn',
    };
    play.textContent = labels[s];
    play.disabled = !has;
    $('#btnPrev').disabled = !has || game.pos === 0 || s === 'end';
    $('#btnNext').disabled = !has || s === 'end';
    $('#btnNext').hidden = s === 'revealed' && settings.advance === 'manual';
    $('#btnReveal').disabled = !canReveal();
    $('#btnHint').hidden = !canHint();
  }

  function updateHud() {
    const n = game.list.length;
    $('#counter').textContent = n ? `Bild ${Math.min(game.pos + 1, n)} von ${n}` : 'Keine Bilder';
    const total = totalMs();
    const from = game.state === 'paused' ? game.pausedFrom : game.state;
    let text = '';
    let progress = 0;
    let urgent = false;
    if (game.state === 'paused') {
      text = 'angehalten';
      progress = from === 'revealed' ? 1 : game.elapsed / total;
    } else if (from === 'running' || from === 'ready') {
      progress = game.elapsed / total;
      const left = Math.max(0, Math.ceil((total - game.elapsed) / 1000));
      if (settings.showTimer) text = `${left} s`;
      urgent = from === 'running' && left <= 5;
    } else if (from === 'revealed') {
      progress = 1;
      if (settings.advance === 'auto') {
        const left = Math.max(1, Math.ceil((solutionDelay() + settings.pauseAfter * 1000 - game.wait) / 1000));
        text = `weiter in ${left} s`;
      }
    } else if (game.state === 'end') {
      progress = 1;
    }
    const timer = $('#timer');
    timer.textContent = text;
    timer.classList.toggle('urgent', urgent);
    $('#progressBar').style.width = `${Math.min(100, progress * 100)}%`;
    updateScoreValue();
    updateControls();
  }

  // Taktgeber
  let lastTick = performance.now();
  function tick() {
    const now = performance.now();
    const dt = Math.min(now - lastTick, 1500); // nach Ruhezustand keinen großen Sprung machen
    lastTick = now;
    if (currentView !== 'game') return; // in Bilder/Einstellungen läuft nichts im Hintergrund weiter
    if (game.state === 'running' && revealer.K) {
      game.elapsed = Math.min(totalMs(), game.elapsed + dt);
      advanceReveal();
      if (game.state === 'running') {
        const left = Math.ceil((totalMs() - game.elapsed) / 1000);
        if (left !== game.lastSecond) {
          if (left <= 5 && left > 0 && game.lastSecond !== null) AudioFX.tick();
          game.lastSecond = left;
        }
      }
      updateHud();
    } else if (game.state === 'revealed') {
      game.wait += dt;
      if (!game.solutionShown && game.wait >= SOLUTION_DELAY) showSolution();
      if (settings.advance === 'auto' && game.wait >= solutionDelay() + settings.pauseAfter * 1000) {
        game.wait = 0;
        goNext();
      }
      updateHud();
    }
  }
  setInterval(tick, 100);

  // Doppelklick zählt als ein Klick (sonst: Start und gleich wieder Anhalten, oder ein Bild übersprungen)
  const single = fn => e => { if (e.detail > 1) return; fn(); };
  $('#btnPlay').addEventListener('click', single(playPressed));
  $('#btnBigStart').addEventListener('click', single(start));
  $('#btnWelcomeStart').addEventListener('click', single(start));
  $('#btnReveal').addEventListener('click', revealPressed);
  $('#btnHint').addEventListener('click', hintPressed);
  $('#btnNext').addEventListener('click', single(goNext));
  $('#btnPrev').addEventListener('click', single(goPrev));
  $('#btnRestart').addEventListener('click', single(restart));

  // Per Maus angeklickte Buttons merken: Leertaste/Enter steuern danach das Spiel. Per Tab-Taste
  // angesteuerte Buttons lösen dagegen wie gewohnt selbst aus (Bedienung nur mit Tastatur).
  let pointerButton = null;
  document.addEventListener('pointerdown', e => { pointerButton = e.target instanceof Element ? e.target.closest('button') : null; }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Tab') pointerButton = null; }, true);

  document.addEventListener('keydown', e => {
    const target = e.target instanceof Element ? e.target : document.body;
    if (target.closest('input, select, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.repeat) {
      // gehaltene Taste: nichts auslösen, auch keinen Klick auf einen fokussierten Button
      if (currentView === 'game' && [' ', 'Enter', 'ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp'].includes(e.key)) e.preventDefault();
      return;
    }
    // Leertaste/Enter steuern das Spiel, nicht den zuletzt angeklickten Button
    const btn = target.closest('button');
    if (currentView === 'game' && (e.key === ' ' || e.key === 'Enter') && btn) {
      if (btn !== pointerButton) return; // per Tastatur angesteuert: der Button selbst ist gemeint
      btn.blur();
    }
    const k = e.key;
    if (k === 'f' || k === 'F') { toggleFullscreen(); e.preventDefault(); return; }
    if (k === 'm' || k === 'M') { toggleSound(); return; }
    if (currentView !== 'game') return;
    if (k === ' ') { playPressed(); e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'PageDown') { goNext(); e.preventDefault(); }
    else if (k === 'Enter') { goNext(); e.preventDefault(); }
    else if (k === 'ArrowLeft' || k === 'PageUp') { goPrev(); e.preventDefault(); }
    else if (k === 'a' || k === 'A') revealPressed();
    else if (k === 't' || k === 'T' || k === '+') hintPressed();
    else if (/^[1-4]$/.test(k)) award(+k - 1);
  });

  /* ---------- Ton ---------- */
  function applySound() {
    AudioFX.setEnabled(settings.sound);
    document.body.classList.toggle('sound-off', !settings.sound);
    const btn = $('#btnSound');
    btn.setAttribute('aria-pressed', settings.sound);
    btn.querySelector('use').setAttribute('href', settings.sound ? '#i-sound' : '#i-mute');
  }
  function toggleSound() {
    settings.sound = !settings.sound;
    saveSettings();
    applySound();
    fillSettingsForm();
  }
  $('#btnSound').addEventListener('click', toggleSound);

  /* ---------- Vollbild ---------- */
  // In der Android-App läuft die Seite ohnehin randlos; dort schaltet „Vollbild“ nur die Bühnenansicht um.
  let pseudoFs = false;
  const isFullscreen = () => pseudoFs || !!(document.fullscreenElement || document.webkitFullscreenElement);
  function toggleFullscreen() {
    const el = document.documentElement;
    if (nativeApp) {
      pseudoFs = !pseudoFs;
      if (pseudoFs && currentView !== 'game') showView('game');
      onFs();
      return;
    }
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else {
      if (currentView !== 'game') showView('game');
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) req.call(el);
    }
  }
  const onFs = () => {
    const fs = isFullscreen();
    document.body.classList.toggle('fullscreen', fs);
    $('#btnFullscreen').querySelector('use').setAttribute('href', fs ? '#i-fs-exit' : '#i-fs');
    wake();
  };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);
  $('#btnFullscreen').addEventListener('click', toggleFullscreen);
  $('#btnExitFs').addEventListener('click', toggleFullscreen);

  // Steuerleiste im Vollbild nach 3 s ohne Bewegung abblenden
  let idleTimer = 0;
  function wake() {
    document.body.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      const autoRunning = game.state === 'running' || (game.state === 'revealed' && settings.advance === 'auto');
      if (document.body.classList.contains('fullscreen') && autoRunning) {
        document.body.classList.add('idle');
      }
    }, 3000);
  }
  ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, wake, { passive: true }));

  /* ================= Punkte ================= */
  let scores = [];
  let scoreHistory = [];
  try { scores = JSON.parse(localStorage.getItem(SCORE_KEY) || '[]'); } catch { scores = []; }
  const saveScores = () => { try { localStorage.setItem(SCORE_KEY, JSON.stringify(scores)); } catch { /* Speicher voll */ } };

  function teamList() {
    const n = clampInt(settings.teams, 0, 4);
    if (!n) return [];
    const names = (settings.teamNames || '').split(',').map(s => s.trim()).filter(Boolean);
    return Array.from({ length: n }, (_, i) => names[i] || `Team ${i + 1}`);
  }

  function currentValue() {
    if (game.scored) return 0;
    if (game.state === 'running') return Math.max(1, revealer.covered);
    if (game.state === 'paused' && game.pausedFrom === 'running') return Math.max(1, game.stopValue || revealer.covered);
    if (game.state === 'revealed' || game.state === 'paused') return game.stopValue;
    return 0;
  }

  function renderTeams() {
    const teams = teamList();
    $('#scoreboard').hidden = !teams.length;
    const box = $('#teams');
    box.textContent = '';
    teams.forEach((name, i) => {
      const b = document.createElement('button');
      b.className = 'team';
      b.dataset.team = i;
      b.title = `Punkte für ${name} (Taste ${i + 1})`;
      b.innerHTML = `<span class="key">${i + 1}</span><span class="name"></span><span class="pts">${scores[i] || 0}</span>`;
      b.querySelector('.name').textContent = name;
      b.addEventListener('click', () => award(i));
      box.appendChild(b);
    });
    $('#btnUndoScore').disabled = !scoreHistory.length;
    updateScoreValue();
  }

  function updateScoreValue() {
    if (!teamList().length) return;
    const v = currentValue();
    let text;
    if (v) text = `Richtig geraten: +${v} ${v === 1 ? 'Punkt' : 'Punkte'}`;
    else if (game.scored) text = 'Punkte für dieses Bild vergeben';
    else if (game.state === 'revealed') text = 'Zeit abgelaufen: keine Punkte';
    else text = 'Punkte je Bild: verdeckte Kacheln';
    $('#scoreValue').textContent = text;
    $$('.team').forEach(b => { b.disabled = !v; });
  }

  function award(i) {
    if (i >= teamList().length) return;
    const v = currentValue();
    if (!v) return;
    scores[i] = (scores[i] || 0) + v;
    scoreHistory.push({ team: i, value: v, seq: game.loadSeq });
    game.scored = true;
    saveScores();
    AudioFX.point();
    renderTeams();
    const el = $(`.team[data-team="${i}"]`);
    if (el) el.classList.add('bump');
    // Richtig geraten: Bild auflösen
    if (game.state === 'running' || (game.state === 'paused' && game.pausedFrom === 'running')) onRevealed(true);
  }

  $('#btnUndoScore').addEventListener('click', () => {
    const last = scoreHistory.pop();
    if (!last) return;
    scores[last.team] = Math.max(0, (scores[last.team] || 0) - last.value);
    if (last.seq === game.loadSeq) game.scored = false; // Punkte für dieses Bild wieder vergebbar
    saveScores();
    renderTeams();
  });
  $('#btnResetScores').addEventListener('click', async () => {
    if (!await confirmDlg('Den Punktestand aller Teams auf 0 setzen?', 'Auf 0 setzen', true)) return;
    scores = [];
    scoreHistory = [];
    saveScores();
    renderTeams();
  });

  /* ================= Bilderverwaltung ================= */
  let thumbUrls = [];
  const CAMERA_NAME = /^(img|dsc|dscn|dscf|pxl|mvimg|whatsapp|screenshot|bildschirmfoto|photo|foto|image|bild|p\d{5,}|\d{6,})/i;

  async function renderImages() {
    await flushSaves();
    images = await DB.allImages();
    thumbUrls.forEach(u => URL.revokeObjectURL(u));
    thumbUrls = [];
    const grid = $('#imageGrid');
    grid.textContent = '';
    $('#imageCount').textContent = images.length ? `(${images.length})` : '';
    $('#btnExport').disabled = $('#btnDeleteAll').disabled = !images.length;
    $('#emptyList').hidden = images.length > 0;

    images.forEach((rec, idx) => {
      const li = document.createElement('li');
      li.className = 'image-card';
      li.classList.toggle('needs-title', !rec.title);
      const img = document.createElement('img');
      const url = URL.createObjectURL(rec.thumb || rec.blob);
      thumbUrls.push(url);
      img.src = url;
      img.alt = rec.title || `Bild ${idx + 1}`;
      img.loading = 'lazy';

      const meta = document.createElement('div');
      meta.className = 'meta';
      const pos = document.createElement('div');
      pos.className = 'pos';
      pos.innerHTML = `<span>Nr. ${idx + 1}</span><span class="saved">✓ gespeichert</span>`;
      const input = document.createElement('input');
      input.type = 'text';
      input.value = rec.title || '';
      input.placeholder = 'Lösung eintragen …';
      input.setAttribute('aria-label', `Lösung für Bild ${idx + 1}`);
      let saveTimer = 0;
      const save = async () => {
        clearTimeout(saveTimer);
        const v = input.value.trim();
        if (v === (rec.title || '')) return;
        rec.title = v;
        await DB.putImages([rec]);
        imagesDirty = true;
        li.classList.toggle('needs-title', !v);
        const s = pos.querySelector('.saved');
        s.classList.add('show');
        setTimeout(() => s.classList.remove('show'), 1500);
        updateTitleWarning();
      };
      const flush = () => { pendingSaves.delete(flush); return save(); };
      input.addEventListener('input', () => {
        imagesDirty = true;
        clearTimeout(saveTimer);
        pendingSaves.add(flush);
        saveTimer = setTimeout(flush, 500);
      });
      input.addEventListener('change', flush);
      input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });

      const actions = document.createElement('div');
      actions.className = 'actions';
      const mk = (label, aria, fn, disabled) => {
        const b = document.createElement('button');
        b.className = 'btn';
        b.textContent = label;
        b.title = aria;
        b.setAttribute('aria-label', aria);
        b.disabled = !!disabled;
        b.addEventListener('click', fn);
        actions.appendChild(b);
        return b;
      };
      mk('◀', `Bild ${idx + 1} nach vorne verschieben`, () => move(idx, -1), idx === 0);
      mk('▶', `Bild ${idx + 1} nach hinten verschieben`, () => move(idx, 1), idx === images.length - 1);
      mk('Löschen', `Bild ${idx + 1} löschen`, async () => {
        if (!await confirmDlg(`Bild „${rec.title || 'ohne Titel'}“ löschen?`, 'Löschen', true)) return;
        await DB.deleteImage(rec.id);
        imagesDirty = true;
        renderImages();
      }).classList.add('danger');

      meta.append(pos, input, actions);
      li.append(img, meta);
      grid.appendChild(li);
    });
    updateTitleWarning();
    updateStorageInfo();
  }

  function updateTitleWarning() {
    const missing = images.filter(r => !r.title).length;
    const el = $('#titleWarning');
    el.hidden = !missing;
    el.textContent = missing
      ? `${missing} ${missing === 1 ? 'Bild hat' : 'Bilder haben'} noch keine Lösung. Tragen Sie unter den rot markierten Bildern ein, was zu sehen ist.`
      : '';
  }

  async function move(idx, dir) {
    await flushSaves();
    const j = idx + dir;
    if (j < 0 || j >= images.length) return;
    [images[idx], images[j]] = [images[j], images[idx]];
    images.forEach((r, i) => { r.order = i; });
    await DB.putImages(images);
    imagesDirty = true;
    await renderImages();
    const card = $$('.image-card')[j];
    const btn = card && card.querySelectorAll('.actions .btn')[dir < 0 ? 0 : 1];
    if (btn && !btn.disabled) btn.focus();
  }

  async function updateStorageInfo() {
    const n = images.length;
    if (!n) { $('#storageInfo').textContent = ''; return; }
    let text = `${n} ${n === 1 ? 'Bild' : 'Bilder'}`;
    if (navigator.storage && navigator.storage.estimate) {
      const { usage = 0 } = await navigator.storage.estimate();
      text += ` · ca. ${(usage / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB gespeichert`;
    }
    $('#storageInfo').textContent = text;
  }

  async function decodeFile(file) {
    if (window.createImageBitmap) {
      // Drehung aus den Kameradaten (EXIF) übernehmen, damit Handyfotos nicht quer liegen
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* Ersatzweg unten */ }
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
    const base = name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    // Kameranamen wie „IMG 20240512“ oder „DSC0042“ wären keine sinnvolle Lösung
    return CAMERA_NAME.test(base) && /\d{3,}/.test(base) ? '' : base;
  }

  const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
  const byName = (a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'de', { numeric: true });
  function pickImages(files) {
    return Array.from(files).filter(f => (f.type ? f.type.startsWith('image/') : IMAGE_EXT.test(f.name))).sort(byName);
  }

  /**
   * Bilder verkleinern und speichern. keepJpeg: JPEGs, die schon klein genug sind, unverändert übernehmen
   * (beim Laden einer Sicherung, sonst verlöre jedes Bild bei jedem Durchlauf etwas Qualität).
   */
  async function addFiles(list, titles, { keepJpeg = false } = {}) {
    if (!list.length) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const status = $('#uploadStatus');
    const existing = await DB.allImages();
    let order = existing.reduce((m, r) => Math.max(m, r.order), -1) + 1;
    const failed = [];
    let quotaMissing = 0; // Anzahl Bilder, die wegen vollem Speicher fehlen
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      status.textContent = `Verarbeite Bild ${i + 1} von ${list.length} …`;
      try {
        const src = await decodeFile(f);
        const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
        const full = keepJpeg && f.type === 'image/jpeg' && Math.max(w, h) <= 1920
          ? { blob: f, width: w, height: h }
          : await scaleToBlob(src, 1920, 'image/jpeg', 0.9, '#ffffff');
        const thumb = await scaleToBlob(src, 480, 'image/jpeg', 0.8, '#ffffff');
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
        if (err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED')) { quotaMissing = list.length - i; break; } // weitere passen auch nicht
        failed.push(f.name || `Bild ${i + 1}`);
      }
    }
    const ok = list.length - failed.length - quotaMissing;
    status.textContent = `✓ ${ok} ${ok === 1 ? 'Bild' : 'Bilder'} hinzugefügt.` +
      (failed.length ? ` Nicht lesbar: ${failed.join(', ')}. Dieses Format kann ${store} nicht öffnen (z. B. HEIC vom iPhone), bitte als JPG speichern.` : '') +
      (quotaMissing ? ` Der Speicher ${inApp ? 'der App' : 'des Browsers'} ist voll: ${quotaMissing} ${quotaMissing === 1 ? 'Bild wurde' : 'Bilder wurden'} nicht gespeichert. Bitte einige Bilder löschen oder auf einem Gerät mit mehr freiem Speicher arbeiten.` : '');
    imagesDirty = true;
    if (currentView === 'game') await refreshImages(); // schon zurück auf „Spielen“ gewechselt
    else renderImages();
  }

  function filesChosen(e) {
    const list = pickImages(e.target.files);
    e.target.value = '';
    if (!list.length) { $('#uploadStatus').textContent = 'In der Auswahl wurden keine Bilder gefunden.'; return; }
    addFiles(list);
  }
  ['#fileInput', '#fileInputDrop', '#folderInput'].forEach(sel => $(sel).addEventListener('change', filesChosen));

  // Ordner per Drag & Drop: Einträge rekursiv einlesen
  async function filesFromDrop(dt) {
    const entries = Array.from(dt.items || []).map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!entries.length) return pickImages(dt.files);
    const out = [];
    const walk = async entry => {
      if (entry.isFile) {
        out.push(await new Promise((res, rej) => entry.file(res, rej)));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch;
        do {
          batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          for (const e of batch) await walk(e);
        } while (batch.length);
      }
    };
    for (const e of entries) await walk(e);
    return pickImages(out);
  }

  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, () => dz.classList.remove('drag')));
  dz.addEventListener('drop', async e => {
    e.preventDefault();
    const list = await filesFromDrop(e.dataTransfer);
    if (!list.length) { $('#uploadStatus').textContent = 'Es wurden keine Bilder gefunden.'; return; }
    addFiles(list);
  });
  // Dateien, die versehentlich neben die Ablagefläche fallen, nicht im Browser öffnen
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => e.preventDefault());

  $('#btnDeleteAll').addEventListener('click', async () => {
    const ok = await confirmDlg(`Wirklich alle ${images.length} Bilder löschen?\nDas lässt sich nicht rückgängig machen. Speichern Sie vorher am besten eine Sicherung.`, 'Alle löschen', true);
    if (!ok) return;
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
      await flushSaves();
      const list = await DB.allImages();
      const logo = await DB.getAsset('logo');
      const parts = ['{"app":"zeutrie-bilderraetsel","version":1,"settings":', JSON.stringify(settings),
        ',"logo":', JSON.stringify(logo ? await blobToDataUrl(logo) : null), ',"images":['];
      for (let i = 0; i < list.length; i++) {
        parts.push((i ? ',' : '') + JSON.stringify({ title: list[i].title || '', data: await blobToDataUrl(list[i].blob) }));
      }
      parts.push(']}');
      const fileName = `zeutrie-bilderraetsel-${new Date().toISOString().slice(0, 10)}.json`;
      if (nativeApp && nativeApp.saveFile) {
        // Android-App: der Nutzer wählt den Speicherort; das Ergebnis meldet window.zeutrieSaved
        $('#uploadStatus').textContent = 'Speicherort wählen …';
        nativeApp.saveFile(fileName, await new Blob(parts).text());
        return;
      }
      const url = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      $('#uploadStatus').textContent = '✓ Sicherung gespeichert (im Ordner „Downloads“).';
    } finally {
      btn.textContent = 'Sicherung speichern';
      btn.disabled = false;
    }
  });

  const isImageData = s => typeof s === 'string' && /^data:image\/[\w.+-]+;base64,/i.test(s);

  $('#importInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const status = $('#uploadStatus');
    try {
      status.textContent = 'Sicherung wird gelesen …';
      const data = JSON.parse(await file.text());
      if (data.app !== 'zeutrie-bilderraetsel' || !Array.isArray(data.images)) throw new Error('Das ist keine Sicherung des Zeutrie-Bilderrätsels.');
      // erst alle Bilder aus der Datei lesen, bevor irgendetwas gelöscht wird
      const blobs = [];
      const titles = [];
      for (const im of data.images) {
        if (!im || !isImageData(im.data)) continue; // nur eingebettete Bilder, keine fremden Adressen
        const blob = await (await fetch(im.data)).blob();
        blobs.push(new File([blob], 'bild', { type: blob.type }));
        titles.push(typeof im.title === 'string' ? im.title.trim() : '');
      }
      if (!blobs.length) { status.textContent = 'In der Sicherung wurden keine Bilder gefunden. Es wurde nichts verändert.'; return; }
      status.textContent = '';
      const existing = await DB.allImages();
      let replace = false;
      if (existing.length) {
        const mode = await ask(`Die Sicherung enthält ${blobs.length} ${blobs.length === 1 ? 'Bild' : 'Bilder'}. Hier sind schon ${existing.length} Bilder gespeichert.`, [
          { label: 'Abbrechen', value: 'cancel' },
          { label: 'Ergänzen', value: 'add' },
          { label: 'Vorhandene ersetzen', value: 'replace', style: 'primary' },
        ]);
        if (!mode || mode === 'cancel') return;
        replace = mode === 'replace';
      }
      if (data.settings && await confirmDlg('Auch Einstellungen, Farben und Logo aus der Sicherung übernehmen?', 'Übernehmen')) {
        settings = mergeSettings(data.settings);
        saveSettings();
        playlistDirty = true; // Reihenfolge und Schwierigkeit können sich geändert haben
        fillSettingsForm();
        applyLook();
        applySound();
        renderTeams();
        await setLogo(isImageData(data.logo) ? await (await fetch(data.logo)).blob() : null);
      }
      if (replace) { await DB.clearImages(); imagesDirty = true; }
      await addFiles(blobs, titles, { keepJpeg: true });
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
    updateDependentFields();
  }

  function updateDependentFields() {
    const custom = settings.difficulty === 'custom';
    const pf = $('#piecesField');
    pf.classList.toggle('disabled', !custom);
    pf.querySelector('input').disabled = !custom;
    pf.querySelector('input').value = level().pieces;
    const manual = settings.advance === 'manual';
    const field = $('#pauseAfterField');
    field.classList.toggle('disabled', manual);
    field.querySelector('input').disabled = manual;
    const noTeams = !clampInt(settings.teams, 0, 4);
    const names = $('[data-setting="teamNames"]');
    names.disabled = noTeams;
    names.closest('label').classList.toggle('disabled', noTeams);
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
      } else if (key === 'teams') v = parseInt(el.value, 10) || 0;
      else v = el.value;
      setPath(settings, key, v);
      saveSettings();
      if (key.startsWith('colors.') || key === 'title') applyLook();
      if (key === 'shuffle') playlistDirty = true;
      if (key === 'pieces' || key === 'difficulty') { shapeDirty = true; updateWelcome(); }
      if (key === 'duration') updateWelcome();
      // auf „automatisch“ umgestellt: Wartezeit bis zum nächsten Bild von vorn zählen
      if (key === 'advance') game.wait = Math.min(game.wait, solutionDelay());
      if (key === 'sound') applySound();
      if (key === 'teams' || key === 'teamNames') renderTeams();
      updateDependentFields();
      updateHud();
    };
    el.addEventListener(el.type === 'color' || el.type === 'text' ? 'input' : 'change', handler);
    if (el.type === 'number') el.addEventListener('blur', () => { el.value = getPath(settings, el.dataset.setting); });
  });

  // Farbvorlagen mit Farbmustern
  Object.entries(PRESETS).forEach(([key, p]) => {
    const b = document.createElement('button');
    b.className = 'preset';
    b.dataset.preset = key;
    b.innerHTML = `<span class="swatches" aria-hidden="true">${['cover', 'cover2', 'accent', 'bg'].map(k => `<i style="background:${p[k]}"></i>`).join('')}</span>`;
    b.append(p.name);
    b.addEventListener('click', () => {
      settings.colors = presetColors(key);
      saveSettings();
      fillSettingsForm();
      applyLook();
    });
    $('#presets').appendChild(b);
  });

  $('#btnResetSettings').addEventListener('click', async () => {
    if (!await confirmDlg('Alle Einstellungen und Farben auf den Ausgangszustand zurücksetzen? Die Bilder bleiben erhalten.', 'Zurücksetzen', true)) return;
    settings = mergeSettings({});
    saveSettings();
    fillSettingsForm();
    applyLook();
    applySound();
    renderTeams();
    playlistDirty = true;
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
    $$('img.logo').forEach(el => {
      el.hidden = !blob;
      if (blob) el.src = logoUrl; else el.removeAttribute('src');
    });
    $('#btnLogoRemove').disabled = !blob;
  }
  $('#logoInput').addEventListener('change', async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const src = await decodeFile(f);
      const { blob } = await scaleToBlob(src, 600, 'image/png');
      await setLogo(blob);
    } catch {
      info('Das Logo konnte nicht gelesen werden. Bitte ein JPG- oder PNG-Bild wählen.');
    }
  });
  $('#btnLogoRemove').addEventListener('click', () => setLogo(null));

  /* ================= Hilfsfunktionen & Start ================= */
  function clampInt(v, min, max) {
    v = Math.round(Number(v));
    if (!Number.isFinite(v)) v = min;
    return Math.min(max, Math.max(min, v));
  }

  /* ---------- App-Hüllen (Android, Windows) und Offline-Betrieb ---------- */
  window.zeutrieSaved = ok => {
    $('#uploadStatus').textContent = ok ? '✓ Sicherung gespeichert.' : 'Sicherung nicht gespeichert.';
  };
  // Zurück-Taste der Android-App: true = von der Seite erledigt, false = App schließen
  window.zeutrieBack = () => {
    const dlg = $('#dialog');
    if (dlg.open) { dlg.close(); return true; } // wie „Abbrechen“
    if (pseudoFs) { toggleFullscreen(); return true; }
    if (currentView !== 'game') { showView('game'); return true; }
    return false;
  };
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !/\.invalid$/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  fillSettingsForm();
  applyLook();
  applySound();
  renderTeams();
  showLogo(null);
  DB.getAsset('logo').then(b => showLogo(b || null)).catch(() => {});
  // Über HTTPS weiterleiten: nur dort darf die Seite den Bildschirm wach halten. Bilder sind je Adresse
  // getrennt gespeichert, daher nur weiterleiten, wenn unter der http-Adresse noch keine Bilder liegen.
  // (Nur für die Online-Adresse: lokale Server im Heimnetz haben meist kein HTTPS.)
  if (location.protocol === 'http:' && !location.port && (location.hostname === 'minh.systems' || location.hostname.endsWith('.github.io'))) {
    DB.allImages().then(list => {
      if (!list.length) location.replace('https://' + location.host + location.pathname + location.search + location.hash);
    }).catch(() => {});
  }
  buildPlaylist().catch(err => {
    console.error(err);
    info('Der Bildspeicher des Browsers ist nicht verfügbar (z. B. im privaten Fenster). Bitte die Seite in einem normalen Browserfenster öffnen.');
  });
})();
