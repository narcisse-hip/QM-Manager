// Vercel Serverless Function — Récepteur Webhook multi-boutiques Shopify + Apps COD (EasySell / Releasit)
// URL : https://<votre-domaine>/api/shopify-webhook?shop_id=<ID>&token=<WEBHOOK_TOKEN>
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import * as webpushMod from 'web-push';

const webpush = webpushMod.default || webpushMod;

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    if (req.readableEnded) return resolve(Buffer.alloc(0));
    const chunks = [];
    req.on('data', (chunk) => chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function normalizeUrl(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return '';
  try {
    return new URL(cleaned).origin;
  } catch {
    return cleaned.replace(/\/+$/, '');
  }
}

function verifyShopifyHmac(rawBody, hmacHeader, secret) {
  if (!hmacHeader || !secret) return false;
  const computed = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(String(hmacHeader).trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Normalise une clé texte pour la recherche insensible aux accents/casse */
function normKey(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Parse une chaîne JSON ou x-www-form-urlencoded */
function parseBodyString(text, contentType = '') {
  const trimmed = String(text || '').trim();
  if (!trimmed) return {};
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // continue
    }
  }
  if (contentType.includes('application/x-www-form-urlencoded') || trimmed.includes('=')) {
    const params = new URLSearchParams(trimmed);
    const obj = {};
    for (const [k, v] of params.entries()) {
      obj[k] = v;
    }
    if (typeof obj.payload === 'string' && obj.payload.trim().startsWith('{')) {
      try {
        return JSON.parse(obj.payload);
      } catch {
        // ignore
      }
    }
    return obj;
  }
  return {};
}

/** Collecte toutes les paires clé/valeur depuis note_attributes, line_items.properties, order.note et champs plats EasySell */
export function collectExtraAttributes(order) {
  const entries = [];

  if (Array.isArray(order.note_attributes)) {
    for (const attr of order.note_attributes) {
      if (attr && attr.name && attr.value !== undefined && attr.value !== null && String(attr.value).trim()) {
        entries.push({ key: normKey(attr.name), rawKey: String(attr.name).trim(), value: String(attr.value).trim() });
      }
    }
  } else if (order.note_attributes && typeof order.note_attributes === 'object') {
    for (const [k, v] of Object.entries(order.note_attributes)) {
      if (v !== undefined && v !== null && String(v).trim()) {
        entries.push({ key: normKey(k), rawKey: k, value: String(v).trim() });
      }
    }
  }

  if (Array.isArray(order.line_items)) {
    for (const item of order.line_items) {
      if (Array.isArray(item.properties)) {
        for (const prop of item.properties) {
          if (prop && prop.name && prop.value !== undefined && prop.value !== null && String(prop.value).trim()) {
            entries.push({ key: normKey(prop.name), rawKey: String(prop.name).trim(), value: String(prop.value).trim() });
          }
        }
      }
    }
  }

  // Parsing des lignes "Clé : Valeur" dans order.note (ex: apps COD EasySell / Releasit)
  if (typeof order.note === 'string' && order.note.trim()) {
    for (const line of order.note.split(/\r?\n/)) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) {
          entries.push({ key: normKey(k), rawKey: k, value: v });
        }
      }
    }
  }

  // Champs plats directs (ex: webhook direct EasySell / Make / Zapier)
  for (const [k, v] of Object.entries(order)) {
    if (typeof v === 'string' || typeof v === 'number') {
      const val = String(v).trim();
      if (val) entries.push({ key: normKey(k), rawKey: k, value: val });
    }
  }

  return entries;
}

function findAttr(attrs, patterns) {
  for (const pat of patterns) {
    const found = attrs.find((e) => pat.test(e.key));
    if (found && found.value) return found.value;
  }
  return '';
}

function parsePriceValue(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  const cleaned = String(val).replace(/[^\d.,-]/g, '').replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function extractOrderRecord(order, store, shopHeader = '', contentType = '') {
  const attrs = collectExtraAttributes(order);

  const ship = order.shipping_address || {};
  const bill = order.billing_address || {};
  const cust = order.customer || {};
  const defAddr = cust.default_address || {};
  const fromFirstLast = (obj) => [obj.first_name, obj.last_name].filter(Boolean).join(' ').trim();

  // 1. Nom & Prénom
  const attrFirst = findAttr(attrs, [/^prenom/, /first[\s_-]?name/]);
  const attrLast = findAttr(attrs, [/^nom(\s+de\s+famille)?$/, /last[\s_-]?name/]);
  const attrFull = findAttr(attrs, [
    /nom\s+complet/,
    /full[\s_-]?name/,
    /customer[\s_-]?name/,
    /^nom\s*(&|et)\s*prenom/,
    /^client$/,
    /^nom$/,
  ]);

  const customerName =
    String(
      ship.name ||
        fromFirstLast(ship) ||
        fromFirstLast(cust) ||
        defAddr.name ||
        fromFirstLast(defAddr) ||
        bill.name ||
        fromFirstLast(bill) ||
        order.customer_name ||
        order.full_name ||
        [order.first_name, order.last_name].filter(Boolean).join(' ').trim() ||
        attrFull ||
        [attrFirst, attrLast].filter(Boolean).join(' ').trim() ||
        ship.company ||
        bill.company ||
        order.contact_email ||
        order.email ||
        cust.email ||
        'Client Shopify'
    ).trim() || 'Client Shopify';

  // 2. Téléphone
  const customerPhone = String(
    ship.phone ||
      order.phone ||
      order.customer_phone ||
      order.phone_number ||
      order.whatsapp ||
      cust.phone ||
      defAddr.phone ||
      bill.phone ||
      findAttr(attrs, [/whatsapp/, /telephone/, /^tel\b/, /phone/, /mobile/, /numero/, /contact/]) ||
      ''
  ).trim();

  // 3. Adresse
  const pickAddr = (a) => [a.address1, a.address2, a.province, a.country].filter(Boolean).join(', ').trim();
  const fromShopifyAddr = pickAddr(ship) || pickAddr(bill) || pickAddr(defAddr);
  let shippingAddress = fromShopifyAddr;
  if (!shippingAddress) {
    const addrParts = [
      order.shipping_address_text || order.address || order.address1 || '',
      findAttr(attrs, [/adresse/, /address/, /rue/, /street/]),
      findAttr(attrs, [/quartier/, /commune/, /arrondissement/, /secteur/, /repere/, /landmark/]),
      findAttr(attrs, [/region/, /province/, /pays/, /country/]),
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    shippingAddress = [...new Set(addrParts)].join(', ').trim();
  }

  // 4. Ville
  const shippingCity = String(
    ship.city ||
      bill.city ||
      defAddr.city ||
      order.city ||
      order.shipping_city ||
      ship.province ||
      bill.province ||
      findAttr(attrs, [/ville/, /city/, /commune/, /localite/, /region/]) ||
      ''
  ).trim();

  // 5. Articles
  let items = [];
  if (Array.isArray(order.line_items) && order.line_items.length > 0) {
    items = order.line_items.map((item) => ({
      title: item.title || item.name || 'Article',
      variant: item.variant_title || '',
      qty: Number(item.current_quantity ?? item.quantity) || 1,
      price:
        parsePriceValue(item.price) ||
        parsePriceValue(item.price_set?.shop_money?.amount) ||
        parsePriceValue(item.price_set?.presentment_money?.amount) ||
        0,
      sku: item.sku || '',
    }));
  } else if (order.product_title || order.product_name || order.product) {
    items = [
      {
        title: String(order.product_title || order.product_name || order.product).trim(),
        variant: String(order.variant_title || order.variant || '').trim(),
        qty: Math.max(1, Number(order.quantity || order.qty) || 1),
        price: parsePriceValue(order.price || order.total_price || order.total),
        sku: String(order.sku || '').trim(),
      },
    ];
  }

  // 6. Montant total
  const totalCandidates = [
    order.current_total_price,
    order.total_price,
    order.total,
    order.order_total,
    order.price,
    order.current_total_price_set?.shop_money?.amount,
    order.total_price_set?.shop_money?.amount,
    order.current_total_price_set?.presentment_money?.amount,
    order.total_price_set?.presentment_money?.amount,
    order.subtotal_price,
    order.total_line_items_price,
  ];
  let totalPrice = 0;
  for (const c of totalCandidates) {
    const val = parsePriceValue(c);
    if (val > 0) {
      totalPrice = val;
      break;
    }
  }
  if (totalPrice === 0 && items.length > 0) {
    totalPrice = items.reduce((acc, it) => acc + (Number(it.price) || 0) * Math.max(1, Number(it.qty) || 1), 0);
  }

  // 7. Note (+ diagnostic compact uniquement si aucune donnée n'a pu être extraite)
  let note =
    (typeof order.note === 'string' && order.note.trim()) ||
    findAttr(attrs, [/note/, /commentaire/, /instruction/, /remarque/, /message/]) ||
    '';

  if (!note && customerName === 'Client Shopify' && !customerPhone && totalPrice === 0 && items.length === 0) {
    const keys = Object.keys(order || {}).slice(0, 15).join(', ');
    note = `[Diagnostic Webhook] content-type=${contentType || 'inconnu'} | clés reçues: ${keys || 'aucune (corps vide)'}`;
  }

  const shopifyOrderId = String(order.id || order.order_id || order.order_number || `${Date.now()}`);
  const orderNumber = String(
    order.name ||
      order.order_name ||
      (order.order_number ? `#${order.order_number}` : `#${shopifyOrderId.slice(-5)}`)
  );

  return {
    id: `sho_${store.id}_${shopifyOrderId}`,
    user_id: store.user_id,
    shopify_store_id: store.id,
    store_id: store.store_id || '',
    shop_domain: shopHeader || store.shop_domain || '',
    shopify_order_id: shopifyOrderId,
    order_number: orderNumber,
    customer_name: customerName,
    customer_phone: customerPhone,
    customer_email: String(order.contact_email || order.email || cust.email || '').trim(),
    shipping_address: shippingAddress,
    shipping_city: shippingCity,
    items,
    total_price: totalPrice,
    currency: String(
      order.currency ||
        order.presentment_currency ||
        order.total_price_set?.shop_money?.currency_code ||
        'XOF'
    ).toUpperCase(),
    financial_status: String(order.financial_status || 'pending'),
    note,
    order_date: order.created_at || new Date().toISOString(),
    whatsapp_status: 'pending',
    whatsapp_sent_at: null,
    whatsapp_sent_by: '',
    whatsapp_sent_count: 0,
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Shopify-Hmac-Sha256, X-Shopify-Shop-Domain, X-Shopify-Topic');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      ok: true,
      service: 'QM Manager — Shopify + EasySell COD Webhook Receiver',
      hint: 'Configurez ce endpoint dans Shopify Admin > Paramètres > Notifications > Webhooks (orders/create, format JSON).',
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Méthode non autorisée. Utilisez POST.' });
  }

  const supabaseUrl = normalizeUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return res.status(500).json({
      error: 'Configuration serveur incomplète : ajoutez SUPABASE_SERVICE_ROLE_KEY dans Vercel Environment Variables.',
    });
  }

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  let rawBody = null;
  let payload = null;

  const hasNonEmptyBodyObj =
    req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && Object.keys(req.body).length > 0;

  if (Buffer.isBuffer(req.body) && req.body.length > 0) {
    rawBody = req.body;
    payload = parseBodyString(rawBody.toString('utf8'), contentType);
  } else if (typeof req.body === 'string' && req.body.trim().length > 0) {
    rawBody = Buffer.from(req.body, 'utf8');
    payload = parseBodyString(req.body, contentType);
  } else if (hasNonEmptyBodyObj) {
    payload = req.body;
  } else {
    try {
      rawBody = await readRawBody(req);
      payload = parseBodyString(rawBody.toString('utf8'), contentType);
    } catch (err) {
      return res.status(400).json({ error: 'Lecture du corps de requête impossible', detail: err.message });
    }
  }

  // Déballe si le payload est enveloppé { order: {...} } ou { data: {...} }
  const order =
    (payload && typeof payload.order === 'object' && payload.order !== null && payload.order) ||
    (payload && typeof payload.data === 'object' && payload.data !== null && payload.data) ||
    payload ||
    {};

  const shopId = String(req.query?.shop_id || '').trim();
  const token = String(req.query?.token || '').trim();
  const shopHeader = String(req.headers['x-shopify-shop-domain'] || '').trim().toLowerCase();
  const hmacHeader = String(req.headers['x-shopify-hmac-sha256'] || '').trim();

  if (!token) {
    return res.status(401).json({ error: 'Paramètre token manquant dans l’URL du webhook.' });
  }

  const sb = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Retrouver la boutique Shopify connectée
  let query = sb.from('shopify_stores').select('*').eq('webhook_token', token);
  if (shopId) query = query.eq('id', shopId);
  const { data: store, error: storeErr } = await query.maybeSingle();

  if (storeErr) {
    return res.status(500).json({
      error: `Erreur Supabase (shopify_stores) : ${storeErr.message}`,
      code: storeErr.code || '',
    });
  }

  if (!store) {
    return res.status(404).json({
      error: 'Boutique Shopify introuvable dans Supabase (token ou shop_id absent de shopify_stores).',
    });
  }

  if (store.active === false) {
    return res.status(200).json({ ok: true, ignored: true, reason: 'Boutique désactivée dans QM Manager.' });
  }

  // 2. Vérification signature HMAC Shopify uniquement lorsque le flux brut exact est disponible
  if (store.webhook_secret && rawBody && rawBody.length > 0 && hmacHeader) {
    const valid = verifyShopifyHmac(rawBody, hmacHeader, store.webhook_secret);
    if (!valid) {
      return res.status(401).json({ error: 'Signature HMAC Shopify invalide.' });
    }
  }

  const record = extractOrderRecord(order, store, shopHeader, contentType);

  // 3. Insertion anti-doublon stricte sur (user_id, shopify_order_id)
  const { data: inserted, error: insertErr } = await sb
    .from('shopify_orders')
    .upsert(record, { onConflict: 'user_id,shopify_order_id', ignoreDuplicates: true })
    .select('id, order_number');

  if (insertErr) {
    console.error('Erreur insertion shopify_orders:', insertErr);
    return res.status(500).json({ error: 'Erreur enregistrement commande', detail: insertErr.message });
  }

  const isDuplicate = !inserted || inserted.length === 0;
  let pushSent = 0;

  // 4. Envoi des notifications Push natives sur téléphone (Android & iOS PWA)
  if (!isDuplicate) {
    try {
      const vapidPublic = (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '').trim();
      const vapidPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
      if (vapidPublic && vapidPrivate) {
        webpush.setVapidDetails('mailto:admin@qm-manager.app', vapidPublic, vapidPrivate);
        const { data: subs } = await sb
          .from('push_subscriptions')
          .select('id, endpoint, p256dh, auth')
          .eq('user_id', store.user_id);

        if (Array.isArray(subs) && subs.length > 0) {
          const formattedAmount =
            record.total_price > 0
              ? `${Math.round(record.total_price).toLocaleString('fr-FR')} ${record.currency === 'XOF' ? 'FCFA' : record.currency}`
              : '';
          const pushPayload = JSON.stringify({
            title: `Nouvelle commande ${record.order_number}`,
            body: [record.customer_name, formattedAmount, store.name].filter(Boolean).join(' • '),
            url: '/?view=shopify',
            tag: `qm-order-${record.id}`,
          });

          const expiredIds = [];
          await Promise.all(
            subs.map(async (sub) => {
              try {
                await webpush.sendNotification(
                  { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
                  pushPayload
                );
                pushSent += 1;
              } catch (err) {
                if (err?.statusCode === 404 || err?.statusCode === 410) {
                  expiredIds.push(sub.id);
                } else {
                  console.warn('Erreur envoi Web Push:', err?.statusCode || err?.message);
                }
              }
            })
          );
          if (expiredIds.length > 0) {
            await sb.from('push_subscriptions').delete().in('id', expiredIds);
          }
        }
      }
    } catch (pushErr) {
      console.warn('Notification push ignorée:', pushErr?.message);
    }
  }

  return res.status(200).json({
    ok: true,
    store: store.name,
    order_number: record.order_number,
    customer_name: record.customer_name,
    customer_phone: record.customer_phone,
    total_price: record.total_price,
    items_count: record.items.length,
    duplicate: isDuplicate,
    push_sent: pushSent,
  });
}
