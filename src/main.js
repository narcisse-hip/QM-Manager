// Point d'entrée principal de QM Manager
import './styles/app.css';
import { subscribe, ui } from './core/store.js';
import { mountShell, renderShellChrome } from './layout/shell.js';
import { refreshIcons } from './layout/ui.js';
import { renderAds } from './modules/ads.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderFinance } from './modules/finance.js';
import { renderPurchases } from './modules/purchases.js';
import { renderReports } from './modules/reports.js';
import { renderSales } from './modules/sales.js';
import { renderStock } from './modules/stock.js';
import { renderStores } from './modules/stores.js';
import { renderTeam } from './modules/team.js';

const VIEWS = {
  dashboard: renderDashboard,
  stores: renderStores,
  sales: renderSales,
  stock: renderStock,
  purchases: renderPurchases,
  finance: renderFinance,
  ads: renderAds,
  reports: renderReports,
  team: renderTeam,
};

function render() {
  renderShellChrome();
  const container = document.getElementById('page-view');
  if (!container) return;
  const renderer = VIEWS[ui.view] || renderDashboard;
  renderer(container);
  refreshIcons(container);
}

function boot() {
  document.documentElement.classList.toggle('dark', ui.theme === 'dark');
  mountShell();
  subscribe(render);
  render();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
