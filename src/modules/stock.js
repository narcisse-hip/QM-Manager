// Module Produits & Stocks : Catalogue, Alertes rupture, Mouvements, Transferts, Inventaire
import { STOCK_MOVE_TYPES } from '../core/constants.js';
import { getDisplayCurrency, getProduct, getState, getStore, matchesStore, notify, ui } from '../core/store.js';
import { div, esc, fmtDate, int, money, num, pct } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, showToast } from '../layout/ui.js';
import { computeMetrics } from '../services/metrics.js';
import { adjustStock, deleteProduct, saveProduct, transferStock } from '../services/operations.js';

export function renderStock(container) {
  const tab = ui.subTab.stock || 'products';
  const m = computeMetrics();
  const cur = getDisplayCurrency();
  const st = getState();
  const moves = st.stockMoves.filter((mv) => matchesStore(mv.storeId));

  // Calcul du stock vendu par produit (synchronisé avec la période et la boutique filtrées)
  const soldByProduct = {};
  for (const s of m.filteredSales || []) {
    if (s.productId) {
      soldByProduct[s.productId] = (soldByProduct[s.productId] || 0) + num(s.productsSold);
    } else {
      // Si la boutique ne possède qu'un seul produit, on attribue automatiquement la vente à ce produit
      const storeProds = st.products.filter((p) => p.storeId === s.storeId);
      if (storeProds.length === 1) {
        const pid = storeProds[0].id;
        soldByProduct[pid] = (soldByProduct[pid] || 0) + num(s.productsSold);
      }
    }
  }

  container.innerHTML = `
    <div class="grid-kpi-4">
      ${kpiCard({ label: 'Valeur du stock', value: money(m.stockValue, cur), sub: `${int(m.filteredProducts.length)} références actives`, iconName: 'boxes', tone: 'violet' })}
      ${kpiCard({ label: 'Unités disponibles', value: int(m.stockUnits), sub: 'Stock physique actuel en rayon', iconName: 'package-check', tone: 'primary' })}
      ${kpiCard({ label: 'Stock vendu', value: int(m.totalProductsSold), sub: 'Unités écoulées sur la période', iconName: 'shopping-bag', tone: 'success' })}
      ${kpiCard({ label: 'Alerte stock faible', value: int(m.lowStockCount), valueClass: m.lowStockCount > 0 ? 'text-warning' : 'text-success', sub: 'Produits sous le seuil minimal', iconName: 'alert-triangle', tone: 'warning' })}
    </div>

    <div class="toolbar">
      <div class="tabs">
        <button class="tab-btn ${tab === 'products' ? 'active' : ''}" data-tab="products">Catalogue (${m.filteredProducts.length})</button>
        <button class="tab-btn ${tab === 'moves' ? 'active' : ''}" data-tab="moves">Mouvements (${moves.length})</button>
        <button class="tab-btn ${tab === 'inventory' ? 'active' : ''}" data-tab="inventory">Inventaire & Pertes</button>
      </div>
      <div class="toolbar-group">
        <button class="btn btn-secondary" id="btn-transfer-stock">${icon('arrow-left-right')} Transférer</button>
        <button class="btn btn-primary" id="btn-new-product">${icon('plus')} Nouveau produit</button>
      </div>
    </div>

    ${
      tab === 'products'
        ? renderProductsTable(m.filteredProducts, soldByProduct)
        : tab === 'moves'
          ? renderMovesTable(moves)
          : renderInventoryTable(m.filteredProducts)
    }
  `;

  container.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.subTab.stock = b.dataset.tab;
      notify();
    })
  );
  container.querySelector('#btn-new-product')?.addEventListener('click', () => openProductModal());
  container.querySelector('#btn-transfer-stock')?.addEventListener('click', () => openTransferModal());
  container.querySelectorAll('[data-edit-prod]').forEach((b) =>
    b.addEventListener('click', () => openProductModal(b.dataset.editProd))
  );
  container.querySelectorAll('[data-del-prod]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = getProduct(b.dataset.delProd);
      if (!p) return;
      confirmDialog({
        title: `Supprimer « ${p.name} » ?`,
        message: 'Ce produit sera supprimé du catalogue actif.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteProduct(p.id);
          showToast('Produit supprimé', 'warning');
        },
      });
    })
  );
  container.querySelectorAll('[data-adjust-prod]').forEach((b) =>
    b.addEventListener('click', () => openAdjustModal(b.dataset.adjustProd))
  );
}

function renderProductsTable(prods, soldByProduct = {}) {
  if (!prods.length) {
    return `<div class="card">${emptyState({ iconName: 'boxes', title: 'Aucun produit enregistré', subtitle: 'Ajoutez vos produits avec prix d’achat, coût de revient et seuil d’alerte.' })}</div>`;
  }
  return `
    <div class="card">
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Produit & SKU</th>
              <th>Boutique</th>
              <th class="text-right">Coût revient</th>
              <th class="text-right">Prix vente</th>
              <th class="text-right">Marge unit.</th>
              <th class="text-right">Stock dispo</th>
              <th class="text-right">Stock vendu</th>
              <th>État</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${prods
              .map((p) => {
                const st = getStore(p.storeId);
                const c = st?.currency || 'XOF';
                const unitMargin = num(p.salePrice) - num(p.landedCost || p.purchasePrice);
                const marginRate = div(unitMargin, p.salePrice) * 100;
                const qtySold = soldByProduct[p.id] || 0;
                const stateBadge =
                  num(p.qtyAvailable) <= 0
                    ? badge('Rupture', 'danger')
                    : num(p.qtyAvailable) <= num(p.alertThreshold)
                      ? badge('Stock faible', 'warning')
                      : badge('OK', 'success');
                return `
                <tr>
                  <td data-label="Produit">
                    <div>
                      <div style="font-weight:700">${esc(p.name)}</div>
                      <div style="font-size:12px;color:var(--text-muted)">${esc(p.sku)} • ${esc(p.category)}</div>
                    </div>
                  </td>
                  <td data-label="Boutique">${esc(st?.name || '—')}</td>
                  <td data-label="Coût revient" class="text-right num">${money(p.landedCost || p.purchasePrice, c)}</td>
                  <td data-label="Prix vente" class="text-right num" style="font-weight:600">${money(p.salePrice, c)}</td>
                  <td data-label="Marge unit." class="text-right num text-success" style="font-weight:600">${money(unitMargin, c)} <span class="text-muted" style="font-weight:400">(${pct(marginRate, 0)})</span></td>
                  <td data-label="Stock dispo" class="text-right num"><strong>${int(p.qtyAvailable)}</strong></td>
                  <td data-label="Stock vendu" class="text-right num text-primary" style="font-weight:600">${int(qtySold)}</td>
                  <td data-label="État">${stateBadge}</td>
                  <td data-label="Actions" class="text-right cell-actions" style="white-space:nowrap">
                    <button class="btn btn-ghost btn-icon" data-adjust-prod="${p.id}" title="Ajuster stock" aria-label="Ajuster stock">${icon('sliders-horizontal')}</button>
                    <button class="btn btn-ghost btn-icon" data-edit-prod="${p.id}" title="Modifier" aria-label="Modifier">${icon('pencil')}</button>
                    <button class="btn btn-ghost btn-icon text-danger" data-del-prod="${p.id}" title="Supprimer" aria-label="Supprimer">${icon('trash-2')}</button>
                  </td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderMovesTable(moves) {
  if (!moves.length) {
    return `<div class="card">${emptyState({ iconName: 'history', title: 'Aucun mouvement de stock', subtitle: 'Chaque réception, vente livrée, retour, transfert ou ajustement est tracé ici.' })}</div>`;
  }
  return `
    <div class="card">
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Date</th>
              <th>Produit</th>
              <th>Type</th>
              <th class="text-right">Quantité</th>
              <th>Origine → Destination</th>
              <th>Motif</th>
            </tr>
          </thead>
          <tbody>
            ${moves
              .slice(0, 100)
              .map((mv) => {
                const pr = getProduct(mv.productId);
                const pos = num(mv.qty) >= 0;
                return `
                <tr>
                  <td data-label="Date" style="font-size:12.5px">${fmtDate(mv.date)}</td>
                  <td data-label="Produit" style="font-weight:600">${esc(pr?.name || 'Produit')}</td>
                  <td data-label="Type">${badge(mv.type, pos ? 'success' : 'danger')}</td>
                  <td data-label="Quantité" class="text-right num ${pos ? 'text-success' : 'text-danger'}" style="font-weight:700">${pos ? '+' : ''}${int(mv.qty)}</td>
                  <td data-label="Trajet" style="font-size:12.5px">${esc(mv.origin)} → ${esc(mv.destination)}</td>
                  <td data-label="Motif" class="text-muted" style="font-size:12.5px">${esc(mv.reason || '—')}</td>
                </tr>
              `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderInventoryTable(prods) {
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Contrôle d'Inventaire & Déclaration de Pertes</h3>
          <div class="card-sub">Mettez à jour le stock physique réel d'un produit : l'écart est automatiquement journalisé.</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Produit</th>
              <th>Boutique</th>
              <th class="text-right">Stock théorique</th>
              <th class="text-right">Seuil alerte</th>
              <th class="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            ${prods
              .map(
                (p) => `
              <tr>
                <td data-label="Produit"><span><strong>${esc(p.name)}</strong> <span class="text-muted">(${esc(p.sku)})</span></span></td>
                <td data-label="Boutique">${esc(getStore(p.storeId)?.name || '—')}</td>
                <td data-label="Stock théorique" class="text-right num" style="font-weight:700">${int(p.qtyAvailable)}</td>
                <td data-label="Seuil alerte" class="text-right num text-muted">${int(p.alertThreshold)}</td>
                <td data-label="Action" class="text-right cell-actions">
                  <button class="btn btn-secondary btn-sm" data-adjust-prod="${p.id}">Ajuster / Perte</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function openProductModal(id = null) {
  const st = getState();
  if (!st.stores.length) {
    showToast('Créez d’abord une boutique.', 'warning');
    return;
  }
  const p = id
    ? getProduct(id)
    : { storeId: st.stores[0].id, name: '', sku: '', category: 'Général', purchasePrice: 0, landedCost: 0, salePrice: 0, qtyAvailable: 0, qtyReserved: 0, alertThreshold: 5 };

  openModal(
    id ? 'Modifier le produit' : 'Nouveau produit',
    `
      <form id="prod-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Boutique *</label>
            <select required name="storeId" class="select">
              ${st.stores.map((s) => `<option value="${s.id}" ${p.storeId === s.id ? 'selected' : ''}>${esc(s.name)} (${s.currency})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Catégorie</label>
            <input name="category" class="input" value="${esc(p.category)}" placeholder="ex: Tech, Maison" />
          </div>
          <div>
            <label class="field-label">Nom du produit *</label>
            <input required name="name" class="input" value="${esc(p.name)}" />
          </div>
          <div>
            <label class="field-label">SKU / Référence *</label>
            <input required name="sku" class="input" value="${esc(p.sku)}" placeholder="ex: QM-MIX-01" />
          </div>
          <div>
            <label class="field-label">Prix d'achat unitaire *</label>
            <input required type="number" min="0" step="any" name="purchasePrice" class="input" value="${p.purchasePrice}" />
          </div>
          <div>
            <label class="field-label">Coût de revient complet</label>
            <input type="number" min="0" step="any" name="landedCost" class="input" value="${p.landedCost}" />
          </div>
          <div>
            <label class="field-label">Prix de vente *</label>
            <input required type="number" min="0" step="any" name="salePrice" class="input" value="${p.salePrice}" />
          </div>
          <div>
            <label class="field-label">Stock disponible *</label>
            <input required type="number" min="0" name="qtyAvailable" class="input" value="${p.qtyAvailable}" />
          </div>
          <div>
            <label class="field-label">Seuil d'alerte stock faible</label>
            <input type="number" min="0" name="alertThreshold" class="input" value="${p.alertThreshold}" />
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">${id ? 'Enregistrer' : 'Créer le produit'}</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#prod-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveProduct(Object.fromEntries(new FormData(e.target).entries()), id);
        closeModal();
        showToast(id ? 'Produit mis à jour' : 'Produit ajouté', 'success');
      });
    }
  );
}

function openAdjustModal(productId) {
  const p = getProduct(productId);
  if (!p) return;
  openModal(
    `Ajuster le stock — ${p.name}`,
    `
      <form id="adj-form" style="display:flex;flex-direction:column;gap:14px">
        <div style="font-size:13px;color:var(--text-secondary)">Stock théorique actuel : <strong>${int(p.qtyAvailable)}</strong> unités</div>
        <div class="grid-form-2">
          <div>
            <label class="field-label">Nouveau stock physique réel *</label>
            <input required type="number" min="0" name="newQty" class="input" value="${p.qtyAvailable}" />
          </div>
          <div>
            <label class="field-label">Type d'opération</label>
            <select name="type" class="select">
              <option value="${STOCK_MOVE_TYPES.ADJUST}">Ajustement inventaire</option>
              <option value="${STOCK_MOVE_TYPES.LOSS}">Perte / Casse</option>
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Motif</label>
          <input name="reason" class="input" placeholder="ex: Inventaire mensuel, produit endommagé..." />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Valider l'ajustement</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#adj-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target).entries());
        adjustStock({ productId, ...data });
        closeModal();
        showToast('Stock ajusté et mouvement journalisé', 'success');
      });
    }
  );
}

function openTransferModal() {
  const st = getState();
  if (st.stores.length < 2 || !st.products.length) {
    showToast('Il faut au moins 2 boutiques et 1 produit pour effectuer un transfert.', 'warning');
    return;
  }
  openModal(
    'Transfert de stock inter-boutiques',
    `
      <form id="trf-form" style="display:flex;flex-direction:column;gap:14px">
        <div>
          <label class="field-label">Produit source *</label>
          <select required name="productId" class="select">
            ${st.products
              .map((p) => `<option value="${p.id}">${esc(p.name)} — ${esc(getStore(p.storeId)?.name || '')} (Dispo: ${p.qtyAvailable})</option>`)
              .join('')}
          </select>
        </div>
        <div class="grid-form-2">
          <div>
            <label class="field-label">Boutique de destination *</label>
            <select required name="targetStoreId" class="select">
              ${st.stores.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Quantité à transférer *</label>
            <input required type="number" min="1" name="qty" class="input" value="1" />
          </div>
        </div>
        <div>
          <label class="field-label">Note / Motif</label>
          <input name="reason" class="input" placeholder="Rééquilibrage stock..." />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Transférer</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#trf-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          transferStock(Object.fromEntries(new FormData(e.target).entries()));
          closeModal();
          showToast('Transfert de stock effectué', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  );
}
