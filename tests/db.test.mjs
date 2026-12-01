import 'fake-indexeddb/auto';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as DB from '../js/db.js';

beforeEach(async () => { await DB.resetAll(); });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const rejects = (p, re) => assert.rejects(p, re);

test('種目: 追加・並び順・名前の重複・改名', async () => {
  const a = await DB.addExercise({ name: 'ベンチプレス' });
  const b = await DB.addExercise({ name: ' スクワット ' });
  assert.equal(b.name, 'スクワット');
  assert.deepEqual((await DB.listExercises()).map(e => e.name), ['ベンチプレス', 'スクワット']);
  assert.equal(b.sortOrder, a.sortOrder + 1);

  await rejects(DB.addExercise({ name: '' }), /空/);
  await rejects(DB.addExercise({ name: 'ベンチプレス' }), /すでに登録/);

  await DB.renameExercise(a.id, 'BP');
  assert.equal((await DB.listExercises())[0].name, 'BP');
  await rejects(DB.renameExercise(a.id, 'スクワット'), /すでに登録/);
});

test('種目: 隣同士の入れ替え', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  const c = await DB.addExercise({ name: 'C' });
  await DB.swapExerciseOrder(b.id, a.id);
  assert.deepEqual((await DB.listExercises()).map(e => e.name), ['B', 'A', 'C']);
  await DB.swapExerciseOrder(c.id, a.id);
  assert.deepEqual((await DB.listExercises()).map(e => e.name), ['B', 'C', 'A']);
});

test('種目: アーカイブで選択肢から外れ、記録は拒否される。復元できる', async () => {
  const a = await DB.addExercise({ name: 'A' });
  await DB.setExerciseArchived(a.id, 1);
  assert.equal((await DB.listExercises()).length, 0);
  assert.equal((await DB.listExercises({ includeArchived: true })).length, 1);
  await rejects(DB.addSet({ exerciseId: a.id, weight: 10, reps: 5 }), /アーカイブ/);
  await rejects(DB.addExercise({ name: 'A' }), /アーカイブ済み/);
  await DB.setExerciseArchived(a.id, 0);
  await DB.addSet({ exerciseId: a.id, weight: 10, reps: 5 });
});

test('種目: 未使用のときだけ物理削除できる', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  const c = await DB.addExercise({ name: 'C' });
  await DB.addSet({ exerciseId: a.id, weight: 10, reps: 5 });
  await DB.addTemplate({ name: 'T', exercises: [{ exerciseId: b.id }] });

  await rejects(DB.deleteExerciseIfUnused(a.id), /記録があるため/);
  await rejects(DB.deleteExerciseIfUnused(b.id), /テンプレート「T」/);
  await DB.deleteExerciseIfUnused(c.id);
  assert.deepEqual((await DB.listExercises({ includeArchived: true })).map(e => e.name), ['A', 'B']);
});

test('テンプレート: 追加・既定の目標セット数・実在チェック・削除', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const t = await DB.addTemplate({ name: '胸の日', exercises: [{ exerciseId: a.id, targetSets: 4 }, ] });
  assert.equal(t.exercises[0].targetSets, 4);
  const t2 = await DB.addTemplate({ name: '足の日', exercises: [{ exerciseId: a.id }] });
  assert.equal(t2.exercises[0].targetSets, 3);

  await rejects(DB.addTemplate({ name: 'X', exercises: [{ exerciseId: 'nope' }] }), /存在しない/);
  await rejects(DB.addTemplate({ name: 'X', exercises: [{ exerciseId: a.id, targetSets: 0 }] }), /1以上/);
  await rejects(DB.addTemplate({ name: '' }), /空/);

  await DB.updateTemplate(t.id, { name: '胸の日(改)' });
  assert.equal((await DB.getTemplate(t.id)).name, '胸の日(改)');
  await DB.swapTemplateOrder(t.id, t2.id);
  assert.deepEqual((await DB.listTemplates()).map(x => x.name), ['足の日', '胸の日(改)']);
  await DB.deleteTemplate(t.id);
  assert.equal((await DB.listTemplates()).length, 1);
});

test('セット: 検証と自重(null)', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const s = await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: '62.5', reps: '8' });
  assert.equal(s.weight, 62.5);
  assert.equal(s.reps, 8);
  assert.equal((await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: '', reps: 5 })).weight, null);

  await rejects(DB.addSet({ exerciseId: a.id, weight: 10, reps: 0 }), /回数/);
  await rejects(DB.addSet({ exerciseId: a.id, weight: 10, reps: 1.5 }), /回数/);
  await rejects(DB.addSet({ exerciseId: a.id, weight: -1, reps: 5 }), /重量/);
  await rejects(DB.addSet({ exerciseId: a.id, weight: 'abc', reps: 5 }), /重量/);
  await rejects(DB.addSet({ date: '2026/11/25', exerciseId: a.id, weight: 10, reps: 5 }), /日付/);
  await rejects(DB.addSet({ exerciseId: 'nope', weight: 10, reps: 5 }), /見つかりません/);
});

test('セット: 更新・削除・日付ごとの取得', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const s1 = await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: 60, reps: 8 });
  await sleep(3);
  const s2 = await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: 60, reps: 7 });
  assert.deepEqual((await DB.getSetsByDate('2026-11-25')).map(s => s.id), [s1.id, s2.id]);

  await DB.updateSet(s2.id, { reps: 6, note: ' きつい ', weight: '' });
  const got = (await DB.getSetsByDate('2026-11-25'))[1];
  assert.equal(got.reps, 6);
  assert.equal(got.note, 'きつい');
  assert.equal(got.weight, null);

  await DB.updateSet(s2.id, { date: '2026-11-24' });
  assert.equal((await DB.getSetsByDate('2026-11-25')).length, 1);
  await DB.deleteSet(s1.id);
  assert.equal((await DB.getSetsByDate('2026-11-25')).length, 0);
  await rejects(DB.updateSet('nope', { reps: 5 }), /見つかりません/);
});

test('前回のセット・最新のセット', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  assert.equal(await DB.getLastSet(a.id), null);
  assert.equal(await DB.getLatestSet(), null);
  assert.equal(await DB.getLatestSetTime('2026-11-25'), null);

  await DB.addSet({ date: '2026-11-20', exerciseId: a.id, weight: 55, reps: 10 });
  await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: 60, reps: 8 });
  await sleep(3);
  await DB.addSet({ date: '2026-11-25', exerciseId: b.id, weight: 80, reps: 5 });
  await sleep(3);
  const last = await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: 62.5, reps: 6 });

  assert.equal((await DB.getLastSet(a.id)).id, last.id);
  assert.equal((await DB.getLatestSet()).id, last.id);
  assert.equal(await DB.getLatestSetTime('2026-11-25'), last.createdAt);
  await DB.deleteSet(last.id);
  assert.equal((await DB.getLastSet(a.id)).weight, 60);
});

test('履歴: 日付の新しい順、種目は最初のセットの入力順、セット番号', async () => {
  const a = await DB.addExercise({ name: 'A' });
  const b = await DB.addExercise({ name: 'B' });
  await DB.addSet({ date: '2026-11-20', exerciseId: a.id, weight: 55, reps: 10 });
  await DB.addSet({ date: '2026-11-25', exerciseId: b.id, weight: 80, reps: 5 });
  await sleep(3);
  await DB.addSet({ date: '2026-11-25', exerciseId: a.id, weight: 60, reps: 8 });
  await sleep(3);
  await DB.addSet({ date: '2026-11-25', exerciseId: b.id, weight: 80, reps: 4 });

  const hist = await DB.getRecentWorkouts(14);
  assert.deepEqual(hist.map(d => d.date), ['2026-11-25', '2026-11-20']);
  assert.deepEqual(hist[0].exercises.map(e => e.name), ['B', 'A']);
  assert.deepEqual(hist[0].exercises[0].sets.map(s => s.setNo), [1, 2]);
  assert.equal((await DB.getRecentWorkouts(1)).length, 1);

  await DB.renameExercise(a.id, 'A2');
  assert.equal((await DB.getRecentWorkouts(1))[0].exercises[1].name, 'A2');
});

test('meta', async () => {
  assert.equal(await DB.getMeta('x'), null);
  assert.equal(await DB.getMeta('x', 7), 7);
  await DB.setMeta('x', 0);
  assert.equal(await DB.getMeta('x', 7), 0); // 0 を既定値に化けさせない
  await DB.deleteMeta('x');
  assert.equal(await DB.getMeta('x'), null);
});
