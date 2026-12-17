// Module Commandes Shopify Multi-Boutiques & Transfert WhatsApp 1 Clic (Anti-Doublon)
import { CURRENCIES, DEFAULT_WA_TEMPLATE, SHOPIFY_WA_STATUSES } from '../core/constants.js';
import { getState, notify, ui } from '../core/store.js';
import { esc, money, num, todayStr } from '../core/utils.js';
import { closeModal, confirmDialog, emptyState, icon, kpiCard, openModal, refreshIcons, showToast } from '../layout/ui.js';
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
import { hydrateFromCloud, mergeIncomingShopifyOrders } from '../core/store.js';

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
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
    <div class="kpi-grid kpi-grid-4">
      ${kpiCard({
        label: 'À transférer WhatsApp',
        value: String(pendingCount),
        sub: pendingCount > 0 ? 'En attente de transfert équipe' : 'Toutes les commandes sont traitées',
        tone: pendingCount > 0 ? 'warning' : 'success',
        iconName: 'clock-alert',
      })}
      ${kpiCard({
        label: 'Transférées WhatsApp',
        value: String(sentCount),
        sub: 'Protégées contre les doublons',
        tone: 'success',
        iconName: 'check-check',
      })}
      ${kpiCard({
        label: 'Commandes reçues',
        value: String(allOrders.length),
        sub: 'Toutes boutiques Shopify confondues',
        tone: 'primary',
        iconName: 'shopping-cart',
      })}
      ${kpiCard({
        label: 'Boutiques Shopify',
        value: `${activeStoresCount} / ${shopifyStores.length}`,
        sub: 'Webhooks actifs en temps réel',
        tone: 'info',
        iconName: 'store',
      })}
    </div>

    <div class="tabs-bar" style="margin-bottom:18px">
      <button class="tab-btn ${tab === 'orders' ? 'active' : ''}" data-tab="orders">
        Commandes reçues (${allOrders.length})
        ${pendingCount > 0 ? `<span class="badge warning" style="margin-left:6px">${pendingCount}</span>` : ''}
      </button>
      <button class="tab-btn ${tab === 'stores' ? 'active' : ''}" data-tab="stores">
        Boutiques Shopify & Webhooks (${shopifyStores.length})
      </button>
    </div>

    <div id="shopify-tab-content"></div>
  `;

  container.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.subTab.shopify = btn.dataset.tab;
      notify();
    });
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

  body.innerHTML = `
    <div class="bento-card">
      <div class="toolbar" style="margin-bottom:14px">
        <div>
          <h3 class="bento-title">File des Commandes Shopify</h3>
          <p class="bento-sub">Transfert WhatsApp en 1 clic sans API Business — suivi anti-doublon par commande</p>
        </div>
        <div class="toolbar-actions">
          ${
            ui.authUser
              ? `<button class="btn btn-secondary" id="btn-refresh-shopify" title="Synchroniser les nouvelles commandes">
                  ${icon('refresh-cw')}<span>Actualiser</span>
                </button>`
              : ''
          }
          <button class="btn btn-secondary" id="btn-test-shopify-order">
            ${icon('plus')}<span>Simuler / Ajouter</span>
          </button>
          <button class="btn btn-primary" id="btn-quick-connect-shop">
            ${icon('link')}<span>Connecter Shopify</span>
          </button>
        </div>
      </div>

      <div class="shopify-filters-bar">
        <div class="search-box" style="flex:1;min-width:180px">
          ${icon('search')}
          <input class="input" id="shopify-search" placeholder="Rechercher #commande, client, tél, ville..." value="${esc(ui.shopifySearch || '')}" />
        </div>
        <select class="select" id="shopify-filter-store" aria-label="Filtrer par boutique Shopify">
          <option value="ALL">Toutes les boutiques Shopify</option>
          ${shopifyStores
            .map((s) => `<option value="${s.id}" ${storeFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
            .join('')}
        </select>
        <select class="select" id="shopify-filter-status" aria-label="Filtrer par statut WhatsApp">
          <option value="ALL" ${statusFilter === 'ALL' ? 'selected' : ''}>Tous les statuts</option>
          <option value="pending" ${statusFilter === 'pending' ? 'selected' : ''}>À transférer</option>
          <option value="sent" ${statusFilter === 'sent' ? 'selected' : ''}>Transférées WA</option>
          <option value="confirmed" ${statusFilter === 'confirmed' ? 'selected' : ''}>Confirmées</option>
          <option value="cancelled" ${statusFilter === 'cancelled' ? 'selected' : ''}>Annulées</option>
        </select>
      </div>

      ${
        filtered.length
          ? `<div class="shopify-orders-list">
              ${filtered
                .map((o) => {
                  const shop = findShop(o);
                  const statusMeta = SHOPIFY_WA_STATUSES[o.whatsappStatus] || SHOPIFY_WA_STATUSES.pending;
                  const alreadySent = num(o.whatsappSentCount) > 0 || o.whatsappStatus === 'sent' || o.whatsappStatus === 'confirmed';
                  const itemsSummary = (o.items || [])
                    .map((it) => `${Math.max(1, num(it.qty) || 1)}× ${it.title}${it.variant ? ` (${it.variant})` : ''}`)
                    .join(' • ');
                  const shopLabel = shop?.name || o.shopDomain || 'Boutique Shopify';

                  return `
                    <article class="shopify-order-card ${alreadySent ? 'is-sent' : 'is-pending'}">
                      <div class="shopify-order-head">
                        <div class="shopify-order-id-wrap">
                          <span class="shopify-order-num">${esc(o.orderNumber)}</span>
                          <span class="badge info">${esc(shopLabel)}</span>
                          <span class="badge ${statusMeta.tone}">${esc(statusMeta.label)}</span>
                        </div>
                        <div class="shopify-order-amount">${money(o.totalPrice, o.currency || 'XOF')}</div>
                      </div>

                      <div class="shopify-order-meta">
                        <span>${icon('user')}<strong>${esc(o.customerName || 'Client')}</strong></span>
                        <span>${icon('phone')}${esc(o.customerPhone || 'Sans téléphone')}</span>
                        <span>${icon('map-pin')}${esc([o.shippingCity, o.shippingAddress].filter(Boolean).join(' — ') || 'Adresse non renseignée')}</span>
                        <span>${icon('calendar')}${formatDateTime(o.orderDate)}</span>
                      </div>

                      <div class="shopify-order-items">
                        ${icon('package')}
                        <span>${esc(itemsSummary || '1× Article')}</span>
                      </div>

                      ${o.note ? `<div class="shopify-order-note">${icon('sticky-note')}<span>${esc(o.note)}</span></div>` : ''}

                      ${
                        alreadySent
                          ? `<div class="shopify-antidup-banner">
                              ${icon('shield-check')}
                              <span>
                                <strong>Déjà transférée sur WhatsApp</strong>
                                ${o.whatsappSentBy ? ` par <strong>${esc(o.whatsappSentBy)}</strong>` : ''}
                                ${o.whatsappSentAt ? ` le ${formatDateTime(o.whatsappSentAt)}` : ''}
                                ${num(o.whatsappSentCount) > 0 ? ` (${num(o.whatsappSentCount)}×)` : ''}
                              </span>
                            </div>`
                          : ''
                      }

                      <div class="shopify-order-actions">
                        <button
                          class="btn ${alreadySent ? 'btn-wa-sent' : 'btn-wa-primary'}"
                          data-wa-transfer="${o.id}"
                        >
                          ${icon(alreadySent ? 'shield-alert' : 'send')}
                          <span>${alreadySent ? `Déjà transférée (×${Math.max(1, num(o.whatsappSentCount))}) — Renvoyer` : 'Transférer sur WhatsApp'}</span>
                        </button>

                        <div class="shopify-order-subactions">
                          ${
                            cleanWhatsAppPhone(o.customerPhone)
                              ? `<button class="btn btn-secondary btn-sm" data-wa-client="${o.id}" title="Ouvrir WhatsApp avec le client">
                                  ${icon('message-circle')}<span>Client</span>
                                </button>`
                              : ''
                          }
                          <button class="btn btn-secondary btn-sm" data-copy-msg="${o.id}" title="Copier le message WhatsApp">
                            ${icon('copy')}<span>Copier</span>
                          </button>
                          <select class="select select-sm" data-status-order="${o.id}" aria-label="Changer le statut">
                            <option value="pending" ${o.whatsappStatus === 'pending' ? 'selected' : ''}>À transférer</option>
                            <option value="sent" ${o.whatsappStatus === 'sent' ? 'selected' : ''}>Transférée WA</option>
                            <option value="confirmed" ${o.whatsappStatus === 'confirmed' ? 'selected' : ''}>Confirmée</option>
                            <option value="cancelled" ${o.whatsappStatus === 'cancelled' ? 'selected' : ''}>Annulée</option>
                          </select>
                          <button class="icon-btn" data-del-order="${o.id}" title="Supprimer la commande" aria-label="Supprimer">
                            ${icon('trash-2')}
                          </button>
                        </div>
                      </div>
                    </article>
                  `;
                })
                .join('')}
            </div>`
          : emptyState({
              iconName: 'shopping-cart',
              title: shopifyStores.length ? 'Aucune commande Shopify trouvée' : 'Aucune boutique Shopify connectée',
              subtitle: shopifyStores.length
                ? 'Les nouvelles commandes apparaîtront ici automatiquement dès qu’un client commande sur Shopify. Vous pouvez aussi tester avec le bouton « Simuler / Ajouter ».'
                : 'Connectez votre première boutique Shopify pour recevoir automatiquement vos commandes et les transférer sur WhatsApp en 1 clic.',
            })
      }
    </div>
  `;

  // Recherche & filtres
  body.querySelector('#shopify-search')?.addEventListener('input', (e) => {
    ui.shopifySearch = e.target.value;
    renderShopifyOrdersTab(body, getState(), getState().shopifyStores || [], getState().shopifyOrders || []);
    refreshIcons(body);
  });
  body.querySelector('#shopify-filter-store')?.addEventListener('change', (e) => {
    ui.shopifyStoreFilter = e.target.value;
    notify();
  });
  body.querySelector('#shopify-filter-status')?.addEventListener('change', (e) => {
    ui.shopifyStatusFilter = e.target.value;
    notify();
  });

  // Bouton actualiser depuis Supabase
  body.querySelector('#btn-refresh-shopify')?.addEventListener('click', async () => {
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

  // Connecter boutique Shopify
  body.querySelector('#btn-quick-connect-shop')?.addEventListener('click', () => {
    openShopifyStoreModal();
  });

  // Simuler / ajouter commande manuellement
  body.querySelector('#btn-test-shopify-order')?.addEventListener('click', () => {
    openSimulateOrderModal(shopifyStores);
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

      const alreadySent = num(order.whatsappSentCount) > 0 || order.whatsappStatus === 'sent' || order.whatsappStatus === 'confirmed';
      if (alreadySent) {
        const who = order.whatsappSentBy ? `par ${order.whatsappSentBy}` : 'par un membre de l’équipe';
        const when = order.whatsappSentAt ? `le ${formatDateTime(order.whatsappSentAt)}` : '';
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
    <div class="bento-card" style="margin-bottom:18px">
      <div class="toolbar" style="margin-bottom:16px">
        <div>
          <h3 class="bento-title">Boutiques Shopify connectées (${shopifyStores.length})</h3>
          <p class="bento-sub">Ajoutez autant de boutiques Shopify que nécessaire — chacune dispose de sa propre URL Webhook sécurisée</p>
        </div>
        <div class="toolbar-actions">
          <button class="btn btn-primary" id="btn-add-shopify-store">
            ${icon('plus')}<span>Connecter une boutique Shopify</span>
          </button>
        </div>
      </div>

      ${
        shopifyStores.length
          ? `<div class="shopify-stores-grid">
              ${shopifyStores
                .map((s) => {
                  const webhookUrl = getWebhookUrl(s);
                  const orderCount = (st.shopifyOrders || []).filter((o) => o.shopifyStoreId === s.id).length;
                  const linkedQmStore = (st.stores || []).find((q) => q.id === s.storeId);
                  return `
                    <div class="shopify-store-card">
                      <div class="shopify-store-top">
                        <div>
                          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                            <strong style="font-size:15px">${esc(s.name)}</strong>
                            <span class="badge ${s.active !== false ? 'success' : 'neutral'}">${s.active !== false ? 'Webhook actif' : 'En pause'}</span>
                          </div>
                          <div style="font-size:12.5px;color:var(--text-muted);margin-top:3px">${esc(s.shopDomain)}</div>
                        </div>
                        <div class="table-actions">
                          <button class="icon-btn" data-toggle-shop="${s.id}" title="${s.active !== false ? 'Mettre en pause' : 'Activer'}">
                            ${icon(s.active !== false ? 'pause' : 'play')}
                          </button>
                          <button class="icon-btn" data-edit-shop="${s.id}" title="Modifier">${icon('pencil')}</button>
                          <button class="icon-btn" data-del-shop="${s.id}" title="Supprimer">${icon('trash-2')}</button>
                        </div>
                      </div>

                      <div class="shopify-store-meta">
                        <span>${icon('shopping-cart')}${orderCount} commande(s)</span>
                        <span>${icon('message-circle')}${s.whatsappPhone ? `Destinataire : ${esc(s.whatsappPhone)}` : 'Destinataire : Choix libre WhatsApp (groupe / contact)'}</span>
                        ${linkedQmStore ? `<span>${icon('store')}Liée à ${esc(linkedQmStore.name)}</span>` : ''}
                        <span>${icon('shield')}${s.webhookSecret ? 'Signature HMAC vérifiée' : 'Sécurisée par Token unique'}</span>
                      </div>

                      <div class="webhook-url-box">
                        <label style="font-size:11px;font-weight:700;text-transform:uppercase;color:var(--text-muted);letter-spacing:0.04em">
                          URL Webhook Shopify (Événement : Création de commande)
                        </label>
                        <div class="webhook-url-row">
                          <code class="webhook-url-code">${esc(webhookUrl)}</code>
                          <div style="display:flex;gap:6px;flex-shrink:0">
                            <button class="btn btn-secondary btn-sm" data-copy-webhook="${s.id}">
                              ${icon('copy')}<span>Copier</span>
                            </button>
                            <button class="btn btn-secondary btn-sm" data-test-webhook="${s.id}" title="Envoyer une commande test réelle vers le serveur Vercel">
                              ${icon('zap')}<span>Tester</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>`
          : emptyState({
              iconName: 'link',
              title: 'Aucune boutique Shopify configurée',
              subtitle: 'Cliquez sur « Connecter une boutique Shopify » pour générer votre URL Webhook en 10 secondes.',
            })
      }
    </div>

    <div class="bento-card">
      <h3 class="bento-title" style="margin-bottom:8px">Guide de connexion Shopify (3 étapes)</h3>
      <p class="bento-sub" style="margin-bottom:14px">Répétez ces 3 étapes pour chacune de vos boutiques Shopify :</p>
      <div class="shopify-guide-steps">
        <div class="shopify-guide-step">
          <div class="step-num">1</div>
          <div>
            <strong>Ajoutez la boutique ci-dessus</strong>
            <p>Renseignez son domaine <code>.myshopify.com</code> et copiez l’URL Webhook générée.</p>
          </div>
        </div>
        <div class="shopify-guide-step">
          <div class="step-num">2</div>
          <div>
            <strong>Collez l’URL dans Shopify Admin</strong>
            <p>Dans Shopify : <em>Paramètres → Notifications → Webhooks → Créer un webhook</em>. Choisissez <strong>Création de commande</strong>, format <strong>JSON</strong>, et collez l’URL.</p>
          </div>
        </div>
        <div class="shopify-guide-step">
          <div class="step-num">3</div>
          <div>
            <strong>Copiez la clé de signature (optionnel mais recommandé)</strong>
            <p>Récupérez la clé affichée en bas de la page Webhooks Shopify et collez-la dans « Secret Webhook » pour activer la vérification HMAC-SHA256.</p>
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
        // Garantit que la boutique est bien enregistrée dans Supabase (table shopify_stores) avant le test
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
