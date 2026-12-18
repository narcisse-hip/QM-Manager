// Point d'entrée principal de QM Manager (avec Authentification & Synchronisation Supabase)
import './styles/app.css';
import { createEmptyState, hydrateFromCloud, mergeIncomingShopifyOrders, subscribe, ui } from './core/store.js';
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
import { registerServiceWorker } from './services/push.js';
import {
  fetchShopifyOrdersFromCloud,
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
let shopifyPollTimer = null;

function playOrderChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignore si le navigateur bloque l'audio avant interaction
  }
}

function alertNewShopifyOrders(newOrders) {
  if (!Array.isArray(newOrders) || newOrders.length === 0) return;
  playOrderChime();
  const first = newOrders[0];
  const msg =
    newOrders.length === 1
      ? `Nouvelle commande Shopify ${first.orderNumber} — ${first.customerName}`
      : `${newOrders.length} nouvelles commandes Shopify reçues !`;
  showToast(msg, 'success');

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('QM Manager — Nouvelle commande Shopify', {
        body: msg,
        tag: `shopify-${first.id}`,
      });
    } catch {
      // Ignore sur navigateurs mobiles sans support direct
    }
  }
}

function stopShopifyPolling() {
  if (shopifyPollTimer) {
    clearInterval(shopifyPollTimer);
    shopifyPollTimer = null;
  }
}

function startShopifyPolling(userId) {
  stopShopifyPolling();
  const checkNow = async () => {
    if (!ui.authUser?.id || document.hidden) return;
    try {
      const remote = await fetchShopifyOrdersFromCloud(userId);
      if (remote) {
        const added = mergeIncomingShopifyOrders(remote);
        alertNewShopifyOrders(added);
      }
    } catch {
      // Silencieux en arrière-plan
    }
  };
  shopifyPollTimer = setInterval(checkNow, 15000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ui.authUser?.id === userId) checkNow();
  });
}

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
        if (evt?.source === 'shopify_orders') {
          const remote = await fetchShopifyOrdersFromCloud(user.id);
          if (remote) {
            const added = mergeIncomingShopifyOrders(remote);
            if (evt?.eventType === 'INSERT') {
              alertNewShopifyOrders(added.length ? added : [{ id: evt?.order?.id || Date.now(), orderNumber: evt?.order?.order_number || '', customerName: evt?.order?.customer_name || 'Client' }]);
            }
          }
          return;
        }
        const fresh = await loadWorkspaceFromCloud(user.id);
        if (fresh) hydrateFromCloud(fresh);
      } catch (err) {
        console.warn('Erreur rafraîchissement temps réel:', err);
      }
    });
    startShopifyPolling(user.id);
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
  stopShopifyPolling();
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

  // Enregistrement Service Worker PWA + navigation directe si ouvert depuis une notification push
  registerServiceWorker();
  const params = new URLSearchParams(window.location.search);
  const startView = params.get('view');
  if (startView && VIEWS[startView]) {
    ui.view = startView;
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'QM_OPEN_VIEW' && VIEWS[event.data.view]) {
        ui.view = event.data.view;
        notify();
      }
    });
  }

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
