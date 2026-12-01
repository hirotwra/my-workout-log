// jsdom 上でアプリを起動し、画面の操作を一通り通す(ブラウザ実機の代わりの煙テスト)。
// Safari 固有の挙動(ホイール、キーボード、セーフエリア、Service Worker)は確認できない。
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  .replace(/<script[^>]*><\/script>/, '');           // モジュールは Node 側で直接 import する
const dom = new JSDOM(html, { url: 'http://localhost:8000/', pretendToBeVisual: true });
const { window } = dom;

// <dialog> の最低限の代替(jsdom は showModal / close を実装していない)
window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open');
  this.dispatchEvent(new window.Event('close'));
};

for (const k of ['window', 'document', 'Node', 'HTMLElement', 'Event']) {
  Object.defineProperty(globalThis, k, { value: k === 'window' ? window : window[k], configurable: true });
}
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
Object.defineProperty(globalThis, 'location', { value: window.location, configurable: true });

const errors = [];
window.addEventListener('error', (e) => errors.push(e.error ?? e.message));
process.on('unhandledRejection', (e) => errors.push(e));

const sleep = (ms = 30) => new Promise(r => setTimeout(r, ms));
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const byText = (sel, text, root = document) => $$(sel, root).find(el => el.textContent.trim().includes(text));
// ダイアログが重なっているとき、最前面(DOM の最後)のボタンを選ぶ
const byTextLast = (sel, text, root = document) => $$(sel, root).filter(el => el.textContent.trim().includes(text)).at(-1);
async function click(el) { assert.ok(el, 'クリック対象が見つかりません'); el.click(); await sleep(60); }
async function type(el, value) {
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  await sleep(5);
}
async function submit(form) {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await sleep(80);
}
const tab = (name) => click($(`.tabbar [data-screen="${name}"]`));

await import('../js/app.js');
await sleep(150);

test('起動: 記録画面が出る', () => {
  assert.equal($('#screen-title').textContent, '記録');
  assert.ok($('.date-btn'));
  assert.ok($('.empty'));
});

test('種目を登録する(重複は拒否される)', async () => {
  await tab('exercises');
  const form = $('.add-form');
  for (const name of ['ベンチプレス', 'スクワット', '懸垂']) {
    await type($('input', form), name);
    await submit(form);
  }
  assert.deepEqual($$('.list .row-main').map(e => e.textContent), ['ベンチプレス', 'スクワット', '懸垂']);

  await type($('input', form), 'ベンチプレス');
  await submit(form);
  assert.match($('#toast').textContent, /すでに登録/);
  assert.equal($$('.list .row-main').length, 3);
});

test('種目を並べ替える', async () => {
  const up = $$('.list-row')[1].querySelectorAll('.icon-btn')[0];  // スクワットの ▲
  await click(up);
  assert.deepEqual($$('.list .row-main').map(e => e.textContent), ['スクワット', 'ベンチプレス', '懸垂']);
  const down = $$('.list-row')[0].querySelectorAll('.icon-btn')[1];
  await click(down);
  assert.deepEqual($$('.list .row-main').map(e => e.textContent), ['ベンチプレス', 'スクワット', '懸垂']);
});

test('テンプレートを作る', async () => {
  await tab('templates');
  await click(byText('button', '新しいテンプレート'));
  await type($('.editor input[type="text"]'), '胸の日');

  await click(byText('button', '種目を追加'));
  await click(byText('dialog .pick', 'ベンチプレス'));
  await click(byText('button', '種目を追加'));
  await click(byText('dialog .pick', '懸垂'));
  assert.equal($$('.tpl-ex').length, 2);

  await type($$('.tpl-ex .num')[0], '4');
  await click(byText('button', '保存'));
  assert.equal($$('.list .row-main')[0].textContent.includes('胸の日'), true);
  assert.match($$('.list .row-main')[0].textContent, /2種目/);
});

test('テンプレートから記録を始め、セットを保存する', async () => {
  await tab('workout');
  await click(byText('button', 'テンプレートから'));
  await click(byText('dialog button', '使う'));
  assert.deepEqual($$('.group h2').map(e => e.textContent), ['ベンチプレス', '懸垂']);
  assert.match($('.group .progress').textContent, /0 \/ 4/);

  const form = $('.group .entry');
  const [w, r] = $$('.num', form);
  await type(w, '60');
  await type(r, '8');
  await submit(form);
  assert.equal($$('.group')[0].querySelectorAll('.set-chip').length, 1);
  assert.match($('.group .progress').textContent, /1 \/ 4/);

  // 保存後は、いま保存した値が次の初期値になる
  const [w2, r2] = $$('.group .entry .num');
  assert.equal(w2.value, '60');
  assert.equal(r2.value, '8');

  // ＋ ボタンで刻み(2.5)を足せる
  await click($$('.group .entry .step-btn')[1]);
  assert.equal($$('.group .entry .num')[0].value, '62.5');
  await submit($('.group .entry'));
  assert.equal($$('.group')[0].querySelectorAll('.set-chip').length, 2);
});

test('自重種目(重量なし)を保存できる。回数が空だとエラーになる', async () => {
  const form = $$('.group .entry')[1];
  await submit(form);
  assert.match($('#toast').textContent, /回数/);
  assert.equal($$('.group')[1].querySelectorAll('.set-chip').length, 0);

  await type($$('.num', form)[1], '7');
  await submit(form);
  const chips = $$('.group')[1].querySelectorAll('.set-chip');
  assert.equal(chips.length, 1);
  assert.match(chips[0].textContent, /自重 × 7/);
});

test('入力途中の値は、他の種目の保存で消えない', async () => {
  const [formA, formB] = $$('.group .entry');
  await type($$('.num', formB)[1], '12');     // 懸垂を入力途中にする
  await type($$('.num', formA)[1], '6');
  await submit(formA);                         // ベンチを保存 → 再描画
  assert.equal($$('.group .entry')[1].querySelectorAll('.num')[1].value, '12');
});

test('セットを編集・削除する', async () => {
  await click($$('.group')[0].querySelector('.set-chip'));
  const dlg = $('dialog');
  assert.ok(dlg);
  await type($$('.num', dlg)[1], '10');
  await submit($('form', dlg));
  assert.match($$('.group')[0].querySelector('.set-chip').textContent, /60kg × 10/);

  await click($$('.group')[0].querySelector('.set-chip'));
  await click(byTextLast('dialog button', '削除'));        // 編集ダイアログの削除
  await click(byTextLast('dialog button', '削除'));        // 確認ダイアログの削除(最前面)
  assert.equal($$('dialog').length, 0);
  assert.equal($$('.group')[0].querySelectorAll('.set-chip').length, 2);
});

test('種目を足す・外す', async () => {
  await click(byText('button', '種目を追加'));
  await click(byText('dialog .pick', 'スクワット'));
  assert.deepEqual($$('.group h2').map(e => e.textContent), ['ベンチプレス', '懸垂', 'スクワット']);
  assert.match($$('.group')[2].querySelector('.progress').textContent, /^0 セット/);

  await click($$('.group')[2].querySelector('.icon-btn'));  // × で構成から外す
  assert.equal($$('.group').length, 2);
});

test('履歴に日付ごとにまとまって出る', async () => {
  await tab('history');
  assert.equal($$('.day-card').length, 1);
  const names = $$('.day-card .hist-ex h3').map(e => e.textContent);
  assert.deepEqual(names, ['ベンチプレス', '懸垂']);
  assert.ok($$('.day-card .chip').length >= 3);
});

test('記録のある種目は削除できず、アーカイブすると選択肢から消える', async () => {
  await tab('exercises');
  await click(byText('.row-main', 'ベンチプレス'));
  await click(byText('dialog .pick', '削除'));
  await click(byText('dialog button', '削除'));
  assert.match($('#toast').textContent, /記録があるため/);

  await click(byText('.row-main', 'ベンチプレス'));
  await click(byText('dialog .pick', 'アーカイブ'));
  assert.ok(byText('button', 'アーカイブ済み (1)'));

  await tab('workout');
  await click(byText('button', '種目を追加'));
  const items = $$('dialog .pick').map(e => e.textContent);
  assert.ok(!items.some(t => t.includes('ベンチプレス')));
  await click(byText('dialog button', '閉じる'));
  // 記録済みなので、アーカイブしても今日の画面には残る(入力欄はなし)
  const bench = $$('.group').find(g => g.textContent.includes('ベンチプレス'));
  assert.ok(bench.classList.contains('archived'));
  assert.equal(bench.querySelectorAll('.entry').length, 0);
});

test('テンプレートを削除できる', async () => {
  await tab('templates');
  await click(byText('.row-main', '胸の日'));
  await click(byText('button', '削除'));
  await click(byText('dialog button', '削除'));
  assert.ok($('.empty'));
});

test('実行時エラーが出ていない', () => {
  assert.deepEqual(errors.map(String), []);
});
