// sw.js の ASSETS が、実在するファイルと過不足なく一致しているかを確認する。
// ここが食い違うと、オフライン起動で画面が崩れる(ファイルの追加時に ASSETS へ足し忘れやすい)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const block = sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1];
const assets = [...block.matchAll(/'(\.\/[^']*)'/g)].map(m => m[1]);

function walk(dir) {
  if (!existsSync(join(root, dir))) return []; 
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(d =>
    d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]);
}

test('ASSETS のファイルがすべて存在する', () => {
  for (const a of assets) {
    if (a === './') continue;
    assert.ok(existsSync(join(root, a)), `${a} が存在しません`);
  }
});

test('js / css / icons / vendor/dexie.mjs がすべて ASSETS に入っている', () => {
  const need = [...walk('js'), ...walk('css'), ...walk('icons'), 'vendor/dexie.mjs', 'index.html', 'manifest.json']
    .map(f => './' + relative('.', f));
  for (const f of need) assert.ok(assets.includes(f), `${f} が ASSETS にありません`);
});

test('manifest のアイコンと index.html の参照先が存在する', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  for (const i of manifest.icons) assert.ok(existsSync(join(root, i.src)), `${i.src} がありません`);
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:href|src)="(\.\/[^"]+)"/g)) {
    assert.ok(existsSync(join(root, m[1])), `${m[1]} がありません`);
  }
});

test('絶対パス(/ 始まり)を使っていない(GitHub Pages のサブパスで壊れるため)', () => {
  const files = [...walk('js'), 'index.html', 'manifest.json', 'sw.js', 'css/style.css'].filter(f => existsSync(join(root, f)));
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8');
    assert.ok(!/(?:href|src|start_url|scope|from|url\()\s*[=:]?\s*["'(]\/[^/"')]/.test(text), `${f} に絶対パスがあります`);
  }
});
