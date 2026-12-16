// Module Achats & Approvisionnements : Fournisseurs, Calcul automatique du coût de revient, Réception stock
import { PAYMENT_STATUSES, RECEIPT_STATUSES } from '../core/constants.js';
import { getDisplayCurrency, getProduct, getState, getStore, getSupplier, notify, toDisplay, ui } from '../core/store.js';
import { div, esc, fmtDate, int, money, num, round2, todayStr } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, showToast } from '../layout/ui.js';
import { computeMetrics } from '../services/metrics.js';
import {
  deletePurchase,
  deleteSupplier,
  markPurchaseReceived,
  savePurchase,
  saveSupplier,
  updatePurchasePayment,
} from '../services/operations.js';

export function renderPurchases(container) {
  const tab = ui.subTab.purchases || 'orders';
  const st = getState();
  const m = computeMetrics();
  const cur = getDisplayCurrency();

  const totalPurchasesVal = m.filteredPurchases.reduce(
    (s, p) => s + toDisplay(p.totalCost, getStore(p.storeId)?.currency || 'XOF'),
    0
  );
  const pendingReceipts = m.filteredPurchases.filter((p) => p.receiptStatus !== 'Reçu').length;

  container.innerHTML = `
    <div class="grid-kpi-3">
      ${kpiCard({ label: 'Total approvisionnements', value: money(totalPurchasesVal, cur), sub: `${int(m.filteredPurchases.length)} commande(s) fournisseur`, iconName: 'ship', tone: 'primary' })}
      ${kpiCard({ label: 'Réceptions en attente', value: int(pendingReceipts), sub: 'Commandes en transit à réceptionner', iconName: 'clock', tone: 'warning' })}
      ${kpiCard({ label: 'Fournisseurs actifs', value: int(st.suppliers.length), sub: 'Partenaires enregistrés', iconName: 'building-2', tone: 'info' })}
    </div>

    <div class="toolbar">
      <div class="tabs">
        <button class="tab-btn ${tab === 'orders' ? 'active' : ''}" data-tab="orders">Commandes fournisseurs (${m.filteredPurchases.length})</button>
        <button class="tab-btn ${tab === 'suppliers' ? 'active' : ''}" data-tab="suppliers">Fournisseurs (${st.suppliers.length})</button>
      </div>
      <div class="toolbar-group">
        <button class="btn btn-secondary" id="btn-new-supplier">${icon('user-plus')} Nouveau fournisseur</button>
        <button class="btn btn-primary" id="btn-new-purchase">${icon('plus')} Nouvel approvisionnement</button>
      </div>
    </div>

    ${tab === 'orders' ? renderPurchasesTable(m.filteredPurchases) : renderSuppliersGrid(st.suppliers)}
  `;

  container.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.subTab.purchases = b.dataset.tab;
      notify();
    })
  );
  container.querySelector('#btn-new-supplier')?.addEventListener('click', () => openSupplierModal());
  container.querySelector('#btn-new-purchase')?.addEventListener('click', () => openPurchaseModal());

  container.querySelectorAll('[data-receive-pur]').forEach((b) =>
    b.addEventListener('click', () => {
      markPurchaseReceived(b.dataset.receivePur);
      showToast('Marchandises réceptionnées : stock et coût de revient mis à jour !', 'success');
    })
  );
  container.querySelectorAll('[data-pay-pur]').forEach((sel) =>
    sel.addEventListener('change', () => {
      updatePurchasePayment(sel.dataset.payPur, sel.value);
      showToast('Statut de paiement mis à jour', 'success');
    })
  );
  container.querySelectorAll('[data-del-pur]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer cet approvisionnement ?',
        message: 'La ligne de commande fournisseur sera supprimée.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deletePurchase(b.dataset.delPur);
          showToast('Approvisionnement supprimé', 'warning');
        },
      });
    })
  );
  container.querySelectorAll('[data-edit-sup]').forEach((b) =>
    b.addEventListener('click', () => openSupplierModal(b.dataset.editSup))
  );
  container.querySelectorAll('[data-del-sup]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer ce fournisseur ?',
        message: 'Le fournisseur sera retiré de votre répertoire.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteSupplier(b.dataset.delSup);
          showToast('Fournisseur supprimé', 'warning');
        },
      });
    })
  );
}

function renderPurchasesTable(purchases) {
  if (!purchases.length) {
    return `<div class="card">${emptyState({
      iconName: 'ship',
      title: 'Aucun approvisionnement sur cette période',
      subtitle: 'Enregistrez vos achats avec frais de transport et douane pour calculer automatiquement le coût de revient unitaire.',
    })}</div>`;
  }
  return `
    <div class="card">
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Réf. & Date</th>
              <th>Fournisseur</th>
              <th>Produit & Qté</th>
              <th class="text-right">Frais annexes</th>
              <th class="text-right">Coût revient unit.</th>
              <th class="text-right">Total achat</th>
              <th>Paiement</th>
              <th>Réception</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${purchases
              .map((p) => {
                const st = getStore(p.storeId);
                const c = st?.currency || 'XOF';
                const sup = getSupplier(p.supplierId);
                const pr = getProduct(p.productId);
                const extras = num(p.shippingCost) + num(p.customsCost) + num(p.otherCost);
                return `
                <tr>
                  <td data-label="Réf. & Date">
                    <div>
                      <div style="font-weight:700">${esc(p.reference)}</div>
                      <div style="font-size:12px;color:var(--text-muted)">${fmtDate(p.date)}</div>
                    </div>
                  </td>
                  <td data-label="Fournisseur">${esc(sup?.name || '—')}</td>
                  <td data-label="Produit">
                    <div>
                      <div style="font-weight:600">${esc(pr?.name || 'Produit')}</div>
                      <div style="font-size:12px;color:var(--text-muted)" class="num">${int(p.qty)} × ${money(p.unitPrice, c)}</div>
                    </div>
                  </td>
                  <td data-label="Frais annexes" class="text-right num text-muted">${money(extras, c)}</td>
                  <td data-label="Coût revient" class="text-right num text-primary" style="font-weight:700">${money(p.unitLandedCost, c)}</td>
                  <td data-label="Total achat" class="text-right num" style="font-weight:700">${money(p.totalCost, c)}</td>
                  <td data-label="Paiement">
                    <select class="select" style="padding:4px 8px;font-size:12px;width:auto" data-pay-pur="${p.id}">
                      ${PAYMENT_STATUSES.map((s) => `<option value="${s}" ${p.paymentStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                  </td>
                  <td data-label="Réception">
                    ${
                      p.receiptStatus === 'Reçu'
                        ? badge('Reçu', 'success')
                        : `<button class="btn btn-success btn-sm" data-receive-pur="${p.id}">Réceptionner</button>`
                    }
                  </td>
                  <td data-label="Actions" class="text-right cell-actions">
                    <button class="btn btn-ghost btn-icon text-danger" data-del-pur="${p.id}" aria-label="Supprimer">${icon('trash-2')}</button>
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

function renderSuppliersGrid(suppliers) {
  if (!suppliers.length) {
    return `<div class="card">${emptyState({ iconName: 'building-2', title: 'Aucun fournisseur', subtitle: 'Ajoutez vos fournisseurs locaux ou internationaux.' })}</div>`;
  }
  return `
    <div class="grid-3">
      ${suppliers
        .map(
          (s) => `
        <div class="card card-pad">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px">
            <div>
              <div style="font-weight:700;font-size:15px">${esc(s.name)}</div>
              <div style="font-size:12px;color:var(--text-muted)">${esc(s.country || '—')}</div>
            </div>
            <div style="display:flex;gap:4px">
              <button class="btn btn-ghost btn-icon" data-edit-sup="${s.id}">${icon('pencil')}</button>
              <button class="btn btn-ghost btn-icon text-danger" data-del-sup="${s.id}">${icon('trash-2')}</button>
            </div>
          </div>
          <div style="margin-top:12px;font-size:13px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px">
            <div><strong>Tél :</strong> ${esc(s.phone || '—')}</div>
            <div><strong>Email :</strong> ${esc(s.email || '—')}</div>
            ${s.notes ? `<div class="text-muted" style="margin-top:4px">${esc(s.notes)}</div>` : ''}
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function openSupplierModal(id = null) {
  const s = id ? getSupplier(id) : { name: '', country: '', phone: '', email: '', notes: '' };
  openModal(
    id ? 'Modifier le fournisseur' : 'Nouveau fournisseur',
    `
      <form id="sup-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Nom / Société *</label>
            <input required name="name" class="input" value="${esc(s.name)}" />
          </div>
          <div>
            <label class="field-label">Pays</label>
            <input name="country" class="input" value="${esc(s.country)}" placeholder="ex: Chine, France, Togo" />
          </div>
          <div>
            <label class="field-label">Téléphone</label>
            <input name="phone" class="input" value="${esc(s.phone)}" />
          </div>
          <div>
            <label class="field-label">Email</label>
            <input type="email" name="email" class="input" value="${esc(s.email)}" />
          </div>
        </div>
        <div>
          <label class="field-label">Notes (délais, conditions...)</label>
          <textarea name="notes" rows="2" class="textarea">${esc(s.notes)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#sup-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveSupplier(Object.fromEntries(new FormData(e.target).entries()), id);
        closeModal();
        showToast('Fournisseur enregistré', 'success');
      });
    }
  );
}

function openPurchaseModal() {
  const st = getState();
  if (!st.products.length) {
    showToast('Créez d’abord au moins un produit.', 'warning');
    return;
  }
  const ref = `ACH-${new Date().getFullYear()}-${String(st.purchases.length + 1).padStart(3, '0')}`;
  openModal(
    'Nouvel approvisionnement',
    `
      <form id="pur-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Référence *</label>
            <input required name="reference" class="input" value="${ref}" />
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
          <div>
            <label class="field-label">Fournisseur</label>
            <select name="supplierId" class="select">
              <option value="">— Fournisseur libre —</option>
              ${st.suppliers.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Produit *</label>
            <select required name="productId" id="pur-prod" class="select">
              ${st.products.map((p) => `<option value="${p.id}" data-store="${p.storeId}" data-price="${p.purchasePrice}">${esc(p.name)} (${esc(getStore(p.storeId)?.name || '')})</option>`).join('')}
            </select>
          </div>
          <input type="hidden" name="storeId" id="pur-store" value="${st.products[0].storeId}" />
          <div>
            <label class="field-label">Quantité commandée *</label>
            <input required type="number" min="1" name="qty" id="pur-qty" class="input" value="20" />
          </div>
          <div>
            <label class="field-label">Prix d'achat unitaire *</label>
            <input required type="number" min="0" step="any" name="unitPrice" id="pur-unit" class="input" value="${st.products[0].purchasePrice}" />
          </div>
          <div>
            <label class="field-label">Frais de transport</label>
            <input type="number" min="0" step="any" name="shippingCost" id="pur-ship" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">Frais de douane</label>
            <input type="number" min="0" step="any" name="customsCost" id="pur-cust" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">Autres frais d'importation</label>
            <input type="number" min="0" step="any" name="otherCost" id="pur-oth" class="input" value="0" />
          </div>
          <div>
            <label class="field-label">Statut paiement</label>
            <select name="paymentStatus" class="select">
              ${PAYMENT_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Statut réception</label>
            <select name="receiptStatus" class="select">
              ${RECEIPT_STATUSES.map((s) => `<option value="${s}">${s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div style="padding:12px 14px;border-radius:10px;background:var(--primary-soft);color:var(--primary-text);font-size:13px;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px">
          <span>Coût total calculé : <strong id="pur-preview-total" class="num">0</strong></span>
          <span>Coût de revient unitaire : <strong id="pur-preview-landed" class="num">0</strong></span>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer l'achat</button>
        </div>
      </form>
    `,
    (root) => {
      const prodSel = root.querySelector('#pur-prod');
      const storeInput = root.querySelector('#pur-store');
      const unitInput = root.querySelector('#pur-unit');

      const updatePreview = () => {
        const qty = Math.max(1, num(root.querySelector('#pur-qty')?.value));
        const unit = num(unitInput?.value);
        const ship = num(root.querySelector('#pur-ship')?.value);
        const cust = num(root.querySelector('#pur-cust')?.value);
        const oth = num(root.querySelector('#pur-oth')?.value);
        const total = round2(qty * unit + ship + cust + oth);
        const landed = round2(div(total, qty));
        const cur = getStore(storeInput?.value)?.currency || 'XOF';
        root.querySelector('#pur-preview-total').textContent = money(total, cur);
        root.querySelector('#pur-preview-landed').textContent = money(landed, cur);
      };

      prodSel?.addEventListener('change', () => {
        const opt = prodSel.options[prodSel.selectedIndex];
        if (opt?.dataset.store) storeInput.value = opt.dataset.store;
        if (opt?.dataset.price) unitInput.value = opt.dataset.price;
        updatePreview();
      });
      ['#pur-qty', '#pur-unit', '#pur-ship', '#pur-cust', '#pur-oth'].forEach((id) =>
        root.querySelector(id)?.addEventListener('input', updatePreview)
      );
      updatePreview();

      root.querySelector('#pur-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        savePurchase(Object.fromEntries(new FormData(e.target).entries()));
        closeModal();
        showToast('Approvisionnement enregistré', 'success');
      });
    }
  );
}
