// Store centralisé réactif avec persistance localStorage, filtres, permissions et audit
import { BASE_CURRENCY, DEFAULT_EXPENSE_CATEGORIES, ROLES_CONFIG, STORAGE_KEY } from './constants.js';
import { clone, convert, nowIso, parseDate, uid } from './utils.js';
import { scheduleCloudSync } from '../services/supabase.js';

export function createEmptyState() {
  return {
    isDemo: false,
    stores: [],
    products: [],
    sales: [],
    orders: [],
    driverRemittances: [],
    revenues: [],
    expenses: [],
    expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
    accounts: [
      { id: uid('acc'), name: 'Banque Principale', type: 'Banque', currency: 'XOF', balance: 0 },
    ],
    treasuryMoves: [],
    stockMoves: [],
    suppliers: [],
    purchases: [],
    ads: [],
    team: [
      {
        id: uid('usr'),
        name: 'Admin Principal',
        email: 'admin@qm-manager.app',
        role: 'Administrateur',
        assignedStores: ['ALL'],
        permissions: { ...ROLES_CONFIG['Administrateur'] },
      },
    ],
    auditLogs: [],
    shopifyStores: [],
    shopifyOrders: [],
    goals: [],
  };
}

/** Garanti un compte unique « Banque Principale » (supprime les anciens comptes Mobile Money / Espèces / Caisse) */
function normalizeSingleAccount(st) {
  const list = Array.isArray(st.accounts) ? st.accounts : [];
  if (list.length === 1 && list[0].name === 'Banque Principale') {
    return false;
  }
  const main =
    list.find((a) => (a.name || '').toLowerCase().includes('banque')) ||
    list[0] || { id: uid('acc'), name: 'Banque Principale', type: 'Banque', currency: 'XOF', balance: 0 };

  const single = {
    id: main.id,
    name: 'Banque Principale',
    type: 'Banque',
    currency: main.currency || 'XOF',
    balance: main.name?.toLowerCase().includes('banque') ? main.balance : 0,
  };
  st.accounts = [single];
  // Réaffecte les références de compte sur les opérations existantes au compte unique
  (st.sales || []).forEach((s) => {
    if (s.accountId) s.accountId = single.id;
  });
  (st.expenses || []).forEach((e) => {
    if (e.accountId) e.accountId = single.id;
    e.paymentMethod = 'Banque Principale';
  });
  (st.revenues || []).forEach((r) => {
    if (r.accountId) r.accountId = single.id;
    r.paymentMethod = 'Banque Principale';
  });
  st.treasuryMoves = (st.treasuryMoves || []).filter((tm) => tm.accountId === single.id && tm.type !== 'Transfert');
  return true;
}

function safeGet(key, fallback = null) {
  try {
    return window.localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore in sandboxed preview iframes
  }
}

function loadInitialState() {
  try {
    const raw = safeGet(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const merged = { ...createEmptyState(), ...parsed, isDemo: false };
      normalizeSingleAccount(merged);
      return merged;
    }
  } catch (e) {
    console.warn('Chargement localStorage impossible:', e);
  }
  return createEmptyState();
}

export const ui = {
  view: 'dashboard',
  subTab: { orders: 'list', finance: 'pnl', stock: 'products', purchases: 'orders', team: 'members', shopify: 'orders', goals: 'active' },
  activeUserId: '',
  storeFilter: 'ALL',
  periodFilter: 'MONTH',
  customStart: '',
  customEnd: '',
  reportType: 'financial',
  searchQuery: '',
  orderStatusFilter: 'ALL',
  shopifyStoreFilter: 'ALL',
  shopifyStatusFilter: 'ALL',
  shopifySearch: '',
  theme: safeGet('qm-manager:theme', 'light'),
  authUser: null,
  syncStatus: 'local', // 'local' | 'syncing' | 'synced' | 'error'
  syncError: '',
};

let state = loadInitialState();
const listeners = new Set();

export const getState = () => state;
export const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const notify = () => listeners.forEach((fn) => fn(state, ui));

function triggerCloudSync() {
  if (!ui.authUser?.id) return;
  scheduleCloudSync(ui.authUser.id, state, (status, errMsg = '') => {
    ui.syncStatus = status;
    ui.syncError = errMsg || '';
  });
}

function persist(syncCloud = true) {
  try {
    safeSet(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Sauvegarde localStorage impossible:', e);
  }
  if (syncCloud) triggerCloudSync();
}

/** Charge un état provenant de Supabase sans déclencher une ré-écriture inutile (sauf migration compte unique) */
export function hydrateFromCloud(cloudState) {
  state = { ...createEmptyState(), ...cloudState, isDemo: false };
  const migrated = normalizeSingleAccount(state);
  ui.storeFilter = 'ALL';
  ui.syncStatus = 'synced';
  persist(migrated);
  notify();
}

/** Fusionne les commandes Shopify entrantes depuis Supabase et retourne les nouvelles commandes détectées */
export function mergeIncomingShopifyOrders(remoteOrders) {
  if (!Array.isArray(remoteOrders)) return [];
  const current = Array.isArray(state.shopifyOrders) ? state.shopifyOrders : [];
  const existingIds = new Set(current.map((o) => o.id));
  const newlyArrived = remoteOrders.filter((o) => !existingIds.has(o.id));
  const changed =
    newlyArrived.length > 0 ||
    remoteOrders.length !== current.length ||
    remoteOrders.some((ro) => {
      const loc = current.find((c) => c.id === ro.id);
      return loc && (loc.whatsappStatus !== ro.whatsappStatus || loc.whatsappSentCount !== ro.whatsappSentCount);
    });
  if (changed) {
    state.shopifyOrders = remoteOrders;
    persist(false);
    notify();
  }
  return newlyArrived;
}

/** Exécute une mutation atomique avec journalisation d'audit et sauvegarde */
export function commit(moduleName, action, detail, mutateFn) {
  const snapshot = clone(state);
  try {
    if (mutateFn) mutateFn(state);
    if (moduleName && action) {
      const u = getActiveUser();
      state.auditLogs.unshift({
        id: uid('log'),
        timestamp: nowIso(),
        user: `${u.name} (${u.role})`,
        module: moduleName,
        action,
        detail: detail || '',
      });
      if (state.auditLogs.length > 500) state.auditLogs.length = 500;
    }
    persist(true);
    notify();
  } catch (err) {
    state = snapshot;
    throw err;
  }
}

export function replaceState(newState, logAction, logDetail) {
  state = { ...createEmptyState(), ...newState };
  ui.storeFilter = 'ALL';
  if (logAction) {
    const u = getActiveUser();
    state.auditLogs.unshift({
      id: uid('log'),
      timestamp: nowIso(),
      user: `${u.name} (${u.role})`,
      module: 'Système',
      action: logAction,
      detail: logDetail || '',
    });
  }
  persist(true);
  notify();
}

// --- Accesseurs & Helpers de contexte ---
export const getStore = (id) => state.stores.find((s) => s.id === id) || null;
export const getProduct = (id) => state.products.find((p) => p.id === id) || null;
export const getSupplier = (id) => state.suppliers.find((s) => s.id === id) || null;
export const getAccount = (id) => state.accounts.find((a) => a.id === id) || null;

export function getActiveUser() {
  return (
    state.team.find((u) => u.id === ui.activeUserId) ||
    state.team[0] || {
      id: 'usr-admin',
      name: 'Admin Principal',
      role: 'Administrateur',
      assignedStores: ['ALL'],
      permissions: { ...ROLES_CONFIG['Administrateur'] },
    }
  );
}

export function canAccessModule(moduleId) {
  const u = getActiveUser();
  return u.permissions ? u.permissions[moduleId] !== false : true;
}

export function getAllowedStores() {
  const u = getActiveUser();
  if (!u.assignedStores || u.assignedStores.includes('ALL')) return state.stores;
  return state.stores.filter((s) => u.assignedStores.includes(s.id));
}

export function getDisplayCurrency() {
  if (ui.storeFilter !== 'ALL') {
    const st = getStore(ui.storeFilter);
    if (st?.currency) return st.currency;
  }
  return BASE_CURRENCY;
}

export function toDisplay(amount, fromCurrency = BASE_CURRENCY) {
  return convert(amount, fromCurrency, getDisplayCurrency());
}

export function matchesStore(storeId) {
  const allowed = getAllowedStores();
  const allowedIds = new Set(allowed.map((s) => s.id));
  const u = getActiveUser();
  const hasAllAccess = !u.assignedStores || u.assignedStores.includes('ALL');

  if (storeId === 'ALL' || !storeId) {
    return ui.storeFilter === 'ALL' && hasAllAccess;
  }
  if (!hasAllAccess && !allowedIds.has(storeId)) return false;
  if (ui.storeFilter === 'ALL') return true;
  return storeId === ui.storeFilter;
}

export function isDateInPeriod(dateStr) {
  if (!dateStr || ui.periodFilter === 'ALL') return true;
  const d = parseDate(dateStr);
  if (isNaN(d)) return true;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (ui.periodFilter) {
    case 'TODAY':
      return d.getTime() === today.getTime();
    case 'WEEK': {
      const start = new Date(today);
      start.setDate(today.getDate() - 6);
      return d >= start && d <= today;
    }
    case 'MONTH':
      return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth();
    case 'QUARTER':
      return d.getFullYear() === today.getFullYear() && Math.floor(d.getMonth() / 3) === Math.floor(today.getMonth() / 3);
    case 'YEAR':
      return d.getFullYear() === today.getFullYear();
    case 'CUSTOM':
      if (ui.customStart && d < parseDate(ui.customStart)) return false;
      if (ui.customEnd && d > new Date(`${ui.customEnd}T23:59:59`)) return false;
      return true;
    default:
      return true;
  }
}

export function setTheme(theme) {
  ui.theme = theme;
  safeSet('qm-manager:theme', theme);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  notify();
}
