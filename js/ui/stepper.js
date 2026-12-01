// js/ui/stepper.js
// 数値入力 + −/+ ボタン。指で刻みを変えられるようにする(キーボードを出さずに調整できる)。

import { h, roundTo } from '../util.js';

// 戻り値: { el, input }。値は input.value(文字列)で読む
export function stepper({ value = '', step = 1, min = 0, inputmode = 'decimal', label, placeholder = '', onchange }) {
  const input = h('input', {
    type: 'number', class: 'num', inputmode, step: 'any', min,
    value: value === null || value === undefined ? '' : String(value),
    placeholder, 'aria-label': label, enterkeyhint: 'done'
  });
  input.addEventListener('input', () => onchange && onchange(input.value));

  const bump = (dir) => {
    const cur = input.value === '' ? null : Number(input.value);
    const base = Number.isFinite(cur) ? cur : 0;
    const next = Math.max(min, roundTo(base + dir * step));
    input.value = String(next);
    onchange && onchange(input.value);
  };

  const el = h('div', { class: 'stepper' },
    h('button', { type: 'button', class: 'step-btn', 'aria-label': `${label}を減らす`, onclick: () => bump(-1) }, '−'),
    input,
    h('button', { type: 'button', class: 'step-btn', 'aria-label': `${label}を増やす`, onclick: () => bump(1) }, '+')
  );
  return { el, input };
}
