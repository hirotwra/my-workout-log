// js/db.js
// 永続化層(Dexie)。データの形と検証だけを持つ。
// 日付の決め方やフォーム構成の継続・終了は session.js の担当で、ここでは扱わない。
//
// 方針:
//  - 端末のデータが正本。セットとテンプレートは物理削除
//  - 種目は論理削除(archived)。セットが種目を参照するので、種目は消さず隠す
//    (未使用の種目だけ deleteExerciseIfUnused で物理削除できる)
//  - 重量は kg 固定。weight は小数 or null(自重)、reps は整数
//  - Drive へのバックアップ・同期は未実装
//
// 規約:
//  - 主キーは UUID
//  - フラグ(archived)は true/false ではなく 0/1(IndexedDB は真偽値をキーにできない)
//  - 日付は対象日を 'YYYY-MM-DD'(ローカル日付)の文字列で保存
//  - createdAt / updatedAt は管理用。同日内の並び順にだけ使う
//  - 開発中はスキーマを変えたくなったらデータを消して作り直す
//    (記録を残すと決めた時点で db.version(n) を上げる運用に切り替える)

import Dexie from '../vendor/dexie.mjs';
import { todayLocal, isDateString } from './util.js';

export const db = new Dexie('MyWorkoutLog');

db.version(1).stores({
  exercises: 'id, sortOrder, archived',
  templates: 'id, sortOrder',
  sets:      'id, date, [exerciseId+date]',
  meta:      'key'
});

const now = () => Date.now();
const uuid = () => crypto.randomUUID();

function assertDate(date) {
  if (!isDateString(date)) throw new Error('日付の形式が不正です');
}

/* ------------------------------------------------------------------ */
/* 並び順(sortOrder は連番。並べ替えは隣同士の値の入れ替え)         */
/* ------------------------------------------------------------------ */

async function swapOrder(table, idA, idB) {
  await db.transaction('rw', table, async () => {
    const [a, b] = await Promise.all([table.get(idA), table.get(idB)]);
    if (!a || !b) throw new Error('対象が見つかりません');
    const t = now();
    await table.update(idA, { sortOrder: b.sortOrder, updatedAt: t });
    await table.update(idB, { sortOrder: a.sortOrder, updatedAt: t });
  });
}

export const swapExerciseOrder = (idA, idB) => swapOrder(db.exercises, idA, idB);
export const swapTemplateOrder = (idA, idB) => swapOrder(db.templates, idA, idB);

/* ------------------------------------------------------------------ */
/* exercises(ユーザー定義の種目マスタ)                                */
/* ------------------------------------------------------------------ */

async function assertExerciseNameFree(name, exceptId = null) {
  const dup = await db.exercises.filter(e => e.name === name && e.id !== exceptId).first();
  if (dup) {
    throw new Error(dup.archived
      ? `「${name}」はアーカイブ済みの種目にあります。復元してください`
      : `「${name}」はすでに登録されています`);
  }
}

export async function addExercise({ name }) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error('種目名が空です');
  await assertExerciseNameFree(n);

  const last = await db.exercises.orderBy('sortOrder').last();
  const t = now();
  const exercise = {
    id: uuid(),
    name: n,
    sortOrder: (last?.sortOrder ?? 0) + 1, // 末尾に追加
    archived: 0,
    createdAt: t,
    updatedAt: t
  };
  await db.exercises.add(exercise);
  return exercise;
}

export async function renameExercise(id, name) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error('種目名が空です');
  await assertExerciseNameFree(n, id);
  const updated = await db.exercises.update(id, { name: n, updatedAt: now() });
  if (!updated) throw new Error('種目が見つかりません');
}

export async function setExerciseArchived(id, archived = 1) {
  const updated = await db.exercises.update(id, {
    archived: archived ? 1 : 0,
    updatedAt: now()
  });
  if (!updated) throw new Error('種目が見つかりません');
}

// 入力画面の選択肢用は既定(アーカイブ除外)。管理画面用は includeArchived: true
export async function listExercises({ includeArchived = false } = {}) {
  if (includeArchived) return db.exercises.orderBy('sortOrder').toArray();
  return db.exercises.where('archived').equals(0).sortBy('sortOrder');
}

// セットからもテンプレートからも使われていない種目だけ、物理削除できる
export async function deleteExerciseIfUnused(id) {
  await db.transaction('rw', db.exercises, db.sets, db.templates, async () => {
    const setCount = await db.sets.where('[exerciseId+date]')
      .between([id, Dexie.minKey], [id, Dexie.maxKey]).count();
    if (setCount > 0) throw new Error('記録があるため削除できません。アーカイブしてください');

    const templates = await db.templates.toArray();
    const using = templates.filter(t => t.exercises.some(e => e.exerciseId === id));
    if (using.length > 0) {
      throw new Error(`テンプレート「${using.map(t => t.name).join('」「')}」で使われています`);
    }
    await db.exercises.delete(id);
  });
}

/* ------------------------------------------------------------------ */
/* templates(入力欄の初期値を組み立てるための型)                      */
/* ------------------------------------------------------------------ */
// テンプレートは参照先ではなく型。ワークアウト開始時にフォーム構成へ写し取り、以後は独立する。
// どこからも参照されないので物理削除でよい。
//   exercises: [{ exerciseId, targetSets }]  配列の順序が表示順

async function normalizeTemplateExercises(list) {
  if (!Array.isArray(list)) throw new Error('種目リストが不正です');
  const items = list.map(e => {
    const targetSets = e.targetSets === undefined ? 3 : Number(e.targetSets);
    if (!e.exerciseId) throw new Error('種目が指定されていません');
    if (!Number.isInteger(targetSets) || targetSets < 1) {
      throw new Error('目標セット数は1以上の整数にしてください');
    }
    return { exerciseId: e.exerciseId, targetSets };
  });

  const found = await db.exercises.bulkGet(items.map(i => i.exerciseId));
  if (found.some(f => !f)) throw new Error('存在しない種目が含まれています');
  return items;
}

export async function addTemplate({ name, exercises = [] }) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error('テンプレート名が空です');
  const list = await normalizeTemplateExercises(exercises);

  const last = await db.templates.orderBy('sortOrder').last();
  const t = now();
  const template = {
    id: uuid(),
    name: n,
    exercises: list,
    sortOrder: (last?.sortOrder ?? 0) + 1,
    createdAt: t,
    updatedAt: t
  };
  await db.templates.add(template);
  return template;
}

export async function updateTemplate(id, { name, exercises } = {}) {
  const changes = { updatedAt: now() };
  if (name !== undefined) {
    const n = String(name).trim();
    if (!n) throw new Error('テンプレート名が空です');
    changes.name = n;
  }
  if (exercises !== undefined) changes.exercises = await normalizeTemplateExercises(exercises);

  const updated = await db.templates.update(id, changes);
  if (!updated) throw new Error('テンプレートが見つかりません');
}

export async function deleteTemplate(id) {
  await db.templates.delete(id);
}

export async function getTemplate(id) {
  return db.templates.get(id);
}

export async function listTemplates() {
  return db.templates.orderBy('sortOrder').toArray();
}

/* ------------------------------------------------------------------ */
/* sets(1セット = 1レコード。ワークアウトは日付で束ねる)              */
/* ------------------------------------------------------------------ */

function parseWeight(weight) {
  if (weight === '' || weight === null || weight === undefined) return null; // 自重
  const w = Number(weight);
  if (!Number.isFinite(w) || w < 0) throw new Error('重量が不正です');
  return w;
}

function parseReps(reps) {
  const r = Number(reps);
  if (reps === '' || reps === null || reps === undefined || !Number.isInteger(r) || r < 1) {
    throw new Error('回数は1以上の整数にしてください');
  }
  return r;
}

export async function addSet({ date = todayLocal(), exerciseId, weight, reps, note = '' }) {
  assertDate(date);
  const w = parseWeight(weight);
  const r = parseReps(reps);

  const exercise = await db.exercises.get(exerciseId);
  if (!exercise) throw new Error('種目が見つかりません');
  if (exercise.archived) throw new Error('アーカイブ済みの種目には記録できません');

  const t = now();
  const set = {
    id: uuid(),
    date,
    exerciseId,
    weight: w,
    reps: r,
    note: String(note ?? '').trim(),
    createdAt: t,
    updatedAt: t
  };
  await db.sets.add(set);
  return set;
}

export async function updateSet(id, { weight, reps, note, date } = {}) {
  const changes = { updatedAt: now() };
  if (weight !== undefined) changes.weight = parseWeight(weight);
  if (reps !== undefined) changes.reps = parseReps(reps);
  if (note !== undefined) changes.note = String(note).trim();
  if (date !== undefined) { assertDate(date); changes.date = date; }

  const updated = await db.sets.update(id, changes);
  if (!updated) throw new Error('セットが見つかりません');
}

export async function deleteSet(id) {
  await db.sets.delete(id);
}

// 指定日のセットを、入力順(createdAt)で
export async function getSetsByDate(date) {
  assertDate(date);
  return db.sets.where('date').equals(date).sortBy('createdAt');
}

// 入力欄の初期値用: その種目の「直近のセット」(同日内は createdAt が新しい方)
export async function getLastSet(exerciseId) {
  const latest = await db.sets
    .where('[exerciseId+date]')
    .between([exerciseId, Dexie.minKey], [exerciseId, Dexie.maxKey])
    .last();
  if (!latest) return null;

  const sameDay = await db.sets
    .where('[exerciseId+date]')
    .equals([exerciseId, latest.date])
    .toArray();
  return sameDay.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
}

// 全体で最後に入力されたセット(フォーム構成の継続判定に使う)。なければ null
export async function getLatestSet() {
  const top = await db.sets.orderBy('date').last();
  if (!top) return null;
  const sameDay = await db.sets.where('date').equals(top.date).toArray();
  return sameDay.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
}

// 指定日の最後のセットの入力時刻(ミリ秒)。なければ null
export async function getLatestSetTime(date) {
  assertDate(date);
  const sets = await db.sets.where('date').equals(date).toArray();
  if (sets.length === 0) return null;
  return Math.max(...sets.map(s => s.createdAt));
}

/* ------------------------------------------------------------------ */
/* 履歴(日付ごとにまとめた表示用データ)                              */
/* ------------------------------------------------------------------ */

// 直近 dayLimit 日分(セットが存在する日のみ)を、新しい日から順に返す
// 戻り値: [{ date, exercises: [{ exerciseId, name, sets: [{...set, setNo}] }] }]
// 種目の並びは、その日の最初のセットの入力順。セット番号は種目内の入力順から振る
export async function getRecentWorkouts(dayLimit = 14) {
  const allDates = await db.sets.orderBy('date').uniqueKeys();
  const dates = allDates.sort().reverse().slice(0, dayLimit);
  if (dates.length === 0) return [];

  const [sets, exercises] = await Promise.all([
    db.sets.where('date').anyOf(dates).toArray(),
    db.exercises.toArray()
  ]);
  const exerciseMap = new Map(exercises.map(e => [e.id, e]));

  sets.sort((a, b) => a.createdAt - b.createdAt);

  return dates.map(date => {
    const groups = new Map(); // 挿入順 = 種目の最初のセットの入力順
    for (const s of sets.filter(x => x.date === date)) {
      if (!groups.has(s.exerciseId)) {
        groups.set(s.exerciseId, {
          exerciseId: s.exerciseId,
          name: exerciseMap.get(s.exerciseId)?.name ?? '(不明な種目)',
          sets: []
        });
      }
      const g = groups.get(s.exerciseId);
      g.sets.push({ ...s, setNo: g.sets.length + 1 });
    }
    return { date, exercises: [...groups.values()] };
  });
}

/* ------------------------------------------------------------------ */
/* meta(フォーム構成など、1つしかない値)                              */
/* ------------------------------------------------------------------ */

export async function getMeta(key, defaultValue = null) {
  const row = await db.meta.get(key);
  return row ? row.value : defaultValue;
}

export async function setMeta(key, value) {
  await db.meta.put({ key, value });
}

export async function deleteMeta(key) {
  await db.meta.delete(key);
}

/* ------------------------------------------------------------------ */
/* 開発用                                                              */
/* ------------------------------------------------------------------ */

export async function resetAll() {
  await Promise.all([
    db.exercises.clear(), db.templates.clear(), db.sets.clear(), db.meta.clear()
  ]);
}
