// Moteur de calculs financiers, KPI, rentabilité et séries temporelles basé sur les Rapports Journaliers de Vente
import {
  getAllowedStores,
  getState,
  getStore,
  isDateInPeriod,
  matchesStore,
  toDisplay,
} from '../core/store.js';
import { div, num, round2 } from '../core/utils.js';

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
    const remaining = s.remainingAmount !== undefined ? toDisplay(s.remainingAmount, cur) : collected - delivery;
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
      (acc, s) => acc + (s.remainingAmount !== undefined ? num(s.remainingAmount) : num(s.amountCollected) - num(s.deliveryCost)),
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

/** Valorisation & performance catalogue produits (pour rapports & graphiques) */
export function computeProductPerformance(metrics) {
  return metrics.filteredProducts
    .map((p) => {
      const store = getStore(p.storeId);
      const cur = store?.currency || 'XOF';
      const unitMargin = num(p.salePrice) - num(p.landedCost || p.purchasePrice);
      const potentialRev = round2(toDisplay(num(p.salePrice) * num(p.qtyAvailable), cur));
      const adSpend = metrics.filteredAds
        .filter((a) => a.productId === p.id)
        .reduce((s, a) => s + toDisplay(a.spend, cur), 0);
      const adSales = metrics.filteredAds
        .filter((a) => a.productId === p.id)
        .reduce((s, a) => s + num(a.attributedSales), 0);
      const adRev = metrics.filteredAds
        .filter((a) => a.productId === p.id)
        .reduce((s, a) => s + toDisplay(a.attributedRevenue, cur), 0);
      const cogs = round2(toDisplay(num(p.landedCost || p.purchasePrice) * adSales, cur));
      const netAfterAds = round2(adRev - cogs - adSpend);

      return {
        product: p,
        store,
        currency: cur,
        qtySold: adSales,
        revenue: round2(adRev),
        potentialRev,
        unitMargin: round2(unitMargin),
        cogs,
        adSpend: round2(adSpend),
        netAfterAds,
        marginPct: round2(div(unitMargin, p.salePrice) * 100),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.potentialRev - a.potentialRev);
}
