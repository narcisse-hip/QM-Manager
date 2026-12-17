// Primitives UI réutilisables (Icônes Lucide, Modale, Toasts, Cartes KPI Oskool, Badges)
import { createIcons, icons } from 'lucide';
import { STATUS_TONE } from '../core/constants.js';
import { esc } from '../core/utils.js';

// Pack d'icônes Duotone géométriques sur-mesure QM Manager (style fintech/SaaS moderne)
const CUSTOM_ICONS = {
  // Accueil / Vue d'ensemble : grille bento asymétrique avec tuile accentuée
  'layout-grid': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="10" rx="2.5" fill="currentColor" fill-opacity="0.2"/><rect x="13" y="3" width="8" height="6" rx="2.5"/><rect x="13" y="11" width="8" height="10" rx="2.5" fill="currentColor" fill-opacity="0.14"/><rect x="3" y="15" width="8" height="6" rx="2.5"/></svg>`,
  // Boutiques : auvent moderne duotone
  store: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9.5" fill="currentColor" fill-opacity="0.14"/><path d="M3 7.5 4.8 3.8A1.5 1.5 0 0 1 6.15 3h11.7a1.5 1.5 0 0 1 1.35.8L21 7.5a2.5 2.5 0 0 1-4.5 1.5 2.5 2.5 0 0 1-4.5 0 2.5 2.5 0 0 1-4.5 0A2.5 2.5 0 0 1 3 7.5Z" fill="currentColor" fill-opacity="0.22"/><path d="M9.5 21v-5.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V21"/></svg>`,
  // Commandes Shopify : sac e-commerce signature avec éclair/commande rapide
  'shopping-cart': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 7.5h13l1.2 11.2A2 2 0 0 1 17.7 21H6.3a2 2 0 0 1-2-2.3L5.5 7.5Z" fill="currentColor" fill-opacity="0.18"/><path d="M9 7.5V6a3 3 0 0 1 6 0v1.5"/><path d="M12.6 11.2 10.2 14.5h2.4l-.8 3 2.8-3.8h-2.4l.4-2.5Z" fill="currentColor" stroke="none"/></svg>`,
  // Ventes : ticket/sac de caisse avec courbe haussière
  'shopping-bag': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="3.5" fill="currentColor" fill-opacity="0.14"/><path d="M7.5 14.5 10.5 11.5l2.5 2.2 3.8-4.2"/><path d="M14.2 9.5h2.6v2.6"/></svg>`,
  // Stockage : cube isométrique 3D duotone
  boxes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8 20 7.2v9.6L12 21.2 4 16.8V7.2L12 2.8Z" fill="currentColor" fill-opacity="0.16"/><path d="M12 12 20 7.2M12 12 4 7.2M12 12v9.2"/><path d="m8 5 8 4.4" stroke-opacity="0.7"/></svg>`,
  // Approvisionnement : conteneur / cargo géométrique
  ship: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="12.5" height="9.5" rx="2" fill="currentColor" fill-opacity="0.18"/><path d="M15.5 9.5h3.2a2 2 0 0 1 1.8 1.1l1.2 2.4a1.5 1.5 0 0 1 .1.7v1.8h-6.3"/><circle cx="7.5" cy="18" r="2" fill="currentColor" fill-opacity="0.25"/><circle cx="17.5" cy="18" r="2" fill="currentColor" fill-opacity="0.25"/></svg>`,
  // Finances : coffre / portefeuille carte fintech duotone
  landmark: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13.5" rx="3.2" fill="currentColor" fill-opacity="0.16"/><path d="M3 10h18"/><rect x="14.5" y="12.5" width="4" height="3" rx="1" fill="currentColor" fill-opacity="0.35"/></svg>`,
  // Publicité : mégaphone / radar croissance duotone
  target: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5" fill="currentColor" fill-opacity="0.12"/><circle cx="12" cy="12" r="4.8" fill="currentColor" fill-opacity="0.18"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><path d="M18.5 5.5 13.5 10.5"/></svg>`,
  // Rapports : camembert analytique duotone
  'chart-pie': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5A8.5 8.5 0 1 0 20.5 12H12V3.5Z" fill="currentColor" fill-opacity="0.16"/><path d="M14.5 3.8A8.5 8.5 0 0 1 20.2 9.5h-5.7V3.8Z" fill="currentColor" fill-opacity="0.32"/></svg>`,
  // Paramètres : curseurs de réglage modernes (beaucoup plus épuré qu'un engrenage générique)
  settings: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="currentColor" fill-opacity="0.25"/><circle cx="15" cy="17" r="2.5" fill="currentColor" fill-opacity="0.25"/></svg>`,
  // Menu : 3 barres asymétriques élégantes
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h11M4 17h14"/></svg>`,
  // Notifications : cloche moderne duotone
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 10a5.5 5.5 0 1 1 11 0c0 4.5 1.8 6 1.8 6H4.7s1.8-1.5 1.8-6Z" fill="currentColor" fill-opacity="0.18"/><path d="M10 19.5a2.2 2.2 0 0 0 4 0"/></svg>`,
  // Envoi WhatsApp : flèche papier dynamique duotone
  send: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 14.5 21l-3.2-7.3L4 10.5 21 3Z" fill="currentColor" fill-opacity="0.22"/><path d="M21 3 11.3 13.7"/></svg>`,
  // Boîte commandes
  inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="4" width="17" height="16" rx="3" fill="currentColor" fill-opacity="0.14"/><path d="M3.5 13.5h4.5l1.6 2.2h4.8l1.6-2.2h4.5"/></svg>`,
  // Webhook / Connexion
  webhook: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="6.5" r="2.8" fill="currentColor" fill-opacity="0.24"/><circle cx="6.5" cy="17" r="2.8" fill="currentColor" fill-opacity="0.24"/><circle cx="17.5" cy="17" r="2.8" fill="currentColor" fill-opacity="0.24"/><path d="M10.5 9 7.8 14.5M13.5 9l2.7 5.5M9.3 17h5.4"/></svg>`,
  // Ajouter une dépense
  'plus-circle': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="currentColor" fill-opacity="0.16"/><path d="M12 8.2v7.6M8.2 12h7.6"/></svg>`,
  // Bouclier anti-doublon
  'shield-check': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6.2v5.6c0 4.6 3.2 8.2 7.5 9.4 4.3-1.2 7.5-4.8 7.5-9.4V6.2L12 3Z" fill="currentColor" fill-opacity="0.18"/><path d="m8.8 12.2 2.2 2.2 4.4-4.6"/></svg>`,
  // Lien / Connecter
  link: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l2.6-2.6a4.5 4.5 0 0 0-6.4-6.4l-1.4 1.4"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0L5 12.6a4.5 4.5 0 0 0 6.4 6.4l1.4-1.4"/></svg>`,
};

export function refreshIcons(root = document) {
  createIcons({ icons, root });
}

export function icon(name, cls = '') {
  if (CUSTOM_ICONS[name]) {
    return cls ? CUSTOM_ICONS[name].replace('<svg ', `<svg class="${cls}" `) : CUSTOM_ICONS[name];
  }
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
