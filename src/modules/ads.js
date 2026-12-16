// Module Publicité & Rentabilité : ROAS, CPA, Marge après publicité, Comparaison boutiques & produits
import { AD_PLATFORMS } from '../core/constants.js';
import { getDisplayCurrency, getProduct, getState, getStore } from '../core/store.js';
import { div, esc, fmtDate, int, money, num, pct, round2, todayStr } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, showToast } from '../layout/ui.js';
import { computeMetrics } from '../services/metrics.js';
import { deleteAdCampaign, saveAdCampaign } from '../services/operations.js';

export function renderAds(container) {
  const m = computeMetrics();
  const cur = getDisplayCurrency();
  const ads = m.filteredAds;

  const totalMarginAfterAds = ads.reduce((sum, a) => {
    const p = getProduct(a.productId);
    const st = getStore(a.storeId);
    const cogs = p ? num(p.landedCost || p.purchasePrice) * num(a.attributedSales) : 0;
    const net = num(a.attributedRevenue) - cogs - num(a.spend);
    return sum + (st?.currency === cur ? net : net);
  }, 0);

  container.innerHTML = `
    <div class="grid-kpi-4">
      ${kpiCard({ label: 'Investissement pub', value: money(m.adSpendModule, cur), sub: `${int(ads.length)} campagne(s) suivies`, iconName: 'megaphone', tone: 'danger' })}
      ${kpiCard({ label: 'CA attribué pub', value: money(m.adRevModule, cur), sub: `${int(m.adSalesModule)} vente(s) attribuées`, iconName: 'trending-up', tone: 'primary' })}
      ${kpiCard({ label: 'ROAS global', value: `${m.globalRoas}x`, valueClass: m.globalRoas >= 2 ? 'text-success' : 'text-warning', sub: 'Retour sur dépenses publicitaires', iconName: 'target', tone: m.globalRoas >= 2 ? 'success' : 'warning' })}
      ${kpiCard({ label: 'Coût par vente (CPA)', value: money(m.globalCpa, cur), sub: 'Coût publicitaire moyen / commande', iconName: 'calculator', tone: 'info' })}
    </div>

    <div class="toolbar">
      <div>
        <h2 class="card-title">Campagnes Publicitaires & Rentabilité</h2>
        <div class="card-sub">Calcul automatique du ROAS, coût par vente et marge nette après coût produit + publicité.</div>
      </div>
      <button class="btn btn-primary" id="btn-new-ad">${icon('plus')} Nouvelle campagne</button>
    </div>

    ${
      ads.length === 0
        ? `<div class="card">${emptyState({
            iconName: 'target',
            title: 'Aucune campagne publicitaire',
            subtitle: 'Enregistrez vos campagnes Facebook, TikTok ou Google Ads pour mesurer leur rentabilité réelle.',
          })}</div>`
        : `<div class="card">
            <div class="table-wrap">
              <table class="table table-cards">
                <thead>
                  <tr>
                    <th>Date & Plateforme</th>
                    <th>Campagne</th>
                    <th>Boutique / Produit</th>
                    <th class="text-right">Dépensé</th>
                    <th class="text-right">Ventes</th>
                    <th class="text-right">CA attribué</th>
                    <th class="text-right">ROAS</th>
                    <th class="text-right">CPA</th>
                    <th class="text-right">Marge après pub</th>
                    <th class="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${ads
                    .map((a) => {
                      const st = getStore(a.storeId);
                      const pr = getProduct(a.productId);
                      const c = st?.currency || 'XOF';
                      const roas = round2(div(a.attributedRevenue, a.spend));
                      const cpa = round2(div(a.spend, a.attributedSales));
                      const cogs = pr ? num(pr.landedCost || pr.purchasePrice) * num(a.attributedSales) : 0;
                      const marginAfter = round2(num(a.attributedRevenue) - cogs - num(a.spend));
                      const roiPct = round2(div(marginAfter, a.attributedRevenue) * 100);
                      return `
                      <tr>
                        <td data-label="Plateforme">
                          <div>
                            <div style="font-weight:600">${esc(a.platform)}</div>
                            <div style="font-size:12px;color:var(--text-muted)">${fmtDate(a.date)}</div>
                          </div>
                        </td>
                        <td data-label="Campagne" style="font-weight:600">${esc(a.campaign)}</td>
                        <td data-label="Boutique" style="font-size:12.5px">
                          <div>
                            <div>${esc(st?.name || '—')}</div>
                            <div class="text-muted">${esc(pr?.name || 'Général')}</div>
                          </div>
                        </td>
                        <td data-label="Dépensé" class="text-right num text-danger" style="font-weight:600">${money(a.spend, c)}</td>
                        <td data-label="Ventes" class="text-right num">${int(a.attributedSales)}</td>
                        <td data-label="CA attribué" class="text-right num" style="font-weight:600">${money(a.attributedRevenue, c)}</td>
                        <td data-label="ROAS" class="text-right num">${badge(`${roas}x`, roas >= 3 ? 'success' : roas >= 1.5 ? 'warning' : 'danger')}</td>
                        <td data-label="CPA" class="text-right num text-muted">${money(cpa, c)}</td>
                        <td data-label="Marge après pub" class="text-right num ${marginAfter >= 0 ? 'text-success' : 'text-danger'}" style="font-weight:700">
                          <div>
                            ${money(marginAfter, c, { sign: true })}
                            <div style="font-size:11px;font-weight:500" class="text-muted">${pct(roiPct, 0)}</div>
                          </div>
                        </td>
                        <td data-label="Action" class="text-right cell-actions"><button class="btn btn-ghost btn-icon text-danger" data-del-ad="${a.id}" aria-label="Supprimer">${icon('trash-2')}</button></td>
                      </tr>
                    `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>`
    }
  `;

  container.querySelector('#btn-new-ad')?.addEventListener('click', () => openAdModal());
  container.querySelectorAll('[data-del-ad]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer cette campagne ?',
        message: 'La ligne de suivi publicitaire sera supprimée.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteAdCampaign(b.dataset.delAd);
          showToast('Campagne supprimée', 'warning');
        },
      });
    })
  );
}

function openAdModal() {
  const st = getState();
  if (!st.stores.length) {
    showToast('Créez d’abord une boutique.', 'warning');
    return;
  }
  openModal(
    'Nouvelle campagne publicitaire',
    `
      <form id="ad-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Plateforme *</label>
            <select name="platform" class="select">
              ${AD_PLATFORMS.map((p) => `<option value="${p}">${p}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
          <div style="grid-column:span 2">
            <label class="field-label">Nom de la campagne *</label>
            <input required name="campaign" class="input" placeholder="ex: Mixeur USB — Conversion TOF" />
          </div>
          <div>
            <label class="field-label">Boutique *</label>
            <select required name="storeId" class="select">
              ${st.stores.map((s) => `<option value="${s.id}">${esc(s.name)} (${s.currency})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Produit promu</label>
            <select name="productId" class="select">
              <option value="">— Multi-produits —</option>
              ${st.products.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Montant dépensé *</label>
            <input required type="number" min="0" step="any" name="spend" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">Ventes attribuées</label>
            <input type="number" min="0" name="attributedSales" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">CA attribué</label>
            <input type="number" min="0" step="any" name="attributedRevenue" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">Compte (si synchro dépense)</label>
            <select name="accountId" class="select">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer">
          <input type="checkbox" name="syncExpense" value="1" />
          <span>Créer automatiquement la dépense comptable correspondante (évitez si déjà saisie dans Finances)</span>
        </label>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#ad-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const data = Object.fromEntries(fd.entries());
        data.syncExpense = fd.get('syncExpense') === '1';
        saveAdCampaign(data);
        closeModal();
        showToast('Campagne publicitaire enregistrée', 'success');
      });
    }
  );
}
