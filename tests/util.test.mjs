process.env.TZ = 'Asia/Tokyo';   // 実行環境のタイムゾーンに依存させない(todayLocal の検査に必要)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayLocal, isDateString, addDays, formatDate, formatWeight, formatSet, roundTo } from '../js/util.js';

test('todayLocal: UTC ではなく端末のローカル日付を返す', () => {
  // JST の 11/27 0:30 は UTC では 11/26 15:30。toISOString() で作ると 11/26 になってしまう
  const ms = new Date(2026, 10, 27, 0, 30).getTime();
  assert.equal(todayLocal(ms), '2026-11-27');
});

test('isDateString', () => {
  assert.equal(isDateString('2026-11-27'), true);
  assert.equal(isDateString('2026/11/27'), false);
  assert.equal(isDateString(null), false);
});

test('addDays: 月・年またぎ、うるう年', () => {
  assert.equal(addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
});

test('formatDate: 月/日(曜日)', () => {
  assert.equal(formatDate('2026-11-27'), '11/27(金)');
  assert.equal(formatDate('2026-01-05'), '1/5(月)');
});

test('formatWeight / formatSet', () => {
  assert.equal(formatWeight(60), '60kg');
  assert.equal(formatWeight(62.5), '62.5kg');
  assert.equal(formatWeight(null), '自重');
  assert.equal(formatSet({ weight: 60, reps: 8 }), '60kg × 8');
});

test('roundTo: 浮動小数点の誤差を丸める', () => {
  assert.equal(roundTo(0.1 + 0.2), 0.3);
  assert.equal(roundTo(60 + 2.5), 62.5);
});