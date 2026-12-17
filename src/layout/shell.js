// Shell principal inspiré d'Oskool : Logos clair/sombre, sidebar pill bleue, topbar épurée
import logoDarkUrl from '../assets/logo-dark.png';
import logoLightUrl from '../assets/logo-light.png';
import { APP_NAME, MODULES, PERIODS } from '../core/constants.js';
import {
  canAccessModule,
  getActiveUser,
  getAllowedStores,
  getState,
  notify,
  setTheme,
  ui,
} from '../core/store.js';
import { esc, initials } from '../core/utils.js';
import { openExpenseModal } from '../modules/finance.js';
import { computeMetrics } from '../services/metrics.js';
import { icon, refreshIcons } from './ui.js';

export function mountShell() {
  const root = document.getElementById('app');
  root.innerHTML = `
    <div class="app-shell">
      <div class="sidebar-overlay" id="sidebar-overlay"></div>
      <aside class="sidebar" id="sidebar" aria-label="Navigation principale">
        <div class="sidebar-brand">
          <div class="brand-stack">
            <div class="brand-logo-wrap">
              <img src="${logoLightUrl}" alt="Q Manager" class="brand-logo-img logo-light" />
              <img src="${logoDarkUrl}" alt="Q Manager" class="brand-logo-img logo-dark" />
            </div>
            <div class="brand-tagline">By Quality Market</div>
          </div>
          <button class="circle-btn sidebar-close-btn" id="sidebar-close-btn" aria-label="Fermer le menu">
            ${icon('x')}
          </button>
        </div>
        <nav class="sidebar-nav" id="sidebar-nav"></nav>
        <div class="sidebar-footer" id="sidebar-footer"></div>
      </aside>

      <div class="main-col">
        <header class="topbar">
          <div class="topbar-left">
            <button class="circle-btn mobile-menu-btn" id="mobile-menu-btn" aria-label="Ouvrir le menu">
              ${icon('menu')}
            </button>
            <h1 class="topbar-title" id="page-title">Vue d'ensemble</h1>
          </div>
          <div class="topbar-actions-mobile">
            <button class="circle-btn" id="theme-toggle" title="Changer le thème" aria-label="Changer le thème">${icon('moon')}</button>
            <button class="circle-btn" id="notif-bell-btn" title="Alertes stock" aria-label="Alertes stock">
              ${icon('bell')}
              <span class="notif-badge" id="notif-count" style="display:none">0</span>
            </button>
            <div class="user-pill-top" id="topbar-user-pill"></div>
          </div>
          <div class="topbar-controls">
            <select id="global-store-filter" class="select select-compact" aria-label="Boutique"></select>
            <select id="global-period-filter" class="select select-compact" aria-label="Période">
              ${PERIODS.map((p) => `<option value="${p.id}">${p.label}</option>`).join('')}
            </select>
            <div id="custom-dates" class="custom-dates-wrap" style="display:none">
              <input type="date" id="custom-start" class="input select-compact" aria-label="Date de début" />
              <span class="text-muted" style="font-size:12px">→</span>
              <input type="date" id="custom-end" class="input select-compact" aria-label="Date de fin" />
            </div>
          </div>
        </header>

        <main class="page-content" id="page-view"></main>
      </div>

      <nav class="mobile-bottom-nav" id="mobile-bottom-nav" aria-label="Navigation rapide"></nav>
    </div>

    <div class="modal-backdrop" id="modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h3 class="card-title" id="modal-title"></h3>
          <button class="btn btn-ghost btn-icon" data-close-modal aria-label="Fermer">${icon('x')}</button>
        </div>
        <div class="modal-body" id="modal-body"></div>
      </div>
    </div>

    <div class="toast-stack" id="toast-stack"></div>
  `;

  const toggleSidebar = (open) => {
    document.getElementById('sidebar')?.classList.toggle('open', open);
    document.getElementById('sidebar-overlay')?.classList.toggle('open', open);
    document.body.classList.toggle('drawer-open', open);
  };
  document.getElementById('mobile-menu-btn')?.addEventListener('click', () => toggleSidebar(true));
  document.getElementById('sidebar-close-btn')?.addEventListener('click', () => toggleSidebar(false));
  document.getElementById('sidebar-overlay')?.addEventListener('click', () => toggleSidebar(false));

  document.getElementById('global-store-filter')?.addEventListener('change', (e) => {
    ui.storeFilter = e.target.value;
    notify();
  });
  document.getElementById('global-period-filter')?.addEventListener('change', (e) => {
    ui.periodFilter = e.target.value;
    notify();
  });
  document.getElementById('custom-start')?.addEventListener('change', (e) => {
    ui.customStart = e.target.value;
    notify();
  });
  document.getElementById('custom-end')?.addEventListener('change', (e) => {
    ui.customEnd = e.target.value;
    notify();
  });
  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    setTheme(ui.theme === 'dark' ? 'light' : 'dark');
  });
  document.getElementById('notif-bell-btn')?.addEventListener('click', () => {
    const pendingShopify = (getState().shopifyOrders || []).filter((o) => o.whatsappStatus === 'pending').length;
    ui.view = pendingShopify > 0 ? 'shopify' : 'stock';
    notify();
  });

  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop' || e.target.closest('[data-close-modal]')) {
      document.getElementById('modal-backdrop')?.classList.remove('open');
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.getElementById('modal-backdrop')?.classList.remove('open');
      toggleSidebar(false);
    }
  });
}

export function renderShellChrome() {
  const user = getActiveUser();
  const m = computeMetrics();

  if (!canAccessModule(ui.view)) {
    const firstAllowed = MODULES.find((mod) => canAccessModule(mod.id));
    ui.view = firstAllowed ? firstAllowed.id : 'sales';
  }

  // Navigation groupée style Oskool
  const nav = document.getElementById('sidebar-nav');
  const pendingShopify = (getState().shopifyOrders || []).filter((o) => o.whatsappStatus === 'pending').length;
  const visibleModules = MODULES.filter((mod) => !mod.hiddenInNav);
  const groups = [...new Set(visibleModules.map((mod) => mod.group))];
  nav.innerHTML = groups
    .map((grp) => {
      const items = visibleModules.filter((mod) => mod.group === grp && canAccessModule(mod.id));
      if (!items.length) return '';
      return `
        <div>
          <div class="nav-group-label">${grp}</div>
          <div class="nav-list">
            ${items
              .map(
                (mod) => `
              <button class="nav-item ${ui.view === mod.id ? 'active' : ''}" data-nav="${mod.id}">
                ${icon(mod.icon)}
                <span style="flex:1;text-align:left">${mod.id === 'dashboard' ? "Vue d'ensemble" : mod.label}</span>
                ${
                  mod.id === 'shopify' && pendingShopify > 0
                    ? `<span class="badge warning" style="font-size:10.5px;padding:2px 7px">${pendingShopify}</span>`
                    : ''
                }
              </button>
              ${
                mod.id === 'finance'
                  ? `<button class="nav-quick-expense" id="sidebar-quick-expense" title="Enregistrer rapidement une dépense">
                      ${icon('plus-circle')}
                      <span>Ajouter une dépense</span>
                    </button>`
                  : ''
              }
            `
              )
              .join('')}
          </div>
        </div>
      `;
    })
    .join('');

  nav.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.view = btn.dataset.nav;
      document.getElementById('sidebar')?.classList.remove('open');
      document.getElementById('sidebar-overlay')?.classList.remove('open');
      document.body.classList.remove('drawer-open');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      notify();
    });
  });

  nav.querySelector('#sidebar-quick-expense')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebar-overlay')?.classList.remove('open');
    document.body.classList.remove('drawer-open');
    openExpenseModal();
  });

  // Footer Sidebar style Oskool (Avatar + Paramètres / Connexion ou Déconnexion)
  const footer = document.getElementById('sidebar-footer');
  const displayName = ui.authUser?.name || user.name;
  const displaySub = ui.authUser?.email || user.role;
  footer.innerHTML = `
    <div class="sidebar-footer-user">
      <div class="avatar-circle">${esc(initials(displayName))}</div>
      <div style="min-width:0">
        <div style="font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(displayName)}</div>
        <div style="font-size:11px;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(displaySub)}</div>
      </div>
    </div>
    ${
      canAccessModule('team')
        ? `<button class="sidebar-foot-btn ${ui.view === 'team' ? 'active' : ''}" id="foot-settings-btn">${icon('settings')}<span>Paramètres & Équipe</span></button>`
        : ''
    }
    ${
      ui.authUser
        ? `<button class="sidebar-foot-btn accent" id="foot-logout-btn">${icon('log-out')}<span>Déconnexion</span></button>`
        : `<button class="sidebar-foot-btn accent" id="foot-cloud-btn">${icon('database')}<span>Connexion Cloud</span></button>`
    }
  `;
  footer.querySelector('#foot-settings-btn')?.addEventListener('click', () => {
    ui.view = 'team';
    document.getElementById('sidebar')?.classList.remove('open');
    document.getElementById('sidebar-overlay')?.classList.remove('open');
    document.body.classList.remove('drawer-open');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    notify();
  });
  footer.querySelector('#foot-logout-btn')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('qm:logout'));
  });
  footer.querySelector('#foot-cloud-btn')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('qm:open-auth'));
  });

  // Topbar titre, alertes & user pill
  const activeMod = MODULES.find((mod) => mod.id === ui.view);
  document.getElementById('page-title').textContent =
    ui.view === 'dashboard' ? "Vue d'ensemble" : activeMod ? activeMod.label : APP_NAME;

  const alertsTotal = m.lowStockCount + m.pendingCount + pendingShopify;
  const notifEl = document.getElementById('notif-count');
  if (notifEl) {
    notifEl.textContent = String(alertsTotal);
    notifEl.style.display = alertsTotal > 0 ? 'inline-flex' : 'none';
  }

  const userPill = document.getElementById('topbar-user-pill');
  if (userPill) {
    userPill.innerHTML = `
      <div class="avatar-circle">${esc(initials(user.name))}</div>
      <span>${esc(user.name.split(' ')[0])}</span>
    `;
  }

  // Sélecteur de boutiques
  const allowedStores = getAllowedStores();
  const storeSel = document.getElementById('global-store-filter');
  const hasAll = !user.assignedStores || user.assignedStores.includes('ALL');
  storeSel.innerHTML =
    (hasAll ? `<option value="ALL">Toutes les boutiques</option>` : '') +
    allowedStores.map((s) => `<option value="${s.id}">${esc(s.name)} (${s.currency})</option>`).join('');
  if (ui.storeFilter !== 'ALL' && !allowedStores.some((s) => s.id === ui.storeFilter)) {
    ui.storeFilter = hasAll ? 'ALL' : allowedStores[0]?.id || 'ALL';
  }
  storeSel.value = ui.storeFilter;

  // Période
  document.getElementById('global-period-filter').value = ui.periodFilter;
  const customDates = document.getElementById('custom-dates');
  customDates.style.display = ui.periodFilter === 'CUSTOM' ? 'flex' : 'none';
  document.getElementById('custom-start').value = ui.customStart;
  document.getElementById('custom-end').value = ui.customEnd;

  // Icône thème
  const themeBtn = document.getElementById('theme-toggle');
  themeBtn.innerHTML = icon(ui.theme === 'dark' ? 'sun' : 'moon');

  // Navigation inférieure mobile (5 raccourcis essentiels)
  const bottomNav = document.getElementById('mobile-bottom-nav');
  if (bottomNav) {
    const primaryTabs = [
      { id: 'dashboard', label: 'Accueil', icon: 'layout-grid' },
      { id: 'sales', label: 'Ventes', icon: 'shopping-bag' },
      { id: 'finance', label: 'Finances', icon: 'landmark' },
      { id: 'shopify', label: 'Shopify', icon: 'shopping-cart' },
    ].filter((t) => canAccessModule(t.id));

    bottomNav.innerHTML =
      primaryTabs
        .map(
          (t) => `
        <button class="bottom-nav-item ${ui.view === t.id ? 'active' : ''}" data-bnav="${t.id}">
          ${icon(t.icon)}
          <span>${t.label}</span>
        </button>
      `
        )
        .join('') +
      `<button class="bottom-nav-item ${!primaryTabs.some((t) => t.id === ui.view) ? 'active' : ''}" id="bnav-menu-btn">
        ${icon('menu')}
        <span>Menu</span>
      </button>`;

    bottomNav.querySelectorAll('[data-bnav]').forEach((btn) =>
      btn.addEventListener('click', () => {
        ui.view = btn.dataset.bnav;
        document.getElementById('sidebar')?.classList.remove('open');
        document.getElementById('sidebar-overlay')?.classList.remove('open');
        document.body.classList.remove('drawer-open');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        notify();
      })
    );
    bottomNav.querySelector('#bnav-menu-btn')?.addEventListener('click', () => {
      document.getElementById('sidebar')?.classList.add('open');
      document.getElementById('sidebar-overlay')?.classList.add('open');
      document.body.classList.add('drawer-open');
    });
    refreshIcons(bottomNav);
  }

  refreshIcons(document.querySelector('.sidebar'));
  refreshIcons(document.querySelector('.topbar'));
}
