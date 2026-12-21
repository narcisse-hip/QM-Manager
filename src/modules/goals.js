// Module Objectifs intelligents : suivi temps réel (Journalier / Hebdo / Mensuel) & rappels Push matin/soir
import { CURRENCIES, GOAL_METRICS, GOAL_PERIODS } from '../core/constants.js';
import { getAllowedStores, getState, notify, ui } from '../core/store.js';
import { esc, int, money, pct, todayStr } from '../core/utils.js';
import { badge, closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, refreshIcons, showToast } from '../layout/ui.js';
import { computeAllGoalsProgress } from '../services/metrics.js';
import { deleteGoal, saveGoal, toggleGoal } from '../services/operations.js';
import { enablePushNotifications, getPushState } from '../services/push.js';

let periodFilter = 'ALL';

function formatGoalValue(val, isCurrency, currency, metricId) {
  if (isCurrency) return money(val, currency);
  if (metricId === 'shopify_orders') return `${int(val)} cmd`;
  return `${int(val)} u.`;
}

function getMetricMeta(metricId) {
  return GOAL_METRICS.find((m) => m.id === metricId) || GOAL_METRICS[0];
}

function getPeriodMeta(periodId) {
  return GOAL_PERIODS.find((p) => p.id === periodId) || GOAL_PERIODS[1];
}

export function renderGoals(container) {
  const allProgress = computeAllGoalsProgress(false);
  const activeTab = ui.subTab.goals || 'active';

  const activeGoals = allProgress.filter((g) => g.goal.active !== false);
  const pausedGoals = allProgress.filter((g) => g.goal.active === false);
  const achievedCount = activeGoals.filter((g) => g.status.id === 'achieved').length;
  const avgProgress =
    activeGoals.length > 0
      ? Math.round(activeGoals.reduce((sum, g) => sum + g.clampedPct, 0) / activeGoals.length)
      : 0;
  const remindersEnabledCount = activeGoals.filter(
    (g) => g.goal.reminders?.morning || g.goal.reminders?.evening
  ).length;

  let displayed = activeTab === 'paused' ? pausedGoals : activeTab === 'all' ? allProgress : activeGoals;
  if (periodFilter !== 'ALL') {
    displayed = displayed.filter((g) => g.goal.period === periodFilter);
  }

  container.innerHTML = `
    <div class="grid-kpi-3" style="margin-bottom:16px">
      ${kpiCard({
        label: 'Objectifs actifs',
        value: int(activeGoals.length),
        sub: `${int(remindersEnabledCount)} avec rappels programmés`,
        iconName: 'target',
        tone: 'primary',
      })}
      ${kpiCard({
        label: 'Objectifs atteints',
        value: `${int(achievedCount)} / ${int(activeGoals.length)}`,
        sub: achievedCount > 0 ? 'Continuez sur cette lancée' : 'En cours de réalisation',
        iconName: 'trophy',
        tone: 'success',
      })}
      ${kpiCard({
        label: 'Progression moyenne',
        value: pct(avgProgress, 0),
        sub: 'Synchronisée en temps réel avec vos ventes',
        iconName: 'trending-up',
        tone: avgProgress >= 75 ? 'success' : avgProgress >= 40 ? 'info' : 'warning',
      })}
    </div>

    <div class="goals-subnav">
      <div class="sho-segmented" role="tablist">
        <button class="sho-seg-btn ${activeTab === 'active' ? 'active' : ''}" data-goal-tab="active">
          ${icon('flame')}
          <span>Actifs</span>
          <span class="sho-seg-count">${activeGoals.length}</span>
        </button>
        <button class="sho-seg-btn ${activeTab === 'paused' ? 'active' : ''}" data-goal-tab="paused">
          ${icon('pause-circle')}
          <span>En pause</span>
          <span class="sho-seg-count">${pausedGoals.length}</span>
        </button>
        <button class="sho-seg-btn ${activeTab === 'all' ? 'active' : ''}" data-goal-tab="all">
          <span>Tous</span>
          <span class="sho-seg-count">${allProgress.length}</span>
        </button>
      </div>

      <div class="goals-actions-bar">
        <button class="btn btn-secondary btn-sm" id="btn-goals-push" title="Activer les rappels Push sur cet appareil">
          ${icon('bell-ring')}
          <span id="goals-push-label">Rappels Push</span>
        </button>
        <button class="btn btn-primary" id="btn-new-goal">
          ${icon('plus')}
          <span>Nouvel objectif</span>
        </button>
      </div>
    </div>

    <div class="goals-period-bar">
      <button class="sho-pill ${periodFilter === 'ALL' ? 'active' : ''}" data-period-filter="ALL">Toutes périodes</button>
      ${GOAL_PERIODS.map(
        (p) => `
          <button class="sho-pill ${periodFilter === p.id ? 'active' : ''}" data-period-filter="${p.id}">
            ${esc(p.label)}
          </button>
        `
      ).join('')}
    </div>

    ${
      displayed.length === 0
        ? `
        <div class="card card-pad">
          ${emptyState({
            iconName: 'target',
            title: activeTab === 'paused' ? 'Aucun objectif en pause' : 'Aucun objectif programmé',
            subtitle:
              activeTab === 'paused'
                ? 'Vos objectifs mis en pause apparaîtront ici.'
                : 'Fixez un objectif journalier, hebdomadaire ou mensuel (ex : 1 000 000 FCFA / semaine) et recevez des rappels matin et soir.',
            actionHtml:
              activeTab !== 'paused'
                ? `<button class="btn btn-primary" id="btn-empty-new-goal">${icon('plus')} Créer mon premier objectif</button>`
                : '',
          })}
        </div>
      `
        : `
        <div class="goals-grid">
          ${displayed.map((item) => renderGoalCard(item)).join('')}
        </div>
      `
    }
  `;

  // Mise à jour de l'état Push sur le bouton
  const pushBtn = container.querySelector('#btn-goals-push');
  const pushLabel = container.querySelector('#goals-push-label');
  getPushState().then((stPush) => {
    if (!pushBtn || !pushLabel) return;
    if (stPush === 'subscribed') {
      pushLabel.textContent = 'Push actifs';
      pushBtn.classList.remove('btn-secondary');
      pushBtn.classList.add('btn-outline-success');
    } else if (stPush === 'ios_install_required') {
      pushLabel.textContent = 'Installer sur iPhone';
    } else if (stPush === 'denied') {
      pushLabel.textContent = 'Notifications bloquées';
    } else {
      pushLabel.textContent = 'Activer rappels Push';
    }
  });

  pushBtn?.addEventListener('click', async () => {
    const stPush = await getPushState();
    if (stPush === 'subscribed') {
      showToast('Les rappels Push sont déjà actifs sur cet appareil (matin & soir).', 'success');
      return;
    }
    try {
      const res = await enablePushNotifications(ui.authUser?.id);
      showToast(`Rappels Push activés sur ${res.deviceLabel} !`, 'success');
      renderGoals(container);
      refreshIcons(container);
    } catch (err) {
      showToast(err?.message || 'Impossible d’activer les notifications Push.', 'error');
    }
  });

  container.querySelectorAll('[data-goal-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.subTab.goals = btn.dataset.goalTab;
      renderGoals(container);
      refreshIcons(container);
    });
  });

  container.querySelectorAll('[data-period-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      periodFilter = btn.dataset.periodFilter;
      renderGoals(container);
      refreshIcons(container);
    });
  });

  const openNew = () => openGoalModal(null);
  container.querySelector('#btn-new-goal')?.addEventListener('click', openNew);
  container.querySelector('#btn-empty-new-goal')?.addEventListener('click', openNew);

  container.querySelectorAll('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = (getState().goals || []).find((x) => x.id === btn.dataset.editGoal);
      if (g) openGoalModal(g);
    });
  });

  container.querySelectorAll('[data-toggle-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleGoal(btn.dataset.toggleGoal);
      showToast('Statut de l’objectif mis à jour', 'success');
    });
  });

  container.querySelectorAll('[data-delete-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.deleteGoal;
      const g = (getState().goals || []).find((x) => x.id === id);
      confirmDialog({
        title: 'Supprimer cet objectif ?',
        message: `L’objectif <strong>${esc(g?.title || '')}</strong> sera définitivement supprimé.`,
        confirmLabel: 'Supprimer',
        danger: true,
        onConfirm: () => {
          deleteGoal(id);
          showToast('Objectif supprimé', 'success');
        },
      });
    });
  });

  container.querySelectorAll('[data-preview-reminder]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.previewReminder;
      const found = allProgress.find((x) => x.goal.id === id);
      if (!found) return;
      const remTxt =
        found.remaining > 0
          ? `Reste ${formatGoalValue(found.remaining, found.isCurrency, found.currency, found.metric)} (${formatGoalValue(found.requiredPerDay, found.isCurrency, found.currency, found.metric)}/j)`
          : 'Objectif atteint !';
      const body = `${found.goal.title} : ${pct(found.progressPct, 0)} — ${remTxt}`;
      showToast(`Rappel : ${body}`, found.status.id === 'achieved' ? 'success' : 'info');
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification(`QM Manager — Rappel Objectif`, { body, tag: `goal-preview-${id}` });
        } catch {
          // ignore on mobile Safari
        }
      }
    });
  });
}

function renderGoalCard(item) {
  const { goal, store, storeName, isCurrency, currency, metric, current, target, remaining, progressPct, clampedPct, expectedPct, requiredPerDay, status, periodLabel, timeLeftLabel } = item;
  const metricMeta = getMetricMeta(metric);
  const periodMeta = getPeriodMeta(goal.period);
  const isPaused = goal.active === false;

  const rem = goal.reminders || {};
  const reminderParts = [];
  if (rem.morning) reminderParts.push(`Matin ${rem.morningTime || '08:00'}`);
  if (rem.evening) reminderParts.push(`Soir ${rem.eveningTime || '19:00'}`);
  const reminderText = reminderParts.length ? reminderParts.join(' • ') : 'Rappels désactivés';

  const currentFmt = formatGoalValue(current, isCurrency, currency, metric);
  const targetFmt = formatGoalValue(target, isCurrency, currency, metric);
  const remainingFmt = remaining > 0 ? formatGoalValue(remaining, isCurrency, currency, metric) : 'Atteint !';
  const paceFmt = remaining > 0 ? `${formatGoalValue(requiredPerDay, isCurrency, currency, metric)} / j` : '—';

  return `
    <article class="goal-card ${isPaused ? 'is-paused' : ''}">
      <div class="goal-card-top">
        <div class="goal-card-title-wrap">
          <div class="goal-icon-box tone-${status.tone}">
            ${icon(metricMeta.icon)}
          </div>
          <div style="min-width:0">
            <h3 class="goal-title">${esc(goal.title)}</h3>
            <div class="goal-meta-row">
              <span class="goal-store-chip">
                ${
                  store
                    ? `<span class="goal-store-dot" style="background:${esc(store.color || '#0095F6')}"></span>`
                    : icon('layers')
                }
                ${esc(storeName)}
              </span>
              <span class="goal-period-chip">${esc(periodMeta.label)} • ${esc(periodLabel)}</span>
            </div>
          </div>
        </div>
        <div class="goal-status-col">
          ${isPaused ? badge('En pause', 'neutral') : badge(status.label, status.tone)}
        </div>
      </div>

      <div class="goal-numbers-row">
        <div class="goal-amounts">
          <span class="goal-current num">${currentFmt}</span>
          <span class="goal-target num">/ ${targetFmt}</span>
        </div>
        <div class="goal-pct num" style="color:${status.color}">${pct(progressPct, 0)}</div>
      </div>

      <div class="goal-progress-track" role="progressbar" aria-valuenow="${Math.round(clampedPct)}" aria-valuemin="0" aria-valuemax="100">
        <div class="goal-progress-fill" style="width:${clampedPct}%;background:${status.color}"></div>
        ${
          expectedPct > 2 && expectedPct < 98 && status.id !== 'achieved'
            ? `<div class="goal-pace-marker" style="left:${expectedPct}%" title="Rythme attendu : ${Math.round(expectedPct)}%"></div>`
            : ''
        }
      </div>

      <div class="goal-stats-strip">
        <div class="goal-mini-stat">
          <span class="goal-mini-label">Reste à faire</span>
          <strong class="goal-mini-val num ${remaining === 0 ? 'text-success' : ''}">${remainingFmt}</strong>
        </div>
        <div class="goal-mini-stat">
          <span class="goal-mini-label">Rythme requis</span>
          <strong class="goal-mini-val num">${paceFmt}</strong>
        </div>
        <div class="goal-mini-stat">
          <span class="goal-mini-label">Échéance</span>
          <strong class="goal-mini-val">${esc(timeLeftLabel)}</strong>
        </div>
      </div>

      <div class="goal-card-foot">
        <div class="goal-reminder-info ${reminderParts.length ? 'is-on' : ''}">
          ${icon(reminderParts.length ? 'bell' : 'bell-off')}
          <span>${esc(reminderText)}</span>
        </div>
        <div class="goal-card-actions">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-preview-reminder="${esc(goal.id)}" title="Aperçu du rappel">
            ${icon('send')}
          </button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-toggle-goal="${esc(goal.id)}" title="${isPaused ? 'Reprendre' : 'Mettre en pause'}">
            ${icon(isPaused ? 'play' : 'pause')}
          </button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-edit-goal="${esc(goal.id)}" title="Modifier">
            ${icon('pencil')}
          </button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm text-danger" data-delete-goal="${esc(goal.id)}" title="Supprimer">
            ${icon('trash-2')}
          </button>
        </div>
      </div>
    </article>
  `;
}

export function openGoalModal(existing = null) {
  const stores = getAllowedStores();
  const rem = existing?.reminders || { morning: true, morningTime: '08:00', evening: true, eveningTime: '19:00' };
  const initialMetric = existing?.metric || 'revenue';
  const isInitialCount = initialMetric === 'products_sold' || initialMetric === 'shopify_orders';

  openModal(
    existing ? 'Modifier l’objectif' : 'Nouvel objectif',
    `
      <form id="goal-form" class="form-stack">
        <div class="field">
          <label for="goal-title">Nom de l’objectif</label>
          <input id="goal-title" class="input" required placeholder="Ex : CA Hebdomadaire 1M FCFA" value="${esc(existing?.title || '')}" />
        </div>

        <div class="grid-form-2">
          <div class="field">
            <label for="goal-metric">Indicateur suivi</label>
            <select id="goal-metric" class="select">
              ${GOAL_METRICS.map(
                (m) => `<option value="${m.id}" ${initialMetric === m.id ? 'selected' : ''}>${esc(m.label)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field">
            <label for="goal-period">Période</label>
            <select id="goal-period" class="select">
              ${GOAL_PERIODS.map(
                (p) => `<option value="${p.id}" ${(existing?.period || 'weekly') === p.id ? 'selected' : ''}>${esc(p.label)}</option>`
              ).join('')}
            </select>
          </div>
        </div>

        <div class="field">
          <label for="goal-store">Boutique ciblée</label>
          <select id="goal-store" class="select">
            <option value="ALL" ${(existing?.storeId || 'ALL') === 'ALL' ? 'selected' : ''}>Toutes les boutiques (consolidé)</option>
            ${stores
              .map(
                (s) =>
                  `<option value="${esc(s.id)}" ${existing?.storeId === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.currency)})</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="grid-form-2">
          <div class="field">
            <label for="goal-target">Cible à atteindre</label>
            <input id="goal-target" type="number" min="1" step="any" class="input" required placeholder="Ex : 1000000" value="${existing?.targetAmount || ''}" />
          </div>
          <div class="field" id="goal-currency-wrap" style="${isInitialCount ? 'display:none' : ''}">
            <label for="goal-currency">Devise</label>
            <select id="goal-currency" class="select">
              ${CURRENCIES.map(
                (c) => `<option value="${c.code}" ${(existing?.currency || 'XOF') === c.code ? 'selected' : ''}>${esc(c.label)}</option>`
              ).join('')}
            </select>
          </div>
        </div>

        <div class="goal-reminders-box">
          <div class="goal-reminders-head">
            ${icon('bell-ring')}
            <div>
              <div style="font-weight:700;font-size:13.5px;color:var(--text-primary)">Notifications de rappel</div>
              <div style="font-size:12px;color:var(--text-muted)">Recevez votre progression et ce qu’il reste à faire chaque jour.</div>
            </div>
          </div>

          <div class="goal-reminder-row">
            <label class="goal-check-label">
              <input type="checkbox" id="goal-rem-morning" ${rem.morning !== false ? 'checked' : ''} />
              <span>Rappel du matin</span>
            </label>
            <input type="time" id="goal-rem-morning-time" class="input goal-time-input" value="${esc(rem.morningTime || '08:00')}" />
          </div>

          <div class="goal-reminder-row">
            <label class="goal-check-label">
              <input type="checkbox" id="goal-rem-evening" ${rem.evening !== false ? 'checked' : ''} />
              <span>Rappel du soir</span>
            </label>
            <input type="time" id="goal-rem-evening-time" class="input goal-time-input" value="${esc(rem.eveningTime || '19:00')}" />
          </div>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" data-close-modal>Annuler</button>
          <button type="submit" class="btn btn-primary">${existing ? 'Enregistrer' : 'Créer l’objectif'}</button>
        </div>
      </form>
    `,
    (root) => {
      const metricSel = root.querySelector('#goal-metric');
      const curWrap = root.querySelector('#goal-currency-wrap');
      const storeSel = root.querySelector('#goal-store');
      const curSel = root.querySelector('#goal-currency');

      metricSel?.addEventListener('change', () => {
        const isCount = metricSel.value === 'products_sold' || metricSel.value === 'shopify_orders';
        if (curWrap) curWrap.style.display = isCount ? 'none' : '';
      });

      storeSel?.addEventListener('change', () => {
        if (storeSel.value !== 'ALL' && curSel) {
          const st = stores.find((s) => s.id === storeSel.value);
          if (st?.currency) curSel.value = st.currency;
        }
      });

      root.querySelector('#goal-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const targetVal = Number(root.querySelector('#goal-target').value);
        if (!Number.isFinite(targetVal) || targetVal <= 0) {
          showToast('Veuillez saisir une cible supérieure à 0.', 'error');
          return;
        }
        saveGoal(
          {
            title: root.querySelector('#goal-title').value,
            metric: metricSel.value,
            period: root.querySelector('#goal-period').value,
            storeId: storeSel.value,
            targetAmount: targetVal,
            currency: curSel ? curSel.value : 'XOF',
            startDate: existing?.startDate || todayStr(),
            reminderMorning: root.querySelector('#goal-rem-morning').checked,
            morningTime: root.querySelector('#goal-rem-morning-time').value || '08:00',
            reminderEvening: root.querySelector('#goal-rem-evening').checked,
            eveningTime: root.querySelector('#goal-rem-evening-time').value || '19:00',
            active: existing ? existing.active !== false : true,
          },
          existing?.id || null
        );
        closeModal();
        showToast(existing ? 'Objectif modifié' : 'Objectif créé avec succès', 'success');
        notify();
      });
    }
  );
}
