// Module Commandes Shopify Multi-Boutiques & Transfert WhatsApp 1 Clic (Anti-Doublon)
import { CURRENCIES, DEFAULT_WA_TEMPLATE, SHOPIFY_WA_STATUSES } from '../core/constants.js';
import { getState, hydrateFromCloud, mergeIncomingShopifyOrders, notify, ui } from '../core/store.js';
import { esc, initials, money, num, todayStr } from '../core/utils.js';
import { closeModal, confirmDialog, emptyState, icon, openModal, refreshIcons, showToast } from '../layout/ui.js';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  cleanWhatsAppPhone,
  deleteShopifyOrder,
  deleteShopifyStore,
  markShopifyOrderWhatsAppSent,
  receiveShopifyOrder,
  saveShopifyStore,
  toggleShopifyStoreActive,
  updateShopifyOrderStatus,
} from '../services/operations.js';
import {
  fetchShopifyOrdersFromCloud,
  loadWorkspaceFromCloud,
  upsertShopifyStoreToCloud,
} from '../services/supabase.js';

function formatShortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getWebhookUrl(shop) {
  const origin =
    typeof window !== 'undefined' && window.location?.origin && !window.location.origin.startsWith('file:')
      ? window.location.origin
      : 'https://qm-manager.vercel.app';
  return `${origin}/api/shopify-webhook?shop_id=${encodeURIComponent(shop.id)}&token=${encodeURIComponent(shop.webhookToken || '')}`;
}

async function copyText(text, successMsg = 'Copié dans le presse-papiers') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, 'success');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    showToast(successMsg, 'success');
  }
}

export function renderShopify(container) {
  const st = getState();
  const tab = ui.subTab.shopify || 'orders';
  const shopifyStores = Array.isArray(st.shopifyStores) ? st.shopifyStores : [];
  const allOrders = Array.isArray(st.shopifyOrders) ? st.shopifyOrders : [];

  const pendingCount = allOrders.filter((o) => o.whatsappStatus === 'pending').length;
  const sentCount = allOrders.filter((o) => o.whatsappStatus === 'sent' || o.whatsappStatus === 'confirmed').length;
  const activeStoresCount = shopifyStores.filter((s) => s.active !== false).length;

  container.innerHTML = `
    <section class="sho-hero-grid">
      <div class="sho-stat-card ${pendingCount > 0 ? 'tone-warning' : 'tone-success'}">
        <div class="sho-stat-top">
          <span class="sho-stat-label">À transférer</span>
          <span class="sho-stat-icon">${icon('clock-alert')}</span>
        </div>
        <div class="sho-stat-value">${pendingCount}</div>
        <div class="sho-stat-hint">${pendingCount > 0 ? 'En attente de transfert WA' : 'File traitée à 100%'}</div>
      </div>

      <div class="sho-stat-card tone-success">
        <div class="sho-stat-top">
          <span class="sho-stat-label">Transférées WA</span>
          <span class="sho-stat-icon">${icon('shield-check')}</span>
        </div>
        <div class="sho-stat-value">${sentCount}</div>
        <div class="sho-stat-hint">Protégées anti-doublon</div>
      </div>

      <div class="sho-stat-card tone-primary">
        <div class="sho-stat-top">
          <span class="sho-stat-label">Total commandes</span>
          <span class="sho-stat-icon">${icon('shopping-bag')}</span>
        </div>
        <div class="sho-stat-value">${allOrders.length}</div>
        <div class="sho-stat-hint">Toutes boutiques Shopify</div>
      </div>

      <div class="sho-stat-card tone-info">
        <div class="sho-stat-top">
          <span class="sho-stat-label">Boutiques actives</span>
          <span class="sho-stat-icon">${icon('store')}</span>
        </div>
        <div class="sho-stat-value">${activeStoresCount}<span class="sho-stat-sub">/${shopifyStores.length}</span></div>
        <div class="sho-stat-hint">Webhooks en temps réel</div>
      </div>
    </section>

    <div class="sho-subnav-bar">
      <div class="sho-segmented" role="tablist">
        <button class="sho-seg-btn ${tab === 'orders' ? 'active' : ''}" data-tab="orders" role="tab">
          ${icon('inbox')}
          <span>Commandes</span>
          <span class="sho-seg-count ${pendingCount > 0 ? 'has-pending' : ''}">${allOrders.length}</span>
        </button>
        <button class="sho-seg-btn ${tab === 'stores' ? 'active' : ''}" data-tab="stores" role="tab">
          ${icon('webhook')}
          <span>Boutiques & Webhooks</span>
          <span class="sho-seg-count">${shopifyStores.length}</span>
        </button>
      </div>

      <div class="sho-subnav-actions">
        ${
          ui.authUser
            ? `<button class="btn btn-secondary btn-sm" id="btn-refresh-shopify" title="Synchroniser les commandes">
                ${icon('refresh-cw')}<span>Actualiser</span>
              </button>`
            : ''
        }
        <button class="btn btn-secondary btn-sm" id="btn-test-shopify-order">
          ${icon('plus')}<span>Simuler</span>
        </button>
        <button class="btn btn-primary btn-sm" id="btn-quick-connect-shop">
          ${icon('link')}<span>Connecter Shopify</span>
        </button>
      </div>
    </div>

    <div id="shopify-tab-content"></div>
  `;

  container.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.subTab.shopify = btn.dataset.tab;
      notify();
    });
  });

  container.querySelector('#btn-refresh-shopify')?.addEventListener('click', async () => {
    if (!ui.authUser?.id) return;
    try {
      const fresh = await loadWorkspaceFromCloud(ui.authUser.id);
      if (fresh) {
        hydrateFromCloud(fresh);
        showToast('Commandes Shopify synchronisées', 'success');
      }
    } catch (err) {
      showToast(`Erreur actualisation : ${err.message}`, 'error');
    }
  });

  container.querySelector('#btn-quick-connect-shop')?.addEventListener('click', () => {
    openShopifyStoreModal();
  });

  container.querySelector('#btn-test-shopify-order')?.addEventListener('click', () => {
    openSimulateOrderModal(shopifyStores);
  });

  const body = container.querySelector('#shopify-tab-content');
  if (tab === 'stores') {
    renderShopifyStoresTab(body, st, shopifyStores);
  } else {
    renderShopifyOrdersTab(body, st, shopifyStores, allOrders);
  }
}

// ============================================================================
// ONGLET 1 : FILE DES COMMANDES SHOPIFY + TRANSFERT WHATSAPP 1 CLIC
// ============================================================================
function renderShopifyOrdersTab(body, st, shopifyStores, allOrders) {
  const storeFilter = ui.shopifyStoreFilter || 'ALL';
  const statusFilter = ui.shopifyStatusFilter || 'ALL';
  const q = (ui.shopifySearch || '').trim().toLowerCase();

  const counts = {
    ALL: allOrders.length,
    pending: allOrders.filter((o) => o.whatsappStatus === 'pending').length,
    sent: allOrders.filter((o) => o.whatsappStatus === 'sent').length,
    confirmed: allOrders.filter((o) => o.whatsappStatus === 'confirmed').length,
    cancelled: allOrders.filter((o) => o.whatsappStatus === 'cancelled').length,
  };

  const filtered = allOrders.filter((o) => {
    if (storeFilter !== 'ALL' && o.shopifyStoreId !== storeFilter && o.shopDomain !== storeFilter) return false;
    if (statusFilter !== 'ALL' && o.whatsappStatus !== statusFilter) return false;
    if (q) {
      const hay = `${o.orderNumber} ${o.customerName} ${o.customerPhone} ${o.shippingCity} ${o.shippingAddress} ${o.shopDomain} ${(o.items || []).map((i) => i.title).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const findShop = (o) =>
    shopifyStores.find((s) => s.id === o.shopifyStoreId || (o.shopDomain && s.shopDomain === o.shopDomain)) || null;

  const statusPills = [
    { id: 'ALL', label: 'Toutes', count: counts.ALL },
    { id: 'pending', label: 'À transférer', count: counts.pending, dot: 'warning' },
    { id: 'sent', label: 'Transférées', count: counts.sent, dot: 'success' },
    { id: 'confirmed', label: 'Confirmées', count: counts.confirmed, dot: 'info' },
    { id: 'cancelled', label: 'Annulées', count: counts.cancelled, dot: 'danger' },
  ];

  body.innerHTML = `
    <div class="sho-panel">
      <div class="sho-toolbar-row">
        <div class="sho-status-pills" role="group" aria-label="Filtrer par statut">
          ${statusPills
            .map(
              (p) => `
              <button class="sho-pill ${statusFilter === p.id ? 'active' : ''}" data-filter-status="${p.id}">
                ${p.dot ? `<span class="sho-dot tone-${p.dot}"></span>` : ''}
                <span>${p.label}</span>
                <span class="sho-pill-num">${p.count}</span>
              </button>
            `
            )
            .join('')}
        </div>

        <div class="sho-search-group">
          <div class="search-box sho-search-input">
            ${icon('search')}
            <input class="input" id="shopify-search" placeholder="Rechercher #commande, client, tél, ville..." value="${esc(ui.shopifySearch || '')}" />
          </div>
          ${
            shopifyStores.length > 1
              ? `<select class="select sho-store-select" id="shopify-filter-store" aria-label="Filtrer par boutique Shopify">
                  <option value="ALL">Toutes les boutiques</option>
                  ${shopifyStores
                    .map((s) => `<option value="${s.id}" ${storeFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
                    .join('')}
                </select>`
              : ''
          }
        </div>
      </div>

      ${
        filtered.length
          ? `<div class="sho-orders-grid">
              ${filtered
                .map((o) => {
                  const shop = findShop(o);
                  const statusMeta = SHOPIFY_WA_STATUSES[o.whatsappStatus] || SHOPIFY_WA_STATUSES.pending;
                  const alreadySent =
                    num(o.whatsappSentCount) > 0 || o.whatsappStatus === 'sent' || o.whatsappStatus === 'confirmed';
                  const shopLabel = shop?.name || o.shopDomain || 'Boutique Shopify';
                  const locationText = [o.shippingCity, o.shippingAddress].filter(Boolean).join(' · ') || 'Adresse non renseignée';
                  const itemsList = Array.isArray(o.items) && o.items.length ? o.items : [{ title: 'Article', qty: 1 }];

                  return `
                    <article class="sho-order-card status-${esc(o.whatsappStatus || 'pending')}">
                      <header class="sho-card-head">
                        <div class="sho-card-head-left">
                          <span class="sho-order-badge">${esc(o.orderNumber)}</span>
                          <span class="sho-shop-chip">${icon('store')}<span>${esc(shopLabel)}</span></span>
                          <span class="sho-status-chip tone-${statusMeta.tone}">
                            <span class="sho-dot tone-${statusMeta.tone}"></span>
                            ${esc(statusMeta.label)}
                          </span>
                        </div>
                        <div class="sho-card-head-right">
                          <div class="sho-price">${money(o.totalPrice, o.currency || 'XOF')}</div>
                          <div class="sho-date">${formatShortDate(o.orderDate)}</div>
                        </div>
                      </header>

                      <div class="sho-card-body">
                        <div class="sho-info-block sho-customer-block">
                          <div class="sho-avatar">${esc(initials(o.customerName || 'CS'))}</div>
                          <div class="sho-customer-details">
                            <div class="sho-customer-name">${esc(o.customerName || 'Client Shopify')}</div>
                            <div class="sho-customer-line">
                              ${icon('phone')}
                              <span>${esc(o.customerPhone || 'Non renseigné')}</span>
                            </div>
                            <div class="sho-customer-line">
                              ${icon('map-pin')}
                              <span>${esc(locationText)}</span>
                            </div>
                          </div>
                        </div>

                        <div class="sho-info-block sho-items-block">
                          <div class="sho-block-label">${icon('package')}<span>Articles commandés</span></div>
                          <ul class="sho-items-list">
                            ${itemsList
                              .map(
                                (it) => `
                                <li>
                                  <span class="sho-item-qty">${Math.max(1, num(it.qty) || 1)}×</span>
                                  <span class="sho-item-title">${esc(it.title || 'Article')}${it.variant ? ` <em>(${esc(it.variant)})</em>` : ''}</span>
                                </li>
                              `
                              )
                              .join('')}
                          </ul>
                          ${
                            o.note
                              ? `<div class="sho-note-pill">${icon('sticky-note')}<span>${esc(o.note)}</span></div>`
                              : ''
                          }
                        </div>
                      </div>

                      ${
                        alreadySent
                          ? `<div class="sho-antidup-strip">
                              ${icon('shield-check')}
                              <span>
                                Transférée sur WhatsApp${o.whatsappSentBy ? ` par <strong>${esc(o.whatsappSentBy)}</strong>` : ''}${o.whatsappSentAt ? ` · ${formatShortDate(o.whatsappSentAt)}` : ''}
                              </span>
                              <span class="sho-sent-count">${Math.max(1, num(o.whatsappSentCount))}×</span>
                            </div>`
                          : ''
                      }

                      <footer class="sho-card-footer">
                        <button
                          class="btn sho-wa-cta ${alreadySent ? 'is-sent' : 'is-primary'}"
                          data-wa-transfer="${o.id}"
                        >
                          ${icon(alreadySent ? 'shield-alert' : 'send')}
                          <span>${alreadySent ? `Déjà transférée (${Math.max(1, num(o.whatsappSentCount))}×) · Renvoyer` : 'Transférer sur WhatsApp'}</span>
                        </button>

                        <div class="sho-footer-tools">
                          ${
                            cleanWhatsAppPhone(o.customerPhone)
                              ? `<button class="sho-tool-btn" data-wa-client="${o.id}" title="Contacter le client sur WhatsApp">
                                  ${icon('message-circle')}<span>Client</span>
                                </button>`
                              : ''
                          }
                          <button class="sho-tool-btn" data-copy-msg="${o.id}" title="Copier le message WhatsApp">
                            ${icon('copy')}<span>Copier</span>
                          </button>
                          <select class="select sho-status-select" data-status-order="${o.id}" aria-label="Changer le statut">
                            <option value="pending" ${o.whatsappStatus === 'pending' ? 'selected' : ''}>À transférer</option>
                            <option value="sent" ${o.whatsappStatus === 'sent' ? 'selected' : ''}>Transférée WA</option>
                            <option value="confirmed" ${o.whatsappStatus === 'confirmed' ? 'selected' : ''}>Confirmée</option>
                            <option value="cancelled" ${o.whatsappStatus === 'cancelled' ? 'selected' : ''}>Annulée</option>
                          </select>
                          <button class="sho-tool-icon danger" data-del-order="${o.id}" title="Supprimer la commande" aria-label="Supprimer">
                            ${icon('trash-2')}
                          </button>
                        </div>
                      </footer>
                    </article>
                  `;
                })
                .join('')}
            </div>`
          : `<div class="sho-empty-wrap">
              ${emptyState({
                iconName: 'shopping-cart',
                title: shopifyStores.length ? 'Aucune commande dans ce filtre' : 'Aucune boutique Shopify connectée',
                subtitle: shopifyStores.length
                  ? 'Les nouvelles commandes Shopify apparaîtront ici automatiquement en temps réel. Vous pouvez aussi tester avec le bouton « Simuler ».'
                  : 'Connectez votre première boutique Shopify pour recevoir automatiquement vos commandes et les transférer sur WhatsApp en 1 clic.',
              })}
            </div>`
      }
    </div>
  `;

  // Filtres pills
  body.querySelectorAll('[data-filter-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.shopifyStatusFilter = btn.dataset.filterStatus;
      notify();
    });
  });

  // Recherche & filtre boutique
  body.querySelector('#shopify-search')?.addEventListener('input', (e) => {
    ui.shopifySearch = e.target.value;
    renderShopifyOrdersTab(body, getState(), getState().shopifyStores || [], getState().shopifyOrders || []);
    refreshIcons(body);
  });
  body.querySelector('#shopify-filter-store')?.addEventListener('change', (e) => {
    ui.shopifyStoreFilter = e.target.value;
    notify();
  });

  // Transfert WhatsApp 1 clic avec protection ANTI-DOUBLON
  body.querySelectorAll('[data-wa-transfer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const orderId = btn.dataset.waTransfer;
      const order = (getState().shopifyOrders || []).find((o) => o.id === orderId);
      if (!order) return;
      const shop = findShop(order);
      const message = buildWhatsAppOrderMessage(order, shop);
      const targetPhone = shop?.whatsappPhone || '';
      const url = buildWhatsAppUrl(targetPhone, message);

      const alreadySent =
        num(order.whatsappSentCount) > 0 || order.whatsappStatus === 'sent' || order.whatsappStatus === 'confirmed';
      if (alreadySent) {
        const who = order.whatsappSentBy ? `par ${order.whatsappSentBy}` : 'par un membre de l’équipe';
        const when = order.whatsappSentAt ? `le ${formatShortDate(order.whatsappSentAt)}` : '';
        confirmDialog({
          title: '⚠️ Protection Anti-Doublon WhatsApp',
          message: `La commande ${order.orderNumber} (${order.customerName}) a DÉJÀ été transférée sur WhatsApp ${who} ${when} (${Math.max(1, num(order.whatsappSentCount))} fois). Voulez-vous vraiment la renvoyer ?`,
          confirmLabel: 'Oui, renvoyer sur WhatsApp',
          danger: true,
          onConfirm: () => {
            markShopifyOrderWhatsAppSent(order.id);
            window.open(url, '_blank', 'noopener,noreferrer');
            showToast(`Commande ${order.orderNumber} renvoyée sur WhatsApp`, 'warning');
          },
        });
      } else {
        markShopifyOrderWhatsAppSent(order.id);
        window.open(url, '_blank', 'noopener,noreferrer');
        showToast(`Commande ${order.orderNumber} marquée transférée et ouverte dans WhatsApp`, 'success');
      }
    });
  });

  // Contacter le client sur WhatsApp
  body.querySelectorAll('[data-wa-client]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = (getState().shopifyOrders || []).find((o) => o.id === btn.dataset.waClient);
      if (!order || !cleanWhatsAppPhone(order.customerPhone)) return;
      const shop = findShop(order);
      const shopName = shop?.name || order.shopDomain || 'Quality Market';
      const msg = `Bonjour ${order.customerName || ''}, nous vous contactons au sujet de votre commande ${order.orderNumber} sur ${shopName} (${money(order.totalPrice, order.currency || 'XOF')}). Pouvez-vous confirmer votre disponibilité pour la livraison ?`;
      window.open(buildWhatsAppUrl(order.customerPhone, msg), '_blank', 'noopener,noreferrer');
    });
  });

  // Copier message formaté
  body.querySelectorAll('[data-copy-msg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = (getState().shopifyOrders || []).find((o) => o.id === btn.dataset.copyMsg);
      if (!order) return;
      const shop = findShop(order);
      copyText(buildWhatsAppOrderMessage(order, shop), `Message de ${order.orderNumber} copié`);
    });
  });

  // Changer statut
  body.querySelectorAll('[data-status-order]').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      updateShopifyOrderStatus(sel.dataset.statusOrder, e.target.value);
      showToast('Statut de commande mis à jour', 'success');
    });
  });

  // Supprimer commande
  body.querySelectorAll('[data-del-order]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const order = (getState().shopifyOrders || []).find((o) => o.id === btn.dataset.delOrder);
      confirmDialog({
        title: 'Supprimer la commande',
        message: `Supprimer définitivement la commande ${order?.orderNumber || ''} de la file ?`,
        danger: true,
        onConfirm: () => {
          deleteShopifyOrder(btn.dataset.delOrder);
          showToast('Commande supprimée', 'success');
        },
      });
    });
  });
}

// ============================================================================
// ONGLET 2 : BOUTIQUES SHOPIFY CONNECTÉES & CONFIGURATION WEBHOOKS
// ============================================================================
function renderShopifyStoresTab(body, st, shopifyStores) {
  body.innerHTML = `
    <div class="sho-panel" style="margin-bottom:18px">
      <div class="sho-panel-head">
        <div>
          <h3 class="bento-title">Boutiques Shopify connectées</h3>
          <p class="bento-sub">Chaque boutique dispose de son propre webhook sécurisé et de son modèle WhatsApp</p>
        </div>
        <button class="btn btn-primary btn-sm" id="btn-add-shopify-store">
          ${icon('plus')}<span>Nouvelle boutique</span>
        </button>
      </div>

      ${
        shopifyStores.length
          ? `<div class="sho-stores-grid">
              ${shopifyStores
                .map((s) => {
                  const webhookUrl = getWebhookUrl(s);
                  const orderCount = (st.shopifyOrders || []).filter((o) => o.shopifyStoreId === s.id).length;
                  const linkedQmStore = (st.stores || []).find((q) => q.id === s.storeId);
                  const isActive = s.active !== false;
                  return `
                    <div class="sho-store-card">
                      <div class="sho-store-head">
                        <div class="sho-store-brand">
                          <div class="sho-store-icon">${icon('store')}</div>
                          <div style="min-width:0">
                            <div class="sho-store-title-row">
                              <strong>${esc(s.name)}</strong>
                              <span class="sho-status-chip tone-${isActive ? 'success' : 'neutral'}">
                                <span class="sho-dot tone-${isActive ? 'success' : 'neutral'}"></span>
                                ${isActive ? 'Actif' : 'En pause'}
                              </span>
                            </div>
                            <div class="sho-store-domain">${esc(s.shopDomain)}</div>
                          </div>
                        </div>
                        <div class="sho-store-btns">
                          <button class="sho-tool-icon" data-toggle-shop="${s.id}" title="${isActive ? 'Mettre en pause' : 'Activer'}">
                            ${icon(isActive ? 'pause' : 'play')}
                          </button>
                          <button class="sho-tool-icon" data-edit-shop="${s.id}" title="Modifier">${icon('pencil')}</button>
                          <button class="sho-tool-icon danger" data-del-shop="${s.id}" title="Supprimer">${icon('trash-2')}</button>
                        </div>
                      </div>

                      <div class="sho-store-specs">
                        <div class="sho-spec">
                          <span class="sho-spec-k">Commandes</span>
                          <span class="sho-spec-v">${orderCount} reçue(s)</span>
                        </div>
                        <div class="sho-spec">
                          <span class="sho-spec-k">Destinataire WA</span>
                          <span class="sho-spec-v">${s.whatsappPhone ? esc(s.whatsappPhone) : 'Choix libre'}</span>
                        </div>
                        <div class="sho-spec">
                          <span class="sho-spec-k">Boutique QM</span>
                          <span class="sho-spec-v">${linkedQmStore ? esc(linkedQmStore.name) : 'Non liée'}</span>
                        </div>
                        <div class="sho-spec">
                          <span class="sho-spec-k">Sécurité</span>
                          <span class="sho-spec-v">${s.webhookSecret ? 'HMAC + Token' : 'Token unique'}</span>
                        </div>
                      </div>

                      <div class="sho-webhook-box">
                        <div class="sho-webhook-label">
                          ${icon('link-2')}
                          <span>URL Webhook · Création de commande (JSON)</span>
                        </div>
                        <code class="sho-webhook-code">${esc(webhookUrl)}</code>
                        <div class="sho-webhook-actions">
                          <button class="sho-tool-btn" data-copy-webhook="${s.id}">
                            ${icon('copy')}<span>Copier l’URL</span>
                          </button>
                          <button class="sho-tool-btn accent" data-test-webhook="${s.id}" title="Envoyer une commande test réelle vers Vercel">
                            ${icon('zap')}<span>Tester en direct</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : `<div class="sho-empty-wrap">
              ${emptyState({
                iconName: 'link',
                title: 'Aucune boutique Shopify configurée',
                subtitle: 'Cliquez sur « Nouvelle boutique » pour générer votre URL Webhook en 10 secondes.',
              })}
            </div>`
      }
    </div>

    <div class="sho-panel">
      <div class="sho-panel-head" style="margin-bottom:14px">
        <div>
          <h3 class="bento-title">Connexion Shopify en 3 étapes</h3>
          <p class="bento-sub">À répéter une seule fois par boutique Shopify</p>
        </div>
      </div>
      <div class="sho-guide-grid">
        <div class="sho-guide-card">
          <div class="sho-step-badge">1</div>
          <div>
            <strong>Ajoutez votre boutique</strong>
            <p>Renseignez le domaine <code>.myshopify.com</code> et copiez l’URL Webhook générée.</p>
          </div>
        </div>
        <div class="sho-guide-card">
          <div class="sho-step-badge">2</div>
          <div>
            <strong>Créez le webhook dans Shopify</strong>
            <p><em>Paramètres → Notifications → Webhooks → Créer un webhook</em> : <strong>Création de commande</strong>, format <strong>JSON</strong>.</p>
          </div>
        </div>
        <div class="sho-guide-card">
          <div class="sho-step-badge">3</div>
          <div>
            <strong>Testez en 1 clic</strong>
            <p>Cliquez sur <strong>Tester en direct</strong> ci-dessus pour vérifier la réception instantanée dans votre file.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  body.querySelector('#btn-add-shopify-store')?.addEventListener('click', () => openShopifyStoreModal());

  body.querySelectorAll('[data-copy-webhook]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const shop = (getState().shopifyStores || []).find((s) => s.id === btn.dataset.copyWebhook);
      if (shop) copyText(getWebhookUrl(shop), 'URL Webhook copiée');
    });
  });

  body.querySelectorAll('[data-test-webhook]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const shop = (getState().shopifyStores || []).find((s) => s.id === btn.dataset.testWebhook);
      if (!shop) return;
      btn.disabled = true;
      const testNum = Math.floor(1000 + Math.random() * 8999);
      try {
        if (!ui.authUser?.id) {
          showToast('Connectez-vous à votre compte Cloud Supabase avant de tester le webhook.', 'error');
          return;
        }
        const syncRes = await upsertShopifyStoreToCloud(ui.authUser.id, shop);
        if (!syncRes.ok) {
          showToast(`Erreur Supabase (shopify_stores) : ${syncRes.error}`, 'error');
          return;
        }
        const res = await fetch(`${getWebhookUrl(shop)}&test=1`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Shop-Domain': shop.shopDomain,
          },
          body: JSON.stringify({
            id: Date.now(),
            name: `#TEST-${testNum}`,
            total_price: '15000',
            currency: 'XOF',
            financial_status: 'pending',
            note: 'Test de connexion Webhook depuis QM Manager',
            shipping_address: {
              name: 'Client Test Webhook',
              phone: '+228 90 00 00 00',
              address1: 'Boulevard du 13 Janvier',
              city: 'Lomé',
            },
            line_items: [{ title: 'Produit Test Shopify', quantity: 1, price: '15000' }],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(`Webhook HTTP ${res.status} : ${data.error || 'Erreur serveur'}`, 'error');
        } else {
          showToast(`Webhook OK ! Commande ${data.order_number || `#TEST-${testNum}`} reçue !`, 'success');
          if (ui.authUser?.id) {
            const remote = await fetchShopifyOrdersFromCloud(ui.authUser.id);
            if (remote) mergeIncomingShopifyOrders(remote);
          }
          ui.subTab.shopify = 'orders';
          notify();
        }
      } catch (err) {
        showToast(`Échec test webhook : ${err.message}`, 'error');
      } finally {
        btn.disabled = false;
      }
    });
  });

  body.querySelectorAll('[data-toggle-shop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      toggleShopifyStoreActive(btn.dataset.toggleShop);
      showToast('Statut du webhook mis à jour', 'success');
    });
  });

  body.querySelectorAll('[data-edit-shop]').forEach((btn) => {
    btn.addEventListener('click', () => openShopifyStoreModal(btn.dataset.editShop));
  });

  body.querySelectorAll('[data-del-shop]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const shop = (getState().shopifyStores || []).find((s) => s.id === btn.dataset.delShop);
      confirmDialog({
        title: 'Déconnecter la boutique Shopify',
        message: `Supprimer la configuration webhook de « ${shop?.name || ''} » ? Les commandes déjà reçues resteront dans l’historique.`,
        danger: true,
        onConfirm: () => {
          deleteShopifyStore(btn.dataset.delShop);
          showToast('Boutique Shopify déconnectée', 'success');
        },
      });
    });
  });
}

// ============================================================================
// MODALE : CONNECTER / MODIFIER UNE BOUTIQUE SHOPIFY
// ============================================================================
function openShopifyStoreModal(id = null) {
  const st = getState();
  const existing = id ? (st.shopifyStores || []).find((s) => s.id === id) : null;
  const formId = 'form-shopify-store';

  openModal(
    existing ? `Modifier ${existing.name}` : 'Connecter une boutique Shopify',
    `
      <form id="${formId}" class="form-grid">
        <div class="field">
          <label>Nom de la boutique *</label>
          <input class="input" name="name" required placeholder="Ex: Quality Market Lomé" value="${esc(existing?.name || '')}" />
        </div>
        <div class="field">
          <label>Domaine Shopify *</label>
          <input class="input" name="shopDomain" required placeholder="ex: quality-market.myshopify.com" value="${esc(existing?.shopDomain || '')}" />
        </div>
        <div class="field">
          <label>Boutique QM Manager liée (optionnel)</label>
          <select class="select" name="storeId">
            <option value="">Aucune liaison</option>
            ${(st.stores || [])
              .map((q) => `<option value="${q.id}" ${existing?.storeId === q.id ? 'selected' : ''}>${esc(q.name)}</option>`)
              .join('')}
          </select>
        </div>
        <div class="field">
          <label>Numéro WhatsApp destinataire (optionnel)</label>
          <input class="input" name="whatsappPhone" inputmode="tel" placeholder="Ex: 22890123456 (vide = choisir le groupe/contact)" value="${esc(existing?.whatsappPhone || '')}" />
        </div>
        <div class="field full">
          <label>Secret Webhook Shopify HMAC (optionnel)</label>
          <input class="input" name="webhookSecret" placeholder="Clé secrète affichée en bas de Shopify > Paramètres > Notifications > Webhooks" value="${esc(existing?.webhookSecret || '')}" />
        </div>
        <div class="field full">
          <label>Modèle de message WhatsApp</label>
          <textarea class="textarea" name="messageTemplate" rows="7" style="font-family:monospace;font-size:12.5px">${esc(existing?.messageTemplate || DEFAULT_WA_TEMPLATE)}</textarea>
          <small style="color:var(--text-muted);font-size:11.5px;margin-top:4px;display:block">
            Variables : <code>{order_number}</code>, <code>{store}</code>, <code>{customer}</code>, <code>{phone}</code>, <code>{address}</code>, <code>{city}</code>, <code>{items}</code>, <code>{total}</code>, <code>{note}</code>
          </small>
        </div>
        <div class="modal-actions full">
          <button class="btn btn-secondary" type="button" id="cancel-shopify-store">Annuler</button>
          <button class="btn btn-primary" type="submit">${existing ? 'Enregistrer' : 'Générer le Webhook'}</button>
        </div>
      </form>
    `,
    (el) => {
      el.querySelector('#cancel-shopify-store')?.addEventListener('click', closeModal);
      el.querySelector(`#${formId}`)?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        try {
          saveShopifyStore(
            {
              name: fd.get('name'),
              shopDomain: fd.get('shopDomain'),
              storeId: fd.get('storeId'),
              whatsappPhone: fd.get('whatsappPhone'),
              webhookSecret: fd.get('webhookSecret'),
              messageTemplate: fd.get('messageTemplate'),
              active: existing ? existing.active : true,
            },
            id
          );
          closeModal();
          ui.subTab.shopify = 'stores';
          notify();
          showToast(existing ? 'Boutique Shopify mise à jour' : 'Boutique Shopify connectée — copiez son URL Webhook !', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  );
}

// ============================================================================
// MODALE : SIMULER / AJOUTER UNE COMMANDE SHOPIFY (POUR TEST IMMÉDIAT)
// ============================================================================
function openSimulateOrderModal(shopifyStores) {
  const formId = 'form-sim-shopify';
  const randNum = Math.floor(1000 + Math.random() * 8999);
  const defaultShop = shopifyStores[0] || null;

  openModal(
    'Simuler / Ajouter une commande Shopify',
    `
      <form id="${formId}" class="form-grid">
        <div class="field">
          <label>Boutique Shopify</label>
          <select class="select" name="shopifyStoreId">
            ${
              shopifyStores.length
                ? shopifyStores.map((s) => `<option value="${s.id}">${esc(s.name)} (${esc(s.shopDomain)})</option>`).join('')
                : '<option value="">Boutique Shopify Test</option>'
            }
          </select>
        </div>
        <div class="field">
          <label>N° Commande *</label>
          <input class="input" name="orderNumber" required value="#${randNum}" />
        </div>
        <div class="field">
          <label>Nom du client *</label>
          <input class="input" name="customerName" required placeholder="Ex: Koffi Mensah" value="Koffi Mensah" />
        </div>
        <div class="field">
          <label>Téléphone client *</label>
          <input class="input" name="customerPhone" inputmode="tel" required placeholder="+228 90 12 34 56" value="+228 90 12 34 56" />
        </div>
        <div class="field">
          <label>Ville</label>
          <input class="input" name="shippingCity" placeholder="Ex: Lomé" value="Lomé" />
        </div>
        <div class="field">
          <label>Adresse de livraison</label>
          <input class="input" name="shippingAddress" placeholder="Quartier, repère..." value="Agoè Nyivé, Carrefour 2 Lions" />
        </div>
        <div class="field">
          <label>Article commandé *</label>
          <input class="input" name="itemTitle" required value="Pack Montre Luxe + Bracelet" />
        </div>
        <div class="field">
          <label>Quantité</label>
          <input class="input" type="number" min="1" name="qty" inputmode="numeric" value="1" />
        </div>
        <div class="field">
          <label>Montant total *</label>
          <input class="input" type="number" step="any" min="0" name="totalPrice" inputmode="decimal" required value="25000" />
        </div>
        <div class="field">
          <label>Devise</label>
          <select class="select" name="currency">
            ${CURRENCIES.map((c) => `<option value="${c.code}" ${c.code === 'XOF' ? 'selected' : ''}>${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="field full">
          <label>Note client / livraison</label>
          <input class="input" name="note" placeholder="Ex: Appeler avant livraison" value="Paiement à la livraison (COD)" />
        </div>
        <div class="modal-actions full">
          <button class="btn btn-secondary" type="button" id="cancel-sim-shopify">Annuler</button>
          <button class="btn btn-primary" type="submit">Enregistrer la commande</button>
        </div>
      </form>
    `,
    (el) => {
      el.querySelector('#cancel-sim-shopify')?.addEventListener('click', closeModal);
      el.querySelector(`#${formId}`)?.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const selectedId = fd.get('shopifyStoreId') || '';
        const shop = shopifyStores.find((s) => s.id === selectedId) || defaultShop;
        const orderNum = String(fd.get('orderNumber') || `#${randNum}`).trim();
        const res = receiveShopifyOrder({
          shopifyStoreId: shop?.id || '',
          storeId: shop?.storeId || '',
          shopDomain: shop?.shopDomain || 'boutique-test.myshopify.com',
          shopifyOrderId: `${shop?.id || 'manual'}_${orderNum.replace('#', '')}_${Date.now()}`,
          orderNumber: orderNum,
          customerName: fd.get('customerName'),
          customerPhone: fd.get('customerPhone'),
          shippingCity: fd.get('shippingCity'),
          shippingAddress: fd.get('shippingAddress'),
          itemTitle: fd.get('itemTitle'),
          qty: num(fd.get('qty')) || 1,
          totalPrice: num(fd.get('totalPrice')),
          currency: fd.get('currency') || 'XOF',
          note: fd.get('note'),
          orderDate: `${todayStr()}T${new Date().toTimeString().slice(0, 8)}`,
        });
        if (res.duplicate) {
          showToast('Commande déjà présente (anti-doublon)', 'warning');
          return;
        }
        closeModal();
        showToast(`Commande ${orderNum} ajoutée — prête à transférer sur WhatsApp !`, 'success');
      });
    }
  );
}
