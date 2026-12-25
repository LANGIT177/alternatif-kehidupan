/* Alternatif Kehidupan — halaman bab: progres, penanda, lanjutkan, bilah atas, pintasan keyboard. */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var AK = window.AK;
    var prose = document.querySelector('[data-prose]');
    var dataEl = document.getElementById('ak-chapters');
    if (!AK || !prose || !dataEl) return;

    var body = document.body;
    var slug = body.getAttribute('data-slug');
    var minutes = +body.getAttribute('data-minutes') || 1;
    var blocks = Array.prototype.slice.call(prose.querySelectorAll('[id^="p-"]'));
    var chapters = JSON.parse(dataEl.textContent);
    var pos = -1;
    for (var i = 0; i < chapters.length; i++) if (chapters[i].slug === slug) pos = i;
    var prev = chapters[pos - 1];
    var next = chapters[pos + 1];

    var bar = document.querySelector('[data-reader-bar]');
    var progressBar = document.querySelector('[data-progress-bar]');
    var timeLeft = document.querySelector('[data-time-left]');
    var hero = document.querySelector('.chapter-hero');
    var bmBtn = document.querySelector('[data-bookmark]');
    var resumeEl = document.querySelector('[data-resume]');
    var endEl = document.querySelector('.chapter-end');

    var marks = AK.store.get('ak:bookmarks', []) || [];

    function num(el) { return +el.id.slice(2); }

    function currentBlock() {
      var line = Math.min(window.innerHeight * 0.3, 260);
      var best = blocks[0];
      for (var k = 0; k < blocks.length; k++) {
        if (blocks[k].getBoundingClientRect().top - 8 <= line) best = blocks[k];
        else break;
      }
      return best;
    }

    function progressValue() {
      var r = prose.getBoundingClientRect();
      var total = r.height - window.innerHeight * 0.6;
      if (total <= 0) return 1;
      return Math.max(0, Math.min(1, (-r.top + window.innerHeight * 0.25) / total));
    }

    function save(p, idx, done) {
      var all = AK.store.get('ak:progress', {}) || {};
      var cur = all[slug] || { p: 0 };
      cur.p = Math.max(cur.p || 0, p);
      cur.i = idx;
      cur.t = Date.now();
      if (done || p >= 0.97) { cur.done = true; cur.p = 1; }
      all[slug] = cur;
      AK.store.set('ak:progress', all);
      AK.store.set('ak:last', { slug: slug, i: idx, t: cur.t });
    }

    /* Penanda */
    function markParagraphs() {
      var set = {};
      for (var k = 0; k < marks.length; k++) if (marks[k].slug === slug) set[marks[k].i] = true;
      for (var j = 0; j < blocks.length; j++) {
        if (set[num(blocks[j])]) blocks[j].setAttribute('data-bookmarked', '');
        else blocks[j].removeAttribute('data-bookmarked');
      }
    }

    function isMarked(idx) {
      for (var k = 0; k < marks.length; k++) if (marks[k].slug === slug && marks[k].i === idx) return true;
      return false;
    }

    var btnState = null;
    function updateBookmarkBtn(idx) {
      if (!bmBtn) return;
      var on = isMarked(idx);
      if (on === btnState) return;
      btnState = on;
      var label = on ? 'Hapus penanda di posisi ini' : 'Tandai posisi ini';
      bmBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      bmBtn.setAttribute('aria-label', label);
      bmBtn.title = label;
    }

    function snippet(el) {
      var clone = el.cloneNode(true);
      var hidden = clone.querySelectorAll('.sr-only, .msgs__head');
      for (var k = 0; k < hidden.length; k++) hidden[k].parentNode.removeChild(hidden[k]);
      var text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
      if (text.length > 120) text = text.slice(0, 117).replace(/\s+\S*$/, '') + '…';
      return text;
    }

    function toggleBookmark() {
      var el = currentBlock();
      if (!el) return;
      var idx = num(el);
      marks = AK.store.get('ak:bookmarks', []) || [];
      var at = -1;
      for (var k = 0; k < marks.length; k++) if (marks[k].slug === slug && marks[k].i === idx) at = k;
      if (at >= 0) {
        marks.splice(at, 1);
        AK.toast('Penanda dihapus.');
      } else {
        marks.push({ slug: slug, i: idx, text: snippet(el), t: Date.now() });
        AK.toast('Posisi ditandai. Semua penanda ada di Daftar Bab.');
      }
      AK.store.set('ak:bookmarks', marks);
      markParagraphs();
      btnState = null;
      updateBookmarkBtn(idx);
    }

    if (bmBtn) bmBtn.addEventListener('click', toggleBookmark);

    /* Ajakan melanjutkan */
    var resumeIdx = 0, resumeP = 0, resumeTimer;
    function hideResume() {
      if (resumeEl) resumeEl.hidden = true;
      clearTimeout(resumeTimer);
    }
    function goTo(idx, flash) {
      var el = document.getElementById('p-' + idx);
      if (!el) return;
      el.scrollIntoView({ behavior: AK.reduceMotion() ? 'auto' : 'smooth', block: 'start' });
      if (flash) {
        el.classList.remove('is-flash');
        void el.offsetWidth;
        el.classList.add('is-flash');
      }
    }
    function maybeShowResume() {
      if (!resumeEl) return;
      var all = AK.store.get('ak:progress', {}) || {};
      var p = all[slug];
      if (!p || !p.i || p.i < 4 || p.done) return;
      resumeIdx = p.i;
      resumeP = p.p || 0;
      resumeEl.querySelector('[data-resume-go]').textContent = 'Lanjutkan dari posisi terakhir (' + Math.round(resumeP * 100) + '%)';
      resumeEl.hidden = false;
      resumeTimer = setTimeout(hideResume, 12000);
    }
    if (resumeEl) {
      resumeEl.querySelector('[data-resume-go]').addEventListener('click', function () { hideResume(); goTo(resumeIdx, true); });
      resumeEl.querySelector('[data-resume-close]').addEventListener('click', hideResume);
    }

    /* Gulir */
    var lastY = window.pageYOffset;
    var ticking = false;
    var saveTimer;
    function update() {
      ticking = false;
      var y = window.pageYOffset;
      var p = progressValue();
      if (progressBar) progressBar.style.transform = 'scaleX(' + p.toFixed(4) + ')';
      if (timeLeft) {
        var left = Math.max(1, Math.ceil(minutes * (1 - p)));
        timeLeft.textContent = p >= 0.99 ? 'selesai' : 'sisa ± ' + left + ' mnt';
      }
      var heroBottom = hero ? hero.getBoundingClientRect().bottom : 0;
      if (bar) {
        bar.classList.toggle('is-over-hero', heroBottom > 64);
        var dialogOpen = !!document.querySelector('dialog[open]');
        var atEnd = endEl && endEl.getBoundingClientRect().top < window.innerHeight * 0.85;
        if (atEnd || heroBottom >= 0 || y < lastY - 6) bar.classList.remove('is-hidden');
        else if (y > lastY + 6 && !dialogOpen) bar.classList.add('is-hidden');
      }
      lastY = y;
      var cb = currentBlock();
      var idx = cb ? num(cb) : 1;
      updateBookmarkBtn(idx);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        if (p > 0.02) save(p, idx, false);
      }, 400);
      if (resumeEl && !resumeEl.hidden && resumeP && p >= resumeP - 0.02) hideResume();
    }
    function onScroll() {
      if (!ticking) { ticking = true; requestAnimationFrame(update); }
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    if (bar) bar.addEventListener('focusin', function () { bar.classList.remove('is-hidden'); });

    /* Tandai selesai saat akhir bab terlihat */
    if (endEl && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        for (var k = 0; k < entries.length; k++) {
          if (entries[k].isIntersecting) {
            var lastBlock = blocks[blocks.length - 1];
            save(1, lastBlock ? num(lastBlock) : 1, true);
          }
        }
      }, { threshold: 0.35 }).observe(endEl);
    }

    /* Pintasan keyboard */
    document.addEventListener('keydown', function (e) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      var t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowLeft' && prev) { e.preventDefault(); window.location.href = prev.url; }
      else if (e.key === 'ArrowRight' && next) { e.preventDefault(); window.location.href = next.url; }
      else if (e.key === 'b' || e.key === 'B') { e.preventDefault(); toggleBookmark(); }
    });

    document.addEventListener('ak:reset', function () {
      marks = [];
      markParagraphs();
      btnState = null;
      hideResume();
      update();
    });

    /* Mulai */
    markParagraphs();
    if (/^#p-\d+$/.test(window.location.hash)) {
      var target = document.getElementById(window.location.hash.slice(1));
      if (target) setTimeout(function () { target.classList.add('is-flash'); }, 250);
    } else {
      maybeShowResume();
    }
    update();
    window.addEventListener('pageshow', function (e) {
      if (e.persisted) { marks = AK.store.get('ak:bookmarks', []) || []; markParagraphs(); btnState = null; update(); }
    });
  });
})();
