// Exports réels CSV, Excel (.xlsx) et PDF (jsPDF + AutoTable)
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { APP_NAME } from '../core/constants.js';
import { getDisplayCurrency, getProduct, getStore, getSupplier } from '../core/store.js';
import { div, money, num, pct, round2, todayStr } from '../core/utils.js';
import { computeProductPerformance, computeStorePerformance } from './metrics.js';

export function buildReportTable(reportType, m) {
  const cur = getDisplayCurrency();
  switch (reportType) {
    case 'financial':
      return {
        title: 'Rapport Financier Consolidé',
        headers: ['Indicateur', 'Montant / Valeur'],
        rows: [
          ['Montant encaissé (Rapports de vente)', money(m.caEncaisse, cur)],
          ['Frais de livraison déduits', money(-m.totalDeliveryFees, cur)],
          ['Montant restant après livraison', money(m.totalRemainingSales, cur)],
          ['Autres recettes / ajustements', money(m.otherRevenues, cur)],
          ['Coût marchandises vendues (COGS)', money(-m.cogsRealise, cur)],
          ['Marge brute', `${money(m.grossMargin, cur)} (${pct(m.grossMarginPct)})`],
          ['Dépenses opérationnelles', money(-m.opExpenses, cur)],
          ['Dépenses publicitaires', money(-m.adExpenses, cur)],
          ['Bénéfice net réalisé', `${money(m.netProfitRealized, cur)} (${pct(m.netMarginPct)})`],
          ['Valeur totale du stock', money(m.stockValue, cur)],
          ['Trésorerie disponible', money(m.totalTreasury, cur)],
        ],
      };

    case 'sales':
      return {
        title: 'Rapport des Ventes Journalières',
        headers: ['Date', 'Boutique', 'Produits vendus', 'Montant encaissé', 'Livraison', 'Montant restant', 'Note'],
        rows: m.filteredSales.map((s) => {
          const st = getStore(s.storeId);
          const c = st?.currency || 'XOF';
          const rem = s.remainingAmount !== undefined ? s.remainingAmount : num(s.amountCollected) - num(s.deliveryCost);
          return [
            s.date,
            st?.name || '—',
            s.productsSold,
            money(s.amountCollected, c),
            money(s.deliveryCost, c),
            money(rem, c),
            s.note || '',
          ];
        }),
      };

    case 'stores':
      return {
        title: 'Rentabilité par Boutique',
        headers: ['Boutique', 'Devise', 'Produits vendus', 'Encaissé', 'Livraison', 'Restant', 'Dépenses', 'Bénéfice Net', 'Marge'],
        rows: computeStorePerformance().map((s) => [
          s.store.name,
          s.store.currency,
          s.productsSold,
          money(s.caNative, s.store.currency),
          money(s.deliveryNative, s.store.currency),
          money(s.remainingNative, s.store.currency),
          money(s.expNative, s.store.currency),
          money(s.netNative, s.store.currency),
          pct(s.marginPct),
        ]),
      };

    case 'products':
      return {
        title: 'Rentabilité par Produit',
        headers: ['Produit', 'SKU', 'Boutique', 'Coût revient', 'Prix vente', 'Marge unit.', 'Marge %'],
        rows: computeProductPerformance(m).map((p) => [
          p.product.name,
          p.product.sku,
          p.store?.name || '—',
          money(p.product.landedCost || p.product.purchasePrice, p.currency),
          money(p.product.salePrice, p.currency),
          money(p.unitMargin, p.currency),
          pct(p.marginPct),
        ]),
      };

    case 'expenses':
      return {
        title: 'Rapport des Dépenses',
        headers: ['Date', 'Boutique', 'Catégorie', 'Paiement', 'Montant', 'Note'],
        rows: m.filteredExpenses.map((e) => {
          const st = getStore(e.storeId);
          return [e.date, st?.name || 'Global', e.category, e.paymentMethod, money(e.amount, st?.currency || 'XOF'), e.note || ''];
        }),
      };

    case 'purchases':
      return {
        title: 'Rapport des Achats & Approvisionnements',
        headers: ['Réf.', 'Date', 'Fournisseur', 'Produit', 'Qté', 'Coût unitaire revient', 'Total', 'Paiement', 'Réception'],
        rows: m.filteredPurchases.map((p) => {
          const st = getStore(p.storeId);
          return [
            p.reference,
            p.date,
            getSupplier(p.supplierId)?.name || '—',
            getProduct(p.productId)?.name || '—',
            p.qty,
            money(p.unitLandedCost, st?.currency || 'XOF'),
            money(p.totalCost, st?.currency || 'XOF'),
            p.paymentStatus,
            p.receiptStatus,
          ];
        }),
      };

    case 'stock':
      return {
        title: 'Rapport des Stocks',
        headers: ['Produit', 'SKU', 'Boutique', 'Coût revient', 'Prix vente', 'Dispo', 'Seuil', 'Valeur stock'],
        rows: m.filteredProducts.map((p) => {
          const st = getStore(p.storeId);
          const c = st?.currency || 'XOF';
          return [
            p.name,
            p.sku,
            st?.name || '—',
            money(p.landedCost, c),
            money(p.salePrice, c),
            p.qtyAvailable,
            p.alertThreshold,
            money(p.landedCost * p.qtyAvailable, c),
          ];
        }),
      };

    case 'ads':
      return {
        title: 'Rapport Publicité & ROAS',
        headers: ['Date', 'Plateforme', 'Campagne', 'Boutique', 'Dépense', 'Ventes', 'CA attribué', 'ROAS', 'Coût / vente'],
        rows: m.filteredAds.map((a) => {
          const st = getStore(a.storeId);
          const c = st?.currency || 'XOF';
          return [
            a.date,
            a.platform,
            a.campaign,
            st?.name || '—',
            money(a.spend, c),
            a.attributedSales,
            money(a.attributedRevenue, c),
            `${round2(div(a.attributedRevenue, a.spend))}x`,
            money(div(a.spend, a.attributedSales), c),
          ];
        }),
      };

    default:
      return { title: 'Rapport', headers: [], rows: [] };
  }
}

export function exportCSV(reportType, m) {
  const { headers, rows } = buildReportTable(reportType, m);
  const all = [headers, ...rows];
  const csv = '\uFEFF' + all.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `qm-manager-${reportType}-${todayStr()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportExcel(reportType, m) {
  const { title, headers, rows } = buildReportTable(reportType, m);
  const ws = XLSX.utils.aoa_to_sheet([[`${APP_NAME} — ${title}`], [`Généré le ${new Date().toLocaleString('fr-FR')}`], [], headers, ...rows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, reportType.slice(0, 31));
  XLSX.writeFile(wb, `qm-manager-${reportType}-${todayStr()}.xlsx`);
}

export function exportPDF(reportType, m) {
  const { title, headers, rows } = buildReportTable(reportType, m);
  const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait' });
  doc.setFontSize(16);
  doc.setTextColor(13, 78, 184);
  doc.text(`${APP_NAME} — ${title}`, 14, 18);
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Généré le ${new Date().toLocaleString('fr-FR')} • Devise d'affichage : ${getDisplayCurrency()}`, 14, 24);
  autoTable(doc, {
    startY: 30,
    head: [headers],
    body: rows,
    styles: { fontSize: 8.5, cellPadding: 3 },
    headStyles: { fillColor: [13, 78, 184], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [243, 246, 250] },
  });
  doc.save(`qm-manager-${reportType}-${todayStr()}.pdf`);
}
