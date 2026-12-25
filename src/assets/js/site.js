/* Alternatif Kehidupan — skrip bersama: penyimpanan, pengaturan, suara hujan, animasi hujan. */
(function () {
  'use strict';

  var root = document.documentElement;

  /* ---------- Penyimpanan yang tetap jalan walau localStorage diblokir ---------- */
  var memory = {};
  var persistent = false;
  var storage = (function () {
    try {
      var ls = window.localStorage;
      ls.setItem('__ak__', '1'); ls.removeItem('__ak__');
      persistent = true;
      return ls;
    } catch (e) { /* lanjut */ }
    try {
      var ss = window.sessionStorage;
      ss.setItem('__ak__', '1'); ss.removeItem('__ak__');
      return ss;
    } catch (e2) { /* lanjut */ }
    return null;
  })();

  var store = {
    get: function (key, fallback) {
      try {
        var raw = storage ? storage.getItem(key) : memory[key];
        if (raw == null && memory[key] != null) raw = memory[key];
        return raw == null ? fallback : JSON.parse(raw);
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      var raw = JSON.stringify(value);
      memory[key] = raw;
      try { if (storage) storage.setItem(key, raw); } catch (e) { /* tetap di memori */ }
    },
    remove: function (key) {
      delete memory[key];
      try { if (storage) storage.removeItem(key); } catch (e) { /* abaikan */ }
    }
  };

  /* ---------- Preferensi ---------- */
  var DEFAULTS = { theme: 'malam', size: '3', leading: 'sedang', motion: '', volume: 40, ambience: false };
  var saved = store.get('ak:prefs', {}) || {};
  var prefs = {};
  for (var k in DEFAULTS) prefs[k] = saved[k] != null ? saved[k] : DEFAULTS[k];

  var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function reduceMotion() { return !!(mqReduce && mqReduce.matches) || prefs.motion === 'reduce'; }

  function applyPrefs() {
    root.setAttribute('data-theme', prefs.theme);
    root.setAttribute('data-size', String(prefs.size));
    root.setAttribute('data-leading', prefs.leading);
    if (prefs.motion === 'reduce') root.setAttribute('data-motion', 'reduce');
    else root.removeAttribute('data-motion');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta && !document.body.classList.contains('page-home')) {
      meta.setAttribute('content', prefs.theme === 'sepia' ? '#f2e9d8' : prefs.theme === 'terang' ? '#f7f5f0' : '#101722');
    }
  }

  function savePrefs() {
    store.set('ak:prefs', prefs);
    applyPrefs();
    emit('ak:prefs');
  }

  function emit(name) {
    var ev;
    try { ev = new CustomEvent(name); } catch (e) { ev = document.createEvent('Event'); ev.initEvent(name, false, false); }
    document.dispatchEvent(ev);
  }

  /* ---------- Notifikasi kecil ---------- */
  var toastTimer;
  function toast(msg) {
    var el = document.querySelector('.toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-on'); }, 2800);
  }

  /* ---------- Suara hujan (dibuat dengan Web Audio, tanpa file) ---------- */
  var Ambience = (function () {
    var ctx, master, dripBuf, built = false, running = false, dripTimer, suspendTimer;

    function build() {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try { ctx = new AC(); } catch (e) { return false; }
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);

      var sr = ctx.sampleRate;
      var len = Math.floor(sr * 5);
      var buf = ctx.createBuffer(2, len, sr);
      for (var ch = 0; ch < 2; ch++) {
        var d = buf.getChannelData(ch);
        var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (var i = 0; i < len; i++) {
          var w = Math.random() * 2 - 1;
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        }
      }

      // Lapisan utama: desis hujan
      var src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6200;
      var pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 2400; pk.Q.value = 0.8; pk.gain.value = 3;
      var body = ctx.createGain(); body.gain.value = 0.8;
      var lfo = ctx.createOscillator(); lfo.frequency.value = 0.055;
      var lfoAmt = ctx.createGain(); lfoAmt.gain.value = 0.14;
      lfo.connect(lfoAmt); lfoAmt.connect(body.gain);
      src.connect(hp); hp.connect(lp); lp.connect(pk); pk.connect(body); body.connect(master);

      // Lapisan bawah: gemuruh di atap
      var src2 = ctx.createBufferSource(); src2.buffer = buf; src2.loop = true; src2.playbackRate.value = 0.45;
      var lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 360;
      var g2 = ctx.createGain(); g2.gain.value = 0.55;
      src2.connect(lp2); lp2.connect(g2); g2.connect(master);

      src.start(); src2.start(ctx.currentTime, 2.3); lfo.start();

      // Tetes-tetes kecil
      var dl = Math.floor(sr * 0.05);
      dripBuf = ctx.createBuffer(1, dl, sr);
      var dd = dripBuf.getChannelData(0);
      for (var j = 0; j < dl; j++) dd[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / dl, 6);

      built = true;
      return true;
    }

    function drip() {
      if (!running) return;
      var n = 1 + Math.floor(Math.random() * 3);
      for (var i = 0; i < n; i++) {
        var s = ctx.createBufferSource(); s.buffer = dripBuf;
        var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random() * 3800; bp.Q.value = 4 + Math.random() * 6;
        var g = ctx.createGain(); g.gain.value = 0.03 + Math.random() * 0.1;
        s.connect(bp); bp.connect(g);
        if (ctx.createStereoPanner) {
          var pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 1.6 - 0.8;
          g.connect(pan); pan.connect(master);
        } else {
          g.connect(master);
        }
        s.start(ctx.currentTime + Math.random() * 0.12);
      }
      dripTimer = setTimeout(drip, 70 + Math.random() * 150);
    }

    function level() { return Math.pow((+prefs.volume || 0) / 100, 1.5) * 0.9; }

    function start() {
      if (!built && !build()) { toast('Browser ini belum mendukung suara hujan.'); return; }
      clearTimeout(suspendTimer);
      if (ctx.state !== 'running') {
        try { var r = ctx.resume(); if (r && r.catch) r.catch(function () { toast('Suara hujan ditolak oleh browser.'); }); } catch (e) { /* abaikan */ }
      }
      running = true;
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setTargetAtTime(level(), ctx.currentTime, 0.7);
      clearTimeout(dripTimer);
      drip();
      prefs.ambience = true;
      store.set('ak:prefs', prefs);
      update();
    }

    function stop() {
      running = false;
      clearTimeout(dripTimer);
      if (built) {
        master.gain.cancelScheduledValues(ctx.currentTime);
        master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
        suspendTimer = setTimeout(function () { if (!running && ctx.state === 'running') ctx.suspend(); }, 1600);
      }
      prefs.ambience = false;
      store.set('ak:prefs', prefs);
      update();
    }

    function setVolume() {
      if (built && running) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.1);
    }

    function update() {
      var buttons = document.querySelectorAll('[data-ambience-toggle]');
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        var label = running ? 'Matikan suara hujan' : (prefs.ambience ? 'Lanjutkan suara hujan' : 'Nyalakan suara hujan');
        b.setAttribute('aria-pressed', running ? 'true' : 'false');
        b.setAttribute('aria-label', label);
        b.title = label;
        if (!running && prefs.ambience) b.setAttribute('data-was-on', 'true');
        else b.removeAttribute('data-was-on');
      }
      emit('ak:ambience');
    }

    return {
      start: start,
      stop: stop,
      toggle: function () { if (running) stop(); else start(); },
      isOn: function () { return running; },
      setVolume: setVolume,
      update: update
    };
  })();

  /* ---------- Panel pengaturan ---------- */
  function initSettings() {
    var dlg = document.getElementById('pengaturan');
    if (!dlg) return;
    var form = dlg.querySelector('form');
    var sizeNames = { '1': 'Kecil', '2': 'Agak kecil', '3': 'Sedang', '4': 'Besar', '5': 'Sangat besar' };

    function sync() {
      var i, r;
      var themes = form.querySelectorAll('input[name="theme"]');
      for (i = 0; i < themes.length; i++) themes[i].checked = themes[i].value === prefs.theme;
      var leads = form.querySelectorAll('input[name="leading"]');
      for (i = 0; i < leads.length; i++) leads[i].checked = leads[i].value === prefs.leading;
      var out = form.querySelector('[data-size-out]');
      if (out) out.textContent = sizeNames[String(prefs.size)] || 'Sedang';
      form.querySelector('[data-size-step="-1"]').disabled = String(prefs.size) === '1';
      form.querySelector('[data-size-step="1"]').disabled = String(prefs.size) === '5';
      var osReduce = !!(mqReduce && mqReduce.matches);
      r = form.querySelector('input[name="motion"]');
      r.checked = reduceMotion();
      r.disabled = osReduce;
      var note = form.querySelector('[data-motion-note]');
      if (note) note.hidden = !osReduce;
      form.querySelector('input[name="ambience"]').checked = Ambience.isOn();
      form.querySelector('input[name="volume"]').value = prefs.volume;
      var sn = form.querySelector('[data-storage-note]');
      if (sn && !persistent) sn.textContent = 'Browser ini tidak mengizinkan penyimpanan, jadi progres, penanda, dan pengaturan hanya bertahan selama halaman terbuka.';
    }

    var openers = document.querySelectorAll('[data-open-settings]');
    for (var i = 0; i < openers.length; i++) {
      openers[i].addEventListener('click', function () {
        sync();
        if (typeof dlg.showModal === 'function') dlg.showModal();
        else dlg.setAttribute('open', '');
      });
    }

    form.addEventListener('change', function (e) {
      var t = e.target;
      if (t.name === 'theme') prefs.theme = t.value;
      else if (t.name === 'leading') prefs.leading = t.value;
      else if (t.name === 'motion') prefs.motion = t.checked ? 'reduce' : '';
      else if (t.name === 'ambience') { if (t.checked) Ambience.start(); else Ambience.stop(); return; }
      else return;
      savePrefs();
      sync();
    });

    form.querySelector('input[name="volume"]').addEventListener('input', function (e) {
      prefs.volume = +e.target.value;
      Ambience.setVolume();
      store.set('ak:prefs', prefs);
    });

    var steps = form.querySelectorAll('[data-size-step]');
    for (var s = 0; s < steps.length; s++) {
      steps[s].addEventListener('click', function () {
        var n = Math.min(5, Math.max(1, (+prefs.size || 3) + (+this.getAttribute('data-size-step'))));
        prefs.size = String(n);
        savePrefs();
        sync();
      });
    }

    // Konfirmasi di dalam halaman (ketuk dua kali), tanpa dialog browser.
    var resetBtn = form.querySelector('[data-reset]');
    var resetLabel = resetBtn.textContent;
    var resetArmed = null;
    resetBtn.addEventListener('click', function () {
      if (!resetArmed) {
        resetBtn.textContent = 'Ketuk sekali lagi untuk menghapus';
        resetBtn.classList.add('is-armed');
        resetArmed = setTimeout(function () {
          resetArmed = null;
          resetBtn.textContent = resetLabel;
          resetBtn.classList.remove('is-armed');
        }, 4000);
        return;
      }
      clearTimeout(resetArmed);
      resetArmed = null;
      resetBtn.textContent = resetLabel;
      resetBtn.classList.remove('is-armed');
      store.remove('ak:progress');
      store.remove('ak:last');
      store.remove('ak:bookmarks');
      emit('ak:reset');
      toast('Progres dan penanda sudah dihapus.');
    });

    dlg.addEventListener('click', function (e) { if (e.target === dlg && dlg.close) dlg.close(); });
    document.addEventListener('ak:ambience', function () { if (dlg.open) sync(); });
  }

  /* ---------- Hujan di kaca dan di udara (kanvas) ---------- */
  var Rain = (function () {
    var instances = [];

    function create(canvas) {
      var mode = canvas.getAttribute('data-rain') || 'streaks';
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) return null;
      var w = 0, h = 0, dpr = 1, raf = 0, running = false, visible = true, last = 0;
      var drops = [], streaks = [], statics = null, trail = null;
      var small = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;

      function layer() {
        var c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * dpr));
        c.height = Math.max(1, Math.round(h * dpr));
        var x = c.getContext('2d');
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { c: c, x: x };
      }

      function drop(g, x, y, r, a) {
        var grd = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
        grd.addColorStop(0, 'rgba(240,234,224,' + (0.5 * a) + ')');
        grd.addColorStop(0.45, 'rgba(150,168,186,' + (0.16 * a) + ')');
        grd.addColorStop(1, 'rgba(10,15,22,' + (0.32 * a) + ')');
        g.fillStyle = grd;
        g.beginPath();
        g.ellipse(x, y, r * 0.88, r, 0, 0, 6.2832);
        g.fill();
      }

      function spawn(d, initial) {
        d.x = Math.random() * w;
        d.y = initial ? Math.random() * h : -Math.random() * 40;
        d.r = 1.4 + Math.random() * (small ? 2 : 2.8);
        d.v = 0;
        d.a = 0.55 + Math.random() * 0.45;
        d.hold = Math.random() * 2600;
        d.wob = Math.random() * 1000;
        return d;
      }

      function spawnStreak(s, initial) {
        s.x = Math.random() * (w + 60) - 30;
        s.y = initial ? Math.random() * h : -20 - Math.random() * 60;
        s.len = 10 + Math.random() * 24;
        s.v = 0.55 + Math.random() * 0.5;
        s.a = 0.05 + Math.random() * 0.11;
        return s;
      }

      function resize() {
        var rect = canvas.getBoundingClientRect();
        w = rect.width; h = rect.height;
        if (!w || !h) return false;
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        var area = w * h, i;
        if (mode === 'glass') {
          statics = layer();
          var n = Math.round(area / (small ? 1100 : 760));
          for (i = 0; i < n; i++) {
            drop(statics.x, Math.random() * w, Math.random() * h, Math.pow(Math.random(), 2.2) * 2.4 + 0.35, 0.45 + Math.random() * 0.5);
          }
          trail = layer();
          drops = [];
          var count = Math.round(Math.min(small ? 22 : 46, area / 6500));
          for (i = 0; i < count; i++) drops.push(spawn({}, true));
        }
        streaks = [];
        var sc = Math.round(Math.min(mode === 'glass' ? 70 : (small ? 70 : 150), area / (mode === 'glass' ? 2400 : 3200)));
        for (i = 0; i < sc; i++) streaks.push(spawnStreak({}, true));
        return true;
      }

      function drawStreaks(dt, move) {
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';
        for (var i = 0; i < streaks.length; i++) {
          var s = streaks[i];
          if (move) {
            s.y += s.v * dt;
            s.x -= s.v * dt * 0.12;
            if (s.y > h + 30) spawnStreak(s, false);
          }
          ctx.strokeStyle = 'rgba(190,205,220,' + s.a + ')';
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x + s.len * 0.12, s.y - s.len);
          ctx.stroke();
        }
      }

      function render(t, move) {
        var dt = Math.min(48, (t - last) || 16);
        last = t;
        ctx.clearRect(0, 0, w, h);
        if (mode !== 'glass') { drawStreaks(dt, move); return; }
        ctx.globalAlpha = 0.7;
        drawStreaks(dt, move);
        ctx.globalAlpha = 1;
        if (move) {
          var tx = trail.x;
          tx.globalCompositeOperation = 'destination-out';
          tx.fillStyle = 'rgba(0,0,0,0.035)';
          tx.fillRect(0, 0, w, h);
          tx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(statics.c, 0, 0, w, h);
        ctx.drawImage(trail.c, 0, 0, w, h);
        for (var i = 0; i < drops.length; i++) {
          var d = drops[i];
          if (move) {
            if (d.hold > 0) {
              d.hold -= dt;
            } else {
              d.v = Math.min(d.v + 0.00045 * dt * d.r, 0.05 * d.r);
              d.y += d.v * dt;
              d.x += Math.sin((t + d.wob) / 260) * 0.03 * d.r;
              trail.x.fillStyle = 'rgba(205,215,226,' + (0.09 * d.a) + ')';
              trail.x.beginPath();
              trail.x.ellipse(d.x, d.y - d.r * 0.8, d.r * 0.32, d.r * 0.55, 0, 0, 6.2832);
              trail.x.fill();
            }
            if (d.y - d.r > h) spawn(d, false);
          }
          drop(ctx, d.x, d.y, d.r, d.a);
        }
      }

      function loop(t) {
        if (!running) return;
        render(t, true);
        raf = requestAnimationFrame(loop);
      }

      function stop() { running = false; cancelAnimationFrame(raf); }

      function still() {
        stop();
        if (w && h) render(performance.now(), false);
      }

      function start() {
        if (running) return;
        if (!w || !h) { if (!resize()) return; }
        if (reduceMotion() || !visible || document.hidden) { still(); return; }
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(loop);
      }

      resize();

      return {
        start: start,
        stop: stop,
        resize: function () { var was = running; stop(); if (resize()) { if (was) start(); else still(); } },
        setVisible: function (v) { visible = v; if (v) start(); else stop(); },
        refresh: function () { stop(); start(); }
      };
    }

    function init() {
      var canvases = document.querySelectorAll('canvas[data-rain]');
      for (var i = 0; i < canvases.length; i++) {
        (function (c) {
          var inst = create(c);
          if (!inst) return;
          instances.push(inst);
          if ('IntersectionObserver' in window) {
            new IntersectionObserver(function (entries) {
              for (var j = 0; j < entries.length; j++) inst.setVisible(entries[j].isIntersecting);
            }).observe(c);
          } else {
            inst.start();
          }
        })(canvases[i]);
      }
      if (!instances.length) return;
      var timer;
      window.addEventListener('resize', function () {
        clearTimeout(timer);
        timer = setTimeout(function () { for (var j = 0; j < instances.length; j++) instances[j].resize(); }, 200);
      });
      document.addEventListener('visibilitychange', function () {
        for (var j = 0; j < instances.length; j++) { if (document.hidden) instances[j].stop(); else instances[j].start(); }
      });
      var refresh = function () { for (var j = 0; j < instances.length; j++) instances[j].refresh(); };
      document.addEventListener('ak:prefs', refresh);
      if (mqReduce) {
        if (mqReduce.addEventListener) mqReduce.addEventListener('change', refresh);
        else if (mqReduce.addListener) mqReduce.addListener(refresh);
      }
    }

    return { init: init };
  })();

  /* ---------- Mulai ---------- */
  function init() {
    applyPrefs();
    initSettings();
    var toggles = document.querySelectorAll('[data-ambience-toggle]');
    for (var i = 0; i < toggles.length; i++) toggles[i].addEventListener('click', Ambience.toggle);
    Ambience.update();
    Rain.init();
  }

  window.AK = { store: store, prefs: prefs, toast: toast, reduceMotion: reduceMotion, persistent: persistent, emit: emit };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
