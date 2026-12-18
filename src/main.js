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

let sharedAudioCtx = null;

function unlockAudioContext() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    // Déverrouillage silencieux requis par iOS Safari
    const silent = sharedAudioCtx.createBuffer(1, 1, 22050);
    const src = sharedAudioCtx.createBufferSource();
    src.buffer = silent;
    src.connect(sharedAudioCtx.destination);
    src.start(0);
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

['pointerdown', 'touchstart', 'click', 'keydown'].forEach((ev) => {
  window.addEventListener(ev, () => unlockAudioContext(), { once: true, passive: true });
});

function playOrderChime() {
  try {
    const ctx = unlockAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime + 0.01;

    // 1. "Cha-" : clic mécanique + tiroir-caisse (bruit filtré court + impulsion grave)
    const bufferSize = Math.floor(ctx.sampleRate * 0.085);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.025));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(2400, now);
    bandpass.Q.setValueAtTime(1.8, now);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.32, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    noise.connect(bandpass);
    bandpass.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);

    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(220, now);
    clickOsc.frequency.exponentialRampToValueAtTime(95, now + 0.055);
    clickGain.gain.setValueAtTime(0.24, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    clickOsc.connect(clickGain);
    clickGain.connect(ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.065);

    // 2. "-Ching !" : cloche métallique brillante (harmoniques de laiton)
    const bellStart = now + 0.095;
    const partials = [
      { freq: 1567.98, gain: 0.22, decay: 0.9 },  // G6
      { freq: 2093.0, gain: 0.25, decay: 1.0 },   // C7 (fondamentale brillante)
      { freq: 2637.02, gain: 0.17, decay: 0.8 },  // E7
      { freq: 3135.96, gain: 0.14, decay: 0.7 },  // G7
      { freq: 4186.01, gain: 0.09, decay: 0.55 }, // C8 (éclat métallique)
    ];

    partials.forEach((p) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, bellStart);
      gain.gain.setValueAtTime(0.0001, bellStart);
      gain.gain.linearRampToValueAtTime(p.gain, bellStart + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0005, bellStart + p.decay);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(bellStart);
      osc.stop(bellStart + p.decay + 0.02);
    });
  } catch {
    // Ignore si le navigateur bloque l'audio avant interaction utilisateur
  }
}

window.addEventListener('qm:chaching', playOrderChime);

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
