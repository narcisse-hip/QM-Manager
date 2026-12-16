// Module Équipe, Permissions Configurables, Journal d'Audit & Sauvegarde JSON
import { MODULES, ROLES_CONFIG } from '../core/constants.js';
import { getState, notify, ui } from '../core/store.js';
import { esc, fmtDateTime, initials } from '../core/utils.js';
import { badge, closeModal, confirmDialog, icon, openModal, showToast } from '../layout/ui.js';
import { deleteTeamMember, exportBackupJSON, importBackupJSON, saveTeamMember } from '../services/operations.js';

export function renderTeam(container) {
  const tab = ui.subTab.team || 'members';
  const st = getState();

  container.innerHTML = `
    <div class="toolbar">
      <div class="tabs">
        <button class="tab-btn ${tab === 'members' ? 'active' : ''}" data-tab="members">Membres & Permissions (${st.team.length})</button>
        <button class="tab-btn ${tab === 'audit' ? 'active' : ''}" data-tab="audit">Journal d'Audit (${st.auditLogs.length})</button>
        <button class="tab-btn ${tab === 'backup' ? 'active' : ''}" data-tab="backup">Sauvegarde & Intégrations</button>
      </div>
      <button class="btn btn-primary" id="btn-new-member">${icon('user-plus')} Ajouter un membre</button>
    </div>

    ${tab === 'members' ? renderMembersGrid(st) : tab === 'audit' ? renderAuditTable(st.auditLogs) : renderBackupPanel()}
  `;

  container.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.subTab.team = b.dataset.tab;
      notify();
    })
  );
  container.querySelector('#btn-new-member')?.addEventListener('click', () => openMemberModal());

  container.querySelectorAll('[data-sim-user]').forEach((b) =>
    b.addEventListener('click', () => {
      ui.activeUserId = b.dataset.simUser;
      const u = st.team.find((x) => x.id === ui.activeUserId);
      if (u?.role === 'Livreur') ui.view = 'sales';
      notify();
      showToast(`Profil actif : ${u?.name} (${u?.role})`, 'success');
    })
  );
  container.querySelectorAll('[data-edit-user]').forEach((b) =>
    b.addEventListener('click', () => openMemberModal(b.dataset.editUser))
  );
  container.querySelectorAll('[data-del-user]').forEach((b) =>
    b.addEventListener('click', () => {
      confirmDialog({
        title: 'Supprimer ce membre ?',
        message: 'Cet utilisateur perdra l’accès à votre espace QM Manager.',
        confirmLabel: 'Supprimer',
        onConfirm: () => {
          deleteTeamMember(b.dataset.delUser);
          showToast('Membre supprimé', 'warning');
        },
      });
    })
  );

  container.querySelector('#btn-backup-export')?.addEventListener('click', () => {
    exportBackupJSON();
    showToast('Sauvegarde JSON téléchargée', 'success');
  });
  container.querySelector('#backup-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importBackupJSON(text);
      showToast('Sauvegarde restaurée avec succès', 'success');
    } catch (err) {
      showToast(err.message || 'Erreur lors de la restauration', 'error');
    }
  });
}

function renderMembersGrid(st) {
  return `
    <div class="grid-2">
      ${st.team
        .map((u) => {
          const isCurrent = u.id === ui.activeUserId;
          const allowedMods = MODULES.filter((m) => u.permissions?.[m.id] !== false).map((m) => m.label);
          return `
          <div class="card card-pad" style="${isCurrent ? 'border-color:var(--primary);box-shadow:0 0 0 2px var(--primary-soft)' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px">
              <div style="display:flex;align-items:center;gap:12px">
                <div class="avatar" style="width:40px;height:40px;font-size:13px">${esc(initials(u.name))}</div>
                <div>
                  <div style="font-weight:700;font-size:14.5px;display:flex;align-items:center;gap:8px">
                    ${esc(u.name)}
                    ${isCurrent ? badge('Session active', 'primary') : ''}
                  </div>
                  <div style="font-size:12px;color:var(--text-muted)">${esc(u.email)} • <strong>${esc(u.role)}</strong></div>
                </div>
              </div>
              <div style="display:flex;gap:4px">
                ${!isCurrent ? `<button class="btn btn-secondary btn-sm" data-sim-user="${u.id}">Simuler</button>` : ''}
                <button class="btn btn-ghost btn-icon" data-edit-user="${u.id}" title="Permissions">${icon('sliders-horizontal')}</button>
                ${u.id !== 'usr-admin' && !isCurrent ? `<button class="btn btn-ghost btn-icon text-danger" data-del-user="${u.id}">${icon('trash-2')}</button>` : ''}
              </div>
            </div>
            <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:12px;color:var(--text-secondary)">
              <strong>Modules autorisés :</strong> ${esc(allowedMods.join(', '))}
            </div>
          </div>
        `;
        })
        .join('')}
    </div>
  `;
}

function renderAuditTable(logs) {
  return `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Journal d'Audit des Opérations</h3>
          <div class="card-sub">Traçabilité complète : qui a effectué chaque création, modification ou suppression.</div>
        </div>
      </div>
      <div class="table-wrap">
        <table class="table table-cards">
          <thead>
            <tr>
              <th>Date & Heure</th>
              <th>Utilisateur</th>
              <th>Module</th>
              <th>Action</th>
              <th>Détail</th>
            </tr>
          </thead>
          <tbody>
            ${
              logs.length === 0
                ? `<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--text-muted)">Aucune opération enregistrée.</td></tr>`
                : logs
                    .slice(0, 120)
                    .map(
                      (l) => `
                  <tr>
                    <td data-label="Date" style="font-size:12px;white-space:nowrap">${fmtDateTime(l.timestamp)}</td>
                    <td data-label="Utilisateur" style="font-weight:600;font-size:12.5px">${esc(l.user)}</td>
                    <td data-label="Module">${badge(l.module, 'primary')}</td>
                    <td data-label="Action" style="font-weight:600">${esc(l.action)}</td>
                    <td data-label="Détail" class="text-muted" style="font-size:12.5px">${esc(l.detail)}</td>
                  </tr>
                `
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderBackupPanel() {
  return `
    <div class="grid-2">
      <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
        <h3 class="card-title">Sauvegarde & Restauration des Données</h3>
        <p style="margin:0;font-size:13px;color:var(--text-secondary)">
          Exportez l'intégralité de votre base QM Manager (boutiques, produits, ventes, finances, stocks, audit) au format JSON sécurisé, ou restaurez une sauvegarde existante.
        </p>
        <div class="toolbar-group" style="margin-top:4px">
          <button class="btn btn-primary" id="btn-backup-export">${icon('download')} Exporter sauvegarde JSON</button>
          <label class="btn btn-secondary" style="cursor:pointer">
            ${icon('upload')} Importer JSON
            <input type="file" id="backup-file-input" accept="application/json" style="display:none" />
          </label>
        </div>
      </div>

      <div class="card card-pad" style="display:flex;flex-direction:column;gap:12px">
        <h3 class="card-title">Architecture Connecteurs & API</h3>
        <p style="margin:0;font-size:13px;color:var(--text-secondary)">
          QM Manager est structuré en services modulaires découplés, prêts pour les futures intégrations externes :
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${badge('Shopify Sync (Prêt API)', 'info')}
          ${badge('Google Sheets (Prêt API)', 'success')}
          ${badge('Meta / Facebook Ads', 'primary')}
          ${badge('TikTok Ads', 'violet')}
        </div>
      </div>
    </div>
  `;
}

function openMemberModal(id = null) {
  const st = getState();
  const u = id
    ? st.team.find((x) => x.id === id)
    : { name: '', email: '', role: 'Gestionnaire', assignedStores: ['ALL'], permissions: { ...ROLES_CONFIG['Gestionnaire'] } };

  openModal(
    id ? `Permissions — ${u.name}` : 'Ajouter un membre',
    `
      <form id="member-form" style="display:flex;flex-direction:column;gap:14px">
        <div class="grid-form-2">
          <div>
            <label class="field-label">Nom complet *</label>
            <input required name="name" class="input" value="${esc(u.name)}" />
          </div>
          <div>
            <label class="field-label">Email *</label>
            <input required type="email" name="email" class="input" value="${esc(u.email)}" />
          </div>
        </div>
        <div>
          <label class="field-label">Rôle *</label>
          <select name="role" id="mem-role" class="select">
            ${Object.keys(ROLES_CONFIG).map((r) => `<option value="${r}" ${u.role === r ? 'selected' : ''}>${r}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="field-label">Permissions par module</label>
          <div class="perm-grid">
            ${MODULES.map(
              (m) => `
              <label style="display:flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer">
                <input type="checkbox" name="perm_${m.id}" ${u.permissions?.[m.id] !== false ? 'checked' : ''} />
                <span>${m.label}</span>
              </label>
            `
            ).join('')}
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">Enregistrer</button>
        </div>
      </form>
    `,
    (root) => {
      const roleSel = root.querySelector('#mem-role');
      roleSel?.addEventListener('change', () => {
        const cfg = ROLES_CONFIG[roleSel.value] || {};
        MODULES.forEach((m) => {
          const cb = root.querySelector(`input[name="perm_${m.id}"]`);
          if (cb) cb.checked = cfg[m.id] !== false;
        });
      });

      root.querySelector('#member-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const permissions = {};
        MODULES.forEach((m) => {
          permissions[m.id] = fd.get(`perm_${m.id}`) === 'on';
        });
        saveTeamMember(
          {
            name: fd.get('name'),
            email: fd.get('email'),
            role: fd.get('role'),
            assignedStores: u.assignedStores || ['ALL'],
            permissions,
          },
          id
        );
        closeModal();
        showToast(id ? 'Membre mis à jour' : 'Membre ajouté', 'success');
      });
    }
  );
}
