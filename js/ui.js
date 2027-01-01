// Small UI helpers shared by every screen: escaping, the bottom sheet, toast, Undo bar. (Same as the other apps'.)
import { icon } from './icons.js';
export { icon };

/** Escape text for HTML. */
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const $ = sel => document.querySelector(sel);

/* ---------- bottom sheet ---------- */
let onClose = null;
export function openSheet(html, { onClose: cb = null, wide = false, locked = false } = {}) {
  const m = $('#modal');
  $('#modal-body').innerHTML = html;
  m.classList.remove('hidden');
  m.classList.toggle('locked', locked);   // locked: only the sheet's own button closes it (welcome)
  m.querySelector('.modal-sheet').classList.toggle('wide', wide);
  document.body.classList.add('no-scroll');
  onClose = cb;
}
export function updateSheet(html) { $('#modal-body').innerHTML = html; }
export function closeSheet() {
  $('#modal').classList.add('hidden');
  $('#modal-body').innerHTML = '';
  document.body.classList.remove('no-scroll');
  const cb = onClose; onClose = null;
  if (cb) cb();
}
export const sheetOpen = () => !$('#modal').classList.contains('hidden');
export const sheetLocked = () => sheetOpen() && $('#modal').classList.contains('locked');

/* ---------- toast + undo ---------- */
let toastTimer, toastId = 0;
/** Short message at the top. `{ loading: true }` keeps it up with a spinner until the returned function is called. */
export function toast(msg, { loading = false } = {}) {
  const t = $('#toast');
  const id = ++toastId;
  t.innerHTML = (loading ? '<span class="spinner"></span>' : '') + esc(msg);
  t.classList.add('show');
  clearTimeout(toastTimer);
  const hide = () => { if (id === toastId) t.classList.remove('show'); };
  if (!loading) toastTimer = setTimeout(hide, 2400);
  return hide;
}

/** While `promise` runs: the button shows a spinner (and `data-busy` text if it has one), and can't be tapped again. */
export function busy(el, promise) {
  if (!el || !promise?.then) return promise;
  const html = el.innerHTML;
  el.classList.add('is-busy'); el.disabled = true; el.setAttribute('aria-busy', 'true');
  el.innerHTML = '<span class="spinner"></span>' + (el.dataset.busy ? esc(el.dataset.busy) : html);
  const done = () => { if (!el.isConnected) return; el.classList.remove('is-busy'); el.disabled = false; el.removeAttribute('aria-busy'); el.innerHTML = html; };
  promise.then(done, done);
  return promise;
}
let undoTimer, undoFn;
export function undoBar(msg, fn) {
  const s = $('#snackbar');
  s.innerHTML = `<span>${esc(msg)}</span><button data-action="undo">${icon('undo-2')} Undo</button>`;
  s.classList.remove('hidden');
  undoFn = fn;
  clearTimeout(undoTimer);
  undoTimer = setTimeout(hideUndo, 6000);
}
export function hideUndo() { $('#snackbar').classList.add('hidden'); undoFn = null; }
export function runUndo() { const f = undoFn; hideUndo(); if (f) f(); }
