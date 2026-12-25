#!/usr/bin/env node
/*
 * docs/site/build.mjs — turns a repository's markdown into a static docs site.
 *
 *   node docs/site/build.mjs
 *
 * Reads README.md and docs/**\/*.md, renders them with the vendored marked
 * (no npm install needed), and writes:
 *
 *   docs/index.html          the README as the home page
 *   docs/<slug>.html         one page per markdown file
 *   docs/site/site.css|js    the shell's styles and behaviour
 *
 * Nothing is copied by hand: run it again after editing a .md file and the
 * site follows. Relative .md links are rewritten to the matching page, and
 * links to files that are not part of the site go to GitHub.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from './vendor/marked.esm.js';

const SITE_DIR = path.dirname(fileURLToPath(import.meta.url)); // docs/site
const DOCS = path.resolve(SITE_DIR, '..'); // docs
const ROOT = path.resolve(DOCS, '..'); // repository root
const cfg = JSON.parse(fs.readFileSync(path.join(SITE_DIR, 'config.json'), 'utf8'));

const repoUrl = `https://github.com/${cfg.repo}`;
const rawUrl = `https://raw.githubusercontent.com/${cfg.repo}/main/`;
const MAX_DEPTH = cfg.maxDepth ?? 2;
const MAX_PAGES = cfg.maxPages ?? 220;
const SKIP_DIRS = new Set(['node_modules', '.git', 'site', 'p', 'screenshots']);

const slugify = (rel) =>
  rel
    .replace(/^docs\//, '')
    .replace(/\.md$/i, '')
    .replace(/\/README$/i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

const titleOf = (md, fallback) => {
  const m = md.match(/^\s*#\s+(.+)$/m);
  return m ? m[1].replace(/[`*_]/g, '').trim() : fallback;
};

/* ------------------------------------------------------------------ */
/* collect the pages                                                    */
/* ------------------------------------------------------------------ */
const pages = [];
const seenSlugs = new Set();

function addPage(abs, rel) {
  if (!fs.existsSync(abs)) return;
  const md = fs.readFileSync(abs, 'utf8');
  let slug = rel === 'README.md' ? 'index' : slugify(rel);
  if (seenSlugs.has(slug)) slug = `${slug}-2`;
  seenSlugs.add(slug);
  pages.push({
    abs,
    rel,
    slug,
    group:
      rel === 'README.md'
        ? 'Home'
        : rel.replace(/^docs\//, '').includes('/')
          ? rel.replace(/^docs\//, '').split('/')[0]
          : 'docs',
    title: titleOf(md, path.basename(rel, '.md')),
    md,
  });
}

addPage(path.join(ROOT, 'README.md'), 'README.md');

function walk(dir, depth) {
  if (depth > MAX_DEPTH) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      if ((cfg.exclude ?? []).some((pat) => abs.includes(pat))) continue;
      walk(abs, depth + 1);
    } else if (/\.md$/i.test(entry.name)) {
      const rel = path.relative(ROOT, abs).split(path.sep).join('/');
      if (rel === 'README.md') continue;
      if (pages.length >= MAX_PAGES) return;
      addPage(abs, rel);
    }
  }
}
walk(DOCS, 1);

/* ------------------------------------------------------------------ */
/* render + rewrite links                                               */
/* ------------------------------------------------------------------ */
const byAbs = new Map(pages.map((p) => [p.abs, p]));

function rewrite(html, page) {
  return html
    .replace(/(href|src)="([^"]+)"/g, (m, attr, href) => {
      if (/^(https?:|mailto:|#|data:)/.test(href)) return m;
      const [rawPath, hash = ''] = href.split('#');
      if (!rawPath) return m;
      const target = path.resolve(path.dirname(page.abs), decodeURIComponent(rawPath));
      const hit = byAbs.get(target);
      if (hit) return `${attr}="${hit.slug}.html${hash ? '#' + hash : ''}"`;
      const rel = path.relative(ROOT, target).split(path.sep).join('/');
      if (attr === 'src') return `src="${rawUrl}${rel}"`;
      return `${attr}="${repoUrl}/blob/main/${rel}${hash ? '#' + hash : ''}"`;
    })
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>');
}

marked.setOptions({ gfm: true, breaks: false });
for (const page of pages) {
  page.html = rewrite(marked.parse(page.md), page);
}

/* ------------------------------------------------------------------ */
/* the shell                                                            */
/* ------------------------------------------------------------------ */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const groups = [];
for (const p of pages) {
  let g = groups.find((x) => x.name === p.group);
  if (!g) groups.push((g = { name: p.group, items: [] }));
  g.items.push(p);
}
const ORDER = ['Home', 'guides', 'diagnostics', 'guides', 'architecture', 'guides'];
const RANK = (n) => (n === 'Home' ? 0 : n === 'docs' ? 1 : 2);
groups.sort((a, b) => RANK(a.name) - RANK(b.name) || a.name.localeCompare(b.name));

const nav = () =>
  groups
    .map(
      (g) => `<div class="group" data-group="${esc(g.name)}">
  <p class="group-title">${esc(g.name === 'Home' ? 'Home' : g.name === 'docs' ? 'Docs' : g.name.replace(/[-_]/g, ' '))}</p>
  <ul>${g.items
    .map(
      (p) =>
        `<li><a href="${p.slug}.html" data-slug="${p.slug}">${esc(p.title)}</a></li>`,
    )
    .join('')}</ul>
</div>`,
    )
    .join('\n');

function shell(page, body) {
  const title = page.slug === 'index' ? `${cfg.name} — ${cfg.tagline}` : `${page.title} · ${cfg.name}`;
  return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(cfg.description)}" />
<link rel="stylesheet" href="site/site.css" />
<script>try{var t=localStorage.getItem('docs-theme');document.documentElement.dataset.theme=(t==='light'||(!t&&matchMedia('(prefers-color-scheme: light)').matches))?'light':'dark';}catch(e){}</script>
</head>
<body data-page="${page.slug}">
<header class="top">
  <a class="brand" href="index.html"><span class="dot"></span>${esc(cfg.name)}</a>
  <span class="tagline">${esc(cfg.tagline)}</span>
  <input id="q" type="search" placeholder="Filter pages…" aria-label="Filter pages" />
  <a class="gh" href="${repoUrl}" target="_blank" rel="noreferrer">GitHub ↗</a>
  <button id="theme" type="button" aria-label="Toggle light and dark theme">◐</button>
</header>
<div class="layout">
  <nav class="side" id="side">${nav()}</nav>
  <main class="content">
    ${body}
    <footer class="foot">
      <a href="${repoUrl}/blob/main/${page.rel}">Edit ${esc(page.rel)} on GitHub</a>
      <span>·</span>
      <a href="${repoUrl}/tree/main/docs">All docs in the repository</a>
    </footer>
  </main>
</div>
<script src="site/site.js" defer></script>
</body>
</html>`;
}

const CSS = `:root{color-scheme:dark;--bg:#0b0f16;--panel:#0f141d;--card:#121a26;--line:#1e2836;--text:#e6edf5;--muted:#93a3b6;--dim:#6b7a8d;--accent:${cfg.accent ?? '#4f8cff'};--ok:#3ecf8e}
[data-theme="light"]{color-scheme:light;--bg:#ffffff;--panel:#f7f9fc;--card:#f2f5fa;--line:#dbe3ec;--text:#0f172a;--muted:#516173;--dim:#7a8796}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--text);font:15px/1.65 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.top{position:sticky;top:0;z-index:10;display:flex;align-items:center;gap:12px;padding:10px 18px;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(10px);border-bottom:1px solid var(--line)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;color:var(--text);font-size:15px}
.brand .dot{width:10px;height:10px;border-radius:3px;background:var(--accent)}
.tagline{color:var(--muted);font-size:12px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#q{width:200px;max-width:38vw;padding:7px 10px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--text);font-size:13px;outline:none}
#q:focus{border-color:var(--accent)}
.gh{font-size:13px;color:var(--muted)}.gh:hover{color:var(--text)}
#theme{cursor:pointer;width:32px;height:32px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--text);font-size:13px}
.layout{display:grid;grid-template-columns:270px minmax(0,1fr);gap:0;max-width:1240px;margin:0 auto}
.side{position:sticky;top:53px;align-self:start;max-height:calc(100vh - 53px);overflow:auto;padding:18px 14px 40px;border-right:1px solid var(--line)}
.group{margin-bottom:18px}
.group-title{margin:0 0 6px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--dim)}
.side ul{list-style:none;margin:0;padding:0;max-height:320px;overflow:auto}
.side li a{display:block;padding:5px 8px;border-radius:7px;font-size:13px;color:var(--muted)}
.side li a:hover{background:var(--card);color:var(--text);text-decoration:none}
.side li a.on{background:color-mix(in srgb,var(--accent) 16%,transparent);color:var(--text)}
.side li.hide{display:none}
.content{padding:28px 34px 80px;min-width:0}
.hero{border:1px solid var(--line);border-radius:16px;padding:26px 28px;background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 10%,var(--panel)),var(--panel));margin-bottom:26px}
.eyebrow{margin:0 0 8px;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--accent)}
.hero h1{margin:0 0 8px;font-size:34px;letter-spacing:-.02em}
.lead{margin:0 0 18px;color:var(--muted);font-size:16px;max-width:62ch}
.cta{display:flex;gap:10px;flex-wrap:wrap}
.btn{display:inline-block;padding:9px 14px;border-radius:9px;border:1px solid var(--line);color:var(--text);font-size:13px;font-weight:600}
.btn:hover{text-decoration:none;border-color:var(--accent)}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}
.crumbs{margin:0 0 14px;font-size:12px;color:var(--dim)}
.md{max-width:86ch}
.md h1,.md h2,.md h3,.md h4{line-height:1.25;letter-spacing:-.02em;margin:1.6em 0 .55em}
.md h1{font-size:30px;margin-top:.2em}.md h2{font-size:21px;padding-bottom:.3em;border-bottom:1px solid var(--line)}.md h3{font-size:17px}.md h4{font-size:15px}
.md p{margin:.8em 0}
.md ul,.md ol{padding-left:1.35em;margin:.8em 0}
.md li{margin:.25em 0}
.md code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86em;background:var(--card);border:1px solid var(--line);border-radius:5px;padding:.1em .38em}
.md pre{margin:1em 0;padding:14px 16px;overflow:auto;border-radius:12px;border:1px solid var(--line);background:var(--card);font-size:12.5px;line-height:1.6}
.md pre code{background:none;border:0;padding:0;font-size:inherit}
.md blockquote{margin:1em 0;padding:.5em 1em;border-left:3px solid var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent);border-radius:0 10px 10px 0;color:var(--muted)}
.md img{max-width:100%;border-radius:10px}
.md hr{border:0;border-top:1px solid var(--line);margin:2em 0}
.table-wrap{overflow-x:auto;margin:1em 0;border:1px solid var(--line);border-radius:12px}
.md table{border-collapse:collapse;width:100%;font-size:13.5px}
.md th,.md td{border-bottom:1px solid var(--line);padding:8px 12px;text-align:left;vertical-align:top}
.md th{background:var(--card);font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.md tr:last-child td{border-bottom:0}
.foot{margin-top:44px;padding-top:18px;border-top:1px solid var(--line);font-size:12px;color:var(--dim);display:flex;gap:8px;flex-wrap:wrap}
@media (max-width:860px){.layout{grid-template-columns:1fr}.side{position:static;max-height:none;border-right:0;border-bottom:1px solid var(--line)}.content{padding:20px 18px 60px}.tagline{display:none}}`;

const JS = `(function(){
  var side=document.getElementById('side'),q=document.getElementById('q');
  var current=document.body.dataset.page;
  if(side&&current){var a=side.querySelector('a[data-slug="'+current+'"]');if(a){a.classList.add('on');a.scrollIntoView({block:'center'});}}
  if(q&&side){
    q.addEventListener('input',function(){
      var v=q.value.trim().toLowerCase();
      side.querySelectorAll('.group').forEach(function(g){
        var any=false;
        g.querySelectorAll('li').forEach(function(li){
          var hit=!v||li.textContent.toLowerCase().indexOf(v)>=0;
          li.classList.toggle('hide',!hit); if(hit)any=true;
        });
        g.classList.toggle('hide',!any);
      });
    });
    document.addEventListener('keydown',function(e){
      if(e.key==='/'&&document.activeElement!==q){e.preventDefault();q.focus();}
      if(e.key==='Escape'&&document.activeElement===q){q.value='';q.dispatchEvent(new Event('input'));q.blur();}
    });
  }
  var btn=document.getElementById('theme');
  if(btn)btn.addEventListener('click',function(){
    var next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    document.documentElement.dataset.theme=next;
    try{localStorage.setItem('docs-theme',next);}catch(e){}
  });
})();`;

/* ------------------------------------------------------------------ */
/* write                                                               */
/* ------------------------------------------------------------------ */
const home = pages.find((p) => p.slug === 'index');

// an index of everything, generated from the same list the sidebar uses
const indexBody = `<article class="md"><h1>All pages</h1>
<p class="lead">${pages.length} pages, straight from the repository's markdown.</p>
${groups
  .map(
    (g) =>
      `<h2>${esc(g.name === 'Home' ? 'Home' : g.name === 'docs' ? 'Docs' : g.name.replace(/[-_]/g, ' '))}</h2><ul>${g.items
        .map((p) => `<li><a href="${p.slug}.html">${esc(p.title)}</a> — <code>${esc(p.rel)}</code></li>`)
        .join('')}</ul>`,
  )
  .join('')}</article>`;
const indexPage = { slug: 'docs-index', title: 'All pages', rel: 'docs', group: 'Home' };
groups.find((g) => g.name === 'Home').items.unshift({ slug: 'docs-index', title: 'All pages' });
const hero = `<section class="hero">
  <p class="eyebrow">${esc(cfg.language ?? 'docs')}${cfg.license ? ` · ${esc(cfg.license)}` : ''} · ${pages.length} pages</p>
  <h1>${esc(cfg.name)}</h1>
  <p class="lead">${esc(cfg.description)}</p>
  <div class="cta">
    <a class="btn primary" href="${repoUrl}" target="_blank" rel="noreferrer">Repository on GitHub ↗</a>
    <a class="btn" href="docs-index.html">Browse all ${pages.length} pages</a>
  </div>
</section>`;

for (const page of pages) {
  const body =
    page.slug === 'index'
      ? `${hero}<article class="md">${page.html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/, '')}</article>`
      : `<p class="crumbs"><a href="index.html">${esc(cfg.name)}</a> / ${esc(page.group)}</p>
<article class="md">${page.html}</article>`;
  fs.writeFileSync(path.join(DOCS, `${page.slug}.html`), shell(page, body));
}
fs.writeFileSync(path.join(DOCS, 'docs-index.html'), shell(indexPage, indexBody));

fs.writeFileSync(path.join(DOCS, 'site', 'site.css'), CSS);
fs.writeFileSync(path.join(DOCS, 'site', 'site.js'), JS);

console.log(`${cfg.name}: ${pages.length} pages → docs/index.html + docs/<slug>.html`);
console.log(`  groups: ${groups.map((g) => `${g.name}(${g.items.length})`).join(' ')}`);

/* ------------------------------------------------------------------ */
/* the shell's styles and behaviour (written next to this file)         */
/* ------------------------------------------------------------------ */
