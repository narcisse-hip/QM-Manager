// Moteur de calculs financiers, KPI, rentabilité et séries temporelles basé sur les Rapports Journaliers de Vente
import {
  getAllowedStores,
  getState,
  getStore,
  isDateInPeriod,
  matchesStore,
  toDisplay,
} from '../core/store.js';
import { convert, div, num, round2, toDateStr } from '../core/utils.js';

const isAdCategory = (cat = '') => {
  const s = cat.toLowerCase();
  return s.includes('publicit') || s.includes('ads');
};

/** Calcule l'ensemble des métriques consolidées ou filtrées par boutique et période */
export function computeMetrics() {
  const st = getState();

  const sales = (st.sales || []).filter((s) => matchesStore(s.storeId) && isDateInPeriod(s.date));
  const expenses = st.expenses.filter((e) => matchesStore(e.storeId) && isDateInPeriod(e.date));
  const revenues = st.revenues.filter((r) => matchesStore(r.storeId) && isDateInPeriod(r.date));
  const products = st.products.filter((p) => matchesStore(p.storeId));
  const purchases = st.purchases.filter((p) => matchesStore(p.storeId) && isDateInPeriod(p.date));
  const ads = st.ads.filter((a) => matchesStore(a.storeId) && isDateInPeriod(a.date));

  let caEncaisse = 0;
  let totalDeliveryFees = 0;
  let totalRemainingSales = 0;
  let cogsRealise = 0;
  let totalProductsSold = 0;

  for (const s of sales) {
    const store = getStore(s.storeId);
    const cur = store?.currency || 'XOF';
    const collected = toDisplay(s.amountCollected, cur);
    const delivery = toDisplay(s.deliveryCost, cur);
    const remaining = collected - delivery;
    const cogs = toDisplay(s.cogs || 0, cur);

    caEncaisse += collected;
    totalDeliveryFees += delivery;
    totalRemainingSales += remaining;
    cogsRealise += cogs;
    totalProductsSold += num(s.productsSold);
  }

  let otherRevenues = 0;
  for (const r of revenues) {
    const store = getStore(r.storeId);
    otherRevenues += toDisplay(r.amount, store?.currency || 'XOF');
  }

  const totalRevenueRealized = round2(caEncaisse + otherRevenues);
  const netSalesAfterDelivery = round2(totalRemainingSales + otherRevenues);

  let totalExpenses = 0;
  let adExpenses = 0;
  let opExpenses = 0;
  const expensesByCategory = {};

  for (const e of expenses) {
    const store = getStore(e.storeId);
    const amt = toDisplay(e.amount, store?.currency || 'XOF');
    totalExpenses += amt;
    if (isAdCategory(e.category)) adExpenses += amt;
    else opExpenses += amt;
    expensesByCategory[e.category] = round2((expensesByCategory[e.category] || 0) + amt);
  }

  // Marge brute = Montant restant après livraison + autres recettes − coût des marchandises
  const grossMargin = round2(netSalesAfterDelivery - cogsRealise);
  const grossMarginPct = div(grossMargin, totalRevenueRealized) * 100;
  const netProfitRealized = round2(grossMargin - totalExpenses);
  const netMarginPct = div(netProfitRealized, totalRevenueRealized) * 100;

  // Valorisation du stock et alertes de rupture
  let stockValue = 0;
  let stockUnits = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  for (const p of products) {
    const store = getStore(p.storeId);
    const cur = store?.currency || 'XOF';
    const unitCost = toDisplay(p.landedCost || p.purchasePrice, cur);
    const qty = num(p.qtyAvailable);
    stockValue += unitCost * qty;
    stockUnits += qty;
    if (qty <= 0) outOfStockCount += 1;
    if (qty <= num(p.alertThreshold)) lowStockCount += 1;
  }

  // Trésorerie disponible (tous comptes)
  const totalTreasury = round2(st.accounts.reduce((acc, a) => acc + toDisplay(a.balance, a.currency || 'XOF'), 0));

  // Agrégat publicitaire (module Ads)
  const adSpendModule = round2(ads.reduce((acc, a) => acc + toDisplay(a.spend, getStore(a.storeId)?.currency || 'XOF'), 0));
  const adRevModule = round2(ads.reduce((acc, a) => acc + toDisplay(a.attributedRevenue, getStore(a.storeId)?.currency || 'XOF'), 0));
  const adSalesModule = ads.reduce((acc, a) => acc + num(a.attributedSales), 0);
  const globalRoas = div(adRevModule, adSpendModule);
  const globalCpa = div(adSpendModule, adSalesModule);

  return {
    caEncaisse: round2(caEncaisse),
    totalDeliveryFees: round2(totalDeliveryFees),
    totalRemainingSales: round2(totalRemainingSales),
    otherRevenues: round2(otherRevenues),
    totalRevenueRealized,
    netSalesAfterDelivery,
    cogsRealise: round2(cogsRealise),
    grossMargin,
    grossMarginPct: round2(grossMarginPct),
    totalExpenses: round2(totalExpenses),
    adExpenses: round2(adExpenses),
    opExpenses: round2(opExpenses),
    netProfitRealized,
    netMarginPct: round2(netMarginPct),
    netProfitEstimated: netProfitRealized,
    totalProductsSold,
    salesReportsCount: sales.length,
    deliveredCount: totalProductsSold,
    pendingCount: 0,
    stockValue: round2(stockValue),
    stockUnits,
    lowStockCount,
    outOfStockCount,
    totalTreasury,
    adSpendModule,
    adRevModule,
    adSalesModule,
    globalRoas: round2(globalRoas),
    globalCpa: round2(globalCpa),
    expensesByCategory,
    filteredSales: sales,
    filteredExpenses: expenses,
    filteredRevenues: revenues,
    filteredProducts: products,
    filteredPurchases: purchases,
    filteredAds: ads,
  };
}

/** Séries chronologiques pour le graphique d'évolution CA / Dépenses / Bénéfice */
export function computeTimeSeries(metrics) {
  const byDate = {};
  const ensure = (d) => {
    if (!byDate[d]) byDate[d] = { ca: 0, delivery: 0, exp: 0, cogs: 0 };
    return byDate[d];
  };

  for (const s of metrics.filteredSales) {
    const cur = getStore(s.storeId)?.currency || 'XOF';
    const slot = ensure(s.date);
    slot.ca += toDisplay(s.amountCollected, cur);
    slot.delivery += toDisplay(s.deliveryCost, cur);
    slot.cogs += toDisplay(s.cogs || 0, cur);
  }
  for (const r of metrics.filteredRevenues) {
    const cur = getStore(r.storeId)?.currency || 'XOF';
    ensure(r.date).ca += toDisplay(r.amount, cur);
  }
  for (const e of metrics.filteredExpenses) {
    const cur = getStore(e.storeId)?.currency || 'XOF';
    ensure(e.date).exp += toDisplay(e.amount, cur);
  }

  const dates = Object.keys(byDate).sort();
  return {
    labels: dates,
    ca: dates.map((d) => round2(byDate[d].ca)),
    expenses: dates.map((d) => round2(byDate[d].exp + byDate[d].delivery)),
    profit: dates.map((d) => round2(byDate[d].ca - byDate[d].delivery - byDate[d].cogs - byDate[d].exp)),
  };
}

/** Performance & Résumé des ventes par boutique */
export function computeStorePerformance() {
  const st = getState();
  return getAllowedStores().map((store) => {
    const sales = (st.sales || []).filter((s) => s.storeId === store.id && isDateInPeriod(s.date));
    const productsSold = sales.reduce((acc, s) => acc + num(s.productsSold), 0);
    const caNative = sales.reduce((acc, s) => acc + num(s.amountCollected), 0);
    const deliveryNative = sales.reduce((acc, s) => acc + num(s.deliveryCost), 0);
    const remainingNative = sales.reduce(
      (acc, s) => acc + (num(s.amountCollected) - num(s.deliveryCost)),
      0
    );
    const cogsNative = sales.reduce((acc, s) => acc + num(s.cogs || 0), 0);

    const otherRevNative = st.revenues
      .filter((r) => r.storeId === store.id && isDateInPeriod(r.date))
      .reduce((s, r) => s + num(r.amount), 0);
    const expNative = st.expenses
      .filter((e) => e.storeId === store.id && isDateInPeriod(e.date))
      .reduce((s, e) => s + num(e.amount), 0);

    const totalRevNative = round2(caNative + otherRevNative);
    const netNative = round2(remainingNative + otherRevNative - cogsNative - expNative);
    const productsCount = st.products.filter((p) => p.storeId === store.id).length;

    return {
      store,
      reportsCount: sales.length,
      productsSold,
      deliveredCount: productsSold,
      productsCount,
      caNative: round2(caNative),
      deliveryNative: round2(deliveryNative),
      remainingNative: round2(remainingNative),
      cogsNative: round2(cogsNative),
      expNative: round2(expNative),
      netNative,
      marginPct: round2(div(netNative, totalRevNative) * 100),
      caDisplay: round2(toDisplay(caNative, store.currency)),
      remainingDisplay: round2(toDisplay(remainingNative, store.currency)),
      netDisplay: round2(toDisplay(netNative, store.currency)),
    };
  });
}

/** Valorisation & performance catalogue produits (basée sur les ventes réelles) */
export function computeProductPerformance(metrics) {
  return metrics.filteredProducts
    .map((p) => {
      const store = getStore(p.storeId);
      const cur = store?.currency || 'XOF';
      const unitMargin = num(p.salePrice) - num(p.landedCost || p.purchasePrice);
      const potentialRev = round2(toDisplay(num(p.salePrice) * num(p.qtyAvailable), cur));
      const productSales = (metrics.filteredSales || []).filter((s) => s.productId === p.id);
      const qtySold = productSales.reduce((acc, s) => acc + num(s.productsSold), 0);
      const revenue = productSales.reduce((acc, s) => acc + toDisplay(s.amountCollected, cur), 0);
      const cogs = round2(toDisplay(num(p.landedCost || p.purchasePrice) * qtySold, cur));

      return {
        product: p,
        store,
        currency: cur,
        qtySold,
        revenue: round2(revenue),
        potentialRev,
        unitMargin: round2(unitMargin),
        cogs,
        marginPct: round2(div(unitMargin, p.salePrice) * 100),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.potentialRev - a.potentialRev);
}

// =========================================================================
// MOTEUR D'OBJECTIFS INTELLIGENTS (Journalier / Hebdomadaire / Mensuel)
// =========================================================================
export function getGoalPeriodRange(period = 'weekly', now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let start = new Date(today);
  let end = new Date(today);
  let periodLabel = '';
  let daysTotal = 1;
  let daysElapsed = 1;
  let daysLeft = 1;
  let timeLeftLabel = '';

  if (period === 'daily') {
    const hoursLeft = Math.max(1, 24 - now.getHours());
    periodLabel = today.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
    daysTotal = 1;
    daysElapsed = Math.max(0.05, Math.min(1, (now.getHours() + now.getMinutes() / 60) / 24));
    daysLeft = 1;
    timeLeftLabel = `${hoursLeft}h restante${hoursLeft > 1 ? 's' : ''}`;
  } else if (period === 'monthly') {
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    end = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    daysTotal = end.getDate();
    daysElapsed = today.getDate();
    daysLeft = Math.max(1, daysTotal - daysElapsed + 1);
    const remainingAfterToday = Math.max(0, daysTotal - daysElapsed);
    periodLabel = today.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    periodLabel = periodLabel.charAt(0).toUpperCase() + periodLabel.slice(1);
    timeLeftLabel =
      remainingAfterToday === 0
        ? 'Dernier jour du mois'
        : `${remainingAfterToday} j restant${remainingAfterToday > 1 ? 's' : ''}`;
  } else {
    // weekly : Lundi -> Dimanche
    const dow = today.getDay(); // 0 = Dimanche, 1 = Lundi ...
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    start = new Date(today);
    start.setDate(today.getDate() + diffToMon);
    end = new Date(start);
    end.setDate(start.getDate() + 6);
    daysTotal = 7;
    daysElapsed = Math.floor((today - start) / 86400000) + 1;
    daysLeft = Math.max(1, 7 - daysElapsed + 1);
    const remainingAfterToday = Math.max(0, 7 - daysElapsed);
    const fmtShort = (d) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
    periodLabel = `${fmtShort(start)} → ${fmtShort(end)}`;
    timeLeftLabel =
      remainingAfterToday === 0
        ? 'Dernier jour de la semaine'
        : `${remainingAfterToday} j restant${remainingAfterToday > 1 ? 's' : ''}`;
  }

  return {
    startStr: toDateStr(start),
    endStr: toDateStr(end),
    periodLabel,
    daysTotal,
    daysElapsed,
    daysLeft,
    timeLeftLabel,
  };
}

/** Calcule la progression temps réel d'un objectif à partir des ventes & commandes Shopify */
export function computeGoalProgress(goal, customState = null, now = new Date()) {
  const st = customState || getState();
  const range = getGoalPeriodRange(goal.period || 'weekly', now);
  const targetCurrency = goal.currency || 'XOF';
  const target = Math.max(1, num(goal.targetAmount));
  const metric = goal.metric || 'revenue';
  const matchesTargetStore = (storeId) => {
    if (!goal.storeId || goal.storeId === 'ALL') return true;
    return storeId === goal.storeId;
  };

  let current = 0;
  let entriesCount = 0;

  if (metric === 'shopify_orders' || metric === 'shopify_revenue') {
    const orders = (st.shopifyOrders || []).filter((o) => {
      if (o.whatsappStatus === 'cancelled') return false;
      const dStr = String(o.orderDate || '').slice(0, 10);
      if (!dStr || dStr < range.startStr || dStr > range.endStr) return false;
      return matchesTargetStore(o.storeId);
    });
    entriesCount = orders.length;
    if (metric === 'shopify_orders') {
      current = orders.length;
    } else {
      for (const o of orders) {
        current += convert(num(o.totalPrice), o.currency || 'XOF', targetCurrency);
      }
    }
  } else {
    const sales = (st.sales || []).filter((s) => {
      if (!s.date || s.date < range.startStr || s.date > range.endStr) return false;
      return matchesTargetStore(s.storeId);
    });
    entriesCount = sales.length;
    for (const s of sales) {
      const store = (st.stores || []).find((x) => x.id === s.storeId);
      const storeCur = store?.currency || 'XOF';
      if (metric === 'revenue') {
        current += convert(num(s.amountCollected), storeCur, targetCurrency);
      } else if (metric === 'net_revenue') {
        current += convert(num(s.amountCollected) - num(s.deliveryCost), storeCur, targetCurrency);
      } else if (metric === 'products_sold') {
        current += num(s.productsSold);
      }
    }
  }

  current = round2(current);
  const progressPct = round2(div(current, target) * 100);
  const clampedPct = Math.max(0, Math.min(100, progressPct));
  const remaining = Math.max(0, round2(target - current));
  const expectedPct = round2((range.daysElapsed / range.daysTotal) * 100);
  const requiredPerDay = remaining > 0 ? round2(remaining / range.daysLeft) : 0;

  let status;
  if (current >= target) {
    status = { id: 'achieved', label: 'Atteint', tone: 'success', color: '#10B981' };
  } else if (progressPct >= expectedPct * 1.05 && progressPct > 0) {
    status = { id: 'ahead', label: 'En avance', tone: 'success', color: '#10B981' };
  } else if (progressPct >= expectedPct * 0.75) {
    status = { id: 'on_track', label: 'En bonne voie', tone: 'primary', color: '#0095F6' };
  } else if (progressPct >= expectedPct * 0.4 || range.daysElapsed <= 1) {
    status = { id: 'behind', label: 'À accélérer', tone: 'warning', color: '#F59E0B' };
  } else {
    status = { id: 'critical', label: 'En retard', tone: 'danger', color: '#EF4444' };
  }

  const store = goal.storeId && goal.storeId !== 'ALL' ? (st.stores || []).find((s) => s.id === goal.storeId) : null;

  return {
    goal,
    store,
    storeName: store ? store.name : 'Toutes les boutiques',
    metric,
    currency: targetCurrency,
    isCurrency: metric === 'revenue' || metric === 'net_revenue' || metric === 'shopify_revenue',
    current,
    target,
    remaining,
    progressPct,
    clampedPct,
    expectedPct,
    requiredPerDay,
    entriesCount,
    status,
    ...range,
  };
}

export function computeAllGoalsProgress(onlyActive = false) {
  const st = getState();
  const list = Array.isArray(st.goals) ? st.goals : [];
  const filtered = onlyActive ? list.filter((g) => g.active !== false) : list;
  return filtered.map((g) => computeGoalProgress(g, st));
}
