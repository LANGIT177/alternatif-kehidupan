#!/usr/bin/env node
/*
 * Generator situs statis "Alternatif Kehidupan".
 * Tanpa dependensi. Butuh Node.js 18 atau lebih baru.
 *
 *   node scripts/build.mjs                      -> hasil di folder dist/
 *   node scripts/build.mjs --out=docs           -> hasil di folder lain
 *   node scripts/build.mjs --site-url=https://nama.github.io/alternatif-kehidupan
 *   node scripts/build.mjs --links=explicit     -> tautan berakhiran index.html (untuk dibuka tanpa server)
 *
 * Isi novel ada di content/chapters/*.md, pengaturan situs di content/site.json,
 * tampilan di src/assets/. Lihat README.md untuk format naskah.
 */
import { readFile, writeFile, mkdir, readdir, rm, copyFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    return m ? [m[1], m[2] ?? 'true'] : [a, 'true'];
  })
);

const OUT = path.resolve(ROOT, args.out || process.env.OUT_DIR || 'dist');
let SITE_URL = (args['site-url'] ?? process.env.SITE_URL ?? '').trim();
if (SITE_URL && !SITE_URL.endsWith('/')) SITE_URL += '/';
const BASE_PATH = (() => {
  if (args['base-path']) return args['base-path'].replace(/\/?$/, '/');
  if (SITE_URL) {
    try { return new URL(SITE_URL).pathname.replace(/\/?$/, '/'); } catch { /* abaikan */ }
  }
  return '/';
})();
const LINKS = args.links === 'explicit' ? 'explicit' : 'clean';

const site = JSON.parse(await readFile(path.join(ROOT, 'content/site.json'), 'utf8'));
const WPM = site.wordsPerMinute || 200;

/* ------------------------------------------------------------------ */
/* Teks & format                                                        */
/* ------------------------------------------------------------------ */

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;');

function smartQuotes(s) {
  const isSpace = (c) => c === undefined || /[\s([{\u2014\u2013-]/.test(c);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const prev = s[i - 1];
    const next = s[i + 1];
    if (c === '"') {
      const opening = (prev === undefined || /[\s([{]/.test(prev) || (prev === '\u2014' && next && !/[\s.,!?;:]/.test(next)));
      out += opening ? '\u201C' : '\u201D';
    } else if (c === "'") {
      if (isSpace(prev) && next && !/\s/.test(next)) out += '\u2018';
      else out += '\u2019';
    } else {
      out += c;
    }
  }
  return out.replace(/\.\.\./g, '\u2026');
}

function inline(text) {
  let s = escHtml(smartQuotes(text));
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return s;
}

const plain = (text) => text.replace(/\*+/g, '');
const wordCount = (text) => plain(text).split(/\s+/).filter(Boolean).length;

function parseFrontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return [{}, src];
  const data = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return [data, src.slice(m[0].length)];
}

function parseBody(src) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) { blocks.push({ type: 'p', text: para.join(' ') }); para = []; }
  };
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.startsWith(':::') && t.length > 3) {
      flush();
      const name = t.slice(3).trim();
      const inner = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') { inner.push(lines[i]); i++; }
      blocks.push({ type: 'container', name, lines: inner });
      continue;
    }
    if (t === '***' || t === '* * *') { flush(); blocks.push({ type: 'break' }); continue; }
    if (t.startsWith('## ')) { flush(); blocks.push({ type: 'label', text: t.slice(3) }); continue; }
    if (t === '') { flush(); continue; }
    para.push(t);
  }
  flush();
  return blocks;
}

function groupParagraphs(lines) {
  const out = [];
  let cur = [];
  for (const l of lines) {
    if (l.trim() === '') { if (cur.length) { out.push(cur.join(' ')); cur = []; } }
    else cur.push(l.trim());
  }
  if (cur.length) out.push(cur.join(' '));
  return out;
}

function renderBlocks(blocks) {
  let n = 0;
  let words = 0;
  const id = () => `p-${++n}`;
  const count = (s) => { words += wordCount(s); };
  const html = [];

  for (const b of blocks) {
    if (b.type === 'p') {
      count(b.text);
      html.push(`<p id="${id()}">${inline(b.text)}</p>`);
    } else if (b.type === 'break') {
      html.push('<hr class="scene-break">');
    } else if (b.type === 'label') {
      count(b.text);
      html.push(`<h2 class="scene-label" id="${id()}">${inline(b.text)}</h2>`);
    } else if (b.type === 'container') {
      const name = b.name.toLowerCase();
      if (name === 'pesan') {
        const parts = [];
        for (const raw of b.lines) {
          const t = raw.trim();
          if (!t) continue;
          if (t.startsWith('# ')) {
            parts.push(`<p class="msgs__head">${inline(t.slice(2))}</p>`);
          } else if (t.startsWith('<')) {
            const s = t.slice(1).trim(); count(s);
            parts.push(`<p class="msg msg--in"><span class="sr-only">Pesan masuk: </span>${inline(s)}</p>`);
          } else if (t.startsWith('>')) {
            const s = t.slice(1).trim(); count(s);
            parts.push(`<p class="msg msg--out"><span class="sr-only">Pesan terkirim: </span>${inline(s)}</p>`);
          }
        }
        html.push(`<div class="msgs" id="${id()}">${parts.join('')}</div>`);
      } else if (name === 'kliping') {
        const head = b.lines.find((l) => l.trim().startsWith('# '));
        const rest = b.lines.filter((l) => l !== head);
        const ps = groupParagraphs(rest);
        ps.forEach(count);
        if (head) count(head.trim().slice(2));
        html.push(
          `<figure class="clipping" id="${id()}"><figcaption class="clipping__kicker">Arsip berita daring</figcaption>` +
          (head ? `<p class="clipping__head">${inline(head.trim().slice(2))}</p>` : '') +
          `<div class="clipping__body">${ps.map((p) => `<p>${inline(p)}</p>`).join('')}</div></figure>`
        );
      } else if (name === 'kilasbalik') {
        const ps = groupParagraphs(b.lines);
        const inner = ps.map((p, i) => {
          count(p);
          return `<p id="${id()}"${i === 0 ? ' class="flashback__when"' : ''}>${inline(p)}</p>`;
        }).join('');
        html.push(`<section class="flashback" aria-label="Kilas balik">${inner}</section>`);
      } else if (name === 'puisi') {
        const ls = b.lines.map((l) => l.trim()).filter(Boolean);
        ls.forEach(count);
        html.push(`<blockquote class="poem" id="${id()}"><p>${ls.map(inline).join('<br>')}</p></blockquote>`);
      } else if (name === 'epigraf') {
        const ps = groupParagraphs(b.lines);
        ps.forEach(count);
        html.push(`<blockquote class="epigraph" id="${id()}">${ps.map((p) => `<p>${inline(p)}</p>`).join('')}</blockquote>`);
      } else if (name === 'papan') {
        const ls = b.lines.map((l) => l.trim()).filter(Boolean);
        ls.forEach(count);
        html.push(`<p class="plaque" id="${id()}">${ls.map((l) => `<span>${inline(l)}</span>`).join('')}</p>`);
      } else if (name === 'penutup') {
        const ps = groupParagraphs(b.lines);
        ps.forEach(count);
        html.push(`<div class="coda" id="${id()}">${ps.map((p) => `<p>${inline(p)}</p>`).join('')}</div>`);
      } else {
        const ps = groupParagraphs(b.lines);
        for (const p of ps) { count(p); html.push(`<p id="${id()}">${inline(p)}</p>`); }
      }
    }
  }
  return { html: html.join('\n'), words, blocks: n };
}

/* ------------------------------------------------------------------ */
/* Konten                                                               */
/* ------------------------------------------------------------------ */

const NUM_WORD = { 1: 'Satu', 2: 'Dua', 3: 'Tiga', 4: 'Empat', 5: 'Lima', 6: 'Enam', 7: 'Tujuh', 8: 'Delapan', 9: 'Sembilan', 10: 'Sepuluh' };
const longLabel = (label) => label.replace(/^Bab (\d+)$/, (_, n) => `Bab ${NUM_WORD[n] || n}`);

const chapterDir = path.join(ROOT, 'content/chapters');
const files = (await readdir(chapterDir)).filter((f) => f.endsWith('.md')).sort();
const chapters = [];
for (const file of files) {
  const raw = await readFile(path.join(chapterDir, file), 'utf8');
  const [meta, body] = parseFrontmatter(raw);
  if (!meta.slug || !meta.title) throw new Error(`Frontmatter ${file} wajib berisi slug dan title.`);
  const rendered = renderBlocks(parseBody(body));
  chapters.push({
    file,
    slug: meta.slug,
    label: meta.label || meta.slug,
    title: meta.title,
    scene: meta.scene || meta.slug,
    ...rendered,
    minutes: Math.max(1, Math.round(rendered.words / WPM)),
  });
}
const slugs = new Set();
for (const c of chapters) {
  if (slugs.has(c.slug)) throw new Error(`Slug ganda: ${c.slug}`);
  slugs.add(c.slug);
}
const totalMinutes = chapters.reduce((a, c) => a + c.minutes, 0);
const totalWords = chapters.reduce((a, c) => a + c.words, 0);

/* ------------------------------------------------------------------ */
/* Aset                                                                 */
/* ------------------------------------------------------------------ */

const hash = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 10);
const assetVersion = {};

async function copyDir(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const s = path.join(from, entry.name);
    const d = path.join(to, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await copyFile(s, d);
  }
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const SRC_ASSETS = path.join(ROOT, 'src/assets');
// Mode --artifact (pratinjau di claude.ai): huruf dimuat dari Google Fonts, bukan file lokal.
const ARTIFACT = !!args.artifact;
if (!ARTIFACT) await copyDir(path.join(SRC_ASSETS, 'fonts'), path.join(OUT, 'assets/fonts'));
await copyDir(path.join(SRC_ASSETS, 'img'), path.join(OUT, 'assets/img'));

const CSS_ORDER = ['base.css', 'home.css', 'reader.css', 'scenes.css'];
let css = '';
for (const f of CSS_ORDER) {
  css += `/* ==== ${f} ==== */\n` + (await readFile(path.join(SRC_ASSETS, 'css', f), 'utf8')) + '\n';
}
if (ARTIFACT) css = css.replace(/@font-face\s*\{[^}]*\}\s*/g, '');
await mkdir(path.join(OUT, 'assets/css'), { recursive: true });
await writeFile(path.join(OUT, 'assets/css/main.css'), css);
assetVersion['css/main.css'] = hash(css);

await mkdir(path.join(OUT, 'assets/js'), { recursive: true });
for (const f of await readdir(path.join(SRC_ASSETS, 'js'))) {
  const buf = await readFile(path.join(SRC_ASSETS, 'js', f));
  await writeFile(path.join(OUT, 'assets/js', f), buf);
  assetVersion[`js/${f}`] = hash(buf);
}

/* ------------------------------------------------------------------ */
/* Tautan                                                               */
/* ------------------------------------------------------------------ */

const relRoot = (depth) => (depth === 0 ? './' : '../'.repeat(depth));
const idx = LINKS === 'explicit' ? 'index.html' : '';
function href(depth, target) {
  const base = relRoot(depth);
  if (target === 'home') return depth === 0 ? (idx || './') : base + idx;
  if (target === 'toc') {
    if (depth === 1) return idx || './';
    if (depth === 2) return '../' + idx;
    return base + 'bab/' + idx;
  }
  if (depth === 2) return `../${target}/${idx}`;
  if (depth === 1) return `${target}/${idx}`;
  return `${base}bab/${target}/${idx}`;
}
const asset = (depth, p) => `${relRoot(depth)}assets/${p}${assetVersion[p] ? `?v=${assetVersion[p]}` : ''}`;
const absUrl = (p) => (SITE_URL ? SITE_URL + p : '');

/* ------------------------------------------------------------------ */
/* Ikon & ornamen                                                       */
/* ------------------------------------------------------------------ */

const icon = {
  list: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 6h16M4 12h16M4 18h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="bm-fill" d="M7 3.5h10a1 1 0 0 1 1 1V21l-6-4.2L6 21V4.5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  type: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3.5 18 8 6l4.5 12M5.2 14h5.6M14.5 18l3-8 3 8M15.6 15.5h3.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  rain: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 15.5a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 7.2 3.9 3.9 0 0 1 17.4 15H7z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path class="rain-lines" d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.5 5.5 16 12l-6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

// Daun beringin kecil sebagai ornamen (dipakai juga lewat CSS).
const leaf = '<svg class="leaf" viewBox="0 0 120 24" aria-hidden="true" focusable="false"><path d="M8 12h34M78 12h34" stroke="currentColor" stroke-width=".8" opacity=".55"/><path d="M60 3.5c-6.5 2.2-10.5 5.8-10.5 9.6 0 3.2 2.8 5.6 6.4 5.9L60 22l4.1-3c3.6-.3 6.4-2.7 6.4-5.9 0-3.8-4-7.4-10.5-9.6z" fill="none" stroke="currentColor" stroke-width="1.1"/><path d="M60 5.5v14.8M60 11l-4-2.4M60 14l4.4-2.6" stroke="currentColor" stroke-width=".8" fill="none"/></svg>';

/* ------------------------------------------------------------------ */
/* Ilustrasi latar per bab (SVG)                                        */
/* ------------------------------------------------------------------ */

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const CHAIR = 'M38 18C92 8 140 10 180 24l-2 24c-38-12-84-14-136-6z M42 42h12l2 118H44z M166 40l12 2v124l-12-2z M48 92c48-6 84-4 124 4v10c-40-8-76-9-124-3z M20 154l176 10 18 26L6 180z M6 180l208 10v10L6 190z M44 160h12l2 140H48z M166 164l12 2-2 134h-10z M8 190h12l6 126H14z M200 198l12 2-6 118h-12z M18 280l186 6v6l-186-6z';
const CHAIR_RIM = 'M178 42v124M180 24l-2 24M196 164l18 26M214 190v10M212 200l-6 118';

function star(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy - rr * Math.sin(a)).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}"/>`;
}

function windowLayer(id, x, y, w, h, opts = {}) {
  const lampX = opts.lampX ?? w * 0.74;
  const lampY = opts.lampY ?? h * 0.26;
  return `
  <g transform="translate(${x} ${y})">
    <rect width="${w}" height="${h}" fill="url(#${id}-sky)"/>
    <circle cx="${lampX}" cy="${lampY}" r="${Math.round(w * 0.3)}" fill="url(#${id}-lamp)"/>
    <g filter="url(#${id}-blur)">
      <circle cx="${lampX}" cy="${lampY}" r="${Math.round(w * 0.028)}" fill="#ffe6b8"/>
      <circle cx="${w * 0.2}" cy="${h * 0.62}" r="6" fill="#8fb0d0" opacity=".45"/>
      <circle cx="${w * 0.46}" cy="${h * 0.7}" r="5" fill="#c5a477" opacity=".55"/>
      <circle cx="${w * 0.9}" cy="${h * 0.66}" r="4" fill="#c5a477" opacity=".4"/>
    </g>
    <path d="M0 ${h * 0.84}l${w * 0.14} -${h * 0.08} ${w * 0.15} ${h * 0.06} ${w * 0.12} -${h * 0.09} ${w * 0.16} ${h * 0.07} ${w * 0.14} -${h * 0.08} ${w * 0.15} ${h * 0.07} ${w * 0.14} -${h * 0.04}V${h}H0z" fill="#090d14"/>
    <rect width="${w}" height="${h}" fill="none" stroke="#06090e" stroke-width="${Math.round(w * 0.04)}"/>
    <path d="M${w / 2} 0V${h}M0 ${h * 0.28}H${w}" stroke="#06090e" stroke-width="${Math.round(w * 0.022)}"/>
  </g>`;
}

const skyDefs = (id, top = '#0c131d', bottom = '#1b2738') => `
  <linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
  <radialGradient id="${id}-lamp"><stop offset="0" stop-color="#f2d29b" stop-opacity=".85"/><stop offset=".35" stop-color="#c5a477" stop-opacity=".3"/><stop offset="1" stop-color="#c5a477" stop-opacity="0"/></radialGradient>
  <filter id="${id}-blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="6"/></filter>`;

const SCENES = {
  prolog: { rain: true, align: 'xMaxYMid', svg: () => `
  <defs>${skyDefs('pl')}</defs>
  <rect width="1600" height="600" fill="#0d121a"/>
  ${windowLayer('pl', 860, 40, 560, 470)}
  <rect x="0" y="508" width="1600" height="92" fill="#080b10"/>
  <path d="M820 500h640v12H820z" fill="#121822"/>
  <ellipse cx="1150" cy="512" rx="300" ry="34" fill="#c5a477" opacity=".1" filter="url(#pl-blur)"/>
  <g transform="translate(690 262) scale(1.05)"><path fill="#05070b" d="${CHAIR}"/><path fill="none" stroke="#c5a477" stroke-width="2" opacity=".35" d="${CHAIR_RIM}"/></g>` },

  'bab-1': { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(11);
    let wins = '';
    for (let row = 0; row < 3; row++) for (let col = 0; col < 9; col++) {
      wins += `<rect x="${930 + col * 72}" y="${280 + row * 70}" width="44" height="40" opacity="${(0.35 + r() * 0.4).toFixed(2)}"/>`;
    }
    return `
  <defs>
    <linearGradient id="b1-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3846"/><stop offset=".62" stop-color="#3d4c5b"/><stop offset="1" stop-color="#18202a"/></linearGradient>
    <filter id="b1-leafy" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="38"/></filter>
    <linearGradient id="b1-fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d5dde3" stop-opacity="0"/><stop offset=".5" stop-color="#d5dde3" stop-opacity=".2"/><stop offset="1" stop-color="#d5dde3" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="1600" height="600" fill="url(#b1-sky)"/>
  <rect x="900" y="250" width="720" height="270" fill="#1d2732"/>
  <g fill="#34444f">${wins}</g>
  <g fill="#121a22" filter="url(#b1-leafy)">
    <ellipse cx="190" cy="270" rx="150" ry="80"/><ellipse cx="330" cy="200" rx="170" ry="90"/><ellipse cx="500" cy="250" rx="150" ry="85"/><ellipse cx="270" cy="320" rx="200" ry="50"/><ellipse cx="560" cy="320" rx="110" ry="40"/>
  </g>
  <path fill="#121a22" d="M330 330c-6 70-26 130-58 190h156c-26-56-40-118-44-190z"/>
  <path d="M200 350v120M240 355v150M470 355v125M520 350v110M565 345v85M160 345v70" stroke="#121a22" stroke-width="3"/>
  <rect x="250" y="470" width="230" height="10" fill="#0f151c"/>
  <g stroke="#131b23" stroke-width="7" fill="none" opacity=".75"><path d="M1470 520V300h-60"/><rect x="1352" y="268" width="86" height="58" stroke-width="5"/></g>
  <rect y="515" width="1600" height="85" fill="#141b23"/>
  <rect y="300" width="1600" height="210" fill="url(#b1-fog)"/>
  <rect y="430" width="1600" height="160" fill="url(#b1-fog)" opacity=".85"/>
  <g stroke="#0a0f15" stroke-width="12" opacity=".6"><path d="M800 0v600M0 205h1600"/></g>
  <rect width="1600" height="600" fill="none" stroke="#0a0f15" stroke-width="44" opacity=".65"/>`; } },

  'bab-2': { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(27);
    let stars = '';
    for (let i = 0; i < 26; i++) stars += star(80 + r() * 1440, 30 + r() * 170, 3 + r() * 5);
    return `
  <defs>
    <radialGradient id="b2-phone"><stop offset="0" stop-color="#9fc2e6" stop-opacity=".5"/><stop offset="1" stop-color="#9fc2e6" stop-opacity="0"/></radialGradient>
    <linearGradient id="b2-lamp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e8c58c" stop-opacity=".32"/><stop offset="1" stop-color="#c5a477" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="1600" height="600" fill="#0a0e15"/>
  <path d="M1190 0h220l190 600H980z" fill="url(#b2-lamp)"/>
  <ellipse cx="800" cy="470" rx="300" ry="160" fill="url(#b2-phone)"/>
  <rect x="768" y="430" width="64" height="112" rx="9" fill="#cfe1f3" opacity=".85"/>
  <rect x="776" y="446" width="40" height="9" rx="4" fill="#6f8db0" opacity=".8"/>
  <rect x="784" y="462" width="40" height="9" rx="4" fill="#9aa9b7" opacity=".6"/>
  <g fill="#b9e4c6" opacity=".28">${stars}</g>
  <path d="M0 0h340L0 600z" fill="#04060a" opacity=".6"/>
  <rect y="540" width="1600" height="60" fill="#06080c"/>`; } },

  'bab-3': { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(42);
    let shelves = '';
    let ghosts = '';
    for (let i = 0; i < 9; i++) {
      const x = i * 182 + 10;
      shelves += `<rect x="${x}" y="70" width="150" height="530" fill="#0e1116"/>`;
      ghosts += `<rect x="${x}" y="70" width="150" height="530"/>`;
      for (let s = 0; s < 5; s++) {
        const y = 110 + s * 98;
        shelves += `<rect x="${x}" y="${y + 70}" width="150" height="6" fill="#191d24"/>`;
        let bx = x + 8;
        while (bx < x + 140) {
          const bw = 6 + Math.floor(r() * 12);
          const bh = 40 + Math.floor(r() * 26);
          const tone = ['#2a2f37', '#33302b', '#283039', '#3a332a', '#22272e'][Math.floor(r() * 5)];
          if (bx + bw > x + 144) break;
          shelves += `<rect x="${bx}" y="${y + 70 - bh}" width="${bw}" height="${bh}" fill="${tone}"/>`;
          bx += bw + 1;
        }
      }
    }
    return `
  <defs>
    <linearGradient id="b3-shaft" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0dcb4" stop-opacity=".3"/><stop offset="1" stop-color="#f0dcb4" stop-opacity="0"/></linearGradient>
  </defs>
  <rect width="1600" height="600" fill="#191c23"/>
  <rect x="150" y="0" width="330" height="62" fill="#e2d1ad" opacity=".22"/>
  ${shelves}
  <g fill="none" stroke="#8fa2b6" stroke-width="1.5" opacity=".22" transform="translate(24 -10)">${ghosts}</g>
  <path d="M170 0h250l700 600H760z" fill="url(#b3-shaft)"/>
  <path d="M520 0h120l690 600h-210z" fill="url(#b3-shaft)" opacity=".55"/>`; } },

  'bab-4': { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(7);
    let bunting = '';
    for (let i = 0; i < 26; i++) {
      const t = i / 25;
      const x = 40 + t * 1520;
      const y = 120 + Math.sin(t * Math.PI) * 70 + (t > 0.5 ? (t - 0.5) * 60 : 0);
      const warm = 1 - t;
      const color = warm > 0.5 ? '#c5a477' : warm > 0.25 ? '#a99a88' : '#6f8296';
      bunting += `<path d="M${x - 16} ${y}h32l-16 30z" fill="${color}" opacity="${(0.3 + warm * 0.5).toFixed(2)}"/>`;
    }
    let lights = '';
    for (let i = 0; i < 40; i++) {
      const t = r();
      const x = t * 1600;
      const y = 60 + r() * 220;
      lights += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(3 + r() * 6).toFixed(1)}" fill="${t < 0.6 ? '#f0c88a' : '#9fb4c8'}" opacity="${((1 - t) * 0.55 + 0.08).toFixed(2)}"/>`;
    }
    let tents = '';
    for (let i = 0; i < 7; i++) {
      const x = i * 240 + 20;
      tents += `<path d="M${x} 430l110-80 110 80z" fill="#e8e1d4" opacity="${(0.24 - i * 0.025).toFixed(3)}"/><rect x="${x + 12}" y="430" width="196" height="90" fill="#141a22" opacity=".85"/>`;
    }
    return `
  <defs>
    <linearGradient id="b4-sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5b4431"/><stop offset=".48" stop-color="#3a3a42"/><stop offset="1" stop-color="#16202c"/></linearGradient>
    <filter id="b4-blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
  <rect width="1600" height="600" fill="url(#b4-sky)"/>
  <g filter="url(#b4-blur)">${lights}</g>
  <path d="M0 120Q800 260 1600 150" stroke="#e8e1d4" stroke-width="1.2" fill="none" opacity=".25"/>
  ${bunting}
  <g fill="#10161e"><ellipse cx="160" cy="360" rx="190" ry="90"/><ellipse cx="1440" cy="350" rx="220" ry="100"/></g>
  ${tents}
  <rect y="520" width="1600" height="80" fill="#0e131a"/>`; } },

  'bab-5': { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(5);
    let crowd = '';
    for (let i = 0; i < 140; i++) crowd += `<circle cx="${(r() * 1600).toFixed(0)}" cy="${(520 + r() * 60).toFixed(0)}" r="${(5 + r() * 4).toFixed(1)}"/>`;
    return `
  <defs>
    <linearGradient id="b5-cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e4edf7" stop-opacity=".34"/><stop offset="1" stop-color="#e4edf7" stop-opacity="0"/></linearGradient>
    <linearGradient id="b5-floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3442"/><stop offset="1" stop-color="#0c1017"/></linearGradient>
  </defs>
  <rect width="1600" height="600" fill="#0b0f16"/>
  <path d="M300 0h40l220 470H80z" fill="url(#b5-cone)"/>
  <path d="M780 0h40l260 470H520z" fill="url(#b5-cone)" opacity=".9"/>
  <path d="M1260 0h40l240 470h-500z" fill="url(#b5-cone)"/>
  <g fill="#f4f8fc"><ellipse cx="320" cy="6" rx="34" ry="8"/><ellipse cx="800" cy="6" rx="34" ry="8"/><ellipse cx="1280" cy="6" rx="34" ry="8"/></g>
  <rect y="400" width="1600" height="120" fill="url(#b5-floor)"/>
  <g transform="translate(470 -40)">
  <g fill="none" stroke="#cfd8e2" opacity=".55"><rect x="712" y="150" width="176" height="112" stroke-width="5"/><rect x="772" y="196" width="56" height="44" stroke-width="3"/></g>
  <ellipse cx="800" cy="272" rx="34" ry="7" fill="none" stroke="#c5a477" stroke-width="4" opacity=".8"/>
  <path d="M770 274l10 46M790 276l4 46M810 276l-4 46M830 274l-10 46" stroke="#cfd8e2" stroke-width="1.5" opacity=".4"/>
  </g>
  <g fill="#06080c">${crowd}</g>`; } },

  'bab-6': { rain: true, align: 'xMidYMid', svg: () => {
    let zebra = '';
    for (let i = 0; i < 9; i++) {
      const x0 = 380 + i * 98;
      zebra += `<path d="M${x0} 470h56l${10 + i * 2} 130h-80z" fill="#cfd6de" opacity=".14"/>`;
    }
    return `
  <defs>
    <radialGradient id="b6-amber"><stop offset="0" stop-color="#f2c27a" stop-opacity=".9"/><stop offset="1" stop-color="#f2c27a" stop-opacity="0"/></radialGradient>
    <linearGradient id="b6-refl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c27a" stop-opacity=".32"/><stop offset="1" stop-color="#f2c27a" stop-opacity="0"/></linearGradient>
    <filter id="b6-blur" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5"/></filter>
  </defs>
  <rect width="1600" height="600" fill="#0b111a"/>
  <g fill="#0f1620"><rect x="0" y="230" width="240" height="210"/><rect x="250" y="270" width="180" height="170"/><rect x="1180" y="240" width="200" height="200"/><rect x="1390" y="200" width="210" height="240"/></g>
  <path d="M0 440h1600v160H0z" fill="#101720"/>
  ${zebra}
  <rect x="1236" y="150" width="10" height="300" fill="#06090d"/>
  <rect x="1218" y="120" width="46" height="96" rx="8" fill="#06090d"/>
  <circle cx="1241" cy="168" r="70" fill="url(#b6-amber)"/>
  <circle cx="1241" cy="168" r="11" fill="#ffd79a" filter="url(#b6-blur)"/>
  <rect x="1206" y="450" width="70" height="150" fill="url(#b6-refl)" filter="url(#b6-blur)"/>
  <g filter="url(#b6-blur)"><ellipse cx="300" cy="420" rx="10" ry="5" fill="#d9675a" opacity=".7"/><ellipse cx="340" cy="420" rx="10" ry="5" fill="#d9675a" opacity=".7"/><rect x="290" y="440" width="60" height="120" fill="#d9675a" opacity=".12"/></g>`; } },

  epilog: { rain: false, align: 'xMidYMid', svg: () => {
    const r = rng(3);
    let petals = '';
    for (let i = 0; i < 12; i++) petals += `<ellipse cx="${(r() * 1600).toFixed(0)}" cy="${(220 + r() * 300).toFixed(0)}" rx="5" ry="3" transform="rotate(${(r() * 180).toFixed(0)})" fill="#f3ead8" opacity="${(0.25 + r() * 0.35).toFixed(2)}"/>`;
    let poles = '';
    for (let i = 0; i < 7; i++) {
      const x = 900 + i * 110;
      const h = 70 - i * 6;
      poles += `<rect x="${x}" y="${430 - h}" width="3" height="${h}" fill="#1a1416" opacity=".7"/>`;
    }
    let flowers = '';
    const fpos = [[260, 210], [300, 190], [420, 160], [470, 185], [150, 250], [520, 230], [360, 140]];
    for (const [x, y] of fpos) flowers += `<g transform="translate(${x} ${y})"><circle r="6" fill="#f6efe2"/><circle r="2.4" fill="#e6c15d"/></g>`;
    return `
  <defs>
    <linearGradient id="ep-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262838"/><stop offset=".42" stop-color="#6e5249"/><stop offset=".72" stop-color="#c39b6e"/><stop offset="1" stop-color="#3a2f33"/></linearGradient>
    <filter id="ep-leafy" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="3" seed="9"/><feDisplacementMap in="SourceGraphic" scale="26"/></filter>
    <radialGradient id="ep-sun"><stop offset="0" stop-color="#ffe2ad" stop-opacity=".8"/><stop offset="1" stop-color="#ffe2ad" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="1600" height="600" fill="url(#ep-sky)"/>
  <circle cx="1180" cy="430" r="230" fill="url(#ep-sun)"/>
  <rect y="430" width="1600" height="170" fill="#1d171a"/>
  <path d="M760 600L1180 432M900 600L1196 432" stroke="#0e0b0d" stroke-width="3"/>
  ${poles}
  <g fill="#120e10">
    <path d="M318 600c4-90 2-160-8-220-22-40-66-70-120-86l6-14c50 12 92 38 118 72 4-50-6-96-30-130l12-8c30 40 40 92 32 150 22-40 60-70 110-84l4 14c-52 16-88 48-104 92-4 70-2 140 2 214z"/>
  </g>
  <g fill="#120e10" filter="url(#ep-leafy)"><ellipse cx="180" cy="285" rx="80" ry="34"/><ellipse cx="290" cy="170" rx="70" ry="36"/><ellipse cx="450" cy="190" rx="90" ry="38"/><ellipse cx="380" cy="135" rx="60" ry="26"/><ellipse cx="520" cy="240" rx="50" ry="22"/></g>
  ${flowers}
  ${petals}`; } },

  'epilog-akhir': { rain: true, align: 'xMidYMid', svg: () => {
    const r = rng(19);
    let towers = '';
    let lit = '';
    let x = 0;
    while (x < 1600) {
      const w = 70 + Math.floor(r() * 90);
      const h = 160 + Math.floor(r() * 260);
      towers += `<rect x="${x}" y="${470 - h}" width="${w}" height="${h + 130}"/>`;
      for (let yy = 470 - h + 14; yy < 460; yy += 22) {
        for (let xx = x + 8; xx < x + w - 10; xx += 16) {
          if (r() < 0.16) lit += `<rect x="${xx}" y="${yy}" width="8" height="10"/>`;
        }
      }
      x += w + 6 + Math.floor(r() * 20);
    }
    return `
  <defs>
    <linearGradient id="ea-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b2533"/><stop offset=".7" stop-color="#3a4656"/><stop offset="1" stop-color="#1a222d"/></linearGradient>
  </defs>
  <rect width="1600" height="600" fill="url(#ea-sky)"/>
  <g fill="#121a24" opacity=".92">${towers}</g>
  <g fill="#e9c78f" opacity=".55">${lit}</g>
  <ellipse cx="1430" cy="470" rx="190" ry="120" fill="#0d131a"/>
  <rect y="520" width="1600" height="80" fill="#0b1016"/>
  <g stroke="#090d12" stroke-width="12" opacity=".7"><path d="M800 0v600M0 210h1600"/></g>
  <rect width="1600" height="600" fill="none" stroke="#090d12" stroke-width="44" opacity=".7"/>`; } },
};

function sceneSvg(scene) {
  const s = SCENES[scene] || SCENES.prolog;
  return `<svg class="ch-scene__art" viewBox="0 0 1600 600" preserveAspectRatio="${s.align} slice" aria-hidden="true" focusable="false">${s.svg()}</svg>` +
    (s.rain ? '<canvas class="rain-canvas" data-rain="streaks" aria-hidden="true"></canvas>' : '');
}

/* ------------------------------------------------------------------ */
/* Sampul halaman utama                                                 */
/* ------------------------------------------------------------------ */

const coverScene = () => `
<div class="room" aria-hidden="true">
  <div class="room__stage">
    <div class="win">
      <div class="win__outside">
        <span class="bokeh bokeh--lamp"></span>
        <span class="bokeh bokeh--a"></span><span class="bokeh bokeh--b"></span><span class="bokeh bokeh--c"></span><span class="bokeh bokeh--d"></span>
        <svg class="win__roofs" viewBox="0 0 400 100" preserveAspectRatio="none"><path d="M0 62l50-26 52 22 44-30 58 24 46-28 58 26 46-22 46 14V100H0z"/></svg>
      </div>
      <canvas class="rain-canvas" data-rain="glass"></canvas>
      <svg class="win__reflection" viewBox="0 0 200 260">
        <defs><linearGradient id="rf-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#efe6d6" stop-opacity=".95"/><stop offset=".7" stop-color="#efe6d6" stop-opacity=".35"/><stop offset="1" stop-color="#efe6d6" stop-opacity="0"/></linearGradient></defs>
        <path fill="url(#rf-g)" d="M100 22c22 0 36 18 34 40-1 13-7 22-15 28 13 6 32 14 40 30 10 20 11 60 9 140H32c-2-80 0-120 10-140 8-16 28-24 40-30-8-6-14-15-15-28-2-22 12-40 33-40z"/>
        <path fill="url(#rf-g)" opacity=".8" d="M66 54c-6 40-2 90 10 138 6 20 20 30 24 30s18-10 24-30c12-48 16-98 10-138-6-18-18-26-34-26s-28 8-34 26z"/>
      </svg>
      <div class="win__glass"></div>
      <div class="win__frame"></div>
    </div>
    <div class="sill"></div>
    <svg class="desk" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMin meet">
      <defs>
        <linearGradient id="dk-top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1b222c"/><stop offset="1" stop-color="#11161e"/></linearGradient>
        <linearGradient id="dk-front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#10151c"/><stop offset=".5" stop-color="#090c11"/><stop offset="1" stop-color="#06080b" stop-opacity="0"/></linearGradient>
        <linearGradient id="dk-pl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#dcd3c2"/><stop offset=".85" stop-color="#cfc6b4"/><stop offset="1" stop-color="#a99f8b"/></linearGradient>
        <linearGradient id="dk-pr" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#a99f8b"/><stop offset=".15" stop-color="#cfc6b4"/><stop offset="1" stop-color="#d9d0bf"/></linearGradient>
      </defs>
      <path d="M22 36h956l22 40H0z" fill="url(#dk-top)"/>
      <path d="M22 36h956" stroke="#2c3644" stroke-width="2"/>
      <path d="M0 76h1000v224H0z" fill="url(#dk-front)"/>
      <path d="M424 70l188-12 174 4" fill="none" stroke="#2e2a25" stroke-width="5" stroke-linejoin="round"/>
      <path d="M430 34l170-10 12 34-188 12z" fill="url(#dk-pl)" opacity=".86"/>
      <path d="M600 24l172 4 14 34-174-4z" fill="url(#dk-pr)" opacity=".86"/>
      <g transform="matrix(1.7 -0.1 -0.15 0.9 430 34)" fill="none" stroke="#4d483f" stroke-width=".75" stroke-linecap="round">
        <path d="M28 18c-5-7 4-13 12-10 4-5 16-6 21 0 8-2 15 4 12 10 3 4-2 7-7 6-8 2-30 2-38-1-4-1-3-4 0-5z"/>
        <path d="M48 19l-2 14M53 19l2 14M35 19v9M39 20v11M64 19v10M69 18v8M20 34h62"/>
        <circle cx="57" cy="26.4" r="1.3"/><circle cx="61.6" cy="26.4" r="1.3"/>
        <path d="M57 27.8v4.4M61.6 27.8v4.4M57 29.6h4.6M57 32.2l-1 2M57 32.2l1 2M61.6 32.2l-1 2M61.6 32.2l1 2"/>
      </g>
      <path d="M640 40h100M642 46h96M644 52h70" stroke="#9e9584" stroke-width="1" opacity=".5"/>
      <path d="M694 70l112-7" stroke="#9c7f4c" stroke-width="5" stroke-linecap="round"/>
      <path d="M806 63l13-1" stroke="#2b2620" stroke-width="3" stroke-linecap="round"/>
    </svg>
    <svg class="chair" viewBox="0 0 220 320"><path fill="#05070b" d="${CHAIR}"/><path fill="none" stroke="#c5a477" stroke-width="2.2" opacity=".38" d="${CHAIR_RIM}"/></svg>
    <div class="lightspill"></div>
  </div>
  <div class="room__vignette"></div>
  <div class="room__grain"></div>
</div>`;

/* ------------------------------------------------------------------ */
/* Kerangka halaman                                                     */
/* ------------------------------------------------------------------ */

const PREF_SCRIPT = `(function(d){d.className=d.className.replace('no-js','js');try{var p=JSON.parse(localStorage.getItem('ak:prefs')||'{}');['theme','size','leading','motion'].forEach(function(k){if(p[k])d.setAttribute('data-'+k,p[k]);});}catch(e){}})(document.documentElement);`;

function head({ depth, title, description, pagePath, ogType = 'article', scripts = [] }) {
  const og = [
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:site_name" content="${escAttr(site.title)}">`,
    `<meta property="og:title" content="${escAttr(title)}">`,
    `<meta property="og:description" content="${escAttr(description)}">`,
    `<meta property="og:locale" content="id_ID">`,
    `<meta name="twitter:card" content="summary_large_image">`,
  ];
  if (SITE_URL) {
    og.push(
      `<link rel="canonical" href="${absUrl(pagePath)}">`,
      `<meta property="og:url" content="${absUrl(pagePath)}">`,
      `<meta property="og:image" content="${absUrl('assets/img/og.jpg')}">`,
      `<meta property="og:image:width" content="1200">`,
      `<meta property="og:image:height" content="630">`,
      `<meta property="og:image:alt" content="${escAttr(site.title)}">`
    );
  }
  return `<!doctype html>
<html lang="${site.lang || 'id'}" class="no-js" data-theme="malam">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escHtml(title)}</title>${args.artifact ? `\n<meta name="claude:search" content="Web novel psikologis berbahasa Indonesia berjudul Alternatif Kehidupan. Sampul sinematik berupa jendela kamar yang diguyur hujan, daftar bab, dan halaman baca dengan tema malam, sepia, atau terang. Pembaca bisa melanjutkan bacaan, menandai posisi, mengatur huruf, dan menyalakan suara hujan. Mirip aplikasi baca novel atau e-reader.">` : ''}
<meta name="description" content="${escAttr(description)}">
<meta name="theme-color" content="#101722">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="${asset(depth, 'img/favicon.svg')}" type="image/svg+xml">
<link rel="icon" href="${asset(depth, 'img/favicon-32.png')}" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="${asset(depth, 'img/apple-touch-icon.png')}">
${ARTIFACT ? '<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,400;1,500&family=Lora:ital,wght@0,400;0,600;1,400&display=swap">' : `<link rel="preload" href="${relRoot(depth)}assets/fonts/lora-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${relRoot(depth)}assets/fonts/cormorant-garamond-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin>`}
<link rel="stylesheet" href="${asset(depth, 'css/main.css')}">
${og.join('\n')}
<script>${PREF_SCRIPT}</script>
<script src="${asset(depth, 'js/site.js')}" defer></script>
${scripts.map((s) => `<script src="${asset(depth, `js/${s}`)}" defer></script>`).join('\n')}
</head>`;
}

function settingsPanel({ chapter = false } = {}) {
  return `
<dialog class="panel" id="pengaturan" aria-labelledby="pengaturan-judul">
  <form method="dialog" class="panel__inner">
    <div class="panel__head">
      <h2 id="pengaturan-judul">Pengaturan membaca</h2>
      <button class="icon-btn" value="tutup" aria-label="Tutup pengaturan">${icon.close}</button>
    </div>
    <fieldset class="opt">
      <legend>Tema</legend>
      <div class="chips">
        <label class="chip"><input type="radio" name="theme" value="malam"><span>Malam</span></label>
        <label class="chip"><input type="radio" name="theme" value="sepia"><span>Sepia</span></label>
        <label class="chip"><input type="radio" name="theme" value="terang"><span>Terang</span></label>
      </div>
    </fieldset>
    <fieldset class="opt">
      <legend>Ukuran huruf</legend>
      <div class="stepper">
        <button type="button" class="stepper__btn" data-size-step="-1" aria-label="Perkecil huruf">A<span aria-hidden="true">−</span></button>
        <output class="stepper__value" data-size-out aria-live="polite">Sedang</output>
        <button type="button" class="stepper__btn stepper__btn--big" data-size-step="1" aria-label="Perbesar huruf">A<span aria-hidden="true">+</span></button>
      </div>
      <p class="opt__preview">“Ada kursi yang tidak pernah benar-benar kosong.”</p>
    </fieldset>
    <fieldset class="opt">
      <legend>Jarak baris</legend>
      <div class="chips">
        <label class="chip"><input type="radio" name="leading" value="rapat"><span>Rapat</span></label>
        <label class="chip"><input type="radio" name="leading" value="sedang"><span>Sedang</span></label>
        <label class="chip"><input type="radio" name="leading" value="lega"><span>Lega</span></label>
      </div>
    </fieldset>
    <fieldset class="opt">
      <legend>Gerak &amp; suara</legend>
      <label class="switch"><input type="checkbox" name="motion"><span class="switch__track" aria-hidden="true"></span><span class="switch__label">Kurangi animasi</span></label>
      <p class="opt__note" data-motion-note hidden>Mengikuti pengaturan gerak di perangkatmu.</p>
      <label class="switch"><input type="checkbox" name="ambience"><span class="switch__track" aria-hidden="true"></span><span class="switch__label">Suara hujan</span></label>
      <label class="range"><span>Volume</span><input type="range" name="volume" min="0" max="100" step="5" value="40"></label>
      <p class="opt__note">Suara hujan dibuat langsung oleh browser, tanpa file audio, dan hanya berbunyi setelah kamu menyalakannya.</p>
    </fieldset>
    <fieldset class="opt">
      <legend>Data bacaan</legend>
      <p class="opt__note" data-storage-note>Progres dan penanda tersimpan di perangkat ini saja. Tidak perlu akun.</p>
      <button type="button" class="btn btn--small btn--quiet" data-reset>Hapus progres &amp; penanda</button>
    </fieldset>
    ${chapter ? '<p class="opt__note opt__keys">Pintasan: <kbd>←</kbd> <kbd>→</kbd> pindah bab · <kbd>B</kbd> tandai posisi</p>' : ''}
  </form>
</dialog>
<div class="toast" role="status" aria-live="polite"></div>`;
}

const chaptersJson = (depth) => `<script type="application/json" id="ak-chapters">${JSON.stringify(
  chapters.map((c) => ({ slug: c.slug, label: c.label, title: c.title, url: href(depth, c.slug), minutes: c.minutes }))
).replace(/</g, '\\u003c')}</script>`;

const footer = (depth) => `
<footer class="site-foot">
  <p class="site-foot__title"><a href="${href(depth, 'home')}">${escHtml(site.title)}</a></p>
  <p class="site-foot__meta">Novel web · ${chapters.length} bagian · ± ${Math.round(totalMinutes / 60 * 10) / 10} jam membaca</p>
  <p class="site-foot__meta">Huruf: Cormorant Garamond &amp; Lora (SIL Open Font License)</p>
</footer>`;

/* ------------------------------------------------------------------ */
/* Halaman                                                              */
/* ------------------------------------------------------------------ */

function tocList(depth, cls = '') {
  return `<ol class="toc-list ${cls}">
${chapters.map((c) => `  <li class="toc-item" data-slug="${c.slug}">
    <a class="toc-link" href="${href(depth, c.slug)}">
      <span class="toc-num">${escHtml(c.label)}</span>
      <span class="toc-title">${escHtml(c.title)}</span>
      <span class="toc-meta"><span class="toc-time">± ${c.minutes} menit</span><span class="toc-status js-only" data-status></span></span>
    </a>
  </li>`).join('\n')}
</ol>`;
}

function pageHome() {
  const depth = 0;
  const first = chapters[0];
  return `${head({ depth, title: `${site.title} — Novel Web`, description: site.description, pagePath: '', ogType: 'website', scripts: ['library.js'] })}
<body class="page-home">
<a class="skip-link" href="#tentang">Langsung ke isi</a>
<div class="home-bar">
  <button class="icon-btn js-only" type="button" data-ambience-toggle aria-pressed="false" aria-label="Nyalakan suara hujan">${icon.rain}</button>
  <button class="icon-btn js-only" type="button" data-open-settings aria-label="Pengaturan membaca">${icon.type}</button>
</div>
<main>
  <section class="cover" aria-labelledby="judul">
    ${coverScene()}
    <div class="cover__content">
      <p class="cover__eyebrow">Novel web</p>
      <h1 id="judul" class="cover__title"><span>Alternatif</span> <span>Kehidupan</span></h1>
      <p class="cover__tagline">${escHtml(site.tagline)}</p>
      <div class="cover__actions">
        <a class="btn btn--primary" href="${href(depth, first.slug)}">Mulai Membaca</a>
        <a class="btn btn--ghost" href="${href(depth, first.slug)}" data-continue hidden>Lanjutkan Membaca</a>
        <a class="btn btn--text" href="${href(depth, 'toc')}">Daftar Bab</a>
      </div>
    </div>
    <a class="cover__cue" href="#tentang"><span>Tentang novel ini</span></a>
  </section>

  <section class="about" id="tentang" aria-labelledby="tentang-judul">
    <div class="about__inner">
      <h2 id="tentang-judul" class="section-title">Tentang novel ini</h2>
      ${site.blurb.map((p) => `<p>${inline(p)}</p>`).join('\n      ')}
      <p class="about__meta">${chapters.length} bagian · ± ${totalMinutes} menit membaca</p>
    </div>
  </section>

  <section class="home-toc" aria-labelledby="daftar-judul">
    <div class="home-toc__inner">
      <h2 id="daftar-judul" class="section-title">Daftar bab</h2>
      ${tocList(depth, 'toc-list--compact')}
    </div>
  </section>
</main>
${footer(depth)}
${settingsPanel()}
${chaptersJson(depth)}
</body>
</html>`;
}

function pageToc() {
  const depth = 1;
  return `${head({ depth, title: `Daftar Bab — ${site.title}`, description: `Daftar bab ${site.title}.`, pagePath: 'bab/', ogType: 'website', scripts: ['library.js'] })}
<body class="page-toc">
<a class="skip-link" href="#daftar">Langsung ke daftar bab</a>
<header class="reader-bar reader-bar--static">
  <a class="rb-btn" href="${href(depth, 'home')}" aria-label="Kembali ke halaman utama">${icon.back}<span class="rb-btn__text">Beranda</span></a>
  <p class="rb-title"><span class="rb-name">${escHtml(site.title)}</span></p>
  <div class="rb-actions">
    <button class="rb-btn js-only" type="button" data-ambience-toggle aria-pressed="false" aria-label="Nyalakan suara hujan">${icon.rain}</button>
    <button class="rb-btn js-only" type="button" data-open-settings aria-label="Pengaturan membaca">${icon.type}</button>
  </div>
</header>
<main class="toc-page" id="daftar">
  <header class="toc-page__head">
    <p class="toc-page__kicker">${escHtml(site.title)}</p>
    <h1 class="toc-page__title">Daftar Bab</h1>
    <p class="toc-page__meta">${chapters.length} bagian · ± ${totalMinutes} menit membaca</p>
    <p class="toc-page__resume js-only"><a class="btn btn--ghost" href="${href(depth, chapters[0].slug)}" data-continue hidden>Lanjutkan Membaca</a></p>
  </header>
  ${tocList(depth)}
  <section class="bookmarks js-only" data-bookmarks hidden aria-labelledby="penanda-judul">
    <h2 id="penanda-judul" class="section-title">Penanda</h2>
    <ul class="bookmarks__list"></ul>
  </section>
</main>
${footer(depth)}
${settingsPanel()}
${chaptersJson(depth)}
</body>
</html>`;
}

function pageChapter(c, i) {
  const depth = 2;
  const prev = chapters[i - 1];
  const next = chapters[i + 1];
  const title = `${c.label} — ${c.title} · ${site.title}`;
  const nextCard = next
    ? `<a class="next-card" href="${href(depth, next.slug)}" rel="next">
        <span class="next-card__kicker">Selanjutnya</span>
        <span class="next-card__label">${escHtml(next.label)}</span>
        <span class="next-card__title">${escHtml(next.title)}</span>
        <span class="next-card__arrow" aria-hidden="true">${icon.next}</span>
      </a>`
    : `<a class="next-card next-card--end" href="${href(depth, 'toc')}">
        <span class="next-card__kicker">Selesai</span>
        <span class="next-card__title">Kembali ke daftar bab</span>
        <span class="next-card__arrow" aria-hidden="true">${icon.next}</span>
      </a>`;
  return `${head({ depth, title, description: `${c.label}: ${c.title}. ${site.description}`, pagePath: `bab/${c.slug}/`, scripts: ['reader.js'] })}
<body class="page-chapter" data-slug="${c.slug}" data-blocks="${c.blocks}" data-minutes="${c.minutes}">
<a class="skip-link" href="#teks">Langsung ke cerita</a>
<div class="read-progress" aria-hidden="true"><span data-progress-bar></span></div>
<header class="reader-bar" data-reader-bar>
  <a class="rb-btn" href="${href(depth, 'toc')}" aria-label="Daftar bab">${icon.list}<span class="rb-btn__text">Daftar Bab</span></a>
  <p class="rb-title"><span class="rb-label">${escHtml(c.label)}</span><span class="rb-name">${escHtml(c.title)}</span><span class="rb-left js-only" data-time-left></span></p>
  <div class="rb-actions">
    <button class="rb-btn js-only" type="button" data-bookmark aria-pressed="false" aria-label="Tandai posisi ini">${icon.bookmark}</button>
    <button class="rb-btn js-only" type="button" data-ambience-toggle aria-pressed="false" aria-label="Nyalakan suara hujan">${icon.rain}</button>
    <button class="rb-btn js-only" type="button" data-open-settings aria-label="Pengaturan membaca">${icon.type}</button>
  </div>
</header>
<main id="teks">
  <header class="chapter-hero" data-scene="${c.scene}">
    <div class="ch-scene">${sceneSvg(c.scene)}</div>
    <div class="ch-heading">
      <p class="ch-label">${escHtml(longLabel(c.label))}</p>
      <h1 class="ch-title">${escHtml(c.title)}</h1>
      <p class="ch-meta">± ${c.minutes} menit membaca</p>
    </div>
  </header>
  <article class="prose" lang="${site.lang || 'id'}" data-prose>
${c.html}
  </article>
  <nav class="chapter-end" aria-label="Navigasi bab">
    <div class="chapter-end__fade" aria-hidden="true"></div>
    <div class="chapter-end__mark">${leaf}<p>${next ? `Akhir ${escHtml(c.label)}` : 'Akhir cerita'}</p></div>
    ${nextCard}
    <div class="chapter-end__row">
      ${prev ? `<a class="chapter-end__link" href="${href(depth, prev.slug)}" rel="prev">${icon.back}<span>${escHtml(prev.label)}</span></a>` : '<span></span>'}
      <a class="chapter-end__link" href="${href(depth, 'toc')}">Daftar Bab</a>
      <a class="chapter-end__link" href="${href(depth, 'home')}">Beranda</a>
    </div>
  </nav>
</main>
<div class="resume js-only" data-resume hidden>
  <button type="button" class="resume__go" data-resume-go>Lanjutkan dari posisi terakhir</button>
  <button type="button" class="resume__close icon-btn" data-resume-close aria-label="Tutup">${icon.close}</button>
</div>
${settingsPanel({ chapter: true })}
${chaptersJson(depth)}
</body>
</html>`;
}

function page404() {
  const b = BASE_PATH;
  const v = (p) => `${b}assets/${p}${assetVersion[p] ? `?v=${assetVersion[p]}` : ''}`;
  return `<!doctype html>
<html lang="id" class="no-js" data-theme="malam">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Halaman tidak ditemukan — ${escHtml(site.title)}</title>
<meta name="robots" content="noindex">
<meta name="theme-color" content="#101722">
<link rel="icon" href="${v('img/favicon.svg')}" type="image/svg+xml">
<link rel="stylesheet" href="${v('css/main.css')}">
<script>${PREF_SCRIPT}</script>
</head>
<body class="page-404">
<main class="lost">
  <p class="lost__kicker">${escHtml(site.title)}</p>
  <h1 class="lost__title">Halaman ini tidak ada.</h1>
  <p class="lost__text">Atau mungkin pernah ada, dan sekarang hanya tersisa di ingatan seseorang.</p>
  <p class="lost__actions"><a class="btn btn--primary" href="${b}">Ke halaman utama</a> <a class="btn btn--text" href="${b}bab/">Daftar Bab</a></p>
</main>
</body>
</html>`;
}

/* ------------------------------------------------------------------ */
/* Tulis keluaran                                                       */
/* ------------------------------------------------------------------ */

async function write(rel, content) {
  const full = path.join(OUT, rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}

await write('index.html', pageHome());
await write('bab/index.html', pageToc());
for (let i = 0; i < chapters.length; i++) await write(`bab/${chapters[i].slug}/index.html`, pageChapter(chapters[i], i));
await write('404.html', page404());
await write('.nojekyll', '');
await write('robots.txt', `User-agent: *\nAllow: /\n${SITE_URL ? `Sitemap: ${SITE_URL}sitemap.xml\n` : ''}`);
if (SITE_URL) {
  const urls = ['', 'bab/', ...chapters.map((c) => `bab/${c.slug}/`)];
  await write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE_URL}${u}</loc></url>`).join('\n')}\n</urlset>\n`);
}

console.log(`Selesai: ${chapters.length} bab, ${totalWords.toLocaleString('id-ID')} kata, ± ${totalMinutes} menit.`);
console.log(`Keluaran: ${path.relative(ROOT, OUT) || '.'}  ·  tautan: ${LINKS}  ·  base: ${BASE_PATH}${SITE_URL ? `  ·  url: ${SITE_URL}` : ''}`);
for (const c of chapters) console.log(`  ${c.label.padEnd(13)} ${String(c.words).padStart(5)} kata  ± ${c.minutes} mnt  /bab/${c.slug}/`);
