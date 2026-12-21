// Service Supabase : Authentification sécurisée + Synchronisation relationnelle PostgreSQL + Temps réel
import { createClient } from '@supabase/supabase-js';
import { DEFAULT_EXPENSE_CATEGORIES } from '../core/constants.js';
import { num, todayStr } from '../core/utils.js';

const CFG_URL_KEY = 'qm-manager:supabase-url';
const CFG_KEY_KEY = 'qm-manager:supabase-anon-key';

let client = null;
let realtimeChannel = null;
let syncTimer = null;
let lastSyncTimestamp = 0;

function safeLSGet(k) {
  try {
    return window.localStorage.getItem(k) || '';
  } catch {
    return '';
  }
}
function safeLSSet(k, v) {
  try {
    if (v) window.localStorage.setItem(k, v);
    else window.localStorage.removeItem(k);
  } catch {
    // ignore in sandboxed iframe
  }
}

function normalizeSupabaseUrl(raw = '') {
  const s = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  if (!s) return '';
  try {
    return new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`).origin;
  } catch {
    return s.replace(/\/(rest|auth|storage)\/v1.*$/i, '').replace(/\/+$/, '');
  }
}

export function getSupabaseConfig() {
  const envUrl = import.meta.env?.VITE_SUPABASE_URL || '';
  const envKey = import.meta.env?.VITE_SUPABASE_ANON_KEY || '';
  const validEnvUrl = envUrl && !envUrl.includes('votre-projet') ? normalizeSupabaseUrl(envUrl) : '';
  const validEnvKey = envKey && !envKey.includes('votre-cle') ? envKey.trim().replace(/^['"]+|['"]+$/g, '') : '';
  const fromEnv = Boolean(validEnvUrl && validEnvKey);
  const url = validEnvUrl || normalizeSupabaseUrl(safeLSGet(CFG_URL_KEY));
  const anonKey = validEnvKey || safeLSGet(CFG_KEY_KEY).trim().replace(/^['"]+|['"]+$/g, '');
  return { url, anonKey, configured: Boolean(url && anonKey), fromEnv };
}

export function saveSupabaseConfig(url, anonKey) {
  safeLSSet(CFG_URL_KEY, normalizeSupabaseUrl(url));
  safeLSSet(CFG_KEY_KEY, (anonKey || '').trim().replace(/^['"]+|['"]+$/g, ''));
  client = null;
  return getSupabaseClient();
}

export function clearSupabaseConfig() {
  safeLSSet(CFG_URL_KEY, '');
  safeLSSet(CFG_KEY_KEY, '');
  client = null;
}

export function getSupabaseClient() {
  if (client) return client;
  const { url, anonKey, configured } = getSupabaseConfig();
  if (!configured) return null;
  client = createClient(url, anonKey, {
    auth: { persistSession: true, autoRefreshToken: true },
  });
  return client;
}

// ============================================================================
// AUTHENTIFICATION
// ============================================================================
export async function getCurrentSession() {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data?.session || null;
}

export async function signInWithEmail(email, password) {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase non configuré.');
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data.session;
}

export async function signUpWithEmail(email, password, fullName = '') {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase non configuré.');
  const { data, error } = await sb.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName.trim() },
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const sb = getSupabaseClient();
  unsubscribeRealtime();
  if (!sb) return;
  await sb.auth.signOut();
}

export function onAuthStateChange(callback) {
  const sb = getSupabaseClient();
  if (!sb) return { unsubscribe: () => {} };
  const { data } = sb.auth.onAuthStateChange((_event, session) => callback(session));
  return data.subscription;
}

// ============================================================================
// CHARGEMENT RELATIONNEL DEPUIS POSTGRESQL
// ============================================================================
export async function loadWorkspaceFromCloud(userId) {
  const sb = getSupabaseClient();
  if (!sb || !userId) return null;

  const [
    wsRes,
    storesRes,
    productsRes,
    salesRes,
    accountsRes,
    tmRes,
    expensesRes,
    revenuesRes,
    suppliersRes,
    purchasesRes,
    smRes,
    adsRes,
    teamRes,
    auditRes,
    shopifyStoresRes,
    shopifyOrdersRes,
    goalsRes,
  ] = await Promise.all([
    sb.from('workspaces').select('*').eq('user_id', userId).maybeSingle(),
    sb.from('stores').select('*').eq('user_id', userId),
    sb.from('products').select('*').eq('user_id', userId),
    sb.from('sales').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('accounts').select('*').eq('user_id', userId),
    sb.from('treasury_moves').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('expenses').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('revenues').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('suppliers').select('*').eq('user_id', userId),
    sb.from('purchases').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('stock_moves').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('ads').select('*').eq('user_id', userId).order('date', { ascending: false }),
    sb.from('team_members').select('*').eq('user_id', userId),
    sb.from('audit_logs').select('*').eq('user_id', userId).order('timestamp', { ascending: false }).limit(250),
    sb.from('shopify_stores').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
    sb.from('shopify_orders').select('*').eq('user_id', userId).order('order_date', { ascending: false }).limit(500),
    sb.from('goals').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
  ]);

  if (wsRes.error) throw wsRes.error;
  // Si aucun workspace n'existe encore sur Supabase pour ce compte, on retourne null pour initialiser
  if (!wsRes.data && (!storesRes.data || storesRes.data.length === 0)) {
    return null;
  }

  return {
    isDemo: Boolean(wsRes.data?.is_demo),
    expenseCategories:
      Array.isArray(wsRes.data?.expense_categories) && wsRes.data.expense_categories.length
        ? wsRes.data.expense_categories
        : [...DEFAULT_EXPENSE_CATEGORIES],
    stores: (storesRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      initials: r.initials,
      color: r.color,
      country: r.country || '',
      currency: r.currency || 'XOF',
      description: r.description || '',
    })),
    products: (productsRes.data || []).map((r) => ({
      id: r.id,
      storeId: r.store_id,
      name: r.name,
      sku: r.sku,
      category: r.category,
      purchasePrice: num(r.purchase_price),
      landedCost: num(r.landed_cost),
      salePrice: num(r.sale_price),
      qtyAvailable: num(r.qty_available),
      qtyReserved: num(r.qty_reserved),
      alertThreshold: num(r.alert_threshold),
    })),
    sales: (salesRes.data || []).map((r) => ({
      id: r.id,
      date: r.date,
      storeId: r.store_id,
      productId: r.product_id || '',
      productsSold: num(r.products_sold),
      amountCollected: num(r.amount_collected),
      deliveryCost: num(r.delivery_cost),
      remainingAmount: num(r.remaining_amount),
      cogs: num(r.cogs),
      accountId: r.account_id || '',
      note: r.note || '',
    })),
    orders: [],
    driverRemittances: [],
    accounts: (accountsRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      currency: r.currency || 'XOF',
      balance: num(r.balance),
    })),
    treasuryMoves: (tmRes.data || []).map((r) => ({
      id: r.id,
      date: r.date,
      type: r.type,
      accountId: r.account_id,
      toAccountId: r.to_account_id || undefined,
      amount: num(r.amount),
      note: r.note || '',
    })),
    expenses: (expensesRes.data || []).map((r) => ({
      id: r.id,
      storeId: r.store_id,
      date: r.date,
      category: r.category,
      amount: num(r.amount),
      accountId: r.account_id || '',
      paymentMethod: r.payment_method || 'Espèces',
      note: r.note || '',
    })),
    revenues: (revenuesRes.data || []).map((r) => ({
      id: r.id,
      storeId: r.store_id,
      date: r.date,
      category: r.category,
      amount: num(r.amount),
      accountId: r.account_id || '',
      paymentMethod: r.payment_method || 'Espèces',
      note: r.note || '',
    })),
    suppliers: (suppliersRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      country: r.country || '',
      phone: r.phone || '',
      email: r.email || '',
      notes: r.notes || '',
    })),
    purchases: (purchasesRes.data || []).map((r) => ({
      id: r.id,
      reference: r.reference,
      supplierId: r.supplier_id || '',
      storeId: r.store_id || '',
      productId: r.product_id || '',
      qty: num(r.qty),
      unitPrice: num(r.unit_price),
      shippingCost: num(r.shipping_cost),
      customsCost: num(r.customs_cost),
      otherCost: num(r.other_cost),
      totalCost: num(r.total_cost),
      unitLandedCost: num(r.unit_landed_cost),
      paymentStatus: r.payment_status,
      receiptStatus: r.receipt_status,
      date: r.date,
    })),
    stockMoves: (smRes.data || []).map((r) => ({
      id: r.id,
      date: r.date,
      productId: r.product_id,
      storeId: r.store_id,
      type: r.type,
      qty: num(r.qty),
      origin: r.origin || '',
      destination: r.destination || '',
      reason: r.reason || '',
    })),
    ads: (adsRes.data || []).map((r) => ({
      id: r.id,
      platform: r.platform,
      campaign: r.campaign,
      storeId: r.store_id,
      productId: r.product_id || '',
      date: r.date,
      spend: num(r.spend),
      attributedSales: num(r.attributed_sales),
      attributedRevenue: num(r.attributed_revenue),
    })),
    team: (teamRes.data || []).map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role,
      assignedStores: Array.isArray(r.assigned_stores) ? r.assigned_stores : ['ALL'],
      permissions: r.permissions || {},
    })),
    auditLogs: (auditRes.data || []).map((r) => ({
      id: r.id,
      timestamp: r.timestamp,
      user: r.actor,
      module: r.module,
      action: r.action,
      detail: r.detail || '',
    })),
    shopifyStores: (!shopifyStoresRes.error && Array.isArray(shopifyStoresRes.data) ? shopifyStoresRes.data : []).map((r) => ({
      id: r.id,
      storeId: r.store_id || '',
      name: r.name,
      shopDomain: r.shop_domain,
      webhookSecret: r.webhook_secret || '',
      webhookToken: r.webhook_token || '',
      whatsappPhone: r.whatsapp_phone || '',
      messageTemplate: r.message_template || '',
      active: r.active !== false,
      createdAt: r.created_at,
    })),
    shopifyOrders: (!shopifyOrdersRes.error && Array.isArray(shopifyOrdersRes.data) ? shopifyOrdersRes.data : []).map((r) => ({
      id: r.id,
      shopifyStoreId: r.shopify_store_id || '',
      storeId: r.store_id || '',
      shopDomain: r.shop_domain || '',
      shopifyOrderId: r.shopify_order_id,
      orderNumber: r.order_number,
      customerName: r.customer_name || '',
      customerPhone: r.customer_phone || '',
      customerEmail: r.customer_email || '',
      shippingAddress: r.shipping_address || '',
      shippingCity: r.shipping_city || '',
      items: Array.isArray(r.items) ? r.items : [],
      totalPrice: num(r.total_price),
      currency: r.currency || 'XOF',
      financialStatus: r.financial_status || 'pending',
      note: r.note || '',
      orderDate: r.order_date || r.created_at,
      whatsappStatus: r.whatsapp_status || 'pending',
      whatsappSentAt: r.whatsapp_sent_at || null,
      whatsappSentBy: r.whatsapp_sent_by || '',
      whatsappSentCount: num(r.whatsapp_sent_count),
    })),
    goals: (!goalsRes.error && Array.isArray(goalsRes.data) ? goalsRes.data : []).map((r) => ({
      id: r.id,
      title: r.title,
      metric: r.metric || 'revenue',
      period: r.period || 'weekly',
      storeId: r.store_id || 'ALL',
      targetAmount: num(r.target_amount),
      currency: r.currency || 'XOF',
      startDate: r.start_date || todayStr(),
      reminders:
        r.reminders && typeof r.reminders === 'object'
          ? {
              morning: r.reminders.morning !== false,
              morningTime: r.reminders.morningTime || '08:00',
              evening: r.reminders.evening !== false,
              eveningTime: r.reminders.eveningTime || '19:00',
            }
          : { morning: true, morningTime: '08:00', evening: true, eveningTime: '19:00' },
      active: r.active !== false,
      createdAt: r.created_at,
    })),
  };
}

// ============================================================================
// SYNCHRONISATION RELATIONNELLE VERS POSTGRESQL (UPSERT + PRUNE)
// ============================================================================
async function syncTable(sb, table, userId, rows) {
  const ids = rows.map((r) => r.id);
  if (rows.length > 0) {
    const { error } = await sb.from(table).upsert(rows, { onConflict: 'id' });
    if (error) throw error;
  }
  // Supprime les lignes retirées localement pour garder la table strictement synchronisée
  const { data: existing } = await sb.from(table).select('id').eq('user_id', userId);
  const idSet = new Set(ids);
  const toDelete = (existing || []).map((r) => r.id).filter((id) => !idSet.has(id));
  if (toDelete.length > 0) {
    await sb.from(table).delete().in('id', toDelete).eq('user_id', userId);
  }
}

export function scheduleCloudSync(userId, state, onStatus) {
  if (!userId || !getSupabaseClient()) return;
  if (syncTimer) clearTimeout(syncTimer);
  onStatus?.('syncing');
  syncTimer = setTimeout(async () => {
    try {
      await syncWorkspaceToCloud(userId, state);
      lastSyncTimestamp = Date.now();
      onStatus?.('synced');
    } catch (err) {
      console.error('Erreur synchronisation Supabase:', err);
      onStatus?.('error', err.message);
    }
  }, 450);
}

export async function syncWorkspaceToCloud(userId, st) {
  const sb = getSupabaseClient();
  if (!sb || !userId) return;

  // 1. Workspace + Stores en premier (clés étrangères)
  const { error: wsErr } = await sb.from('workspaces').upsert(
    {
      user_id: userId,
      is_demo: Boolean(st.isDemo),
      expense_categories: st.expenseCategories || DEFAULT_EXPENSE_CATEGORIES,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (wsErr) throw wsErr;

  await syncTable(
    sb,
    'stores',
    userId,
    (st.stores || []).map((s) => ({
      id: s.id,
      user_id: userId,
      name: s.name,
      initials: s.initials,
      color: s.color,
      country: s.country || '',
      currency: s.currency || 'XOF',
      description: s.description || '',
    }))
  );

  const validStoreIds = new Set((st.stores || []).map((s) => s.id));
  const fkStore = (id) => (validStoreIds.has(id) ? id : null);

  // 2. Toutes les autres tables en parallèle
  await Promise.all([
    syncTable(
      sb,
      'products',
      userId,
      (st.products || []).map((p) => ({
        id: p.id,
        user_id: userId,
        store_id: fkStore(p.storeId),
        name: p.name,
        sku: p.sku,
        category: p.category || 'Général',
        purchase_price: num(p.purchasePrice),
        landed_cost: num(p.landedCost),
        sale_price: num(p.salePrice),
        qty_available: Math.round(num(p.qtyAvailable)),
        qty_reserved: Math.round(num(p.qtyReserved)),
        alert_threshold: Math.round(num(p.alertThreshold)),
      }))
    ),
    (async () => {
      const salesRows = (st.sales || []).map((s) => ({
        id: s.id,
        user_id: userId,
        store_id: fkStore(s.storeId),
        product_id: s.productId || '',
        date: s.date || todayStr(),
        products_sold: Math.round(num(s.productsSold)),
        amount_collected: num(s.amountCollected),
        delivery_cost: num(s.deliveryCost),
        remaining_amount: num(s.remainingAmount),
        cogs: num(s.cogs),
        account_id: s.accountId || '',
        note: s.note || '',
      }));
      try {
        await syncTable(sb, 'sales', userId, salesRows);
      } catch (err) {
        if (String(err?.message || '').includes('product_id')) {
          const fallbackRows = salesRows.map(({ product_id, ...rest }) => rest);
          await syncTable(sb, 'sales', userId, fallbackRows);
        } else {
          throw err;
        }
      }
    })(),
    syncTable(
      sb,
      'accounts',
      userId,
      (st.accounts || []).map((a) => ({
        id: a.id,
        user_id: userId,
        name: a.name,
        type: a.type,
        currency: a.currency || 'XOF',
        balance: num(a.balance),
      }))
    ),
    syncTable(
      sb,
      'treasury_moves',
      userId,
      (st.treasuryMoves || []).map((tm) => ({
        id: tm.id,
        user_id: userId,
        date: tm.date || todayStr(),
        type: tm.type,
        account_id: tm.accountId || '',
        to_account_id: tm.toAccountId || '',
        amount: num(tm.amount),
        note: tm.note || '',
      }))
    ),
    syncTable(
      sb,
      'expenses',
      userId,
      (st.expenses || []).map((e) => ({
        id: e.id,
        user_id: userId,
        store_id: e.storeId || 'ALL',
        date: e.date || todayStr(),
        category: e.category,
        amount: num(e.amount),
        account_id: e.accountId || '',
        payment_method: e.paymentMethod || 'Espèces',
        note: e.note || '',
      }))
    ),
    syncTable(
      sb,
      'revenues',
      userId,
      (st.revenues || []).map((r) => ({
        id: r.id,
        user_id: userId,
        store_id: r.storeId || 'ALL',
        date: r.date || todayStr(),
        category: r.category,
        amount: num(r.amount),
        account_id: r.accountId || '',
        payment_method: r.paymentMethod || 'Espèces',
        note: r.note || '',
      }))
    ),
    syncTable(
      sb,
      'suppliers',
      userId,
      (st.suppliers || []).map((s) => ({
        id: s.id,
        user_id: userId,
        name: s.name,
        country: s.country || '',
        phone: s.phone || '',
        email: s.email || '',
        notes: s.notes || '',
      }))
    ),
    syncTable(
      sb,
      'purchases',
      userId,
      (st.purchases || []).map((p) => ({
        id: p.id,
        user_id: userId,
        reference: p.reference,
        supplier_id: p.supplierId || '',
        store_id: p.storeId || '',
        product_id: p.productId || '',
        qty: Math.round(num(p.qty)),
        unit_price: num(p.unitPrice),
        shipping_cost: num(p.shippingCost),
        customs_cost: num(p.customsCost),
        other_cost: num(p.otherCost),
        total_cost: num(p.totalCost),
        unit_landed_cost: num(p.unitLandedCost),
        payment_status: p.paymentStatus,
        receipt_status: p.receiptStatus,
        date: p.date,
      }))
    ),
    syncTable(
      sb,
      'stock_moves',
      userId,
      (st.stockMoves || []).map((sm) => ({
        id: sm.id,
        user_id: userId,
        date: sm.date,
        product_id: sm.productId || '',
        store_id: sm.storeId || '',
        type: sm.type,
        qty: Math.round(num(sm.qty)),
        origin: sm.origin || '',
        destination: sm.destination || '',
        reason: sm.reason || '',
      }))
    ),
    syncTable(
      sb,
      'ads',
      userId,
      (st.ads || []).map((a) => ({
        id: a.id,
        user_id: userId,
        platform: a.platform,
        campaign: a.campaign,
        store_id: a.storeId || '',
        product_id: a.productId || '',
        date: a.date,
        spend: num(a.spend),
        attributed_sales: Math.round(num(a.attributedSales)),
        attributed_revenue: num(a.attributedRevenue),
      }))
    ),
    syncTable(
      sb,
      'team_members',
      userId,
      (st.team || []).map((u) => ({
        id: u.id,
        user_id: userId,
        name: u.name,
        email: u.email,
        role: u.role,
        assigned_stores: u.assignedStores || ['ALL'],
        permissions: u.permissions || {},
      }))
    ),
    syncTable(
      sb,
      'audit_logs',
      userId,
      (st.auditLogs || []).slice(0, 150).map((l) => ({
        id: l.id,
        user_id: userId,
        timestamp: l.timestamp,
        actor: l.user || '',
        module: l.module || '',
        action: l.action || '',
        detail: l.detail || '',
      }))
    ),
    // Tables Shopify (tolérantes si la migration SQL n'a pas encore été exécutée)
    syncTable(
      sb,
      'shopify_stores',
      userId,
      (st.shopifyStores || []).map((s) => ({
        id: s.id,
        user_id: userId,
        store_id: s.storeId || '',
        name: s.name,
        shop_domain: s.shopDomain,
        webhook_secret: s.webhookSecret || '',
        webhook_token: s.webhookToken || '',
        whatsapp_phone: s.whatsappPhone || '',
        message_template: s.messageTemplate || '',
        active: s.active !== false,
      }))
    ).catch((err) => console.warn('Sync shopify_stores ignorée:', err?.message)),
    // Upsert uniquement pour shopify_orders afin de ne jamais écraser une commande entrante via webhook
    (async () => {
      const rows = (st.shopifyOrders || []).map((o) => ({
        id: o.id,
        user_id: userId,
        shopify_store_id: o.shopifyStoreId || '',
        store_id: o.storeId || '',
        shop_domain: o.shopDomain || '',
        shopify_order_id: String(o.shopifyOrderId || o.id),
        order_number: o.orderNumber || '#0000',
        customer_name: o.customerName || '',
        customer_phone: o.customerPhone || '',
        customer_email: o.customerEmail || '',
        shipping_address: o.shippingAddress || '',
        shipping_city: o.shippingCity || '',
        items: Array.isArray(o.items) ? o.items : [],
        total_price: num(o.totalPrice),
        currency: o.currency || 'XOF',
        financial_status: o.financialStatus || 'pending',
        note: o.note || '',
        order_date: o.orderDate || new Date().toISOString(),
        whatsapp_status: o.whatsappStatus || 'pending',
        whatsapp_sent_at: o.whatsappSentAt || null,
        whatsapp_sent_by: o.whatsappSentBy || '',
        whatsapp_sent_count: Math.round(num(o.whatsappSentCount)),
      }));
      if (rows.length > 0) {
        const { error } = await sb.from('shopify_orders').upsert(rows, { onConflict: 'id' });
        if (error) console.warn('Sync shopify_orders ignorée:', error.message);
      }
    })(),
    // Table Objectifs (tolérante si la migration SQL n'a pas encore été exécutée)
    syncTable(
      sb,
      'goals',
      userId,
      (st.goals || []).map((g) => ({
        id: g.id,
        user_id: userId,
        title: g.title,
        metric: g.metric || 'revenue',
        period: g.period || 'weekly',
        store_id: g.storeId || 'ALL',
        target_amount: num(g.targetAmount),
        currency: g.currency || 'XOF',
        start_date: g.startDate || todayStr(),
        reminders: g.reminders || { morning: true, morningTime: '08:00', evening: true, eveningTime: '19:00' },
        active: g.active !== false,
      }))
    ).catch((err) => console.warn('Sync goals ignorée:', err?.message)),
  ]);
}

export async function upsertShopifyStoreToCloud(userId, s) {
  const sb = getSupabaseClient();
  if (!sb || !userId || !s) return { ok: false, error: 'Non connecté à Supabase' };
  const { error } = await sb.from('shopify_stores').upsert(
    {
      id: s.id,
      user_id: userId,
      store_id: s.storeId || '',
      name: s.name,
      shop_domain: s.shopDomain,
      webhook_secret: s.webhookSecret || '',
      webhook_token: s.webhookToken || '',
      whatsapp_phone: s.whatsappPhone || '',
      message_template: s.messageTemplate || '',
      active: s.active !== false,
    },
    { onConflict: 'id' }
  );
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function deleteShopifyOrderFromCloud(userId, orderId) {
  const sb = getSupabaseClient();
  if (!sb || !userId || !orderId) return;
  try {
    await sb.from('shopify_orders').delete().eq('id', orderId).eq('user_id', userId);
  } catch (err) {
    console.warn('Suppression cloud shopify_orders:', err?.message);
  }
}

export async function fetchShopifyOrdersFromCloud(userId) {
  const sb = getSupabaseClient();
  if (!sb || !userId) return null;
  const { data, error } = await sb
    .from('shopify_orders')
    .select('*')
    .eq('user_id', userId)
    .order('order_date', { ascending: false })
    .limit(500);
  if (error || !Array.isArray(data)) return null;
  return data.map((r) => ({
    id: r.id,
    shopifyStoreId: r.shopify_store_id || '',
    storeId: r.store_id || '',
    shopDomain: r.shop_domain || '',
    shopifyOrderId: r.shopify_order_id,
    orderNumber: r.order_number,
    customerName: r.customer_name || '',
    customerPhone: r.customer_phone || '',
    customerEmail: r.customer_email || '',
    shippingAddress: r.shipping_address || '',
    shippingCity: r.shipping_city || '',
    items: Array.isArray(r.items) ? r.items : [],
    totalPrice: num(r.total_price),
    currency: r.currency || 'XOF',
    financialStatus: r.financial_status || 'pending',
    note: r.note || '',
    orderDate: r.order_date || r.created_at,
    whatsappStatus: r.whatsapp_status || 'pending',
    whatsappSentAt: r.whatsapp_sent_at || null,
    whatsappSentBy: r.whatsapp_sent_by || '',
    whatsappSentCount: num(r.whatsapp_sent_count),
  }));
}

// ============================================================================
// TEMPS RÉEL (SUPABASE REALTIME)
// ============================================================================
export function subscribeRealtime(userId, onRemoteUpdate) {
  const sb = getSupabaseClient();
  unsubscribeRealtime();
  if (!sb || !userId) return;

  realtimeChannel = sb
    .channel(`qm-workspace-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'workspaces', filter: `user_id=eq.${userId}` },
      () => {
        // Ignore l'écho immédiat de notre propre écriture
        if (Date.now() - lastSyncTimestamp < 2000) return;
        onRemoteUpdate({ source: 'workspaces' });
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'shopify_orders', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload?.eventType !== 'INSERT' && Date.now() - lastSyncTimestamp < 2000) return;
        onRemoteUpdate({ source: 'shopify_orders', eventType: payload?.eventType, order: payload?.new });
      }
    )
    .subscribe();
}

export function unsubscribeRealtime() {
  if (realtimeChannel && client) {
    client.removeChannel(realtimeChannel);
    realtimeChannel = null;
  }
}
