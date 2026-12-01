import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as DB from '../js/db.js';
import * as S from '../js/session.js';

beforeEach(async () => { await DB.resetAll(); });

// ローカル時刻でミリ秒を作る(月は 1 始まり)
const at = (m, d, hh, mm = 0) => new Date(2026, m - 1, d, hh, mm).getTime();
const H = 60 * 60 * 1000;

// セットの createdAt を指定時刻にする(db.js は Date.now() を使うので直接書き換える)
async function addSetAt(opts, ms) {
  const s = await DB.addSet(opts);
  await DB.db.sets.update(s.id, { createdAt: ms, updatedAt: ms });
  return s;
}

test('日またぎ: 3:30 に始めたワークアウトは、4:10 以降も同じ日付で保存される', async () => {
  const ex = await DB.addExercise({ name: 'A' });
  const t1 = at(11, 27, 3, 30);
  const date1 = await S.getPlanSetDate(t1);
  assert.equal(date1, '2026-11-27');           // 新規作成: その時点のカレンダー日付

  // 日付が変わる 0 時をまたいだケースを作る: 23:30 に開始 → 0:40 に保存
  await S.clearPlan();
  const start = at(11, 26, 23, 30);
  const d = await S.getPlanSetDate(start);
  assert.equal(d, '2026-11-26');
  await addSetAt({ date: d, exerciseId: ex.id, weight: 60, reps: 8 }, start);

  const later = at(11, 27, 0, 40);
  assert.equal(await S.getPlanSetDate(later), '2026-11-26'); // 時計は翌日でも構成の日付を使う
  await addSetAt({ date: '2026-11-26', exerciseId: ex.id, weight: 60, reps: 7 }, later);
  assert.equal((await DB.getSetsByDate('2026-11-26')).length, 2);
  assert.equal((await DB.getSetsByDate('2026-11-27')).length, 0);
});

test('開き直し: 日付が違っても、最後の活動から3時間以内なら構成を維持する', async () => {
  const ex = await DB.addExercise({ name: 'A' });
  const start = at(11, 26, 23, 30);
  await S.ensurePlan(start);
  await addSetAt({ date: '2026-11-26', exerciseId: ex.id, weight: 60, reps: 8 }, start);

  const plan = await S.resolveOnOpen(start + 2 * H);          // 1:30
  assert.equal(plan?.date, '2026-11-26');
});

test('開き直し: 日付が違い、3時間を超えていれば構成を破棄する(記録は残る)', async () => {
  const ex = await DB.addExercise({ name: 'A' });
  const start = at(11, 26, 19, 0);
  await S.ensurePlan(start);
  await addSetAt({ date: '2026-11-26', exerciseId: ex.id, weight: 60, reps: 8 }, start);

  assert.equal(await S.resolveOnOpen(at(11, 27, 9, 0)), null);   // 翌朝(14時間後)
  assert.equal(await S.getPlan(), null);
  assert.equal((await DB.getSetsByDate('2026-11-26')).length, 1);
});

test('開き直し: 日付が今日と同じなら、時間が経っても維持する', async () => {
  await S.ensurePlan(at(11, 27, 7, 0));
  const plan = await S.resolveOnOpen(at(11, 27, 18, 0));
  assert.equal(plan?.date, '2026-11-27');
});

test('開き直し: 構成がなければ null', async () => {
  assert.equal(await S.resolveOnOpen(at(11, 27, 9)), null);
});

test('構成の新規作成: 直前のセットが近ければ日付を引き継ぎ、遠ければ今日', async () => {
  const ex = await DB.addExercise({ name: 'A' });
  await addSetAt({ date: '2026-11-26', exerciseId: ex.id, weight: 60, reps: 8 }, at(11, 26, 23, 50));

  // 1 時間後(0:50): 昨日の日付を引き継ぐ
  assert.equal(await S.inferPlanDate(at(11, 27, 0, 50)), '2026-11-26');
  // 5 時間後(4:50): 今日
  assert.equal(await S.inferPlanDate(at(11, 27, 4, 50)), '2026-11-27');
  // 画面の日付も同じ規則(構成なし)
  assert.equal(await S.getDisplayDate(at(11, 27, 0, 50)), '2026-11-26');

  // 過去日のバックフィル直後でも、今日・昨日以外の日付は引き継がない
  await DB.resetAll();
  const ex2 = await DB.addExercise({ name: 'B' });
  await addSetAt({ date: '2026-11-10', exerciseId: ex2.id, weight: 60, reps: 8 }, at(11, 27, 9, 0));
  assert.equal(await S.inferPlanDate(at(11, 27, 9, 30)), '2026-11-27');
});

test('startNewDay / setPlanDate: 明示的な操作で日付を変える', async () => {
  const ex = await DB.addExercise({ name: 'A' });
  await S.ensurePlan(at(11, 26, 20));
  await S.addExerciseToPlan(ex.id, at(11, 26, 20));

  const changed = await S.setPlanDate('2026-11-25', at(11, 26, 21));
  assert.equal(changed.date, '2026-11-25');
  assert.equal(changed.exercises.length, 1);            // 種目は維持
  await assert.rejects(S.setPlanDate('bad'), /日付/);

  const fresh = await S.startNewDay(at(11, 27, 10));
  assert.equal(fresh.date, '2026-11-27');
  assert.equal(fresh.exercises.length, 0);
});

test('テンプレート適用: 日付は変えない。replace / append。アーカイブ済みは除外', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  const c = await DB.addExercise({ name: 'C' });
  const tpl = await DB.addTemplate({
    name: 'T',
    exercises: [{ exerciseId: a.id, targetSets: 4 }, { exerciseId: b.id, targetSets: 3 }]
  });
  const tpl2 = await DB.addTemplate({
    name: 'T2',
    exercises: [{ exerciseId: b.id, targetSets: 5 }, { exerciseId: c.id, targetSets: 2 }]
  });

  const start = at(11, 26, 23, 30);
  await S.ensurePlan(start);
  const r1 = await S.applyTemplate(tpl, 'replace', at(11, 27, 4, 10)); // 4:10 に適用しても日付は 26 のまま
  assert.equal(r1.plan.date, '2026-11-26');
  assert.deepEqual(r1.plan.exercises.map(e => e.exerciseId), [a.id, b.id]);

  const r2 = await S.applyTemplate(tpl2, 'append', at(11, 27, 4, 20));
  assert.deepEqual(r2.plan.exercises.map(e => e.exerciseId), [a.id, b.id, c.id]);
  assert.equal(r2.plan.exercises[1].targetSets, 3);       // 既存の種目は上書きしない

  const r3 = await S.applyTemplate(tpl2, 'replace', at(11, 27, 4, 30));
  assert.deepEqual(r3.plan.exercises.map(e => e.exerciseId), [b.id, c.id]);

  await DB.setExerciseArchived(c.id, 1);
  const r4 = await S.applyTemplate(tpl2, 'replace', at(11, 27, 4, 40));
  assert.deepEqual(r4.plan.exercises.map(e => e.exerciseId), [b.id]);
  assert.equal(r4.skipped, 1);

  // テンプレートを後から編集しても、構成は変わらない(写し取りで独立)
  await DB.updateTemplate(tpl2.id, { exercises: [{ exerciseId: a.id, targetSets: 1 }] });
  assert.deepEqual((await S.getPlan()).exercises.map(e => e.exerciseId), [b.id]);
});

test('種目の追加・削除(構成のみ。セットは消えない)', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const now = at(11, 27, 10);
  const p1 = await S.addExerciseToPlan(a.id, now);
  assert.equal(p1.exercises[0].targetSets, null);
  const p2 = await S.addExerciseToPlan(a.id, now);          // 二重追加しない
  assert.equal(p2.exercises.length, 1);

  await DB.addSet({ date: p1.date, exerciseId: a.id, weight: 10, reps: 5 });
  const p3 = await S.removeExerciseFromPlan(a.id, now);
  assert.equal(p3.exercises.length, 0);
  assert.equal((await DB.getSetsByDate(p1.date)).length, 1);
  const p4 = await S.removeExerciseFromPlan('x', now);       // 構成にない種目を外しても何も起きない
  assert.equal(p4.exercises.length, 0);
  await S.clearPlan();
  assert.equal(await S.removeExerciseFromPlan(a.id, now), null);  // 構成がなければ null
});

test('buildView: 構成 ∪ その日のセット。順序と除外', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  const c = await DB.addExercise({ name: 'C' });
  const d = await DB.addExercise({ name: 'D' });
  await DB.setExerciseArchived(d.id, 1);
  const exercises = await DB.listExercises({ includeArchived: true });

  const date = '2026-11-27';
  const sets = [
    { id: 's2', exerciseId: c.id, createdAt: 20, weight: 1, reps: 1 },
    { id: 's1', exerciseId: b.id, createdAt: 10, weight: 1, reps: 1 },
    { id: 's3', exerciseId: b.id, createdAt: 30, weight: 1, reps: 1 }
  ];
  const plan = { date, exercises: [
    { exerciseId: a.id, targetSets: 3 },
    { exerciseId: b.id, targetSets: 2 },
    { exerciseId: d.id, targetSets: 3 },     // アーカイブ済みでセットなし → 出さない
    { exerciseId: 'gone', targetSets: 3 }    // 存在しない → 出さない
  ] };

  const view = S.buildView(plan, sets, exercises);
  assert.deepEqual(view.map(g => g.name), ['A', 'B', 'C']);   // 構成順 → 構成外(C)
  assert.equal(view[0].sets.length, 0);
  assert.deepEqual(view[1].sets.map(s => s.id), ['s1', 's3']);
  assert.equal(view[1].targetSets, 2);
  assert.equal(view[2].targetSets, null);

  // 構成なしでも、その日のセットがある種目は出る
  assert.deepEqual(S.buildView(null, sets, exercises).map(g => g.name), ['B', 'C']);
  // アーカイブ済みでもセットがあれば出る(archived 印つき)
  const withArchived = S.buildView(plan, [{ id: 'x', exerciseId: d.id, createdAt: 1, weight: 1, reps: 1 }], exercises);
  assert.equal(withArchived.find(g => g.name === 'D').archived, true);
});
