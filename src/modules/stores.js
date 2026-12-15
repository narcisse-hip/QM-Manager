// Module Multi-Boutiques : CRUD boutiques + KPI individuels par boutique
import { CURRENCIES } from '../core/constants.js';
import { getStore } from '../core/store.js';
import { esc, int, money, pct } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, openModal, showToast } from '../layout/ui.js';
import { computeStorePerformance } from '../services/metrics.js';
import { deleteStore, saveStore } from '../services/operations.js';

export function renderStores(container) {
  const perfList = computeStorePerformance();

  container.innerHTML = `
    <div class="toolbar">
      <div>
        <h2 class="card-title">Gestion Multi-Boutiques</h2>
        <div class="card-sub">Chaque boutique dispose de ses propres produits, commandes, devises et indicateurs de rentabilité.</div>
      </div>
      <button class="btn btn-primary" id="btn-new-store">${icon('plus')} Nouvelle boutique</button>
    </div>

    ${
      perfList.length === 0
        ? `<div class="card">${emptyState({
            iconName: 'store',
            title: 'Aucune boutique enregistrée',
            subtitle: 'Créez votre première boutique e-commerce pour commencer à suivre vos ventes, stocks et finances.',
            actionHtml: `<button class="btn btn-primary" id="btn-new-store-empty">${icon('plus')} Créer une boutique</button>`,
          })}</div>`
        : `<div class="grid-3">
            ${perfList
              .map(
                ({ store: s, caNative, netNative, marginPct, deliveredCount, productsCount }) => `
              <div class="card card-pad" style="display:flex;flex-direction:column;justify-content:space-between;gap:16px">
                <div>
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px">
                    <div style="display:flex;align-items:center;gap:12px">
                      <div style="width:44px;height:44px;border-radius:12px;background:${esc(s.color)};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex-shrink:0">
                        ${esc(s.initials)}
                      </div>
                      <div>
                        <div style="font-weight:700;font-size:15px">${esc(s.name)}</div>
                        <div style="font-size:12px;color:var(--text-muted)">${esc(s.country)} • Devise : <strong>${esc(s.currency)}</strong></div>
                      </div>
                    </div>
                    <div style="display:flex;gap:4px">
                      <button class="btn btn-ghost btn-icon" data-edit-store="${s.id}" title="Modifier">${icon('pencil')}</button>
                      <button class="btn btn-ghost btn-icon text-danger" data-del-store="${s.id}" title="Supprimer">${icon('trash-2')}</button>
                    </div>
                  </div>
                  <p style="font-size:13px;color:var(--text-secondary);margin:12px 0 0">${esc(s.description || 'Aucune description.')}</p>
                </div>

                <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;padding-top:14px;border-top:1px solid var(--border)">
                  <div>
                    <div style="font-size:11.5px;color:var(--text-muted)">CA Encaissé</div>
                    <div class="num" style="font-weight:700;font-size:14.5px">${money(caNative, s.currency)}</div>
                  </div>
                  <div>
                    <div style="font-size:11.5px;color:var(--text-muted)">Bénéfice Net</div>
                    <div class="num ${netNative >= 0 ? 'text-success' : 'text-danger'}" style="font-weight:700;font-size:14.5px">${money(netNative, s.currency, { sign: true })}</div>
                  </div>
                  <div>
                    <div style="font-size:11.5px;color:var(--text-muted)">Catalogue</div>
                    <div class="num" style="font-weight:600;font-size:13px">${int(productsCount)} produit(s)</div>
                  </div>
                  <div>
                    <div style="font-size:11.5px;color:var(--text-muted)">Livrées / Marge</div>
                    <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
                      <span class="num" style="font-weight:600;font-size:13px">${int(deliveredCount)}</span>
                      ${badge(pct(marginPct), marginPct >= 20 ? 'success' : marginPct >= 0 ? 'warning' : 'danger')}
                    </div>
                  </div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>`
    }
  `;

  container.querySelector('#btn-new-store')?.addEventListener('click', () => openStoreModal());
  container.querySelector('#btn-new-store-empty')?.addEventListener('click', () => openStoreModal());
  container.querySelectorAll('[data-edit-store]').forEach((b) =>
    b.addEventListener('click', () => openStoreModal(b.dataset.editStore))
  );
  container.querySelectorAll('[data-del-store]').forEach((b) =>
    b.addEventListener('click', () => {
      const st = getStore(b.dataset.delStore);
      if (!st) return;
      confirmDialog({
        title: `Supprimer « ${st.name} » ?`,
        message: 'La boutique sera retirée de votre espace. Les écritures historiques existantes resteront consultables dans le journal d’audit.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteStore(st.id);
          showToast('Boutique supprimée', 'warning');
        },
      });
    })
  );
}

function openStoreModal(id = null) {
  const s = id
    ? getStore(id)
    : { name: '', initials: '', color: '#4F46E5', country: 'Togo', currency: 'XOF', description: '' };

  openModal(
    id ? 'Modifier la boutique' : 'Nouvelle boutique',
    `
      <form id="store-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Nom de la boutique *</label>
            <input required name="name" class="input" value="${esc(s.name)}" placeholder="ex: Quality Market" />
          </div>
          <div>
            <label class="field-label">Initiales (2–3 lettres)</label>
            <input name="initials" maxlength="3" class="input" value="${esc(s.initials)}" placeholder="ex: QM" />
          </div>
          <div>
            <label class="field-label">Pays</label>
            <input name="country" class="input" value="${esc(s.country)}" placeholder="ex: Togo" />
          </div>
          <div>
            <label class="field-label">Devise *</label>
            <select name="currency" class="select">
              ${CURRENCIES.map((c) => `<option value="${c.code}" ${s.currency === c.code ? 'selected' : ''}>${c.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Couleur identitaire</label>
            <input type="color" name="color" class="input" style="height:40px;padding:4px;cursor:pointer" value="${esc(s.color)}" />
          </div>
        </div>
        <div>
          <label class="field-label">Description</label>
          <textarea name="description" rows="2" class="textarea" placeholder="Positionnement, niche produits...">${esc(s.description)}</textarea>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">${id ? 'Enregistrer' : 'Créer la boutique'}</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#store-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        saveStore(Object.fromEntries(fd.entries()), id);
        closeModal();
        showToast(id ? 'Boutique mise à jour' : 'Boutique créée', 'success');
      });
    }
  );
}
