// js/util.js
// 日付の補助と、DOM を安全に組み立てる小さなヘルパー。

/* ------------------------------------------------------------------ */
/* 日付('YYYY-MM-DD' は端末のローカル日付)                           */
/* ------------------------------------------------------------------ */

const pad2 = (n) => String(n).padStart(2, '0');

// toISOString() は UTC なので使わない
export function todayLocal(nowMs = Date.now()) {
  const d = new Date(nowMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function isDateString(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// 'YYYY-MM-DD' を n 日ずらす(ローカル日付で計算)
export function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

// '2026-11-26' -> '11/26(木)'
export function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const w = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${m}/${d}(${w})`;
}

/* ------------------------------------------------------------------ */
/* 数値の表示                                                          */
/* ------------------------------------------------------------------ */

// 重量: null は自重。小数は必要なときだけ表示
export function formatWeight(w) {
  if (w === null || w === undefined) return '自重';
  return `${Number.isInteger(w) ? w : Number(w.toFixed(2))}kg`;
}

export function formatSet(s) {
  return `${formatWeight(s.weight)} × ${s.reps}`;
}

// 浮動小数点の誤差を丸める(2.5 刻みの加算用)
export function roundTo(n, digits = 2) {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/* ------------------------------------------------------------------ */
/* DOM                                                                 */
/* ------------------------------------------------------------------ */

// h('button', { class: 'btn', onclick: fn }, 'ラベル')
// テキストは必ず textContent / text node で入れる(種目名などユーザー入力を安全に扱うため)
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let value;
  let hasValue = false;

  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') { value = v; hasValue = true; }
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }

  append(el, children);
  if (hasValue) el.value = value; // <select> は子を入れてから値を設定する
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
}
