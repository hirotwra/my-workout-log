// js/ui/dialog.js
// <dialog> を使った共通部品(入力、確認、選択)と、トースト。

import { h, clear } from '../util.js';

// 汎用: body を作る関数 build(close) を渡す。close(value) でダイアログを閉じて Promise が解決する
// 背景のタップ・Esc では null で解決する
export function showDialog({ title, build, wide = false }) {
  return new Promise((resolve) => {
    let result = null;
    const body = h('div', { class: 'dialog-body' });
    const dlg = h('dialog', { class: wide ? 'dialog wide' : 'dialog' },
      title ? h('h2', { class: 'dialog-title' }, title) : null,
      body
    );

    const close = (value = null) => { result = value; dlg.close(); };

    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) close(null); });

    body.appendChild(build(close));
    document.body.appendChild(dlg);
    dlg.showModal();
    const first = dlg.querySelector('[data-autofocus]');
    if (first) first.focus();
  });
}

// テキスト入力。キャンセルで null
export function promptText({ title, label, value = '', okLabel = '保存', placeholder = '' }) {
  return showDialog({
    title,
    build: (close) => {
      const input = h('input', {
        type: 'text', class: 'field', value, placeholder,
        'aria-label': label, 'data-autofocus': true, autocomplete: 'off'
      });
      return h('form', {
        class: 'stack',
        onsubmit: (e) => { e.preventDefault(); close(input.value); }
      },
        label ? h('label', { class: 'field-label' }, label) : null,
        input,
        h('div', { class: 'row end gap' },
          h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, 'キャンセル'),
          h('button', { type: 'submit', class: 'btn primary' }, okLabel)
        )
      );
    }
  });
}

// 確認。true / false
export async function confirmDialog({ title, message, okLabel = 'OK', danger = false }) {
  const r = await showDialog({
    title,
    build: (close) => h('div', { class: 'stack' },
      message ? h('p', { class: 'dialog-text' }, message) : null,
      h('div', { class: 'row end gap' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(false) }, 'キャンセル'),
        h('button', {
          type: 'button', class: danger ? 'btn danger' : 'btn primary',
          'data-autofocus': true, onclick: () => close(true)
        }, okLabel)
      )
    )
  });
  return r === true;
}

// 項目の選択(アクションシート)。items: [{ label, value, danger?, hint? }]
export function pickDialog({ title, items, empty = '選択肢がありません' }) {
  return showDialog({
    title,
    build: (close) => h('div', { class: 'stack' },
      items.length === 0 ? h('p', { class: 'muted' }, empty) : null,
      h('ul', { class: 'pick-list' },
        items.map(it => h('li', null,
          h('button', {
            type: 'button',
            class: it.danger ? 'pick danger-text' : 'pick',
            onclick: () => close(it.value)
          }, h('span', null, it.label), it.hint ? h('span', { class: 'muted small' }, it.hint) : null)
        ))
      ),
      h('div', { class: 'row end' },
        h('button', { type: 'button', class: 'btn', onclick: () => close(null) }, '閉じる')
      )
    )
  });
}

/* ------------------------------------------------------------------ */
/* トースト                                                            */
/* ------------------------------------------------------------------ */

let toastTimer = null;

// action: { label, onClick } を渡すと、ボタン付きで長めに表示する
export function toast(message, { action = null, error = false } = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  clear(el);
  el.className = error ? 'toast show error' : 'toast show';
  el.appendChild(h('span', null, message));
  if (action) {
    el.appendChild(h('button', {
      type: 'button', class: 'toast-action',
      onclick: () => { hide(); action.onClick(); }
    }, action.label));
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? 8000 : error ? 4000 : 2200);

  function hide() { el.classList.remove('show'); }
}
