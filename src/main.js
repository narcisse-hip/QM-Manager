// Point d'entrée principal de QM Manager (avec Authentification & Synchronisation Supabase)
import './styles/app.css';
import { createEmptyState, hydrateFromCloud, subscribe, ui } from './core/store.js';
import { renderAuthScreen } from './layout/authScreen.js';
import { mountShell, renderShellChrome } from './layout/shell.js';
import { refreshIcons, showToast } from './layout/ui.js';
import { renderAds } from './modules/ads.js';
import { renderDashboard } from './modules/dashboard.js';
import { renderFinance } from './modules/finance.js';
import { renderPurchases } from './modules/purchases.js';
import { renderReports } from './modules/reports.js';
import { renderSales } from './modules/sales.js';
import { renderShopify } from './modules/shopify.js';
import { renderStock } from './modules/stock.js';
import { renderStores } from './modules/stores.js';
import { renderTeam } from './modules/team.js';
import {
  getCurrentSession,
  getSupabaseConfig,
  loadWorkspaceFromCloud,
  signOutUser,
  subscribeRealtime,
  syncWorkspaceToCloud,
  unsubscribeRealtime,
} from './services/supabase.js';

const VIEWS = {
  dashboard: renderDashboard,
  stores: renderStores,
  shopify: renderShopify,
  sales: renderSales,
  stock: renderStock,
  purchases: renderPurchases,
  finance: renderFinance,
  ads: renderAds,
  reports: renderReports,
  team: renderTeam,
};

let shellMounted = false;

function render() {
  if (!shellMounted) return;
  renderShellChrome();
  const container = document.getElementById('page-view');
  if (!container) return;
  const renderer = VIEWS[ui.view] || renderDashboard;
  renderer(container);
  refreshIcons(container);
}

function launchWorkspace() {
  shellMounted = true;
  mountShell();
  render();
}

async function enterCloudSession(session) {
  const user = session.user;
  ui.authUser = {
    id: user.id,
    email: user.email || '',
    name: user.user_metadata?.full_name || (user.email || 'Admin').split('@')[0],
  };
  ui.syncStatus = 'syncing';
  launchWorkspace();

  try {
    const cloudState = await loadWorkspaceFromCloud(user.id);
    if (cloudState) {
      hydrateFromCloud(cloudState);
    } else {
      // Premier login sur un compte vierge : on initialise un espace réel propre sur Supabase
      const freshState = createEmptyState();
      freshState.team[0].name = ui.authUser.name;
      freshState.team[0].email = ui.authUser.email;
      hydrateFromCloud(freshState);
      await syncWorkspaceToCloud(user.id, freshState);
      ui.syncStatus = 'synced';
      ui.syncError = '';
      renderShellChrome();
    }
    subscribeRealtime(user.id, async (evt) => {
      try {
        const fresh = await loadWorkspaceFromCloud(user.id);
        if (fresh) {
          hydrateFromCloud(fresh);
          if (evt?.source === 'shopify_orders' && evt?.eventType === 'INSERT') {
            const numLabel = evt?.order?.order_number || '';
            showToast(`Nouvelle commande Shopify reçue ${numLabel} !`, 'success');
          }
        }
      } catch (err) {
        console.warn('Erreur rafraîchissement temps réel:', err);
      }
    });
  } catch (err) {
    console.error('Erreur chargement Supabase:', err);
    ui.syncStatus = 'error';
    ui.syncError = err?.message || 'Erreur inconnue';
    renderShellChrome();
    showToast(`Erreur sync : ${ui.syncError}`, 'error');
  }
}

function showAuth() {
  shellMounted = false;
  unsubscribeRealtime();
  renderAuthScreen({
    onAuthenticated: (session) => enterCloudSession(session),
    onContinueLocal: () => {
      ui.authUser = null;
      ui.syncStatus = 'local';
      launchWorkspace();
    },
  });
}

async function boot() {
  document.documentElement.classList.toggle('dark', ui.theme === 'dark');
  subscribe(render);

  window.addEventListener('qm:open-auth', () => showAuth());
  window.addEventListener('qm:logout', async () => {
    await signOutUser();
    ui.authUser = null;
    ui.syncStatus = 'local';
    showAuth();
  });

  const cfg = getSupabaseConfig();
  if (cfg.configured) {
    try {
      const session = await getCurrentSession();
      if (session) {
        await enterCloudSession(session);
        return;
      }
    } catch (err) {
      console.warn('Vérification session Supabase:', err);
    }
    showAuth();
  } else {
    // Si Supabase n'est pas encore configuré, démarrage direct en mode local avec bouton "Connecter Supabase"
    launchWorkspace();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
