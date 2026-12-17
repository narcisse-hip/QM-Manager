// Vercel Serverless Function — Récepteur Webhook multi-boutiques Shopify (orders/create)
// URL : https://<votre-domaine>/api/shopify-webhook?shop_id=<ID>&token=<WEBHOOK_TOKEN>
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const config = {
  api: {
    bodyParser: false,
  },
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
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

/** Collecte toutes les paires clé/valeur depuis note_attributes, line_items.properties et order.note */
function collectExtraAttributes(order) {
  const entries = [];

  if (Array.isArray(order.note_attributes)) {
    for (const attr of order.note_attributes) {
      if (attr && attr.name && attr.value !== undefined && attr.value !== null && String(attr.value).trim()) {
        entries.push({ key: normKey(attr.name), rawKey: String(attr.name).trim(), value: String(attr.value).trim() });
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

  // Parsing des lignes "Clé : Valeur" dans order.note (ex: apps COD Releasit / EasySell)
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

function extractCustomerName(order, attrs) {
  const ship = order.shipping_address || {};
  const bill = order.billing_address || {};
  const cust = order.customer || {};
  const defAddr = cust.default_address || {};

  const fromFirstLast = (obj) => [obj.first_name, obj.last_name].filter(Boolean).join(' ').trim();

  const attrFirst = findAttr(attrs, [/^prenom/, /first[\s_-]?name/]);
  const attrLast = findAttr(attrs, [/^nom(\s+de\s+famille)?$/, /last[\s_-]?name/]);
  const attrFull = findAttr(attrs, [/nom\s+complet/, /full[\s_-]?name/, /^nom\s*(&|et)\s*prenom/, /^client$/, /^name$/, /^nom$/]);

  const full =
    ship.name ||
    fromFirstLast(ship) ||
    fromFirstLast(cust) ||
    defAddr.name ||
    fromFirstLast(defAddr) ||
    bill.name ||
    fromFirstLast(bill) ||
    attrFull ||
    [attrFirst, attrLast].filter(Boolean).join(' ').trim() ||
    ship.company ||
    bill.company ||
    order.contact_email ||
    order.email ||
    cust.email ||
    'Client Shopify';

  return String(full).trim() || 'Client Shopify';
}

function extractPhone(order, attrs) {
  const raw =
    order.shipping_address?.phone ||
    order.phone ||
    order.customer?.phone ||
    order.customer?.default_address?.phone ||
    order.billing_address?.phone ||
    findAttr(attrs, [/whatsapp/, /telephone/, /^tel\b/, /phone/, /mobile/, /numero/, /contact/]) ||
    '';
  return String(raw).trim();
}

function extractAddress(order, attrs) {
  const ship = order.shipping_address || {};
  const bill = order.billing_address || {};
  const def = order.customer?.default_address || {};

  const pickAddr = (a) => [a.address1, a.address2, a.province, a.country].filter(Boolean).join(', ').trim();

  const fromShopify = pickAddr(ship) || pickAddr(bill) || pickAddr(def);
  if (fromShopify) return fromShopify;

  const addrParts = [
    findAttr(attrs, [/adresse/, /address/, /rue/, /street/]),
    findAttr(attrs, [/quartier/, /commune/, /arrondissement/, /secteur/, /repere/, /landmark/]),
    findAttr(attrs, [/region/, /province/, /pays/, /country/]),
  ].filter(Boolean);

  return [...new Set(addrParts)].join(', ').trim();
}

function extractCity(order, attrs) {
  const raw =
    order.shipping_address?.city ||
    order.billing_address?.city ||
    order.customer?.default_address?.city ||
    order.shipping_address?.province ||
    order.billing_address?.province ||
    findAttr(attrs, [/ville/, /city/, /commune/, /localite/, /region/]) ||
    '';
  return String(raw).trim();
}

function extractItems(order) {
  const lines = Array.isArray(order.line_items) ? order.line_items : [];
  return lines.map((item) => ({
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
}

function extractTotalPrice(order, items) {
  const candidates = [
    order.current_total_price,
    order.total_price,
    order.current_total_price_set?.shop_money?.amount,
    order.total_price_set?.shop_money?.amount,
    order.current_total_price_set?.presentment_money?.amount,
    order.total_price_set?.presentment_money?.amount,
    order.subtotal_price,
    order.total_line_items_price,
  ];
  for (const c of candidates) {
    const val = parsePriceValue(c);
    if (val > 0) return val;
  }
  // Dernier recours : somme des articles
  const sumItems = (items || []).reduce((acc, it) => acc + (Number(it.price) || 0) * Math.max(1, Number(it.qty) || 1), 0);
  return sumItems > 0 ? sumItems : 0;
}

function extractNote(order, attrs) {
  if (typeof order.note === 'string' && order.note.trim()) return order.note.trim();
  const noteAttr = findAttr(attrs, [/note/, /commentaire/, /instruction/, /remarque/, /message/]);
  return noteAttr || '';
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
      service: 'QM Manager — Shopify Multi-Store Webhook Receiver',
      hint: 'Configurez ce endpoint dans Shopify Admin > Paramètres > Notifications > Webhooks (orders/create).',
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

  let rawBody = null;
  let payload = null;

  const hasNonEmptyBodyObj =
    req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && Object.keys(req.body).length > 0;

  if (Buffer.isBuffer(req.body) && req.body.length > 0) {
    rawBody = req.body;
    try {
      payload = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch {
      return res.status(400).json({ error: 'Payload JSON Shopify invalide (buffer).' });
    }
  } else if (typeof req.body === 'string' && req.body.trim().length > 0) {
    rawBody = Buffer.from(req.body, 'utf8');
    try {
      payload = JSON.parse(req.body);
    } catch {
      return res.status(400).json({ error: 'Payload JSON Shopify invalide (string).' });
    }
  } else if (hasNonEmptyBodyObj) {
    payload = req.body;
  } else {
    try {
      rawBody = await readRawBody(req);
      payload = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch (err) {
      return res.status(400).json({ error: 'Lecture ou parsing JSON Shopify impossible', detail: err.message });
    }
  }

  // Supporte aussi les payloads enveloppés { order: { ... } }
  const order = payload && typeof payload.order === 'object' && payload.order !== null ? payload.order : payload;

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

  if (!order || typeof order !== 'object') {
    return res.status(400).json({ error: 'Payload JSON Shopify vide ou invalide.' });
  }

  const attrs = collectExtraAttributes(order);
  const items = extractItems(order);
  const totalPrice = extractTotalPrice(order, items);

  const shopifyOrderId = String(order.id || order.order_number || `${Date.now()}`);
  const orderNumber = String(order.name || (order.order_number ? `#${order.order_number}` : `#${shopifyOrderId.slice(-5)}`));

  const record = {
    id: `sho_${store.id}_${shopifyOrderId}`,
    user_id: store.user_id,
    shopify_store_id: store.id,
    store_id: store.store_id || '',
    shop_domain: shopHeader || store.shop_domain || '',
    shopify_order_id: shopifyOrderId,
    order_number: orderNumber,
    customer_name: extractCustomerName(order, attrs),
    customer_phone: extractPhone(order, attrs),
    customer_email: String(order.contact_email || order.email || order.customer?.email || '').trim(),
    shipping_address: extractAddress(order, attrs),
    shipping_city: extractCity(order, attrs),
    items,
    total_price: totalPrice,
    currency: String(
      order.currency ||
        order.presentment_currency ||
        order.total_price_set?.shop_money?.currency_code ||
        'XOF'
    ).toUpperCase(),
    financial_status: String(order.financial_status || 'pending'),
    note: extractNote(order, attrs),
    order_date: order.created_at || new Date().toISOString(),
    whatsapp_status: 'pending',
    whatsapp_sent_at: null,
    whatsapp_sent_by: '',
    whatsapp_sent_count: 0,
  };

  // 4. Insertion anti-doublon stricte sur (user_id, shopify_order_id)
  const { data: inserted, error: insertErr } = await sb
    .from('shopify_orders')
    .upsert(record, { onConflict: 'user_id,shopify_order_id', ignoreDuplicates: true })
    .select('id, order_number');

  if (insertErr) {
    console.error('Erreur insertion shopify_orders:', insertErr);
    return res.status(500).json({ error: 'Erreur enregistrement commande', detail: insertErr.message });
  }

  return res.status(200).json({
    ok: true,
    store: store.name,
    order_number: orderNumber,
    customer_name: record.customer_name,
    customer_phone: record.customer_phone,
    total_price: record.total_price,
    duplicate: !inserted || inserted.length === 0,
  });
}
