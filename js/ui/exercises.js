// js/ui/exercises.js
// 種目の管理画面。追加、名前の変更、並べ替え(隣と入れ替え)、アーカイブ、未使用の種目の削除。

import * as db from '../db.js';
import { h, clear } from '../util.js';
import { promptText, pickDialog, confirmDialog, toast } from './dialog.js';

let root = null;
let showArchived = false;

export async function render(container) {
  root = container;
  const all = await db.listExercises({ includeArchived: true });
  const active = all.filter(e => e.archived === 0);
  const archived = all.filter(e => e.archived === 1);

  clear(container);
  container.append(
    addForm(),
    active.length === 0
      ? h('div', { class: 'empty' }, h('p', null, '種目がありません。上の欄から登録します。'))
      : h('ul', { class: 'list' }, active.map((e, i) => row(e, active[i - 1], active[i + 1]))),
    archived.length > 0 ? archivedSection(archived) : null
  );
}

const refresh = () => render(root);

async function run(fn) {
  try {
    await fn();
    await refresh();
  } catch (err) {
    toast(err.message, { error: true });
  }
}

function addForm() {
  const input = h('input', {
    type: 'text', class: 'field', placeholder: '新しい種目(例: ベンチプレス)',
    'aria-label': '新しい種目名', autocomplete: 'off', enterkeyhint: 'done'
  });
  return h('form', {
    class: 'add-form',
    onsubmit: (e) => {
      e.preventDefault();
      run(async () => { await db.addExercise({ name: input.value }); });
    }
  }, input, h('button', { type: 'submit', class: 'btn primary' }, '追加'));
}

function row(e, prev, next) {
  return h('li', { class: 'list-row' },
    h('button', { type: 'button', class: 'row-main', onclick: () => actions(e) }, e.name),
    h('div', { class: 'mover' },
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': `${e.name}を上へ`, disabled: !prev,
        onclick: () => run(() => db.swapExerciseOrder(e.id, prev.id))
      }, '▲'),
      h('button', {
        type: 'button', class: 'icon-btn', 'aria-label': `${e.name}を下へ`, disabled: !next,
        onclick: () => run(() => db.swapExerciseOrder(e.id, next.id))
      }, '▼')
    )
  );
}

async function actions(e) {
  const choice = await pickDialog({
    title: e.name,
    items: [
      { label: '名前を変更', value: 'rename' },
      { label: 'アーカイブ', hint: '選択肢から隠す。記録は残る', value: 'archive' },
      { label: '削除', hint: '未使用の場合のみ', value: 'delete', danger: true }
    ]
  });
  if (choice === 'rename') {
    const name = await promptText({ title: '名前を変更', label: '種目名', value: e.name });
    if (name !== null) run(() => db.renameExercise(e.id, name));
  } else if (choice === 'archive') {
    run(() => db.setExerciseArchived(e.id, 1));
  } else if (choice === 'delete') {
    confirmDelete(e);
  }
}

async function confirmDelete(e) {
  const ok = await confirmDialog({
    title: '種目を削除',
    message: `「${e.name}」を削除します。記録やテンプレートで使われている場合は削除できません。`,
    okLabel: '削除', danger: true
  });
  if (ok) run(() => db.deleteExerciseIfUnused(e.id));
}

function archivedSection(archived) {
  return h('section', { class: 'archived-section' },
    h('button', {
      type: 'button', class: 'btn quiet', 'aria-expanded': String(showArchived),
      onclick: () => { showArchived = !showArchived; refresh(); }
    }, `アーカイブ済み (${archived.length}) ${showArchived ? '▲' : '▼'}`),
    showArchived
      ? h('ul', { class: 'list' }, archived.map(e => h('li', { class: 'list-row' },
          h('span', { class: 'row-main muted' }, e.name),
          h('div', { class: 'row gap' },
            h('button', { type: 'button', class: 'btn small', onclick: () => run(() => db.setExerciseArchived(e.id, 0)) }, '復元'),
            h('button', { type: 'button', class: 'btn small danger-text', onclick: () => confirmDelete(e) }, '削除')
          )
        )))
      : null
  );
}
