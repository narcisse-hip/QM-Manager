// Module Ventes : Résumé des ventes par boutique + Rapports journaliers (Date, Boutique, Produits vendus, Montant encaissé, Livraison, Montant restant)
import { getDisplayCurrency, getState, getStore, notify, ui } from '../core/store.js';
import { esc, fmtDate, int, money, num, round2, todayStr } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, showToast } from '../layout/ui.js';
import { computeMetrics, computeStorePerformance } from '../services/metrics.js';
import { deleteSaleReport, saveSaleReport } from '../services/operations.js';

export function renderSales(container) {
  const m = computeMetrics();
  const cur = getDisplayCurrency();
  const storeSummaries = computeStorePerformance();

  let sales = [...m.filteredSales].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (ui.searchQuery) {
    const q = ui.searchQuery.toLowerCase();
    sales = sales.filter((s) => {
      const st = getStore(s.storeId);
      return (
        (s.date || '').toLowerCase().includes(q) ||
        (st?.name || '').toLowerCase().includes(q) ||
        (s.note || '').toLowerCase().includes(q)
      );
    });
  }

  container.innerHTML = `
    <!-- KPI Globaux des Ventes -->
    <div class="grid-kpi-4">
      ${kpiCard({
        label: 'Produits vendus',
        value: int(m.totalProductsSold),
        sub: `Sur ${int(m.salesReportsCount)} rapport(s) journalier(s)`,
        iconName: 'shopping-bag',
        tone: 'primary',
      })}
      ${kpiCard({
        label: 'Montant encaissé',
        value: money(m.caEncaisse, cur),
        sub: 'Recettes brutes totales sur la période',
        iconName: 'banknote',
        tone: 'info',
      })}
      ${kpiCard({
        label: 'Frais de livraison',
        value: money(m.totalDeliveryFees, cur),
        sub: 'Total déduit pour les livraisons',
        iconName: 'truck',
        tone: 'warning',
      })}
      ${kpiCard({
        label: 'Montant restant (Net)',
        value: money(m.totalRemainingSales, cur),
        valueClass: 'text-success',
        sub: 'Encaissé − Livraison (net boutique)',
        iconName: 'wallet',
        tone: 'success',
      })}
    </div>

    <!-- Résumé des ventes par boutique -->
    <div class="card card-pad">
      <div class="bento-head" style="margin-bottom:16px">
        <div>
          <h2 class="card-title">Résumé des Ventes par Boutique</h2>
          <div class="card-sub">Synthèse consolidée sur la période sélectionnée (WhatsApp, COD & ventes directes)</div>
        </div>
        <button class="btn btn-primary" id="btn-new-sale">${icon('plus')} Ajouter un rapport du jour</button>
      </div>

      ${
        storeSummaries.length === 0
          ? emptyState({
              iconName: 'store',
              title: 'Aucune boutique configurée',
              subtitle: 'Créez d’abord une boutique pour enregistrer vos rapports journaliers de vente.',
            })
          : `<div class="grid-kpi-4">
              ${storeSummaries
                .map(
                  (s) => `
                <div style="border:1px solid var(--border);border-radius:16px;padding:16px;background:var(--bg-hover);display:flex;flex-direction:column;gap:12px">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                    <div style="display:flex;align-items:center;gap:10px;min-width:0">
                      <span style="width:36px;height:36px;border-radius:11px;background:${esc(s.store.color)};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;flex-shrink:0">
                        ${esc(s.store.initials)}
                      </span>
                      <div style="min-width:0">
                        <div style="font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.store.name)}</div>
                        <div style="font-size:11.5px;color:var(--text-muted)">${int(s.reportsCount)} jour(s) • ${int(s.productsSold)} vendu(s)</div>
                      </div>
                    </div>
                    ${badge(s.store.currency, 'neutral')}
                  </div>

                  <div style="display:flex;flex-direction:column;gap:6px;padding-top:10px;border-top:1px solid var(--border);font-size:12.5px">
                    <div style="display:flex;justify-content:space-between">
                      <span class="text-muted">Encaissé</span>
                      <strong class="num">${money(s.caNative, s.store.currency)}</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between">
                      <span class="text-muted">Livraison</span>
                      <span class="num text-warning" style="font-weight:600">−${money(s.deliveryNative, s.store.currency)}</span>
                    </div>
                    <div style="display:flex;justify-content:space-between;padding-top:6px;border-top:1px dashed var(--border);font-size:13.5px">
                      <span style="font-weight:600">Montant restant</span>
                      <strong class="num text-success">${money(s.remainingNative, s.store.currency)}</strong>
                    </div>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>`
      }
    </div>

    <!-- Barre de recherche + Journal des rapports journaliers -->
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Rapports Journaliers de Vente (${sales.length})</h3>
          <div class="card-sub">Historique détaillé par journée et par boutique</div>
        </div>
        <div class="toolbar-group">
          <input type="search" id="sales-search" class="input select-compact" placeholder="Rechercher date, boutique, note..." value="${esc(ui.searchQuery)}" />
        </div>
      </div>

      ${
        sales.length === 0
          ? emptyState({
              iconName: 'shopping-bag',
              title: 'Aucun rapport de vente sur cette période',
              subtitle: 'Cliquez sur « Ajouter un rapport du jour » pour enregistrer vos ventes journalières (WhatsApp, livraisons...).',
              actionHtml: `<button class="btn btn-primary" id="btn-new-sale-empty">${icon('plus')} Ajouter un rapport du jour</button>`,
            })
          : `<div class="table-wrap">
              <table class="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Boutique</th>
                    <th class="text-right">Produits vendus</th>
                    <th class="text-right">Montant encaissé</th>
                    <th class="text-right">Livraison</th>
                    <th class="text-right">Montant restant</th>
                    <th>Note</th>
                    <th class="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${sales
                    .map((s) => {
                      const st = getStore(s.storeId);
                      const c = st?.currency || 'XOF';
                      const remaining = s.remainingAmount !== undefined ? s.remainingAmount : num(s.amountCollected) - num(s.deliveryCost);
                      return `
                      <tr>
                        <td style="font-weight:600;white-space:nowrap">${fmtDate(s.date)}</td>
                        <td>
                          <div style="display:flex;align-items:center;gap:8px">
                            <span style="width:26px;height:26px;border-radius:8px;background:${esc(st?.color || '#0099FF')};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:10px;flex-shrink:0">
                              ${esc(st?.initials || '?')}
                            </span>
                            <span style="font-weight:600">${esc(st?.name || 'Boutique')}</span>
                          </div>
                        </td>
                        <td class="text-right num"><strong>${int(s.productsSold)}</strong></td>
                        <td class="text-right num" style="font-weight:600">${money(s.amountCollected, c)}</td>
                        <td class="text-right num text-warning" style="font-weight:600">−${money(s.deliveryCost, c)}</td>
                        <td class="text-right num text-success" style="font-weight:800">${money(remaining, c)}</td>
                        <td class="text-muted" style="font-size:12.5px;max-width:220px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.note || '—')}</td>
                        <td class="text-right" style="white-space:nowrap">
                          <button class="btn btn-ghost btn-icon" data-edit-sale="${s.id}" title="Modifier">${icon('pencil')}</button>
                          <button class="btn btn-ghost btn-icon text-danger" data-del-sale="${s.id}" title="Supprimer">${icon('trash-2')}</button>
                        </td>
                      </tr>
                    `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </div>
  `;

  container.querySelector('#btn-new-sale')?.addEventListener('click', () => openSaleModal());
  container.querySelector('#btn-new-sale-empty')?.addEventListener('click', () => openSaleModal());
  container.querySelector('#sales-search')?.addEventListener('input', (e) => {
    ui.searchQuery = e.target.value;
    notify();
  });
  container.querySelectorAll('[data-edit-sale]').forEach((b) =>
    b.addEventListener('click', () => openSaleModal(b.dataset.editSale))
  );
  container.querySelectorAll('[data-del-sale]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer ce rapport de vente ?',
        message: 'Cette journée de vente sera retirée des calculs de chiffre d’affaires et de bénéfice.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteSaleReport(b.dataset.delSale);
          showToast('Rapport de vente supprimé', 'warning');
        },
      });
    })
  );
}

function openSaleModal(id = null) {
  const st = getState();
  if (!st.stores.length) {
    showToast('Créez d’abord au moins une boutique.', 'warning');
    return;
  }
  const existing = id ? (st.sales || []).find((x) => x.id === id) : null;
  const s = existing || {
    date: todayStr(),
    storeId: ui.storeFilter !== 'ALL' ? ui.storeFilter : st.stores[0].id,
    productsSold: 1,
    amountCollected: 0,
    deliveryCost: 0,
    remainingAmount: 0,
    cogs: 0,
    note: '',
  };

  openModal(
    id ? 'Modifier le rapport de vente' : 'Nouveau rapport de vente du jour',
    `
      <form id="sale-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${esc(s.date)}" />
          </div>
          <div>
            <label class="field-label">Boutique *</label>
            <select required name="storeId" id="sale-store" class="select">
              ${st.stores.map((store) => `<option value="${store.id}" data-cur="${store.currency}" ${s.storeId === store.id ? 'selected' : ''}>${esc(store.name)} (${store.currency})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Nombre de produits vendus *</label>
            <input required type="number" min="0" name="productsSold" class="input" value="${s.productsSold}" />
          </div>
          <div>
            <label class="field-label">Montant encaissé *</label>
            <input required type="number" min="0" step="any" name="amountCollected" id="sale-collected" class="input" value="${s.amountCollected}" />
          </div>
          <div>
            <label class="field-label">Livraison (frais du jour) *</label>
            <input required type="number" min="0" step="any" name="deliveryCost" id="sale-delivery" class="input" value="${s.deliveryCost}" />
          </div>
          <div>
            <label class="field-label">Coût marchandises (optionnel)</label>
            <input type="number" min="0" step="any" name="cogs" class="input" value="${s.cogs || 0}" placeholder="Pour calcul marge brute" />
          </div>
        </div>

        <!-- Aperçu automatique du Montant Restant -->
        <div style="padding:14px 16px;border-radius:14px;background:var(--success-soft);color:var(--success);display:flex;align-items:center;justify-content:space-between;gap:12px">
          <div>
            <div style="font-size:12px;font-weight:600;opacity:0.85">Montant restant calculé automatiquement</div>
            <div style="font-size:11.5px;opacity:0.75">Montant encaissé − Frais de livraison</div>
          </div>
          <div class="font-display num" id="sale-remaining-preview" style="font-size:20px;font-weight:800">0</div>
        </div>

        ${
          !id
            ? `
          <div style="padding:12px 14px;border-radius:12px;background:var(--bg-subtle);display:flex;flex-direction:column;gap:8px">
            <label style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:500;cursor:pointer">
              <input type="checkbox" name="creditTreasury" value="1" id="sale-credit-cb" />
              <span>Créditer automatiquement le montant restant sur un compte de trésorerie</span>
            </label>
            <select name="accountId" id="sale-acc-sel" class="select" style="display:none">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance, a.currency)})</option>`).join('')}
            </select>
          </div>
        `
            : ''
        }

        <div>
          <label class="field-label">Note / Détail (WhatsApp, livreur...)</label>
          <input name="note" class="input" value="${esc(s.note)}" placeholder="ex: Rapport fin de journée WhatsApp Lomé" />
        </div>

        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">${id ? 'Enregistrer' : 'Valider le rapport'}</button>
        </div>
      </form>
    `,
    (root) => {
      const storeSel = root.querySelector('#sale-store');
      const colInput = root.querySelector('#sale-collected');
      const delInput = root.querySelector('#sale-delivery');
      const preview = root.querySelector('#sale-remaining-preview');
      const creditCb = root.querySelector('#sale-credit-cb');
      const accSel = root.querySelector('#sale-acc-sel');

      const updateRemaining = () => {
        const cur = storeSel?.options[storeSel.selectedIndex]?.dataset.cur || 'XOF';
        const rem = round2(num(colInput?.value) - num(delInput?.value));
        if (preview) preview.textContent = money(rem, cur);
      };

      storeSel?.addEventListener('change', updateRemaining);
      colInput?.addEventListener('input', updateRemaining);
      delInput?.addEventListener('input', updateRemaining);
      creditCb?.addEventListener('change', () => {
        if (accSel) accSel.style.display = creditCb.checked ? 'block' : 'none';
      });
      updateRemaining();

      root.querySelector('#sale-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const data = Object.fromEntries(fd.entries());
        data.creditTreasury = fd.get('creditTreasury') === '1';
        saveSaleReport(data, id);
        closeModal();
        showToast(id ? 'Rapport de vente mis à jour' : 'Rapport de vente enregistré', 'success');
      });
    }
  );
}
