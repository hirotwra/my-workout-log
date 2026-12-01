// js/app.js
// 起動処理と画面(タブ)の切り替え。業務ルールは持たない。

import { db } from './db.js';
import * as session from './session.js';
import * as workout from './ui/workout.js';
import * as history from './ui/history.js';
import * as exercises from './ui/exercises.js';
import * as templates from './ui/templates.js';
import { h, clear } from './util.js';
import { toast } from './ui/dialog.js';

const SCREENS = {
  workout:   { title: '記録',         mod: workout },
  history:   { title: '履歴',         mod: history },
  exercises: { title: '種目',         mod: exercises },
  templates: { title: 'テンプレート', mod: templates }
};

const container = document.getElementById('screen');
const titleEl = document.getElementById('screen-title');
let current = 'workout';

async function show(name) {
  current = name;
  titleEl.textContent = SCREENS[name].title;
  for (const btn of document.querySelectorAll('.tabbar [data-screen]')) {
    if (btn.dataset.screen === name) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  await SCREENS[name].mod.render(container);
}

function showFatal(err) {
  clear(container);
  container.appendChild(h('div', { class: 'empty' },
    h('p', null, 'データベースを開けませんでした。'),
    h('p', { class: 'muted small' }, 'プライベートブラウズでは動作しない場合があります。'),
    h('p', { class: 'muted small' }, String(err?.message ?? err))
  ));
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service Worker の登録に失敗', err));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // 初回インストールでは通知しない
    toast('新しいバージョンがあります', { action: { label: '再読み込み', onClick: () => location.reload() } });
  });
}

async function main() {
  try {
    await db.open();
  } catch (err) {
    showFatal(err);
    return;
  }

  await session.resolveOnOpen();

  for (const btn of document.querySelectorAll('.tabbar [data-screen]')) {
    btn.addEventListener('click', () => show(btn.dataset.screen));
  }

  // ホーム画面のアプリは、閉じずに裏へ回して戻ることが多い。戻ったときに構成の継続を判定し直す
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    await session.resolveOnOpen();
    await show(current);
  });

  registerServiceWorker();
  await show('workout');
}

main();
