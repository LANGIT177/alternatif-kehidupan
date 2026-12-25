/* Alternatif Kehidupan — halaman utama & daftar bab: status baca, tombol lanjutkan, daftar penanda. */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    var AK = window.AK;
    var dataEl = document.getElementById('ak-chapters');
    if (!AK || !dataEl) return;

    var chapters = JSON.parse(dataEl.textContent);
    var bySlug = {};
    var order = {};
    for (var i = 0; i < chapters.length; i++) { bySlug[chapters[i].slug] = chapters[i]; order[chapters[i].slug] = i; }

    var closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

    function render() {
      var progress = AK.store.get('ak:progress', {}) || {};
      var last = AK.store.get('ak:last', null);
      var items = document.querySelectorAll('.toc-item');

      for (var i = 0; i < items.length; i++) {
        var li = items[i];
        var slug = li.getAttribute('data-slug');
        var p = progress[slug];
        var status = li.querySelector('[data-status]');
        li.removeAttribute('data-state');
        li.removeAttribute('data-current');
        if (p && p.done) {
          li.setAttribute('data-state', 'done');
          status.textContent = 'Selesai';
        } else if (p && p.p > 0.02) {
          li.setAttribute('data-state', 'reading');
          status.textContent = Math.round(p.p * 100) + '% dibaca';
        } else {
          status.textContent = '';
        }
        if (last && last.slug === slug) li.setAttribute('data-current', '');
      }

      var conts = document.querySelectorAll('[data-continue]');
      for (var c = 0; c < conts.length; c++) {
        var a = conts[c];
        var ch = last && bySlug[last.slug];
        if (ch) {
          a.href = ch.url + (last.i ? '#p-' + last.i : '');
          a.setAttribute('aria-label', 'Lanjutkan membaca ' + ch.label + ': ' + ch.title);
          a.hidden = false;
        } else {
          a.hidden = true;
        }
      }

      var box = document.querySelector('[data-bookmarks]');
      if (!box) return;
      var list = box.querySelector('ul');
      var marks = (AK.store.get('ak:bookmarks', []) || []).filter(function (b) { return bySlug[b.slug]; });
      marks.sort(function (x, y) { return (order[x.slug] - order[y.slug]) || (x.i - y.i); });
      list.innerHTML = '';
      marks.forEach(function (b) {
        var chap = bySlug[b.slug];
        var item = document.createElement('li');
        item.className = 'bookmark';
        var link = document.createElement('a');
        link.className = 'bookmark__link';
        link.href = chap.url + '#p-' + b.i;
        var where = document.createElement('span');
        where.className = 'bookmark__where';
        where.textContent = chap.label + ' · ' + chap.title;
        var text = document.createElement('span');
        text.className = 'bookmark__text';
        text.textContent = b.text || 'Posisi yang ditandai';
        link.appendChild(where);
        link.appendChild(text);
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'icon-btn';
        del.setAttribute('aria-label', 'Hapus penanda di ' + chap.label);
        del.innerHTML = closeIcon;
        del.addEventListener('click', function () {
          var all = (AK.store.get('ak:bookmarks', []) || []).filter(function (x) { return !(x.slug === b.slug && x.i === b.i); });
          AK.store.set('ak:bookmarks', all);
          render();
          AK.toast('Penanda dihapus.');
        });
        item.appendChild(link);
        item.appendChild(del);
        list.appendChild(item);
      });
      box.hidden = marks.length === 0;
    }

    render();
    document.addEventListener('ak:reset', render);
    window.addEventListener('pageshow', function (e) { if (e.persisted) render(); });
  });
})();
