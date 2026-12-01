// js/ui/workout.js
// 記録画面。フォーム構成(session.js)と、その日の保存済みセット(db.js)を合わせて描く。
// 日付や継続のルールはここでは決めない。保存時の日付は session.getPlanSetDate() が返す。

import * as db from '../db.js';
import * as session from '../session.js';
import { h, clear, formatDate, formatSet, todayLocal } from '../util.js';
import { showDialog, pickDialog, confirmDialog, toast } from './dialog.js';
import { stepper } from './stepper.js';

const WEIGHT_STEP = 2.5;

// 保存前の入力値。再描画しても、他の種目の入力途中の値が消えないよう保持する
const inputs = new Map(); // exerciseId -> { weight, reps, note }

let root = null;
let token = 0;

export async function render(container) {
  root = container;
  const my = ++token;
  const now = Date.now();

  const plan = await session.getPlan();
  const date = plan ? plan.date : await session.inferPlanDate(now);
  const [sets, exercises] = await Promise.all([
    db.getSetsByDate(date),
    db.listExercises({ includeArchived: true })
  ]);
  const view = session.buildView(plan, sets, exercises);
  const lastSets = new Map(await Promise.all(
    view.filter(g => !g.archived).map(async g => [g.exerciseId, await db.getLastSet(g.exerciseId)])
  ));
  if (my !== token) return; // より新しい描画が走っている

  clear(container);
  container.append(
    header({ date, now, view }),
    view.length === 0
      ? h('div', { class: 'empty' },
          h('p', null, 'テンプレートを選ぶか、種目を追加して始めます。'))
      : null,
    ...view.map(g => groupCard(g, lastSets.get(g.exerciseId)))
  );
}

const refresh = () => render(root);

/* ------------------------------------------------------------------ */
/* ヘッダー(日付・帯・操作)                                           */
/* ------------------------------------------------------------------ */

function header({ date, now, view }) {
  const isToday = date === todayLocal(now);
  return h('section', { class: 'day' },
    h('button', {
      type: 'button', class: 'date-btn', 'aria-label': `記録する日付 ${formatDate(date)}。タップで変更`,
      onclick: () => changeDate(date)
    }, formatDate(date), h('span', { class: 'date-hint' }, isToday ? '今日' : '変更')),
    isToday ? null : h('div', { class: 'band' },
      h('span', null, `${formatDate(date)} の記録を入力中です`),
      h('button', { type: 'button', class: 'btn small', onclick: startToday }, '今日を始める')
    ),
    h('div', { class: 'row gap wrap' },
      h('button', { type: 'button', class: 'btn', onclick: () => pickTemplate(view.length > 0) }, 'テンプレートから'),
      h('button', { type: 'button', class: 'btn', onclick: () => addExercise(view) }, '＋ 種目を追加'),
      view.length > 0
        ? h('button', { type: 'button', class: 'btn quiet', onclick: clearPlan }, '構成をクリア')
        : null
    )
  );
}

async function startToday() {
  await session.startNewDay();
  await refresh();
}

async function changeDate(current) {
  const next = await showDialog({
    title: '記録する日付',
    build: (close) => {
      const input = h('input', { type: 'date', class: 'field', value: current, 'data-autofocus': true });
      return h('form', {
        class: 'stack',
        onsubmit: (e) => { e.preventDefault(); close(input.value); }
      },
        input,
        h('p', { class: 'muted small' }, 'この画面で保存するセットは、この日付で記録されます。'),
        h('div', { class: 'row end gap' },
          h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'キャンセル'),
          h('button', { type: 'button', class: 'btn', onclick: () => close(todayLocal()) }, '今日にする'),
          h('button', { type: 'submit', class: 'btn primary' }, '変更')
        )
      );
    }
  });
  if (!next || next === current) return;
  try {
    await session.setPlanDate(next);
    await refresh();
  } catch (err) {
    toast(err.message, { error: true });
  }
}

async function pickTemplate(hasContent) {
  const templates = await db.listTemplates();
  const chosen = await showDialog({
    title: 'テンプレートから',
    build: (close) => h('div', { class: 'stack' },
      templates.length === 0
        ? h('p', { class: 'muted' }, 'テンプレートがありません。「テンプレート」タブで作成できます。')
        : h('ul', { class: 'pick-list' },
            templates.map(t => h('li', { class: 'tpl-pick' },
              h('div', { class: 'tpl-pick-name' },
                h('span', null, t.name),
                h('span', { class: 'muted small' }, `${t.exercises.length}種目`)),
              hasContent
                ? h('div', { class: 'row gap' },
                    h('button', { type: 'button', class: 'btn small', onclick: () => close({ id: t.id, mode: 'replace' }) }, '置き換え'),
                    h('button', { type: 'button', class: 'btn small', onclick: () => close({ id: t.id, mode: 'append' }) }, '追加'))
                : h('button', { type: 'button', class: 'btn small primary', onclick: () => close({ id: t.id, mode: 'replace' }) }, '使う')
            ))
          ),
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, '閉じる'))
    )
  });
  if (!chosen) return;

  const template = await db.getTemplate(chosen.id);
  if (!template) return;
  const { skipped } = await session.applyTemplate(template, chosen.mode);
  if (skipped > 0) toast(`アーカイブ済みの種目 ${skipped} 件は除外しました`);
  await refresh();
}

async function addExercise(view) {
  const have = new Set(view.map(g => g.exerciseId));
  const candidates = (await db.listExercises()).filter(e => !have.has(e.id));
  const id = await pickDialog({
    title: '種目を追加',
    items: candidates.map(e => ({ label: e.name, value: e.id })),
    empty: '追加できる種目がありません。「種目」タブで登録できます。'
  });
  if (!id) return;
  await session.addExerciseToPlan(id);
  await refresh();
}

async function clearPlan() {
  const ok = await confirmDialog({
    title: '構成をクリア',
    message: '入力欄の構成を空にします。保存済みの記録は消えません。',
    okLabel: 'クリア'
  });
  if (!ok) return;
  await session.clearPlan();
  await refresh();
}

/* ------------------------------------------------------------------ */
/* 種目ごとのカード                                                    */
/* ------------------------------------------------------------------ */

function groupCard(g, last) {
  const done = g.sets.length;
  const progress = g.targetSets ? `${done} / ${g.targetSets} セット` : `${done} セット`;

  return h('section', { class: g.archived ? 'group archived' : 'group' },
    h('header', { class: 'group-head' },
      h('h2', null, g.name, g.archived ? h('span', { class: 'tag' }, 'アーカイブ済み') : null),
      h('span', { class: g.targetSets && done >= g.targetSets ? 'progress met' : 'progress' }, progress),
      done === 0
        ? h('button', {
            type: 'button', class: 'icon-btn', 'aria-label': `${g.name}を構成から外す`,
            onclick: async () => { await session.removeExerciseFromPlan(g.exerciseId); await refresh(); }
          }, '×')
        : null
    ),
    done > 0
      ? h('ol', { class: 'sets' },
          g.sets.map((s, i) => h('li', null,
            h('button', {
              type: 'button', class: 'set-chip',
              'aria-label': `${i + 1}セット目 ${formatSet(s)}${s.note ? ' メモあり' : ''}。タップで編集`,
              onclick: () => editSet(g, s, i + 1)
            },
              h('span', { class: 'set-no' }, i + 1),
              h('span', { class: 'set-val' }, formatSet(s)),
              s.note ? h('span', { class: 'set-note', title: s.note }, '✎') : null
            )
          ))
        )
      : null,
    g.archived ? null : entryForm(g, last)
  );
}

function entryForm(g, last) {
  const saved = inputs.get(g.exerciseId);
  const init = saved ?? {
    weight: last && last.weight !== null ? String(last.weight) : '',
    reps: last ? String(last.reps) : '',
    note: ''
  };
  const state = { ...init };
  const remember = () => inputs.set(g.exerciseId, { ...state });

  const w = stepper({
    value: state.weight, step: WEIGHT_STEP, min: 0, inputmode: 'decimal',
    label: `${g.name}の重量`, placeholder: '自重',
    onchange: (v) => { state.weight = v; remember(); }
  });
  const r = stepper({
    value: state.reps, step: 1, min: 1, inputmode: 'numeric',
    label: `${g.name}の回数`, placeholder: '回',
    onchange: (v) => { state.reps = v; remember(); }
  });
  const note = h('input', {
    type: 'text', class: 'field note', value: state.note, placeholder: 'メモ', autocomplete: 'off',
    'aria-label': `${g.name}のメモ`, enterkeyhint: 'done'
  });
  note.addEventListener('input', () => { state.note = note.value; remember(); });

  const save = h('button', { type: 'submit', class: 'btn primary save' }, '保存');

  return h('form', {
    class: 'entry',
    onsubmit: async (e) => {
      e.preventDefault();
      save.disabled = true;
      try {
        const date = await session.getPlanSetDate();
        await db.addSet({
          date, exerciseId: g.exerciseId,
          weight: w.input.value, reps: r.input.value, note: note.value
        });
        inputs.delete(g.exerciseId); // 次は、いま保存したセットの値が初期値になる
        toast('保存しました');
        await refresh();
      } catch (err) {
        toast(err.message, { error: true });
        save.disabled = false;
      }
    }
  },
    h('div', { class: 'entry-nums' },
      h('label', { class: 'mini' }, '重量 kg', w.el),
      h('label', { class: 'mini' }, '回数', r.el)
    ),
    h('div', { class: 'entry-foot' }, note, save)
  );
}

async function editSet(g, s, no) {
  const changed = await showDialog({
    title: `${g.name} ${no}セット目`,
    build: (close) => {
      const w = stepper({
        value: s.weight === null ? '' : s.weight, step: WEIGHT_STEP, min: 0, inputmode: 'decimal',
        label: '重量', placeholder: '自重'
      });
      const r = stepper({ value: s.reps, step: 1, min: 1, inputmode: 'numeric', label: '回数' });
      const note = h('input', { type: 'text', class: 'field', value: s.note ?? '', placeholder: 'メモ', autocomplete: 'off' });
      const error = h('p', { class: 'form-error', role: 'alert' });

      return h('form', {
        class: 'stack',
        onsubmit: async (e) => {
          e.preventDefault();
          try {
            await db.updateSet(s.id, { weight: w.input.value, reps: r.input.value, note: note.value });
            close(true);
          } catch (err) {
            error.textContent = err.message;
          }
        }
      },
        h('div', { class: 'entry-nums' },
          h('label', { class: 'mini' }, '重量 kg', w.el),
          h('label', { class: 'mini' }, '回数', r.el)
        ),
        note,
        error,
        h('div', { class: 'row between gap' },
          h('button', {
            type: 'button', class: 'btn danger-text',
            onclick: async () => {
              if (await confirmDialog({ title: 'セットを削除', message: `${formatSet(s)} を削除します。`, okLabel: '削除', danger: true })) {
                await db.deleteSet(s.id);
                close(true);
              }
            }
          }, '削除'),
          h('div', { class: 'row gap' },
            h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'キャンセル'),
            h('button', { type: 'submit', class: 'btn primary' }, '保存')
          )
        )
      );
    }
  });
  if (changed) await refresh();
}
