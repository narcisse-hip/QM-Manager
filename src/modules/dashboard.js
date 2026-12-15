// Module Vue d'ensemble (Dashboard) inspiré du Bento Grid Oskool adapté au pilotage financier & multi-boutiques QM Manager
import { Chart, registerables } from 'chart.js';
import { getActiveUser, getDisplayCurrency, getState, notify, ui } from '../core/store.js';
import { esc, fmtDateTime, int, money, pct } from '../core/utils.js';
import { arrowBtn, badge, compactKpiCard, icon, refreshIcons } from '../layout/ui.js';
import {
  computeMetrics,
  computeProductPerformance,
  computeStorePerformance,
  computeTimeSeries,
} from '../services/metrics.js';

Chart.register(...registerables);
const chartInstances = {};
let storeTabFilter = 'ALL';

function destroyCharts() {
  Object.keys(chartInstances).forEach((k) => {
    chartInstances[k]?.destroy();
    delete chartInstances[k];
  });
}

export function renderDashboard(container) {
  destroyCharts();
  const st = getState();
  const user = getActiveUser();
  const m = computeMetrics();
  const cur = getDisplayCurrency();
  const storePerf = computeStorePerformance();
  const prodPerf = computeProductPerformance(m).slice(0, 6);

  // Actions prioritaires (style carte "À suivre" d'Oskool)
  const priorityItems = [
    {
      iconName: 'shopping-bag',
      tone: 'primary',
      title: `Saisir le rapport de vente du jour`,
      sub: `${int(m.salesReportsCount)} rapport(s) • ${int(m.totalProductsSold)} produit(s) vendu(s)`,
      cta: 'Ajouter',
      ctaClass: 'btn-primary',
      target: 'sales',
    },
  ];
  if (m.lowStockCount > 0) {
    priorityItems.push({
      iconName: 'alert-triangle',
      tone: 'warning',
      title: `${int(m.lowStockCount)} alerte(s) de stock faible`,
      sub: `${int(m.outOfStockCount)} produit(s) en rupture totale`,
      cta: 'Réapprovisionner',
      ctaClass: 'btn-outline-primary',
      target: 'stock',
    });
  }
  if (m.totalDeliveryFees > 0) {
    priorityItems.push({
      iconName: 'truck',
      tone: 'info',
      title: `Frais de livraison cumulés`,
      sub: `${money(m.totalDeliveryFees, cur)} déduits sur ${money(m.caEncaisse, cur)} encaissés`,
      cta: 'Voir ventes',
      ctaClass: 'btn-outline-primary',
      target: 'sales',
    });
  }

  // Filtrage de la carte "Mes boutiques" (style "Mes formations" d'Oskool)
  const filteredStores = storePerf.filter((s) => {
    if (storeTabFilter === 'PROFIT') return s.netNative > 0;
    if (storeTabFilter === 'ALERT') return s.netNative <= 0 || s.productsSold === 0;
    return true;
  });

  // Top catégories de dépenses pour les barres de progression
  const expEntries = Object.entries(m.expensesByCategory).sort((a, b) => b[1] - a[1]);
  const topExp = expEntries.slice(0, 3);

  const firstName = (user.name || 'Admin').split(' ')[0];
  const netMarginClamped = Math.max(0, Math.min(100, m.netMarginPct));

  container.innerHTML = `
    <div style="font-size:14.5px;color:var(--text-secondary);font-weight:500">
      Bonjour <strong style="color:var(--text-primary)">${esc(firstName)}</strong>, voici la situation en temps réel de vos boutiques.
    </div>

    <!-- LIGNE 1 : BENTO HERO 3 COLONNES (Style Oskool : Barres | Anneau Progression | À suivre) -->
    <div class="grid-bento-hero">
      <!-- Carte 1 : Chiffre d'affaires & Capsule Chart -->
      <div class="card card-pad" style="display:flex;flex-direction:column;justify-content:space-between">
        <div>
          <div class="bento-head">
            <h3 class="card-title">Montant encaissé</h3>
            ${arrowBtn('data-go="sales"', 'Voir les ventes')}
          </div>
          <div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <span class="font-display num" style="font-size:26px;font-weight:800;color:var(--text-primary)">${money(m.caEncaisse, cur)}</span>
            <span style="font-size:12.5px;color:var(--text-muted)">${int(m.totalProductsSold)} produit(s) vendu(s)</span>
          </div>
        </div>
        <div class="chart-box-sm"><canvas id="chart-ca-bars"></canvas></div>
      </div>

      <!-- Carte 2 : Rentabilité Nette (Anneau circulaire Oskool) -->
      <div class="card card-pad" style="display:flex;flex-direction:column;justify-content:space-between;text-align:center">
        <div class="bento-head" style="text-align:left">
          <h3 class="card-title">Rentabilité nette</h3>
          ${arrowBtn('data-go="reports"', 'Voir le compte de résultat')}
        </div>
        <div class="ring-wrap">
          <canvas id="chart-margin-ring"></canvas>
          <div class="ring-center">
            <div class="font-display num" style="font-size:26px;font-weight:800;color:var(--text-primary)">${pct(m.netMarginPct, 0)}</div>
            <div style="font-size:11.5px;color:var(--text-muted)">de marge nette</div>
          </div>
        </div>
        <div style="font-size:13px;color:var(--text-secondary)">
          Bénéfice net : <strong class="num ${m.netProfitRealized >= 0 ? 'text-success' : 'text-danger'}">${money(m.netProfitRealized, cur, { sign: true })}</strong>
          <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px">Marge brute : ${money(m.grossMargin, cur)} • <span style="white-space:nowrap">ROAS : ${m.globalRoas}x</span></div>
        </div>
      </div>

      <!-- Carte 3 : Actions & Alertes prioritaires (Style "À suivre") -->
      <div class="card card-pad" style="display:flex;flex-direction:column;justify-content:space-between">
        <div>
          <div class="bento-head">
            <h3 class="card-title">Actions prioritaires</h3>
            ${arrowBtn('data-go="sales"', 'Ouvrir les ventes')}
          </div>
          <div>
            ${priorityItems
              .slice(0, 3)
              .map(
                (item) => `
              <div class="list-row">
                <div class="list-row-left">
                  <div class="list-row-icon tone-${item.tone}">${icon(item.iconName)}</div>
                  <div style="min-width:0">
                    <div class="list-row-title">${esc(item.title)}</div>
                    <div class="list-row-sub">${esc(item.sub)}</div>
                  </div>
                </div>
                <button class="btn ${item.ctaClass} btn-sm" data-go="${item.target}" ${item.subTab ? `data-subtab="${item.subTab}"` : ''}>
                  ${esc(item.cta)}
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>

    <!-- LIGNE 2 : 3 CARTES KPI HORIZONTALES ALIGNÉES -->
    <div class="grid-kpi-3">
      ${compactKpiCard({
        label: 'Montant restant (Ventes)',
        value: money(m.totalRemainingSales, cur),
        sub: `Livraison : −${money(m.totalDeliveryFees, cur)}`,
        iconName: 'wallet',
        tone: 'success',
      })}
      ${compactKpiCard({
        label: 'Trésorerie disponible',
        value: money(m.totalTreasury, cur),
        sub: 'Solde consolidé des comptes',
        iconName: 'landmark',
        tone: 'primary',
      })}
      ${compactKpiCard({
        label: 'Dépenses totales',
        value: money(m.totalExpenses, cur),
        sub: `Dont pub : ${money(m.adExpenses, cur)}`,
        iconName: 'receipt',
        tone: 'danger',
      })}
    </div>

    <!-- LIGNE 3 : BENTO 2 COLONNES (Gauche : Dépenses + Activité récente | Droite : Mes boutiques) -->
    <div class="grid-bento-mid">
      <div style="display:flex;flex-direction:column;gap:18px">
        <!-- Carte Dépenses principales -->
        <div class="card card-pad">
          <div class="bento-head">
            <div>
              <h3 class="card-title">Répartition des charges</h3>
              <div class="card-sub">Top catégories sur la période</div>
            </div>
            ${arrowBtn('data-go="finance"', 'Voir les dépenses')}
          </div>
          ${
            topExp.length === 0
              ? `<div style="font-size:13px;color:var(--text-muted);padding:12px 0">Aucune dépense enregistrée sur cette période.</div>`
              : `<div style="display:flex;flex-direction:column;gap:12px">
                  ${topExp
                    .map(([cat, val]) => {
                      const share = m.totalExpenses > 0 ? Math.round((val / m.totalExpenses) * 100) : 0;
                      return `
                      <div>
                        <div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px">
                          <span style="font-weight:600;color:var(--text-primary)">${esc(cat)}</span>
                          <span class="num text-muted"><strong>${money(val, cur)}</strong> (${share}%)</span>
                        </div>
                        <div class="prog-track"><div class="prog-fill" style="width:${share}%"></div></div>
                      </div>
                    `;
                    })
                    .join('')}
                </div>`
          }
        </div>

        <!-- Carte Activité récente (Exact Oskool style) -->
        <div class="card card-pad">
          <div class="bento-head">
            <h3 class="card-title">Activité récente</h3>
            ${arrowBtn('data-go="team"', "Voir le journal d'audit")}
          </div>
          ${
            st.auditLogs.length === 0
              ? `<div style="font-size:13px;color:var(--text-muted);padding:12px 0">Aucune opération récente.</div>`
              : st.auditLogs
                  .slice(0, 4)
                  .map(
                    (log) => `
                <div class="list-row">
                  <div class="list-row-left">
                    <div class="list-row-icon tone-primary">${icon('check-circle-2')}</div>
                    <div style="min-width:0">
                      <div class="list-row-title">${esc(log.action)}${log.detail ? ` — ${esc(log.detail)}` : ''}</div>
                      <div class="list-row-sub">${esc(log.module)} • ${esc(log.user)}</div>
                    </div>
                  </div>
                  <span style="font-size:11.5px;color:var(--text-muted);white-space:nowrap">${fmtDateTime(log.timestamp)}</span>
                </div>
              `
                  )
                  .join('')
          }
        </div>
      </div>

      <!-- Colonne droite : Mes boutiques (Style "Mes formations" d'Oskool) -->
      <div class="card card-pad">
        <div class="bento-head" style="flex-wrap:wrap">
          <h3 class="card-title">Mes boutiques</h3>
          <div class="tabs">
            <button class="tab-btn ${storeTabFilter === 'ALL' ? 'active' : ''}" data-store-tab="ALL">Toutes (${storePerf.length})</button>
            <button class="tab-btn ${storeTabFilter === 'PROFIT' ? 'active' : ''}" data-store-tab="PROFIT">Rentables</button>
            <button class="tab-btn ${storeTabFilter === 'ALERT' ? 'active' : ''}" data-store-tab="ALERT">À optimiser</button>
          </div>
        </div>
        ${
          filteredStores.length === 0
            ? `<div style="font-size:13px;color:var(--text-muted);padding:20px 0;text-align:center">Aucune boutique dans cette catégorie.</div>`
            : filteredStores
                .map(
                  (s) => `
              <div class="list-row">
                <div class="list-row-left">
                  <div style="width:44px;height:44px;border-radius:14px;background:${esc(s.store.color)};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;flex-shrink:0">
                    ${esc(s.store.initials)}
                  </div>
                  <div style="min-width:0">
                    <div class="list-row-title">${esc(s.store.name)} <span class="text-muted" style="font-weight:500">• ${esc(s.store.country)}</span></div>
                    <div class="list-row-sub num">
                      ${int(s.productsSold)} vendu(s) • Encaissé : <strong>${money(s.caNative, s.store.currency)}</strong> • Restant :
                      <strong class="text-success">${money(s.remainingNative, s.store.currency)}</strong>
                    </div>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:8px">
                  ${badge(pct(s.marginPct, 0), s.marginPct >= 20 ? 'success' : s.marginPct >= 0 ? 'warning' : 'danger')}
                  <button class="btn btn-primary btn-sm" data-focus-store="${s.store.id}">Analyser</button>
                </div>
              </div>
            `
                )
                .join('')
        }
      </div>
    </div>

    <!-- LIGNE 4 : GRAPHIQUES ANALYTIQUES COMPLETS -->
    <div class="grid-2">
      <div class="card card-pad">
        <div class="bento-head">
          <div>
            <h3 class="card-title">Évolution CA, Dépenses & Bénéfice</h3>
            <div class="card-sub">Tendance financière consolidée (${cur})</div>
          </div>
          ${badge(cur, 'primary')}
        </div>
        <div class="chart-box"><canvas id="chart-evolution"></canvas></div>
      </div>

      <div class="card card-pad">
        <div class="bento-head">
          <div>
            <h3 class="card-title">Top Produits par Chiffre d'Affaires</h3>
            <div class="card-sub">Contribution des meilleures ventes livrées</div>
          </div>
          ${arrowBtn('data-go="stock"', 'Voir le catalogue')}
        </div>
        <div class="chart-box"><canvas id="chart-products"></canvas></div>
      </div>
    </div>
  `;

  // Interactions Dashboard
  container.querySelectorAll('[data-go]').forEach((el) =>
    el.addEventListener('click', () => {
      ui.view = el.dataset.go;
      if (el.dataset.subtab) ui.subTab[el.dataset.go] = el.dataset.subtab;
      notify();
    })
  );
  container.querySelectorAll('[data-store-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      storeTabFilter = btn.dataset.storeTab;
      renderDashboard(container);
      refreshIcons(container);
    })
  );
  container.querySelectorAll('[data-focus-store]').forEach((btn) =>
    btn.addEventListener('click', () => {
      ui.storeFilter = btn.dataset.focusStore;
      notify();
    })
  );

  mountCharts(m, prodPerf, netMarginClamped);
}

function mountCharts(m, prodPerf, netMarginClamped) {
  const isDark = ui.theme === 'dark';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.05)';
  const tickColor = isDark ? '#94A3B8' : '#7C8B9E';
  const ts = computeTimeSeries(m);

  // 1. Mini barres capsules style Oskool (CA par date)
  const caBarsCtx = document.getElementById('chart-ca-bars');
  if (caBarsCtx) {
    const labels = ts.labels.length ? ts.labels.map((d) => d.slice(5)) : ['—'];
    const values = ts.labels.length ? ts.ca : [0];
    const maxIdx = values.indexOf(Math.max(...values));
    chartInstances.caBars = new Chart(caBarsCtx, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'CA',
            data: values,
            backgroundColor: values.map((_, i) => (i === maxIdx ? '#0099FF' : isDark ? 'rgba(14,165,233,0.35)' : '#BAE6FD')),
            borderRadius: 99,
            borderSkipped: false,
            maxBarThickness: 16,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, border: { display: false }, ticks: { color: tickColor, font: { size: 11 } } },
          y: { display: false, beginAtZero: true },
        },
      },
    });
  }

  // 2. Anneau circulaire Rentabilité Nette style Oskool
  const ringCtx = document.getElementById('chart-margin-ring');
  if (ringCtx) {
    chartInstances.ring = new Chart(ringCtx, {
      type: 'doughnut',
      data: {
        datasets: [
          {
            data: [netMarginClamped, Math.max(0, 100 - netMarginClamped)],
            backgroundColor: [m.netProfitRealized >= 0 ? '#0099FF' : '#EF4444', isDark ? 'rgba(255, 255, 255, 0.09)' : '#EEF2F7'],
            borderWidth: 0,
            borderRadius: 20,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '78%',
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
      },
    });
  }

  // 3. Comparatif clair en barres groupées : CA Encaissé vs Dépenses vs Bénéfice Net
  const evCtx = document.getElementById('chart-evolution');
  if (evCtx) {
    chartInstances.evolution = new Chart(evCtx, {
      type: 'bar',
      data: {
        labels: ts.labels.length ? ts.labels.map((d) => d.slice(5)) : ['Aucune donnée'],
        datasets: [
          {
            label: "CA Encaissé",
            data: ts.labels.length ? ts.ca : [0],
            backgroundColor: '#0099FF',
            borderRadius: 6,
            maxBarThickness: 18,
          },
          {
            label: 'Dépenses & Livr.',
            data: ts.labels.length ? ts.expenses : [0],
            backgroundColor: '#F59E0B',
            borderRadius: 6,
            maxBarThickness: 18,
          },
          {
            label: 'Bénéfice net',
            data: ts.labels.length ? ts.profit : [0],
            backgroundColor: '#10B981',
            borderRadius: 6,
            maxBarThickness: 18,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'start',
            labels: { color: tickColor, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, padding: 14, font: { size: 12, family: 'Inter' } },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { color: tickColor, font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 11 } } },
        },
      },
    });
  }

  // 4. Top Produits par CA
  const prodCtx = document.getElementById('chart-products');
  if (prodCtx) {
    chartInstances.products = new Chart(prodCtx, {
      type: 'bar',
      data: {
        labels: prodPerf.length ? prodPerf.map((p) => p.product.name.slice(0, 22)) : ['Aucun produit'],
        datasets: [
          {
            label: 'CA Livré',
            data: prodPerf.length ? prodPerf.map((p) => p.revenue) : [0],
            backgroundColor: '#0D4EB8',
            borderRadius: 8,
            maxBarThickness: 22,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        plugins: {
          legend: { display: false },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 11 } } },
          y: { grid: { display: false }, ticks: { color: tickColor, font: { size: 11 } } },
        },
      },
    });
  }
}
