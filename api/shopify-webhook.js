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

function extractCustomerName(order) {
  const ship = order.shipping_address || {};
  const bill = order.billing_address || {};
  const cust = order.customer || {};
  const full =
    ship.name ||
    [ship.first_name, ship.last_name].filter(Boolean).join(' ').trim() ||
    [cust.first_name, cust.last_name].filter(Boolean).join(' ').trim() ||
    bill.name ||
    [bill.first_name, bill.last_name].filter(Boolean).join(' ').trim() ||
    order.email ||
    'Client Shopify';
  return full.trim();
}

function extractPhone(order) {
  return (
    order.shipping_address?.phone ||
    order.phone ||
    order.customer?.phone ||
    order.customer?.default_address?.phone ||
    order.billing_address?.phone ||
    ''
  ).trim();
}

function extractAddress(order) {
  const addr = order.shipping_address || order.billing_address || order.customer?.default_address || {};
  return [addr.address1, addr.address2, addr.province, addr.country].filter(Boolean).join(', ').trim();
}

function extractCity(order) {
  const addr = order.shipping_address || order.billing_address || order.customer?.default_address || {};
  return (addr.city || addr.province || '').trim();
}

function extractItems(order) {
  const lines = Array.isArray(order.line_items) ? order.line_items : [];
  return lines.map((item) => ({
    title: item.title || item.name || 'Article',
    variant: item.variant_title || '',
    qty: Number(item.quantity) || 1,
    price: Number(item.price) || 0,
    sku: item.sku || '',
  }));
}

export default async function handler(req, res) {
  // CORS basique pour tests manuels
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

  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) {
      rawBody = req.body;
      try {
        payload = JSON.parse(rawBody.toString('utf8') || '{}');
      } catch {
        return res.status(400).json({ error: 'Payload JSON Shopify invalide (buffer).' });
      }
    } else if (typeof req.body === 'string') {
      rawBody = Buffer.from(req.body, 'utf8');
      try {
        payload = JSON.parse(req.body || '{}');
      } catch {
        return res.status(400).json({ error: 'Payload JSON Shopify invalide (string).' });
      }
    } else if (typeof req.body === 'object') {
      // Vercel @vercel/node a déjà parsé le JSON dans req.body
      payload = req.body;
    }
  } else {
    try {
      rawBody = await readRawBody(req);
      payload = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch (err) {
      return res.status(400).json({ error: 'Lecture ou parsing JSON Shopify impossible', detail: err.message });
    }
  }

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

  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ error: 'Payload JSON Shopify vide ou invalide.' });
  }

  const shopifyOrderId = String(payload.id || payload.order_number || `${Date.now()}`);
  const orderNumber = String(payload.name || (payload.order_number ? `#${payload.order_number}` : `#${shopifyOrderId.slice(-5)}`));

  const record = {
    id: `sho_${store.id}_${shopifyOrderId}`,
    user_id: store.user_id,
    shopify_store_id: store.id,
    store_id: store.store_id || '',
    shop_domain: shopHeader || store.shop_domain || '',
    shopify_order_id: shopifyOrderId,
    order_number: orderNumber,
    customer_name: extractCustomerName(payload),
    customer_phone: extractPhone(payload),
    customer_email: String(payload.email || payload.customer?.email || '').trim(),
    shipping_address: extractAddress(payload),
    shipping_city: extractCity(payload),
    items: extractItems(payload),
    total_price: Number(payload.total_price || payload.current_total_price || 0) || 0,
    currency: String(payload.currency || payload.presentment_currency || 'XOF').toUpperCase(),
    financial_status: String(payload.financial_status || 'pending'),
    note: String(payload.note || '').trim(),
    order_date: payload.created_at || new Date().toISOString(),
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
    duplicate: !inserted || inserted.length === 0,
  });
}
