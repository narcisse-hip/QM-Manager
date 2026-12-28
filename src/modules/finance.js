// Module Comptabilité, Finances & Trésorerie : Compte de Résultat, Dépenses, Recettes, Comptes & Transferts
import { ACCOUNT_TYPES, CURRENCIES } from '../core/constants.js';
import { getAccount, getDisplayCurrency, getState, getStore, notify, ui } from '../core/store.js';
import { esc, fmtDate, money, num, pct, todayStr } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, showToast } from '../layout/ui.js';
import { computeMetrics } from '../services/metrics.js';
import {
  addTreasuryFunds,
  deleteAccount,
  deleteExpense,
  deleteRevenue,
  deleteTreasuryFundMove,
  resetTreasuryToZero,
  saveAccount,
  saveExpense,
  saveRevenue,
  transferBetweenAccounts,
} from '../services/operations.js';

export function renderFinance(container) {
  const tab = ui.subTab.finance || 'pnl';
  const m = computeMetrics();
  const cur = getDisplayCurrency();
  const st = getState();

  container.innerHTML = `
    <div class="grid-kpi-4">
      ${kpiCard({ label: 'Revenu total réalisé', value: money(m.totalRevenueRealized, cur), sub: `CA livré + autres recettes`, iconName: 'arrow-down-left', tone: 'primary' })}
      ${kpiCard({ label: 'Total dépenses', value: money(m.totalExpenses, cur), sub: `Opérationnel : ${money(m.opExpenses, cur)} • Pub : ${money(m.adExpenses, cur)}`, iconName: 'arrow-up-right', tone: 'danger' })}
      ${kpiCard({ label: 'Bénéfice net réalisé', value: money(m.netProfitRealized, cur, { sign: true }), valueClass: m.netProfitRealized >= 0 ? 'text-success' : 'text-danger', sub: `Marge nette : ${pct(m.netMarginPct)}`, iconName: 'trending-up', tone: m.netProfitRealized >= 0 ? 'success' : 'danger' })}
      ${kpiCard({ label: 'Trésorerie disponible', value: money(m.totalTreasury, cur), sub: 'Banque Principale (compte unique)', iconName: 'landmark', tone: 'info' })}
    </div>

    <div class="toolbar">
      <div class="tabs">
        <button class="tab-btn ${tab === 'pnl' ? 'active' : ''}" data-tab="pnl">Compte de Résultat</button>
        <button class="tab-btn ${tab === 'expenses' ? 'active' : ''}" data-tab="expenses">Dépenses (${m.filteredExpenses.length})</button>
        <button class="tab-btn ${tab === 'revenues' ? 'active' : ''}" data-tab="revenues">Autres Recettes (${m.filteredRevenues.length})</button>
        <button class="tab-btn ${tab === 'treasury' ? 'active' : ''}" data-tab="treasury">Trésorerie</button>
      </div>
      <div class="toolbar-group">
        <button class="btn btn-secondary" id="btn-add-funds-top" title="Injecter des fonds externes sans impacter la rentabilité">${icon('wallet')} Apport trésorerie</button>
        <button class="btn btn-secondary" id="btn-new-revenue">${icon('plus-circle')} Recette / Avoir</button>
        <button class="btn btn-primary" id="btn-new-expense">${icon('minus-circle')} Nouvelle dépense</button>
      </div>
    </div>

    ${
      tab === 'pnl'
        ? renderPnL(m, cur)
        : tab === 'expenses'
          ? renderExpensesTable(m.filteredExpenses)
          : tab === 'revenues'
            ? renderRevenuesTable(m.filteredRevenues)
            : renderTreasury(st)
    }
  `;

  container.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.subTab.finance = b.dataset.tab;
      notify();
    })
  );
  container.querySelector('#btn-new-expense')?.addEventListener('click', () => openExpenseModal());
  container.querySelector('#btn-new-revenue')?.addEventListener('click', () => openRevenueModal());
  container.querySelector('#btn-add-funds-top')?.addEventListener('click', () => openAddFundsModal());
  container.querySelector('#btn-add-funds')?.addEventListener('click', () => openAddFundsModal());
  container.querySelector('#btn-new-account')?.addEventListener('click', () => openAccountModal());
  container.querySelector('#btn-transfer-acc')?.addEventListener('click', () => openTransferAccountModal());
  container.querySelector('#btn-reset-treasury')?.addEventListener('click', () => {
    confirmDialog({
      title: 'Remettre toute la trésorerie à 0 ?',
      message: 'Tous vos comptes de trésorerie seront remis à <strong>0</strong> et l’historique des mouvements de trésorerie sera vidé. Vos ventes et dépenses resteront intactes.',
      confirmLabel: 'Remettre à 0',
      danger: true,
      onConfirm: () => {
        resetTreasuryToZero();
        showToast('Soldes de trésorerie remis à 0', 'success');
      },
    });
  });
  container.querySelectorAll('[data-edit-acc]').forEach((b) =>
    b.addEventListener('click', () => openAccountModal(b.dataset.editAcc))
  );
  container.querySelectorAll('[data-del-acc]').forEach((b) =>
    b.addEventListener('click', () => {
      const acc = getAccount(b.dataset.delAcc);
      if (!acc) return;
      confirmDialog({
        title: `Supprimer le compte « ${acc.name} » ?`,
        message: 'Ce compte de trésorerie sera supprimé de votre espace.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteAccount(acc.id);
          showToast('Compte supprimé', 'warning');
        },
      });
    })
  );
  container.querySelectorAll('[data-del-fund]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer cet apport de fonds ?',
        message: 'Le montant sera automatiquement déduit de votre solde de trésorerie.',
        confirmLabel: 'Supprimer',
        danger: true,
        onConfirm: () => {
          deleteTreasuryFundMove(b.dataset.delFund);
          showToast('Apport de fonds supprimé', 'warning');
        },
      });
    })
  );

  container.querySelectorAll('[data-del-exp]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer cette dépense ?',
        message: 'Le montant sera recrédité sur le compte de trésorerie associé si applicable.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteExpense(b.dataset.delExp);
          showToast('Dépense supprimée', 'warning');
        },
      });
    })
  );
  container.querySelectorAll('[data-del-rev]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer cette recette ?',
        message: 'Le solde du compte associé sera automatiquement réajusté.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteRevenue(b.dataset.delRev);
          showToast('Recette supprimée', 'warning');
        },
      });
    })
  );
}

function renderPnL(m, cur) {
  const row = (label, value, { bold = false, cls = '', bg = false } = {}) => `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:${bg ? '14px 16px' : '12px 4px'};border-bottom:1px solid var(--border);${bg ? 'background:var(--bg-subtle);border-radius:10px;border-bottom:0;margin:6px 0;' : ''}${bold ? 'font-weight:700;font-size:15px;' : 'font-size:13.5px;'}">
      <span>${label}</span>
      <span class="num ${cls}">${money(value, cur, { sign: value < 0 })}</span>
    </div>
  `;
  return `
    <div class="card card-pad" style="max-width:760px">
      <h3 class="card-title">Compte de Résultat Automatique</h3>
      <div class="card-sub" style="margin-bottom:16px">Calculé à partir des rapports journaliers de vente, frais de livraison, coûts marchandises et dépenses.</div>
      ${row("1. Montant encaissé (Rapports journaliers de vente)", m.caEncaisse)}
      ${row('− Frais de livraison déduits', -m.totalDeliveryFees, { cls: 'text-warning' })}
      ${row('= Montant restant après livraison', m.totalRemainingSales, { bold: true })}
      ${row('+ Autres recettes et ajustements', m.otherRevenues)}
      ${row('2. Coût des marchandises vendues (COGS)', -m.cogsRealise, { cls: 'text-danger' })}
      ${row(`3. Marge Brute (${pct(m.grossMarginPct)})`, m.grossMargin, { bold: true, cls: 'text-primary', bg: true })}
      ${row('4. Dépenses opérationnelles', -m.opExpenses, { cls: 'text-danger' })}
      ${row('5. Dépenses publicitaires', -m.adExpenses, { cls: 'text-danger' })}
      ${row(`6. BÉNÉFICE NET RÉALISÉ (${pct(m.netMarginPct)})`, m.netProfitRealized, { bold: true, cls: m.netProfitRealized >= 0 ? 'text-success' : 'text-danger', bg: true })}
    </div>
  `;
}

function renderExpensesTable(expenses) {
  if (!expenses.length) {
    return `<div class="card">${emptyState({ iconName: 'receipt', title: 'Aucune dépense sur cette période', subtitle: 'Enregistrez vos frais publicitaires, emballages, salaires ou autres charges.' })}</div>`;
  }
  return `
    <div class="card">
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Date</th>
              <th>Boutique</th>
              <th>Catégorie</th>
              <th>Description</th>
              <th>Compte / Mode</th>
              <th class="text-right">Montant</th>
              <th class="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            ${expenses
              .map((e) => {
                const st = getStore(e.storeId);
                return `
                <tr>
                  <td data-label="Date" style="font-size:12.5px">${fmtDate(e.date)}</td>
                  <td data-label="Boutique" style="font-weight:500">${esc(st?.name || 'Global')}</td>
                  <td data-label="Catégorie">${badge(e.category, 'neutral')}</td>
                  <td data-label="Description" class="text-muted" style="font-size:12.5px">${esc(e.note || '—')}</td>
                  <td data-label="Compte" style="font-size:12.5px">${esc(e.paymentMethod)}</td>
                  <td data-label="Montant" class="text-right num text-danger" style="font-weight:700">−${money(e.amount, st?.currency || 'XOF')}</td>
                  <td data-label="Action" class="text-right cell-actions"><button class="btn btn-ghost btn-icon text-danger" data-del-exp="${e.id}" aria-label="Supprimer">${icon('trash-2')}</button></td>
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

function renderRevenuesTable(revenues) {
  if (!revenues.length) {
    return `<div class="card">${emptyState({ iconName: 'wallet', title: 'Aucune autre recette manuelle', subtitle: 'Ajoutez ici vos ventes directes hors COD, paiements reçus ou avoirs/remboursements.' })}</div>`;
  }
  return `
    <div class="card">
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Date</th>
              <th>Boutique</th>
              <th>Type</th>
              <th>Note</th>
              <th class="text-right">Montant</th>
              <th class="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            ${revenues
              .map((r) => {
                const st = getStore(r.storeId);
                return `
                <tr>
                  <td data-label="Date" style="font-size:12.5px">${fmtDate(r.date)}</td>
                  <td data-label="Boutique" style="font-weight:500">${esc(st?.name || 'Global')}</td>
                  <td data-label="Type">${badge(r.category, num(r.amount) >= 0 ? 'success' : 'warning')}</td>
                  <td data-label="Note" class="text-muted" style="font-size:12.5px">${esc(r.note || '—')}</td>
                  <td data-label="Montant" class="text-right num ${num(r.amount) >= 0 ? 'text-success' : 'text-danger'}" style="font-weight:700">${money(r.amount, st?.currency || 'XOF', { sign: true })}</td>
                  <td data-label="Action" class="text-right cell-actions"><button class="btn btn-ghost btn-icon text-danger" data-del-rev="${r.id}" aria-label="Supprimer">${icon('trash-2')}</button></td>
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

function renderTreasury(st) {
  const mainAcc = st.accounts[0];
  const totalInjected = (st.treasuryMoves || [])
    .filter((tm) => tm.type === 'Apport de fonds')
    .reduce((acc, tm) => acc + num(tm.amount), 0);

  return `
    <div style="display:flex;flex-direction:column;gap:16px">
      <div class="toolbar">
        <div>
          <h3 class="card-title">Compte Unique — Banque Principale</h3>
          <div class="card-sub">Toutes vos ventes nettes (après livraison), recettes, dépenses et apports externes sont centralisés ici.</div>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-primary btn-sm" id="btn-add-funds">${icon('plus-circle')} Ajouter des fonds</button>
          ${mainAcc ? `<button class="btn btn-secondary btn-sm" data-edit-acc="${mainAcc.id}">${icon('pencil')} Modifier le solde</button>` : ''}
          <button class="btn btn-secondary btn-sm text-danger" id="btn-reset-treasury">${icon('rotate-ccw')} Remettre à 0</button>
        </div>
      </div>

      ${
        mainAcc
          ? `
        <div class="grid-2" style="max-width:780px">
          <div class="kpi-card">
            <div class="kpi-top">
              <span class="kpi-label">Compte Principal (${esc(mainAcc.currency)})</span>
              <div class="kpi-icon tone-primary">${icon('landmark')}</div>
            </div>
            <div class="kpi-value num" style="font-size:26px">${money(mainAcc.balance, mainAcc.currency)}</div>
            <div class="kpi-sub">${esc(mainAcc.name)}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-top">
              <span class="kpi-label">Fonds ajoutés (hors rentabilité)</span>
              <div class="kpi-icon tone-violet">${icon('piggy-bank')}</div>
            </div>
            <div class="kpi-value num" style="font-size:24px">${money(totalInjected, mainAcc.currency)}</div>
            <div class="kpi-sub">Apports externes non comptés dans le bénéfice net</div>
          </div>
        </div>
      `
          : ''
      }
      <div class="card">
        <div class="card-header"><h3 class="card-title">Journal des Mouvements de Trésorerie</h3></div>
        <div class="table-wrap">
          <table class="table table-cards">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Compte(s)</th>
                <th class="text-right">Montant</th>
                <th>Note</th>
                <th class="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              ${
                st.treasuryMoves.length === 0
                  ? `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--text-muted)">Aucun mouvement enregistré.</td></tr>`
                  : st.treasuryMoves
                      .slice(0, 50)
                      .map((tm) => {
                        const acc = getAccount(tm.accountId);
                        const toAcc = tm.toAccountId ? getAccount(tm.toAccountId) : null;
                        const tone =
                          tm.type === 'Apport de fonds'
                            ? 'violet'
                            : tm.type === 'Entrée'
                              ? 'success'
                              : tm.type === 'Sortie'
                                ? 'danger'
                                : 'info';
                        return `
                        <tr>
                          <td data-label="Date" style="font-size:12.5px">${fmtDate(tm.date)}</td>
                          <td data-label="Type">${badge(tm.type, tone)}</td>
                          <td data-label="Compte" style="font-weight:500">${esc(acc?.name || '—')}${toAcc ? ` → ${esc(toAcc.name)}` : ''}</td>
                          <td data-label="Montant" class="text-right num ${tm.type === 'Sortie' ? 'text-danger' : 'text-success'}" style="font-weight:700">${tm.type === 'Sortie' ? '−' : '+'}${money(tm.amount, acc?.currency || 'XOF')}</td>
                          <td data-label="Note" class="text-muted" style="font-size:12.5px">${esc(tm.note || '—')}</td>
                          <td data-label="Action" class="text-right cell-actions">
                            ${
                              tm.type === 'Apport de fonds'
                                ? `<button class="btn btn-ghost btn-icon text-danger" data-del-fund="${tm.id}" title="Supprimer cet apport" aria-label="Supprimer">${icon('trash-2')}</button>`
                                : `<span class="text-muted" style="font-size:12px">—</span>`
                            }
                          </td>
                        </tr>
                      `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

export function openAddFundsModal() {
  const st = getState();
  openModal(
    'Ajouter des fonds en trésorerie',
    `
      <form id="add-funds-form" style="display:flex;flex-direction:column;gap:14px">
        <div style="padding:12px 14px;border-radius:12px;background:var(--violet-soft);color:var(--violet);font-size:12.5px;line-height:1.5">
          <strong>Hors rentabilité :</strong> cette somme crédite directement votre trésorerie disponible sans être comptabilisée comme recette ni dans le bénéfice net.
        </div>
        <div class="grid-form-2">
          <div>
            <label class="field-label">Compte crédité *</label>
            <select required name="accountId" class="select">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance, a.currency)})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
          <div>
            <label class="field-label">Montant à ajouter *</label>
            <input required type="number" min="1" step="any" name="amount" class="input" placeholder="Ex : 250000" />
          </div>
          <div>
            <label class="field-label">Origine des fonds</label>
            <select name="source" class="select">
              <option value="Fonds externes / Hors app">Fonds externes / Hors app</option>
              <option value="Apport personnel">Apport personnel</option>
              <option value="Capital / Réserve">Capital / Réserve</option>
              <option value="Encaissement antérieur">Encaissement antérieur</option>
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Note / Détail (optionnel)</label>
          <input name="note" class="input" placeholder="Ex : Ventes encaissées avant l’application, dépôt espèces..." />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Ajouter à la trésorerie</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#add-funds-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          addTreasuryFunds(Object.fromEntries(new FormData(e.target).entries()));
          closeModal();
          showToast('Fonds ajoutés à la trésorerie (hors rentabilité)', 'success');
        } catch (err) {
          showToast(err?.message || 'Erreur lors de l’ajout des fonds', 'error');
        }
      });
    }
  );
}

export function openExpenseModal() {
  const st = getState();
  openModal(
    'Nouvelle dépense',
    `
      <form id="exp-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Boutique</label>
            <select name="storeId" class="select">
              <option value="ALL">Global (Toutes boutiques)</option>
              ${st.stores.map((s) => `<option value="${s.id}">${esc(s.name)} (${s.currency})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
          <div>
            <label class="field-label">Catégorie *</label>
            <select required name="category" class="select">
              ${st.expenseCategories.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Ou créer une catégorie</label>
            <input name="customCategory" class="input" placeholder="Nouvelle catégorie..." />
          </div>
          <div>
            <label class="field-label">Montant *</label>
            <input required type="number" min="0" step="any" name="amount" class="input" />
          </div>
          <div>
            <label class="field-label">Compte débité</label>
            <select name="accountId" class="select">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Description / Justificatif</label>
          <input name="note" class="input" placeholder="Référence facture..." />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#exp-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveExpense(Object.fromEntries(new FormData(e.target).entries()));
        closeModal();
        showToast('Dépense enregistrée', 'success');
      });
    }
  );
}

function openRevenueModal() {
  const st = getState();
  openModal(
    'Nouvelle recette / avoir',
    `
      <form id="rev-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Boutique</label>
            <select name="storeId" class="select">
              <option value="ALL">Global</option>
              ${st.stores.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
          <div>
            <label class="field-label">Type *</label>
            <select name="category" class="select">
              <option value="Autres revenus">Autres revenus</option>
              <option value="Paiement reçu">Paiement reçu</option>
              <option value="Remboursement / Avoir">Remboursement / Avoir (déduit)</option>
            </select>
          </div>
          <div>
            <label class="field-label">Montant *</label>
            <input required type="number" step="any" name="amount" class="input" />
          </div>
          <div>
            <label class="field-label">Compte crédité</label>
            <select name="accountId" class="select">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Note</label>
            <input name="note" class="input" placeholder="Détail..." />
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#rev-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveRevenue(Object.fromEntries(new FormData(e.target).entries()));
        closeModal();
        showToast('Opération enregistrée', 'success');
      });
    }
  );
}

function openAccountModal(id = null) {
  const existing = id ? getAccount(id) : null;
  const a = existing || { name: '', type: ACCOUNT_TYPES[0], currency: 'XOF', balance: 0 };
  openModal(
    id ? `Modifier le compte — ${a.name}` : 'Nouveau compte de trésorerie',
    `
      <form id="acc-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Nom du compte *</label>
            <input required name="name" class="input" value="${esc(a.name)}" placeholder="ex: EcoBank Togo" />
          </div>
          <div>
            <label class="field-label">Type *</label>
            <select name="type" class="select">
              ${ACCOUNT_TYPES.map((t) => `<option value="${t}" ${a.type === t ? 'selected' : ''}>${t}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Devise</label>
            <select name="currency" class="select">
              ${CURRENCIES.map((c) => `<option value="${c.code}" ${a.currency === c.code ? 'selected' : ''}>${c.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">${id ? 'Solde actuel' : 'Solde initial'}</label>
            <input type="number" step="any" name="balance" class="input" value="${a.balance}" />
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">${id ? 'Enregistrer' : 'Créer le compte'}</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#acc-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        saveAccount(Object.fromEntries(new FormData(e.target).entries()), id);
        closeModal();
        showToast(id ? 'Compte mis à jour' : 'Compte créé', 'success');
      });
    }
  );
}

function openTransferAccountModal() {
  const st = getState();
  openModal(
    'Transfert entre comptes',
    `
      <form id="acc-trf-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Compte source *</label>
            <select required name="fromId" class="select">
              ${st.accounts.map((a) => `<option value="${a.id}">${esc(a.name)} (${money(a.balance, a.currency)})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Compte destination *</label>
            <select required name="toId" class="select">
              ${st.accounts.map((a, i) => `<option value="${a.id}" ${i === 1 ? 'selected' : ''}>${esc(a.name)} (${money(a.balance, a.currency)})</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="field-label">Montant *</label>
            <input required type="number" min="1" step="any" name="amount" class="input" />
          </div>
          <div>
            <label class="field-label">Date *</label>
            <input required type="date" name="date" class="input" value="${todayStr()}" />
          </div>
        </div>
        <div>
          <label class="field-label">Note</label>
          <input name="note" class="input" placeholder="Motif du transfert" />
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Effectuer le transfert</button>
        </div>
      </form>
    `,
    (root) => {
      root.querySelector('#acc-trf-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        try {
          transferBetweenAccounts(Object.fromEntries(new FormData(e.target).entries()));
          closeModal();
          showToast('Transfert effectué', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  );
}
