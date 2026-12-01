// js/ui/templates.js
// テンプレートの管理画面(一覧 + 編集)。
// テンプレートは入力欄の初期構成を作る型。使うときに写し取られ、以後は独立する。

import * as db from '../db.js';
import { h, clear } from '../util.js';
import { pickDialog, confirmDialog, toast } from './dialog.js';
import { stepper } from './stepper.js';

let root = null;
// 編集中のテンプレート(UI の一時状態。保存するまで DB には書かない)
// { id: string|null, name, exercises: [{ exerciseId, targetSets }] }
let editing = null;

export async function render(container) {
  root = container;
  if (editing) return renderEditor(container);
  return renderList(container);
}

const refresh = () => render(root);

/* ------------------------------------------------------------------ */
/* 一覧                                                                */
/* ------------------------------------------------------------------ */

async function renderList(container) {
  const templates = await db.listTemplates();
  clear(container);
  container.append(
    h('div', { class: 'row' },
      h('button', {
        type: 'button', class: 'btn primary',
        onclick: () => { editing = { id: null, name: '', exercises: [] }; refresh(); }
      }, '＋ 新しいテンプレート')
    ),
    templates.length === 0
      ? h('div', { class: 'empty' }, h('p', null, 'テンプレートがありません。「胸の日」「足の日」のように、種目の並びを登録しておくと、記録の開始が速くなります。'))
      : h('ul', { class: 'list' }, templates.map((t, i) => {
          const prev = templates[i - 1];
          const next = templates[i + 1];
          return h('li', { class: 'list-row' },
            h('button', {
              type: 'button', class: 'row-main',
              onclick: () => {
                editing = {
                  id: t.id, name: t.name,
                  exercises: t.exercises.map(e => ({ ...e }))
                };
                refresh();
              }
            }, h('span', null, t.name), h('span', { class: 'muted small' }, `${t.exercises.length}種目`)),
            h('div', { class: 'mover' },
              h('button', {
                type: 'button', class: 'icon-btn', 'aria-label': `${t.name}を上へ`, disabled: !prev,
                onclick: async () => { await db.swapTemplateOrder(t.id, prev.id); refresh(); }
              }, '▲'),
              h('button', {
                type: 'button', class: 'icon-btn', 'aria-label': `${t.name}を下へ`, disabled: !next,
                onclick: async () => { await db.swapTemplateOrder(t.id, next.id); refresh(); }
              }, '▼')
            )
          );
        }))
  );
}

/* ------------------------------------------------------------------ */
/* 編集                                                                */
/* ------------------------------------------------------------------ */

async function renderEditor(container) {
  const all = await db.listExercises({ includeArchived: true });
  const exMap = new Map(all.map(e => [e.id, e]));
  const list = editing.exercises;

  const name = h('input', {
    type: 'text', class: 'field', value: editing.name, placeholder: 'テンプレート名(例: 胸の日)',
    'aria-label': 'テンプレート名', autocomplete: 'off'
  });
  name.addEventListener('input', () => { editing.name = name.value; });

  clear(container);
  container.append(
    h('section', { class: 'editor' },
      h('label', { class: 'field-label' }, 'テンプレート名'),
      name,
      h('h2', { class: 'section-title' }, '種目'),
      list.length === 0
        ? h('p', { class: 'muted' }, '種目がまだありません。')
        : h('ul', { class: 'list' }, list.map((item, i) => {
            const ex = exMap.get(item.exerciseId);
            const target = stepper({
              value: item.targetSets, step: 1, min: 1, inputmode: 'numeric',
              label: `${ex?.name ?? '種目'}の目標セット数`,
              onchange: (v) => { item.targetSets = v; }
            });
            return h('li', { class: 'list-row tpl-ex' },
              h('div', { class: 'tpl-ex-name' },
                h('span', null, ex?.name ?? '(不明な種目)'),
                ex?.archived ? h('span', { class: 'tag' }, 'アーカイブ済み') : null
              ),
              h('label', { class: 'mini' }, 'セット数', target.el),
              h('div', { class: 'mover' },
                h('button', {
                  type: 'button', class: 'icon-btn', 'aria-label': '上へ', disabled: i === 0,
                  onclick: () => { [list[i - 1], list[i]] = [list[i], list[i - 1]]; refresh(); }
                }, '▲'),
                h('button', {
                  type: 'button', class: 'icon-btn', 'aria-label': '下へ', disabled: i === list.length - 1,
                  onclick: () => { [list[i + 1], list[i]] = [list[i], list[i + 1]]; refresh(); }
                }, '▼'),
                h('button', {
                  type: 'button', class: 'icon-btn', 'aria-label': 'テンプレートから外す',
                  onclick: () => { list.splice(i, 1); refresh(); }
                }, '×')
              )
            );
          })),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', onclick: () => addExerciseToEditing(all) }, '＋ 種目を追加')
      ),
      h('div', { class: 'row between gap editor-foot' },
        editing.id
          ? h('button', { type: 'button', class: 'btn danger-text', onclick: removeTemplate }, '削除')
          : h('span'),
        h('div', { class: 'row gap' },
          h('button', { type: 'button', class: 'btn', onclick: () => { editing = null; refresh(); } }, 'キャンセル'),
          h('button', { type: 'button', class: 'btn primary', onclick: saveTemplate }, '保存')
        )
      )
    )
  );
}

async function addExerciseToEditing(all) {
  const have = new Set(editing.exercises.map(e => e.exerciseId));
  const candidates = all.filter(e => e.archived === 0 && !have.has(e.id));
  const id = await pickDialog({
    title: '種目を追加',
    items: candidates.map(e => ({ label: e.name, value: e.id })),
    empty: '追加できる種目がありません。「種目」タブで登録できます。'
  });
  if (!id) return;
  editing.exercises.push({ exerciseId: id, targetSets: 3 });
  refresh();
}

async function saveTemplate() {
  try {
    const payload = {
      name: editing.name,
      exercises: editing.exercises.map(e => ({
        exerciseId: e.exerciseId,
        targetSets: e.targetSets === '' ? NaN : Number(e.targetSets)
      }))
    };
    if (editing.id) await db.updateTemplate(editing.id, payload);
    else await db.addTemplate(payload);
    editing = null;
    toast('保存しました');
    await refresh();
  } catch (err) {
    toast(err.message, { error: true });
  }
}

async function removeTemplate() {
  const ok = await confirmDialog({
    title: 'テンプレートを削除',
    message: `「${editing.name}」を削除します。記録には影響しません。`,
    okLabel: '削除', danger: true
  });
  if (!ok) return;
  await db.deleteTemplate(editing.id);
  editing = null;
  await refresh();
}
