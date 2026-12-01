// js/ui/history.js
// 履歴画面。日付ごとに、種目とセットを要約して並べる。

import * as db from '../db.js';
import { h, clear, formatDate, formatSet } from '../util.js';

const PAGE = 14;
let dayLimit = PAGE;
let root = null;

export async function render(container) {
  root = container;
  const workouts = await db.getRecentWorkouts(dayLimit);
  clear(container);

  if (workouts.length === 0) {
    container.appendChild(h('div', { class: 'empty' }, h('p', null, 'まだ記録がありません。「記録」タブから始めます。')));
    return;
  }

  for (const day of workouts) {
    const total = day.exercises.reduce((n, e) => n + e.sets.length, 0);
    container.appendChild(h('section', { class: 'day-card' },
      h('header', { class: 'day-card-head' },
        h('h2', null, formatDate(day.date)),
        h('span', { class: 'muted small' }, `${day.exercises.length}種目 ${total}セット`)
      ),
      day.exercises.map(e => h('div', { class: 'hist-ex' },
        h('h3', null, e.name),
        h('ul', { class: 'chips' },
          e.sets.map(s => h('li', { class: 'chip', title: s.note || null }, formatSet(s)))
        )
      ))
    ));
  }

  if (workouts.length >= dayLimit) {
    container.appendChild(h('div', { class: 'row center' },
      h('button', {
        type: 'button', class: 'btn',
        onclick: () => { dayLimit += PAGE; render(root); }
      }, 'さらに表示')
    ));
  }
}
