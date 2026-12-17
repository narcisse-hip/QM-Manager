// Primitives UI réutilisables (Icônes Lucide, Modale, Toasts, Cartes KPI Oskool, Badges)
import { createIcons, icons } from 'lucide';
import { STATUS_TONE } from '../core/constants.js';
import { esc } from '../core/utils.js';

export function refreshIcons(root = document) {
  createIcons({ icons, root });
}

export function icon(name, cls = '') {
  return `<i data-lucide="${name}" class="${cls}"></i>`;
}

export function badge(label, tone = 'neutral') {
  return `<span class="badge tone-${tone}">${esc(label)}</span>`;
}

export function statusBadge(status) {
  return badge(status, STATUS_TONE[status] || 'neutral');
}

/** Bouton circulaire flèche diagonale (↗) style Oskool */
export function arrowBtn(dataAttr = '', title = 'Voir le détail') {
  return `<button class="arrow-btn" ${dataAttr} title="${esc(title)}" aria-label="${esc(title)}">${icon('arrow-up-right')}</button>`;
}

/** Carte KPI horizontale compacte style Oskool (icône circulaire à gauche + chiffre + label) */
export function compactKpiCard({ label, value, sub = '', iconName = 'activity', tone = 'primary', valueClass = '' }) {
  return `
    <div class="kpi-pill-card">
      <div class="kpi-circle-icon tone-${tone}">${icon(iconName)}</div>
      <div style="min-width:0">
        <div class="kpi-value num ${valueClass}" style="font-size:18px">${value}</div>
        <div style="font-size:12.5px;color:var(--text-muted);font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(label)}</div>
        ${sub ? `<div style="font-size:11px;color:var(--text-muted);margin-top:2px">${sub}</div>` : ''}
      </div>
    </div>
  `;
}

/** Carte KPI standard pour les sous-modules */
export function kpiCard({ label, value, sub = '', iconName = 'activity', tone = 'primary', valueClass = '' }) {
  return `
    <div class="kpi-card">
      <div class="kpi-top">
        <span class="kpi-label">${esc(label)}</span>
        <div class="kpi-icon tone-${tone}">${icon(iconName)}</div>
      </div>
      <div class="kpi-value num ${valueClass}">${value}</div>
      ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
    </div>
  `;
}

export function emptyState({ iconName = 'inbox', title, subtitle = '', actionHtml = '' }) {
  return `
    <div class="empty-state">
      <div class="empty-icon">${icon(iconName)}</div>
      <div style="font-weight:700;color:var(--text-primary);font-size:14.5px">${esc(title)}</div>
      ${subtitle ? `<div style="max-width:380px;font-size:13px">${esc(subtitle)}</div>` : ''}
      ${actionHtml ? `<div style="margin-top:6px">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function showToast(message, type = 'success') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 260);
  }, 3000);
}

export function openModal(title, bodyHtml, onMount = null) {
  const backdrop = document.getElementById('modal-backdrop');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || !titleEl || !bodyEl) return;
  titleEl.textContent = title;
  bodyEl.innerHTML = bodyHtml;
  backdrop.classList.add('open');
  refreshIcons(bodyEl);
  if (onMount) onMount(bodyEl);
}

export function closeModal() {
  document.getElementById('modal-backdrop')?.classList.remove('open');
}

export function confirmDialog({ title, message, confirmLabel = 'Confirmer', danger = true, onConfirm }) {
  openModal(
    title,
    `
      <p style="margin:0;color:var(--text-secondary);font-size:13.5px;line-height:1.6">${message}</p>
      <div class="modal-actions">
        <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" id="confirm-ok-btn">${esc(confirmLabel)}</button>
      </div>
    `,
    (root) => {
      root.querySelector('#confirm-ok-btn')?.addEventListener('click', () => {
        closeModal();
        onConfirm();
      });
    }
  );
}
