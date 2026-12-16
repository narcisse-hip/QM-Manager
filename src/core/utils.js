// Utilitaires génériques : identifiants, maths sûres, dates, échappement HTML
import { CURRENCY_RATES_TO_XOF } from './constants.js';

export const uid = (prefix = 'id') =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
export const div = (a, b) => (num(b) === 0 ? 0 : num(a) / num(b));
/** Arrondi monétaire à 2 décimales (évite les erreurs flottantes cumulées) */
export const round2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;
export const sum = (arr, fn = (x) => x) => round2(arr.reduce((s, x) => s + num(fn(x)), 0));

const pad = (n) => String(n).padStart(2, '0');
/** Date locale au format AAAA-MM-JJ (pas toISOString qui décale en UTC) */
export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => toDateStr(new Date());
export const nowIso = () => new Date().toISOString();
export const parseDate = (s) => new Date(`${s}T00:00:00`);
export const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toDateStr(d);
};
export const fmtDate = (s) => {
  if (!s) return '—';
  const d = parseDate(s);
  return isNaN(d) ? s : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
};
export const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

export function convert(amount, from = 'XOF', to = 'XOF') {
  const v = num(amount);
  if (from === to) return v;
  return (v * (CURRENCY_RATES_TO_XOF[from] || 1)) / (CURRENCY_RATES_TO_XOF[to] || 1);
}

export function money(amount, currency = 'XOF', { sign = false } = {}) {
  const v = num(amount);
  const decimals = currency === 'XOF' || currency === 'GNF' ? 0 : 2;
  const s = Math.abs(v).toLocaleString('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
  const prefix = v < 0 ? '−' : sign && v > 0 ? '+' : '';
  if (currency === 'XOF') return `${prefix}${s} FCFA`;
  if (currency === 'GNF') return `${prefix}${s} GNF`;
  if (currency === 'EUR') return `${prefix}${s} €`;
  if (currency === 'USD') return `${prefix}$${s}`;
  return `${prefix}${s} ${currency}`;
}

export const pct = (v, d = 1) => `${num(v).toLocaleString('fr-FR', { maximumFractionDigits: d })} %`;
export const int = (v) => Math.round(num(v)).toLocaleString('fr-FR');

export function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const initials = (name = '') =>
  name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';

export const clone = (o) => JSON.parse(JSON.stringify(o));
