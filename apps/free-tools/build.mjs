#!/usr/bin/env node
import { mkdir, rm, writeFile, copyFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TOOLS, SECTIONS, publicCatalog } from './src/catalog.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const KIND_LABEL = { browser: 'Runs in your browser', text: 'AI writing', image: 'AI image', video: 'AI video' };

function page({ title, description, base, body, slug = '', api = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="hermoso-api" content="${esc(api)}">
<link rel="stylesheet" href="${base}assets/tools.css">
</head>
<body${slug ? ` data-slug="${esc(slug)}"` : ''}>
<div class="wrap">
<header class="top"><a href="${base}">Free marketing tools</a></header>
${body}
<footer>Open source under the Apache-2.0 licence.</footer>
</div>
${slug ? `<script type="module" src="${base}assets/tool.js"></script>` : ''}
</body>
</html>
`;
}

function indexHtml(api) {
  const groups = SECTIONS.map((s) => {
    const tools = TOOLS.filter((t) => t.section === s);
    if (!tools.length) return '';
    const cards = tools.map((t) => `<a class="card" href="${t.slug}/"><b>${esc(t.title)}</b><span>${esc(t.short)}</span><br><em class="tag">${KIND_LABEL[t.kind]}</em></a>`).join('\n');
    return `<section><h2>${esc(s)}</h2><div class="grid">\n${cards}\n</div></section>`;
  }).join('\n');
  return page({
    title: 'Free marketing tools',
    description: `${TOOLS.length} free tools for ads and social posts: copy, hooks, mockups, product photos and short videos.`,
    base: './', api,
    body: `<h1>Free marketing tools</h1><p class="lead">${TOOLS.length} small tools for ads and social posts. The ones marked "Runs in your browser" never send your data anywhere.</p>\n${groups}`,
  });
}

function toolHtml(t, api) {
  const local = t.kind === 'browser' ? '<p class="note">This tool runs in your browser. Nothing you enter leaves this page.</p>' : '';
  return page({
    title: `${t.title} - free tool`, description: t.short, base: '../', slug: t.slug, api,
    body: `<h1>${esc(t.title)}</h1><p class="lead">${esc(t.short)}</p>${local}
<div class="tool-layout"><div id="tool"><noscript><p class="error">This tool needs JavaScript turned on.</p></noscript></div></div>`,
  });
}

export async function build({ outDir = join(ROOT, 'dist'), api = process.env.FREE_TOOLS_API || '' } = {}) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'assets'), { recursive: true });
  await copyFile(join(ROOT, 'public', 'tools.css'), join(outDir, 'assets', 'tools.css'));
  await copyFile(join(ROOT, 'public', 'tool.js'), join(outDir, 'assets', 'tool.js'));
  await copyFile(join(ROOT, 'src', 'catalog.js'), join(outDir, 'assets', 'catalog.js'));
  await copyFile(join(ROOT, 'src', 'browser-tools.js'), join(outDir, 'assets', 'browser-tools.js'));
  await writeFile(join(outDir, 'index.html'), indexHtml(api));
  for (const t of TOOLS) {
    await mkdir(join(outDir, t.slug), { recursive: true });
    await writeFile(join(outDir, t.slug, 'index.html'), toolHtml(t, api));
  }
  await writeFile(join(outDir, 'tools.json'), JSON.stringify(publicCatalog(), null, 2) + '\n');
  await writeFile(join(outDir, '404.html'), page({ title: 'Page not found', description: 'This page does not exist.', base: './', api,
    body: '<h1>Page not found</h1><p class="lead">That page does not exist. <a href="./">See all the free tools.</a></p>' }));
  return { outDir, pages: TOOLS.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const r = await build();
  console.log(`Built ${r.pages} tool pages into ${r.outDir}`);
}
