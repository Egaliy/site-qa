// Contact sheets: many screenshots on one JPG with labels, laid out by a headless page (no Python needed).
import fs from 'fs';
import path from 'path';
import { launch } from './browser.mjs';

// items: [{ file, label }]; cols; width of each tile in px
export async function sheet(items, out, { cols = 5, tile = 300, title = '' } = {}) {
  if (!items.length) return;
  const html = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#111;color:#eee;font:13px/1.3 -apple-system,Segoe UI,sans-serif;padding:16px;width:${cols * (tile + 12) + 20}px}
h1{font-size:16px;font-weight:600;margin:0 0 12px}
.g{display:grid;grid-template-columns:repeat(${cols},${tile}px);gap:12px;align-items:start}
figure{margin:0}img{display:block;width:100%;border:1px solid #333;background:#fff}figcaption{margin-top:4px;color:#bbb;word-break:break-all}
</style><h1>${title.replace(/</g, '&lt;')}</h1><div class="g">${items.map(i => `<figure><img src="file://${path.resolve(i.file)}"><figcaption>${String(i.label).replace(/</g, '&lt;')}</figcaption></figure>`).join('')}</div>`;
  const tmp = out.replace(/\.jpe?g$/, '') + '.sheet.html';
  fs.writeFileSync(tmp, html);
  const b = await launch('chromium');
  const p = await b.newPage({ viewport: { width: cols * (tile + 12) + 52, height: 800 } });
  await p.goto('file://' + path.resolve(tmp));
  await p.waitForLoadState('load');
  const h = await p.evaluate(() => document.body.scrollHeight);
  await p.screenshot({ path: out, type: 'jpeg', quality: 72, fullPage: true, clip: { x: 0, y: 0, width: cols * (tile + 12) + 52, height: Math.min(h + 20, 16000) } });
  await b.close();
  fs.unlinkSync(tmp);
}
