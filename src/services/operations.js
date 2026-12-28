// Opérations métier atomiques (Boutiques, Produits, Stocks, Achats, Commandes COD, Finances, Pub, Équipe, Shopify)
import {
  DEFAULT_WA_TEMPLATE,
  DELIVERED,
  LOST_STATUSES,
  PENDING_STATUSES,
  ROLES_CONFIG,
  STOCK_MOVE_TYPES,
} from '../core/constants.js';
import { buildDemoState } from '../core/demoData.js';
import { commit, createEmptyState, getActiveUser, getState, replaceState, ui } from '../core/store.js';
import { convert, div, money, nowIso, num, round2, todayStr, uid } from '../core/utils.js';
import { deleteShopifyOrderFromCloud } from './supabase.js';

// =========================================================================
// 1. SYSTÈME (DÉMO / RÉEL / SAUVEGARDE JSON)
// =========================================================================
export function loadDemoMode() {
  replaceState(buildDemoState(), 'Chargement Démo', 'Jeu de données de démonstration chargé');
}

export function resetRealMode() {
  replaceState(createEmptyState(), 'Mode Réel', 'Réinitialisation en mode réel vierge');
}

export function exportBackupJSON() {
  const blob = new Blob([JSON.stringify(getState(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `qm-manager-backup-${todayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function importBackupJSON(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.stores) || !Array.isArray(parsed.accounts)) {
    throw new Error('Fichier de sauvegarde QM Manager invalide.');
  }
  replaceState(parsed, 'Restauration', 'Sauvegarde JSON importée avec succès');
}

// =========================================================================
// 2. BOUTIQUES
// =========================================================================
export function saveStore(payload, id = null) {
  const data = {
    id: id || uid('st'),
    name: payload.name.trim(),
    initials: (payload.initials?.trim() || payload.name.trim().slice(0, 2)).toUpperCase(),
    country: payload.country?.trim() || '',
    currency: payload.currency || 'XOF',
    color: payload.color || '#4F46E5',
    description: payload.description?.trim() || '',
  };
  commit('Boutiques', id ? 'Modification' : 'Création', `Boutique ${data.name}`, (st) => {
    if (id) {
      const idx = st.stores.findIndex((x) => x.id === id);
      if (idx >= 0) st.stores[idx] = data;
    } else {
      st.stores.push(data);
    }
  });
}

export function deleteStore(id) {
  commit('Boutiques', 'Suppression', `Boutique #${id}`, (st) => {
    st.stores = st.stores.filter((x) => x.id !== id);
  });
}

// =========================================================================
// 3. PRODUITS & STOCKS (MOUVEMENTS, TRANSFERTS, INVENTAIRE)
// =========================================================================
export function saveProduct(payload, id = null) {
  const purchasePrice = round2(num(payload.purchasePrice));
  const landedCost = round2(num(payload.landedCost) || purchasePrice);
  const data = {
    id: id || uid('pr'),
    storeId: payload.storeId,
    name: payload.name.trim(),
    sku: payload.sku.trim().toUpperCase(),
    category: payload.category?.trim() || 'Général',
    purchasePrice,
    landedCost,
    salePrice: round2(num(payload.salePrice)),
    qtyAvailable: Math.max(0, Math.round(num(payload.qtyAvailable))),
    qtyReserved: Math.max(0, Math.round(num(payload.qtyReserved))),
    alertThreshold: Math.max(0, Math.round(num(payload.alertThreshold))),
  };
  commit('Stocks', id ? 'Modification produit' : 'Création produit', `${data.name} (${data.sku})`, (st) => {
    if (id) {
      const idx = st.products.findIndex((x) => x.id === id);
      if (idx >= 0) st.products[idx] = data;
    } else {
      st.products.unshift(data);
      if (data.qtyAvailable > 0) {
        const store = st.stores.find((s) => s.id === data.storeId);
        st.stockMoves.unshift({
          id: uid('sm'),
          date: todayStr(),
          productId: data.id,
          storeId: data.storeId,
          type: STOCK_MOVE_TYPES.INITIAL,
          qty: data.qtyAvailable,
          origin: 'Création fiche',
          destination: store?.name || 'Stock',
          reason: 'Stock initial',
        });
      }
    }
  });
}

export function deleteProduct(id) {
  commit('Stocks', 'Suppression produit', `Produit #${id}`, (st) => {
    st.products = st.products.filter((x) => x.id !== id);
  });
}

export function adjustStock({ productId, newQty, type, reason }) {
  commit('Stocks', 'Ajustement stock', `${reason || type}`, (st) => {
    const p = st.products.find((x) => x.id === productId);
    if (!p) return;
    const target = Math.max(0, Math.round(num(newQty)));
    const delta = target - num(p.qtyAvailable);
    p.qtyAvailable = target;
    const store = st.stores.find((s) => s.id === p.storeId);
    st.stockMoves.unshift({
      id: uid('sm'),
      date: todayStr(),
      productId: p.id,
      storeId: p.storeId,
      type: type || STOCK_MOVE_TYPES.ADJUST,
      qty: delta,
      origin: store?.name || 'Stock',
      destination: store?.name || 'Stock',
      reason: reason?.trim() || 'Ajustement inventaire',
    });
  });
}

export function transferStock({ productId, targetStoreId, qty, reason }) {
  const q = Math.max(1, Math.round(num(qty)));
  commit('Stocks', 'Transfert inter-boutiques', `${q} unités transférées`, (st) => {
    const src = st.products.find((p) => p.id === productId);
    if (!src) throw new Error('Produit source introuvable.');
    if (src.storeId === targetStoreId) throw new Error('La boutique de destination doit être différente.');
    if (num(src.qtyAvailable) < q) throw new Error('Stock disponible insuffisant pour ce transfert.');

    const srcStore = st.stores.find((s) => s.id === src.storeId);
    const dstStore = st.stores.find((s) => s.id === targetStoreId);

    src.qtyAvailable = num(src.qtyAvailable) - q;

    let dst = st.products.find((p) => p.storeId === targetStoreId && p.sku === src.sku);
    if (!dst) {
      dst = { ...src, id: uid('pr'), storeId: targetStoreId, qtyAvailable: 0, qtyReserved: 0 };
      st.products.unshift(dst);
    }
    dst.qtyAvailable = num(dst.qtyAvailable) + q;

    const note = reason?.trim() || `Transfert ${srcStore?.name || ''} → ${dstStore?.name || ''}`;
    st.stockMoves.unshift(
      {
        id: uid('sm'),
        date: todayStr(),
        productId: src.id,
        storeId: src.storeId,
        type: STOCK_MOVE_TYPES.TRANSFER,
        qty: -q,
        origin: srcStore?.name || 'Source',
        destination: dstStore?.name || 'Destination',
        reason: note,
      },
      {
        id: uid('sm'),
        date: todayStr(),
        productId: dst.id,
        storeId: targetStoreId,
        type: STOCK_MOVE_TYPES.TRANSFER,
        qty: q,
        origin: srcStore?.name || 'Source',
        destination: dstStore?.name || 'Destination',
        reason: note,
      }
    );
  });
}

// =========================================================================
// 4. FOURNISSEURS & ACHATS (CALCUL AUTOMATIQUE DU COÛT DE REVIENT)
// =========================================================================
export function saveSupplier(payload, id = null) {
  const data = {
    id: id || uid('sup'),
    name: payload.name.trim(),
    country: payload.country?.trim() || '',
    phone: payload.phone?.trim() || '',
    email: payload.email?.trim() || '',
    notes: payload.notes?.trim() || '',
  };
  commit('Achats', id ? 'Modification fournisseur' : 'Création fournisseur', data.name, (st) => {
    if (id) {
      const idx = st.suppliers.findIndex((s) => s.id === id);
      if (idx >= 0) st.suppliers[idx] = data;
    } else {
      st.suppliers.unshift(data);
    }
  });
}

export function deleteSupplier(id) {
  commit('Achats', 'Suppression fournisseur', `Fournisseur #${id}`, (st) => {
    st.suppliers = st.suppliers.filter((s) => s.id !== id);
  });
}

function applyPurchaseReceipt(st, purchase) {
  const p = st.products.find((x) => x.id === purchase.productId);
  if (!p) return;
  const oldQty = num(p.qtyAvailable);
  const oldCost = num(p.landedCost || p.purchasePrice);
  const newQty = num(purchase.qty);
  const newCost = num(purchase.unitLandedCost);
  // Coût moyen pondéré (CMP)
  const totalUnits = oldQty + newQty;
  p.landedCost = totalUnits > 0 ? round2((oldQty * oldCost + newQty * newCost) / totalUnits) : round2(newCost);
  p.purchasePrice = round2(num(purchase.unitPrice));
  p.qtyAvailable = oldQty + newQty;

  const sup = st.suppliers.find((s) => s.id === purchase.supplierId);
  const store = st.stores.find((s) => s.id === purchase.storeId);
  st.stockMoves.unshift({
    id: uid('sm'),
    date: todayStr(),
    productId: p.id,
    storeId: purchase.storeId,
    type: STOCK_MOVE_TYPES.PURCHASE_IN,
    qty: newQty,
    origin: sup?.name || 'Fournisseur',
    destination: store?.name || 'Stock',
    reason: `Réception ${purchase.reference}`,
  });
}

export function savePurchase(payload) {
  const qty = Math.max(1, Math.round(num(payload.qty)));
  const unitPrice = round2(num(payload.unitPrice));
  const shippingCost = round2(num(payload.shippingCost));
  const customsCost = round2(num(payload.customsCost));
  const otherCost = round2(num(payload.otherCost));
  const totalCost = round2(qty * unitPrice + shippingCost + customsCost + otherCost);
  const unitLandedCost = round2(div(totalCost, qty));

  commit('Achats', 'Nouvel approvisionnement', `${qty} u. — Total ${totalCost}`, (st) => {
    const ref = payload.reference?.trim() || `ACH-${new Date().getFullYear()}-${String(st.purchases.length + 1).padStart(3, '0')}`;
    const purchase = {
      id: uid('pur'),
      reference: ref,
      supplierId: payload.supplierId,
      storeId: payload.storeId,
      productId: payload.productId,
      qty,
      unitPrice,
      shippingCost,
      customsCost,
      otherCost,
      totalCost,
      unitLandedCost,
      paymentStatus: payload.paymentStatus || 'Non payé',
      receiptStatus: payload.receiptStatus || 'En attente',
      date: payload.date || todayStr(),
    };
    st.purchases.unshift(purchase);
    if (purchase.receiptStatus === 'Reçu') {
      applyPurchaseReceipt(st, purchase);
    }
  });
}

export function markPurchaseReceived(purchaseId) {
  commit('Achats', 'Réception stock', `Approvisionnement #${purchaseId}`, (st) => {
    const pur = st.purchases.find((x) => x.id === purchaseId);
    if (!pur || pur.receiptStatus === 'Reçu') return;
    pur.receiptStatus = 'Reçu';
    applyPurchaseReceipt(st, pur);
  });
}

export function updatePurchasePayment(purchaseId, paymentStatus) {
  commit('Achats', 'Statut paiement', `${purchaseId} → ${paymentStatus}`, (st) => {
    const pur = st.purchases.find((x) => x.id === purchaseId);
    if (pur) pur.paymentStatus = paymentStatus;
  });
}

export function deletePurchase(id) {
  commit('Achats', 'Suppression achat', `Achat #${id}`, (st) => {
    st.purchases = st.purchases.filter((x) => x.id !== id);
  });
}

// =========================================================================
// 5. VENTES — RAPPORTS JOURNALIERS PAR BOUTIQUE (SYNCHRONISÉ STOCK & TRÉSORERIE)
// =========================================================================
export function saveSaleReport(payload, id = null) {
  const productsSold = Math.max(0, Math.round(num(payload.productsSold)));
  const amountCollected = round2(num(payload.amountCollected));
  const deliveryCost = round2(num(payload.deliveryCost));
  // Montant net réellement disponible après déduction des frais de livraison
  const remainingAmount = round2(amountCollected - deliveryCost);
  const cogs = round2(num(payload.cogs || 0));
  let productId = payload.productId || '';

  commit('Ventes', id ? 'Modification rapport' : 'Rapport journalier', `${productsSold} produit(s) — Restant ${remainingAmount}`, (st) => {
    if (!Array.isArray(st.sales)) st.sales = [];
    const store = st.stores.find((s) => s.id === payload.storeId);
    const storeCur = store?.currency || 'XOF';

    if (!productId && payload.productId === undefined) {
      const storeProds = st.products.filter((p) => p.storeId === payload.storeId);
      if (storeProds.length === 1) productId = storeProds[0].id;
    }

    const creditEnabled = payload.creditTreasury !== false && Boolean(payload.accountId);
    const targetAcc = creditEnabled ? st.accounts.find((a) => a.id === payload.accountId) : null;
    const creditInAccCur = targetAcc ? round2(convert(remainingAmount, storeCur, targetAcc.currency || 'XOF')) : 0;

    const report = {
      id: id || uid('sal'),
      date: payload.date || todayStr(),
      storeId: payload.storeId,
      productId,
      productsSold,
      amountCollected,
      deliveryCost,
      remainingAmount,
      cogs,
      accountId: targetAcc ? targetAcc.id : '',
      treasuryAmount: targetAcc ? creditInAccCur : 0,
      note: payload.note?.trim() || '',
    };

    if (id) {
      const idx = st.sales.findIndex((x) => x.id === id);
      if (idx >= 0) {
        const prev = st.sales[idx];
        // 1. Stock : restaure l'ancien puis déduit le nouveau
        if (prev.productId && num(prev.productsSold) > 0) {
          const oldProd = st.products.find((p) => p.id === prev.productId);
          if (oldProd) oldProd.qtyAvailable = num(oldProd.qtyAvailable) + num(prev.productsSold);
        }
        if (productId && productsSold > 0) {
          const newProd = st.products.find((p) => p.id === productId);
          if (newProd) {
            newProd.qtyAvailable = Math.max(0, num(newProd.qtyAvailable) - productsSold);
            const delta = prev.productId === productId ? num(prev.productsSold) - productsSold : -productsSold;
            if (delta !== 0) {
              st.stockMoves.unshift({
                id: uid('sm'),
                date: report.date,
                productId: newProd.id,
                storeId: report.storeId,
                type: 'Ajustement vente',
                qty: delta,
                origin: store?.name || 'Stock',
                destination: 'Clients',
                reason: `Modification rapport ventes du ${report.date}`,
              });
            }
          }
        }

        // 2. Trésorerie : annule l'ancien crédit net puis applique le nouveau montant restant (après livraison)
        if (prev.accountId) {
          const oldAcc = st.accounts.find((a) => a.id === prev.accountId);
          if (oldAcc) {
            const oldStoreCur = st.stores.find((s) => s.id === prev.storeId)?.currency || 'XOF';
            const prevNet = round2(num(prev.amountCollected) - num(prev.deliveryCost));
            const oldCredited =
              prev.treasuryAmount !== undefined
                ? num(prev.treasuryAmount)
                : round2(convert(prevNet, oldStoreCur, oldAcc.currency || 'XOF'));
            oldAcc.balance = round2(num(oldAcc.balance) - oldCredited);
          }
        }
        if (targetAcc && creditInAccCur !== 0) {
          targetAcc.balance = round2(num(targetAcc.balance) + creditInAccCur);
          st.treasuryMoves.unshift({
            id: uid('tm'),
            date: report.date,
            type: creditInAccCur >= 0 ? 'Entrée' : 'Sortie',
            accountId: targetAcc.id,
            amount: Math.abs(creditInAccCur),
            note: `Ajustement ventes nettes (après livraison) du ${report.date} — ${store?.name || 'Boutique'}`,
          });
        }

        st.sales[idx] = report;
      }
    } else {
      st.sales.unshift(report);
      // 1. Déduction automatique du stock disponible + mouvement de stock
      if (productId && productsSold > 0) {
        const prod = st.products.find((p) => p.id === productId);
        if (prod) {
          prod.qtyAvailable = Math.max(0, num(prod.qtyAvailable) - productsSold);
          st.stockMoves.unshift({
            id: uid('sm'),
            date: report.date,
            productId: prod.id,
            storeId: report.storeId,
            type: STOCK_MOVE_TYPES.SALE_OUT,
            qty: -productsSold,
            origin: store?.name || 'Stock',
            destination: 'Clients',
            reason: `Rapport ventes du ${report.date}${report.note ? ` — ${report.note}` : ''}`,
          });
        }
      }
      // 2. Crédit automatique en trésorerie du MONTANT RESTANT (Encaissé − Livraison)
      if (targetAcc && creditInAccCur !== 0) {
        targetAcc.balance = round2(num(targetAcc.balance) + creditInAccCur);
        st.treasuryMoves.unshift({
          id: uid('tm'),
          date: report.date,
          type: creditInAccCur >= 0 ? 'Entrée' : 'Sortie',
          accountId: targetAcc.id,
          amount: Math.abs(creditInAccCur),
          note: `Ventes nettes (après livraison) du ${report.date} — ${store?.name || 'Boutique'}`,
        });
      }
    }
  });
}

export function deleteSaleReport(id) {
  commit('Ventes', 'Suppression rapport', `Rapport #${id}`, (st) => {
    const existing = (st.sales || []).find((x) => x.id === id);
    const store = existing ? st.stores.find((s) => s.id === existing.storeId) : null;

    // 1. Réintègre automatiquement le stock disponible si le rapport supprimé était lié à un produit
    if (existing?.productId && num(existing.productsSold) > 0) {
      const prod = st.products.find((p) => p.id === existing.productId);
      if (prod) {
        prod.qtyAvailable = num(prod.qtyAvailable) + num(existing.productsSold);
        st.stockMoves.unshift({
          id: uid('sm'),
          date: todayStr(),
          productId: prod.id,
          storeId: existing.storeId,
          type: STOCK_MOVE_TYPES.RETURN_IN,
          qty: num(existing.productsSold),
          origin: 'Clients',
          destination: store?.name || 'Stock',
          reason: `Annulation rapport ventes du ${existing.date}`,
        });
      }
    }

    // 2. Annule le crédit en trésorerie si ce rapport avait crédité un compte
    if (existing?.accountId) {
      const acc = st.accounts.find((a) => a.id === existing.accountId);
      if (acc) {
        const prevNet = round2(num(existing.amountCollected) - num(existing.deliveryCost));
        const credited =
          existing.treasuryAmount !== undefined
            ? num(existing.treasuryAmount)
            : round2(convert(prevNet, store?.currency || 'XOF', acc.currency || 'XOF'));
        if (credited !== 0) {
          acc.balance = round2(num(acc.balance) - credited);
          st.treasuryMoves.unshift({
            id: uid('tm'),
            date: todayStr(),
            type: 'Sortie',
            accountId: acc.id,
            amount: Math.abs(credited),
            note: `Annulation ventes du ${existing.date} — ${store?.name || 'Boutique'}`,
          });
        }
      }
    }

    st.sales = (st.sales || []).filter((x) => x.id !== id);
  });
}

// =========================================================================
// 5B. (LEGACY) COMMANDES COD
// =========================================================================
function syncOrderStock(st, order, targetStatus) {
  const prod = st.products.find((p) => p.id === order.productId);
  if (!prod) return;
  const qty = num(order.qty);
  const storeName = st.stores.find((s) => s.id === order.storeId)?.name || 'Stock';

  // Libérer la réservation si on quitte un statut en cours
  if (order.stockReserved && !PENDING_STATUSES.includes(targetStatus)) {
    prod.qtyReserved = Math.max(0, num(prod.qtyReserved) - qty);
    order.stockReserved = false;
  }
  // Réserver le stock si on entre dans un statut en cours
  if (!order.stockReserved && PENDING_STATUSES.includes(targetStatus)) {
    prod.qtyReserved = num(prod.qtyReserved) + qty;
    order.stockReserved = true;
  }

  // Déduire le stock disponible uniquement à la livraison effective
  if (targetStatus === DELIVERED && !order.stockDeducted) {
    prod.qtyAvailable = Math.max(0, num(prod.qtyAvailable) - qty);
    order.stockDeducted = true;
    st.stockMoves.unshift({
      id: uid('sm'),
      date: todayStr(),
      productId: prod.id,
      storeId: order.storeId,
      type: STOCK_MOVE_TYPES.SALE_OUT,
      qty: -qty,
      origin: storeName,
      destination: 'Client COD',
      reason: `Commande ${order.orderNumber}`,
    });
  } else if (targetStatus !== DELIVERED && order.stockDeducted) {
    // Retour / annulation après livraison : réintégration en stock
    prod.qtyAvailable = num(prod.qtyAvailable) + qty;
    order.stockDeducted = false;
    st.stockMoves.unshift({
      id: uid('sm'),
      date: todayStr(),
      productId: prod.id,
      storeId: order.storeId,
      type: STOCK_MOVE_TYPES.RETURN_IN,
      qty,
      origin: 'Client COD',
      destination: storeName,
      reason: `Retour / annulation ${order.orderNumber}`,
    });
  }
}

export function saveOrder(payload) {
  const qty = Math.max(1, Math.round(num(payload.qty)));
  const unitPrice = round2(num(payload.unitPrice));
  const status = payload.status || 'Nouvelle commande';

  commit('Commandes COD', 'Création commande', `${payload.orderNumber} (${status})`, (st) => {
    const order = {
      id: uid('ord'),
      orderNumber: payload.orderNumber.trim(),
      storeId: payload.storeId,
      productId: payload.productId,
      qty,
      unitPrice,
      amountToCollect: round2(qty * unitPrice),
      deliveryCost: round2(num(payload.deliveryCost)),
      driver: payload.driver?.trim() || 'Non assigné',
      closer: payload.closer?.trim() || '',
      date: payload.date || todayStr(),
      status,
      stockDeducted: false,
      stockReserved: false,
    };
    st.orders.unshift(order);
    syncOrderStock(st, order, status);
  });
}

export function changeOrderStatus(orderId, newStatus) {
  commit('Commandes COD', 'Changement statut', `Commande #${orderId} → ${newStatus}`, (st) => {
    const order = st.orders.find((o) => o.id === orderId);
    if (!order || order.status === newStatus) return;
    order.status = newStatus;
    syncOrderStock(st, order, newStatus);
  });
}

export function deleteOrder(orderId) {
  commit('Commandes COD', 'Suppression commande', `Commande #${orderId}`, (st) => {
    const order = st.orders.find((o) => o.id === orderId);
    if (order) {
      // Restaure le stock réservé ou déduit si besoin
      syncOrderStock(st, order, LOST_STATUSES[0]);
    }
    st.orders = st.orders.filter((o) => o.id !== orderId);
  });
}

export function saveDriverRemittance({ driver, amount, accountId, date, note }) {
  const amt = round2(num(amount));
  commit('Trésorerie / COD', 'Reversement livreur', `${driver} — ${amt}`, (st) => {
    const acc = st.accounts.find((a) => a.id === accountId);
    if (acc) acc.balance = round2(num(acc.balance) + amt);
    st.driverRemittances.unshift({
      id: uid('rem'),
      driver,
      amount: amt,
      currency: acc?.currency || 'XOF',
      accountId,
      date: date || todayStr(),
      note: note?.trim() || '',
    });
    st.treasuryMoves.unshift({
      id: uid('tm'),
      date: date || todayStr(),
      type: 'Entrée',
      accountId,
      amount: amt,
      note: `Reversement COD — ${driver}`,
    });
  });
}

// =========================================================================
// 6. FINANCES, DÉPENSES, RECETTES & TRÉSORERIE
// =========================================================================
export function saveExpense(payload) {
  const amt = round2(num(payload.amount));
  commit('Finances', 'Ajout dépense', `${payload.customCategory || payload.category} — ${amt}`, (st) => {
    let category = payload.category;
    if (payload.customCategory?.trim()) {
      category = payload.customCategory.trim();
      if (!st.expenseCategories.includes(category)) st.expenseCategories.push(category);
    }
    const storeCur = st.stores.find((s) => s.id === payload.storeId)?.currency || 'XOF';
    const acc = st.accounts.find((a) => a.id === payload.accountId);
    const debitInAccCur = acc ? round2(convert(amt, storeCur, acc.currency || 'XOF')) : amt;
    if (acc) acc.balance = round2(num(acc.balance) - debitInAccCur);

    st.expenses.unshift({
      id: uid('exp'),
      storeId: payload.storeId || 'ALL',
      date: payload.date || todayStr(),
      category,
      amount: amt,
      accountId: payload.accountId || '',
      treasuryAmount: debitInAccCur,
      paymentMethod: acc?.name || 'Espèces',
      note: payload.note?.trim() || '',
    });
    if (acc) {
      st.treasuryMoves.unshift({
        id: uid('tm'),
        date: payload.date || todayStr(),
        type: 'Sortie',
        accountId: acc.id,
        amount: debitInAccCur,
        note: `Dépense : ${category}`,
      });
    }
  });
}

export function deleteExpense(id) {
  commit('Finances', 'Suppression dépense', `Dépense #${id}`, (st) => {
    const exp = st.expenses.find((x) => x.id === id);
    if (exp?.accountId) {
      const acc = st.accounts.find((a) => a.id === exp.accountId);
      if (acc) {
        const storeCur = st.stores.find((s) => s.id === exp.storeId)?.currency || 'XOF';
        const refund =
          exp.treasuryAmount !== undefined
            ? num(exp.treasuryAmount)
            : round2(convert(num(exp.amount), storeCur, acc.currency || 'XOF'));
        acc.balance = round2(num(acc.balance) + refund);
      }
    }
    st.expenses = st.expenses.filter((x) => x.id !== id);
  });
}

export function saveRevenue(payload) {
  let amt = round2(num(payload.amount));
  if (payload.category?.includes('Remboursement') && amt > 0) amt = -amt;
  commit('Finances', 'Recette / Avoir', `${payload.category} — ${amt}`, (st) => {
    const storeCur = st.stores.find((s) => s.id === payload.storeId)?.currency || 'XOF';
    const acc = st.accounts.find((a) => a.id === payload.accountId);
    const deltaInAccCur = acc ? round2(convert(amt, storeCur, acc.currency || 'XOF')) : amt;
    if (acc) acc.balance = round2(num(acc.balance) + deltaInAccCur);
    st.revenues.unshift({
      id: uid('rev'),
      storeId: payload.storeId || 'ALL',
      date: payload.date || todayStr(),
      category: payload.category,
      amount: amt,
      accountId: payload.accountId || '',
      treasuryAmount: deltaInAccCur,
      paymentMethod: acc?.name || 'Espèces',
      note: payload.note?.trim() || '',
    });
    if (acc) {
      st.treasuryMoves.unshift({
        id: uid('tm'),
        date: payload.date || todayStr(),
        type: deltaInAccCur >= 0 ? 'Entrée' : 'Sortie',
        accountId: acc.id,
        amount: Math.abs(deltaInAccCur),
        note: `${payload.category}${payload.note ? ' — ' + payload.note : ''}`,
      });
    }
  });
}

export function deleteRevenue(id) {
  commit('Finances', 'Suppression recette', `Recette #${id}`, (st) => {
    const rev = st.revenues.find((x) => x.id === id);
    if (rev?.accountId) {
      const acc = st.accounts.find((a) => a.id === rev.accountId);
      if (acc) {
        const storeCur = st.stores.find((s) => s.id === rev.storeId)?.currency || 'XOF';
        const prevDelta =
          rev.treasuryAmount !== undefined
            ? num(rev.treasuryAmount)
            : round2(convert(num(rev.amount), storeCur, acc.currency || 'XOF'));
        acc.balance = round2(num(acc.balance) - prevDelta);
      }
    }
    st.revenues = st.revenues.filter((x) => x.id !== id);
  });
}

export function saveAccount(payload, id = null) {
  commit('Trésorerie', id ? 'Modification compte' : 'Nouveau compte', payload.name, (st) => {
    const data = {
      id: id || uid('acc'),
      name: payload.name.trim(),
      type: payload.type,
      currency: payload.currency || 'XOF',
      balance: round2(num(payload.balance)),
    };
    if (id) {
      const idx = st.accounts.findIndex((a) => a.id === id);
      if (idx >= 0) st.accounts[idx] = data;
    } else {
      st.accounts.push(data);
    }
  });
}

export function deleteAccount(id) {
  commit('Trésorerie', 'Suppression compte', `Compte #${id}`, (st) => {
    st.accounts = st.accounts.filter((a) => a.id !== id);
  });
}

export function resetTreasuryToZero() {
  commit('Trésorerie', 'Réinitialisation', 'Tous les soldes de trésorerie remis à 0', (st) => {
    st.accounts.forEach((a) => {
      a.balance = 0;
    });
    st.treasuryMoves = [];
  });
}

export function addTreasuryFunds({ accountId, amount, date, source, note }) {
  const amt = round2(num(amount));
  if (amt <= 0) throw new Error('Le montant doit être strictement positif.');
  commit('Trésorerie', 'Apport de fonds', `${source || 'Apport externe'} — ${amt}`, (st) => {
    const acc = st.accounts.find((a) => a.id === accountId) || st.accounts[0];
    if (!acc) throw new Error('Compte de trésorerie introuvable.');
    acc.balance = round2(num(acc.balance) + amt);
    const label = [source?.trim() || 'Apport de fonds externe', note?.trim()].filter(Boolean).join(' — ');
    st.treasuryMoves.unshift({
      id: uid('tm'),
      date: date || todayStr(),
      type: 'Apport de fonds',
      accountId: acc.id,
      amount: amt,
      note: `${label} (hors rentabilité)`,
    });
  });
}

export function deleteTreasuryFundMove(moveId) {
  commit('Trésorerie', 'Suppression apport', `Mouvement #${moveId}`, (st) => {
    const tm = (st.treasuryMoves || []).find((x) => x.id === moveId);
    if (!tm || tm.type !== 'Apport de fonds') return;
    const acc = st.accounts.find((a) => a.id === tm.accountId) || st.accounts[0];
    if (acc) {
      acc.balance = round2(num(acc.balance) - num(tm.amount));
    }
    st.treasuryMoves = st.treasuryMoves.filter((x) => x.id !== moveId);
  });
}

export function transferBetweenAccounts({ fromId, toId, amount, date, note }) {
  const amt = round2(num(amount));
  if (fromId === toId) throw new Error('Les comptes source et destination doivent être différents.');
  if (amt <= 0) throw new Error('Le montant doit être strictement positif.');
  commit('Trésorerie', 'Transfert', `Transfert de ${amt}`, (st) => {
    const from = st.accounts.find((a) => a.id === fromId);
    const to = st.accounts.find((a) => a.id === toId);
    if (!from || !to) throw new Error('Compte introuvable.');
    const convertedTo = round2(convert(amt, from.currency || 'XOF', to.currency || 'XOF'));
    from.balance = round2(num(from.balance) - amt);
    to.balance = round2(num(to.balance) + convertedTo);
    st.treasuryMoves.unshift({
      id: uid('tm'),
      date: date || todayStr(),
      type: 'Transfert',
      accountId: fromId,
      toAccountId: toId,
      amount: amt,
      note: note?.trim() || `${from.name} → ${to.name}`,
    });
  });
}

// =========================================================================
// 7. OBJECTIFS INTELLIGENTS & RAPPELS
// =========================================================================
export function saveGoal(payload, id = null) {
  const title = (payload.title || '').trim() || 'Objectif de performance';
  const targetAmount = Math.max(1, round2(num(payload.targetAmount)));
  const data = {
    id: id || uid('gol'),
    title,
    metric: payload.metric || 'revenue',
    period: payload.period || 'weekly',
    storeId: payload.storeId || 'ALL',
    targetAmount,
    currency: payload.currency || 'XOF',
    startDate: payload.startDate || todayStr(),
    reminders: {
      morning: Boolean(payload.reminderMorning),
      morningTime: payload.morningTime || '08:00',
      evening: Boolean(payload.reminderEvening),
      eveningTime: payload.eveningTime || '19:00',
    },
    active: payload.active !== false,
    createdAt: payload.createdAt || nowIso(),
  };

  commit('Objectifs', id ? 'Modification objectif' : 'Nouvel objectif', `${title} — Cible ${targetAmount}`, (st) => {
    if (!Array.isArray(st.goals)) st.goals = [];
    if (id) {
      const idx = st.goals.findIndex((g) => g.id === id);
      if (idx >= 0) {
        data.createdAt = st.goals[idx].createdAt || data.createdAt;
        st.goals[idx] = data;
      } else {
        st.goals.unshift(data);
      }
    } else {
      st.goals.unshift(data);
    }
  });
  return data;
}

export function toggleGoal(id) {
  commit('Objectifs', 'Changement statut objectif', `Objectif #${id}`, (st) => {
    if (!Array.isArray(st.goals)) return;
    const g = st.goals.find((x) => x.id === id);
    if (g) g.active = g.active === false;
  });
}

export function deleteGoal(id) {
  commit('Objectifs', 'Suppression objectif', `Objectif #${id}`, (st) => {
    st.goals = (st.goals || []).filter((x) => x.id !== id);
  });
}

// =========================================================================
// 8. ÉQUIPE & PERMISSIONS
// =========================================================================
export function saveTeamMember(payload, id = null) {
  const role = payload.role || 'Gestionnaire';
  const defaultPerms = ROLES_CONFIG[role] || ROLES_CONFIG['Gestionnaire'];
  const perms = payload.permissions || { ...defaultPerms };
  const assignedStores = payload.assignedStores?.length ? payload.assignedStores : ['ALL'];

  commit('Équipe', id ? 'Modification membre' : 'Ajout membre', `${payload.name} (${role})`, (st) => {
    const member = {
      id: id || uid('usr'),
      name: payload.name.trim(),
      email: payload.email.trim(),
      role,
      assignedStores,
      permissions: perms,
    };
    if (id) {
      const idx = st.team.findIndex((u) => u.id === id);
      if (idx >= 0) st.team[idx] = member;
    } else {
      st.team.push(member);
    }
  });
}

export function deleteTeamMember(id) {
  commit('Équipe', 'Suppression membre', `Membre #${id}`, (st) => {
    st.team = st.team.filter((u) => u.id !== id);
  });
}

// =========================================================================
// 9. COMMANDES SHOPIFY MULTI-BOUTIQUES & TRANSFERT WHATSAPP ANTI-DOUBLON
// =========================================================================
function generateWebhookToken() {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeShopDomain(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
}

export function cleanWhatsAppPhone(phone) {
  return String(phone || '').replace(/[^\d]/g, '');
}

export function saveShopifyStore(payload, id = null) {
  const name = String(payload.name || '').trim();
  const shopDomain = normalizeShopDomain(payload.shopDomain);
  if (!name) throw new Error('Le nom de la boutique Shopify est requis.');
  if (!shopDomain) throw new Error('Le domaine Shopify (ex: ma-boutique.myshopify.com) est requis.');

  commit(
    'Shopify',
    id ? 'Modification boutique Shopify' : 'Connexion boutique Shopify',
    `${name} (${shopDomain})`,
    (st) => {
      if (!Array.isArray(st.shopifyStores)) st.shopifyStores = [];
      const existing = id ? st.shopifyStores.find((s) => s.id === id) : null;
      const record = {
        id: id || uid('shs'),
        storeId: payload.storeId || '',
        name,
        shopDomain,
        webhookSecret: String(payload.webhookSecret || '').trim(),
        webhookToken: existing?.webhookToken || payload.webhookToken || generateWebhookToken(),
        whatsappPhone: String(payload.whatsappPhone || '').trim(),
        messageTemplate: String(payload.messageTemplate || '').trim() || DEFAULT_WA_TEMPLATE,
        active: payload.active !== false,
        createdAt: existing?.createdAt || nowIso(),
      };
      if (id) {
        const idx = st.shopifyStores.findIndex((s) => s.id === id);
        if (idx >= 0) st.shopifyStores[idx] = record;
        else st.shopifyStores.unshift(record);
      } else {
        st.shopifyStores.unshift(record);
      }
    }
  );
}

export function toggleShopifyStoreActive(id) {
  const existing = (getState().shopifyStores || []).find((s) => s.id === id);
  if (!existing) return;
  commit(
    'Shopify',
    existing.active ? 'Désactivation boutique Shopify' : 'Activation boutique Shopify',
    existing.name,
    (st) => {
      const target = (st.shopifyStores || []).find((s) => s.id === id);
      if (target) target.active = !target.active;
    }
  );
}

export function deleteShopifyStore(id) {
  const existing = (getState().shopifyStores || []).find((s) => s.id === id);
  commit('Shopify', 'Suppression boutique Shopify', existing?.name || id, (st) => {
    st.shopifyStores = (st.shopifyStores || []).filter((s) => s.id !== id);
  });
}

/** Reçoit une commande Shopify (manuelle ou test) avec protection anti-doublon stricte sur shopifyOrderId */
export function receiveShopifyOrder(payload) {
  const stNow = getState();
  const shopifyOrderId = String(payload.shopifyOrderId || payload.id || Date.now());
  const exists = (stNow.shopifyOrders || []).some(
    (o) => String(o.shopifyOrderId) === shopifyOrderId && (!payload.shopifyStoreId || o.shopifyStoreId === payload.shopifyStoreId)
  );
  if (exists) {
    return { duplicate: true };
  }

  const orderNumber = String(payload.orderNumber || `#${shopifyOrderId.slice(-4)}`);
  const items = Array.isArray(payload.items) && payload.items.length
    ? payload.items
    : [{ title: payload.itemTitle || 'Article Shopify', variant: '', qty: Math.max(1, num(payload.qty) || 1), price: num(payload.totalPrice), sku: '' }];

  const order = {
    id: uid('sho'),
    shopifyStoreId: payload.shopifyStoreId || '',
    storeId: payload.storeId || '',
    shopDomain: normalizeShopDomain(payload.shopDomain),
    shopifyOrderId,
    orderNumber,
    customerName: String(payload.customerName || 'Client Shopify').trim(),
    customerPhone: String(payload.customerPhone || '').trim(),
    customerEmail: String(payload.customerEmail || '').trim(),
    shippingAddress: String(payload.shippingAddress || '').trim(),
    shippingCity: String(payload.shippingCity || '').trim(),
    items,
    totalPrice: round2(num(payload.totalPrice)),
    currency: String(payload.currency || 'XOF').toUpperCase(),
    financialStatus: String(payload.financialStatus || 'pending'),
    note: String(payload.note || '').trim(),
    orderDate: payload.orderDate || nowIso(),
    whatsappStatus: 'pending',
    whatsappSentAt: null,
    whatsappSentBy: '',
    whatsappSentCount: 0,
  };

  commit('Shopify', 'Nouvelle commande Shopify', `${order.orderNumber} — ${order.customerName}`, (st) => {
    if (!Array.isArray(st.shopifyOrders)) st.shopifyOrders = [];
    st.shopifyOrders.unshift(order);
  });
  return { duplicate: false, order };
}

/** Formate le message WhatsApp prêt à transférer en 1 clic */
export function buildWhatsAppOrderMessage(order, shopifyStore = null) {
  const st = getState();
  const linkedStore =
    shopifyStore ||
    (st.shopifyStores || []).find((s) => s.id === order.shopifyStoreId || (order.shopDomain && s.shopDomain === order.shopDomain)) ||
    null;
  const qmStore =
    (st.stores || []).find((s) => s.id === (order.storeId || linkedStore?.storeId)) || null;

  const storeLabel = linkedStore?.name || qmStore?.name || order.shopDomain || 'Boutique Shopify';
  const itemsArr = Array.isArray(order.items) && order.items.length ? order.items : [];
  const totalQty = itemsArr.reduce((sum, it) => sum + Math.max(1, num(it.qty) || 1), 0) || 1;
  const itemsText = itemsArr
    .map((it) => {
      const variant = it.variant ? ` (${it.variant})` : '';
      const price = num(it.price) > 0 ? ` — ${money(num(it.price) * Math.max(1, num(it.qty) || 1), order.currency || 'XOF')}` : '';
      return `• ${Math.max(1, num(it.qty) || 1)}× ${it.title || 'Article'}${variant}${price}`;
    })
    .join('\n') || '• 1× Article';

  const template = linkedStore?.messageTemplate || DEFAULT_WA_TEMPLATE;
  return template
    .replace(/\{order_number\}/g, order.orderNumber || '#0000')
    .replace(/\{store\}/g, storeLabel)
    .replace(/\{customer\}/g, order.customerName || 'Client')
    .replace(/\{phone\}/g, order.customerPhone || 'Non renseigné')
    .replace(/\{address\}/g, order.shippingAddress || 'Non renseignée')
    .replace(/\{city\}/g, order.shippingCity || 'Non renseignée')
    .replace(/\{items\}/g, itemsText)
    .replace(/\{qty\}/g, String(totalQty))
    .replace(/\{quantity\}/g, String(totalQty))
    .replace(/\{total\}/g, money(num(order.totalPrice), order.currency || 'XOF'))
    .replace(/\{note\}/g, order.note || 'Aucune');
}

/** Construit le lien officiel wa.me sans API WhatsApp Business */
export function buildWhatsAppUrl(phone, message) {
  const digits = cleanWhatsAppPhone(phone);
  const encoded = encodeURIComponent(message || '');
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/** Marque une commande comme transférée sur WhatsApp avec horodatage, auteur et compteur anti-doublon */
export function markShopifyOrderWhatsAppSent(orderId) {
  const actor = ui.authUser?.name || getActiveUser()?.name || 'Équipe';
  const existing = (getState().shopifyOrders || []).find((o) => o.id === orderId);
  if (!existing) return null;

  const nextCount = num(existing.whatsappSentCount) + 1;
  commit(
    'Shopify',
    nextCount > 1 ? 'Renvoi WhatsApp (confirmation anti-doublon)' : 'Transfert WhatsApp',
    `${existing.orderNumber} (${existing.customerName}) — par ${actor} (×${nextCount})`,
    (st) => {
      const target = (st.shopifyOrders || []).find((o) => o.id === orderId);
      if (!target) return;
      target.whatsappStatus = target.whatsappStatus === 'confirmed' ? 'confirmed' : 'sent';
      target.whatsappSentAt = nowIso();
      target.whatsappSentBy = actor;
      target.whatsappSentCount = nextCount;
    }
  );
  return (getState().shopifyOrders || []).find((o) => o.id === orderId);
}

export function updateShopifyOrderStatus(orderId, status) {
  const existing = (getState().shopifyOrders || []).find((o) => o.id === orderId);
  if (!existing) return;
  commit('Shopify', 'Changement statut commande Shopify', `${existing.orderNumber} → ${status}`, (st) => {
    const target = (st.shopifyOrders || []).find((o) => o.id === orderId);
    if (!target) return;
    target.whatsappStatus = status;
    if (status === 'pending') {
      target.whatsappSentAt = null;
      target.whatsappSentBy = '';
      target.whatsappSentCount = 0;
    }
  });
}

export function deleteShopifyOrder(orderId) {
  const existing = (getState().shopifyOrders || []).find((o) => o.id === orderId);
  commit('Shopify', 'Suppression commande Shopify', existing?.orderNumber || orderId, (st) => {
    st.shopifyOrders = (st.shopifyOrders || []).filter((o) => o.id !== orderId);
  });
  if (ui.authUser?.id) {
    deleteShopifyOrderFromCloud(ui.authUser.id, orderId);
  }
}
