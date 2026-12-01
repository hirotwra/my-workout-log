// js/session.js
// フォーム構成(今日どの種目を出すか)と、セットに付ける日付のルール。
// DOM は触らない。永続化は db.js 経由(meta の 'formPlan' 1件)。
//
// フォーム構成は記録ではない。保存済みのセット(sets)には影響せず、
// アプリを開き直しても、未実施の種目の入力欄が消えないようにするためのもの。
//
//   plan = { date: 'YYYY-MM-DD', exercises: [{ exerciseId, targetSets|null }], updatedAt }
//
// 日付のルール:
//  - セットに付ける日付は、保存時の時計ではなく plan.date を使う(日またぎで割れない)
//  - plan を新しく作るとき、直前のセットが CONTINUE_HOURS 時間以内かつ今日か昨日のものなら
//    その日付を引き継ぐ。そうでなければ今日のカレンダー日付
//  - 開いたとき(resolveOnOpen)、plan.date が今日と違い、かつ最後の活動から
//    CONTINUE_HOURS 時間を超えていれば plan を破棄する。使用中は時間で消えない
//  - 日付を切り替えるのは startNewDay / setPlanDate の明示的な操作だけ
// 時刻は引数 now(ミリ秒)で渡せる。テストで日またぎを再現するため。

import * as db from './db.js';
import { todayLocal, addDays, isDateString } from './util.js';

export const CONTINUE_HOURS = 3;
export const CONTINUE_MS = CONTINUE_HOURS * 60 * 60 * 1000;

const PLAN_KEY = 'formPlan';

/* ------------------------------------------------------------------ */
/* 読み書き                                                            */
/* ------------------------------------------------------------------ */

export async function getPlan() {
  return db.getMeta(PLAN_KEY, null);
}

async function savePlan(plan, now) {
  const saved = { ...plan, updatedAt: now };
  await db.setMeta(PLAN_KEY, saved);
  return saved;
}

export async function clearPlan() {
  await db.deleteMeta(PLAN_KEY);
}

/* ------------------------------------------------------------------ */
/* 日付                                                                */
/* ------------------------------------------------------------------ */

// 構成がないときに、いま入力したらどの日付になるか
export async function inferPlanDate(now = Date.now()) {
  const today = todayLocal(now);
  const latest = await db.getLatestSet();
  if (latest && now - latest.createdAt <= CONTINUE_MS &&
      (latest.date === today || latest.date === addDays(today, -1))) {
    return latest.date;
  }
  return today;
}

// 画面に出す日付: 構成があればその日付、なければ推定
export async function getDisplayDate(now = Date.now()) {
  const plan = await getPlan();
  return plan ? plan.date : inferPlanDate(now);
}

/* ------------------------------------------------------------------ */
/* ライフサイクル                                                      */
/* ------------------------------------------------------------------ */

// アプリを開いたとき、画面に戻ったときに呼ぶ。有効な構成か null を返す
export async function resolveOnOpen(now = Date.now()) {
  const plan = await getPlan();
  if (!plan) return null;
  if (plan.date === todayLocal(now)) return plan;

  const latestSetTime = await db.getLatestSetTime(plan.date);
  const lastActivity = Math.max(plan.updatedAt ?? 0, latestSetTime ?? 0);
  if (now - lastActivity > CONTINUE_MS) {
    await clearPlan();
    return null;
  }
  return plan;
}

// 最初の操作のときに呼ぶ。構成がなければ作る
export async function ensurePlan(now = Date.now()) {
  const existing = await getPlan();
  if (existing) return existing;
  const date = await inferPlanDate(now);
  return savePlan({ date, exercises: [] }, now);
}

// セット保存時に付ける日付(必要なら構成を作る)
export async function getPlanSetDate(now = Date.now()) {
  return (await ensurePlan(now)).date;
}

// 「今日を始める」: 構成を空にして、日付を今日にする
export async function startNewDay(now = Date.now()) {
  return savePlan({ date: todayLocal(now), exercises: [] }, now);
}

// 日付を手動で変更する(過去日の入力など)。構成の種目は維持する
export async function setPlanDate(date, now = Date.now()) {
  if (!isDateString(date)) throw new Error('日付の形式が不正です');
  const plan = await ensurePlan(now);
  return savePlan({ ...plan, date }, now);
}

/* ------------------------------------------------------------------ */
/* 構成の編集(日付は変えない)                                       */
/* ------------------------------------------------------------------ */

// mode: 'replace' = 構成をテンプレートの内容に置き換える / 'append' = 足す
// アーカイブ済み・存在しない種目は除外し、除外した数を skipped で返す
export async function applyTemplate(template, mode = 'replace', now = Date.now()) {
  const plan = await ensurePlan(now);
  const active = new Set((await db.listExercises()).map(e => e.id));
  const items = template.exercises
    .filter(e => active.has(e.exerciseId))
    .map(e => ({ exerciseId: e.exerciseId, targetSets: e.targetSets }));
  const skipped = template.exercises.length - items.length;

  let exercises;
  if (mode === 'append') {
    const have = new Set(plan.exercises.map(e => e.exerciseId));
    exercises = [...plan.exercises, ...items.filter(i => !have.has(i.exerciseId))];
  } else {
    exercises = items;
  }
  const saved = await savePlan({ ...plan, exercises }, now);
  return { plan: saved, skipped };
}

// 手で足した種目は目標セット数なし(null)
export async function addExerciseToPlan(exerciseId, now = Date.now()) {
  const plan = await ensurePlan(now);
  if (plan.exercises.some(e => e.exerciseId === exerciseId)) return plan;
  return savePlan({
    ...plan,
    exercises: [...plan.exercises, { exerciseId, targetSets: null }]
  }, now);
}

export async function removeExerciseFromPlan(exerciseId, now = Date.now()) {
  const plan = await getPlan();
  if (!plan) return null;
  return savePlan({
    ...plan,
    exercises: plan.exercises.filter(e => e.exerciseId !== exerciseId)
  }, now);
}

/* ------------------------------------------------------------------ */
/* 画面用の組み立て(純粋関数)                                        */
/* ------------------------------------------------------------------ */

// 画面に出す種目 = 構成の種目 ∪ その日すでにセットがある種目
// 並び: 構成の順 → 構成にない種目(その日の最初のセットの入力順)
// 構成にあるが、削除・アーカイブ済みでセットもない種目は出さない
export function buildView(plan, sets, exercises) {
  const exMap = new Map(exercises.map(e => [e.id, e]));

  const byEx = new Map(); // 挿入順 = 種目の最初のセットの入力順
  for (const s of [...sets].sort((a, b) => a.createdAt - b.createdAt)) {
    if (!byEx.has(s.exerciseId)) byEx.set(s.exerciseId, []);
    byEx.get(s.exerciseId).push(s);
  }

  const groups = [];
  const seen = new Set();

  const make = (exerciseId, targetSets) => {
    const ex = exMap.get(exerciseId);
    return {
      exerciseId,
      name: ex?.name ?? '(不明な種目)',
      archived: !ex || ex.archived === 1,
      targetSets: targetSets ?? null,
      sets: byEx.get(exerciseId) ?? []
    };
  };

  for (const p of plan?.exercises ?? []) {
    if (seen.has(p.exerciseId)) continue;
    seen.add(p.exerciseId);
    const g = make(p.exerciseId, p.targetSets);
    if (g.archived && g.sets.length === 0) continue;
    groups.push(g);
  }
  for (const id of byEx.keys()) {
    if (seen.has(id)) continue;
    seen.add(id);
    groups.push(make(id, null));
  }
  return groups;
}
