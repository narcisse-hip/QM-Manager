// Vercel Serverless Function (Cron Matin & Soir) — Envoi des rappels Push d'objectifs
// Déclenchée automatiquement par vercel.json : /api/goals-reminder?slot=morning|evening
import { createClient } from '@supabase/supabase-js';
import * as webpushMod from 'web-push';

const webpush = webpushMod.default || webpushMod;
const RATES_TO_XOF = { XOF: 1, GNF: 0.07, EUR: 655.957, USD: 610 };

function normalizeUrl(raw) {
  const cleaned = String(raw || '').trim().replace(/^['"]+|['"]+$/g, '');
  if (!cleaned) return '';
  try {
    return new URL(cleaned).origin;
  } catch {
    return cleaned.replace(/\/+$/, '');
  }
}

function convert(amount, from = 'XOF', to = 'XOF') {
  const v = Number(amount) || 0;
  if (from === to) return v;
  return (v * (RATES_TO_XOF[from] || 1)) / (RATES_TO_XOF[to] || 1);
}

function toDateStr(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function formatMoney(amount, currency = 'XOF') {
  const v = Math.round(Number(amount) || 0).toLocaleString('fr-FR');
  if (currency === 'XOF') return `${v} FCFA`;
  if (currency === 'EUR') return `${v} €`;
  if (currency === 'USD') return `$${v}`;
  return `${v} ${currency}`;
}

function getPeriodWindow(period = 'weekly', now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  let start = new Date(today);
  let end = new Date(today);
  let daysLeft = 1;

  if (period === 'daily') {
    daysLeft = 1;
  } else if (period === 'monthly') {
    start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
    daysLeft = Math.max(1, end.getUTCDate() - today.getUTCDate() + 1);
  } else {
    const dow = today.getUTCDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    start = new Date(today);
    start.setUTCDate(today.getUTCDate() + diffToMon);
    end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    const elapsed = Math.floor((today - start) / 86400000) + 1;
    daysLeft = Math.max(1, 7 - elapsed + 1);
  }

  return { startStr: toDateStr(start), endStr: toDateStr(end), daysLeft };
}

function computeProgressForServer(goal, stores, sales, shopifyOrders, now = new Date()) {
  const { startStr, endStr, daysLeft } = getPeriodWindow(goal.period || 'weekly', now);
  const targetCurrency = goal.currency || 'XOF';
  const target = Math.max(1, Number(goal.target_amount) || 1);
  const metric = goal.metric || 'revenue';
  const matchesStore = (sid) => !goal.store_id || goal.store_id === 'ALL' || sid === goal.store_id;

  let current = 0;
  if (metric === 'shopify_orders' || metric === 'shopify_revenue') {
    for (const o of shopifyOrders) {
      if (o.whatsapp_status === 'cancelled') continue;
      const dStr = String(o.order_date || '').slice(0, 10);
      if (!dStr || dStr < startStr || dStr > endStr) continue;
      if (!matchesStore(o.store_id)) continue;
      if (metric === 'shopify_orders') current += 1;
      else current += convert(o.total_price, o.currency || 'XOF', targetCurrency);
    }
  } else {
    const storeMap = new Map(stores.map((s) => [s.id, s.currency || 'XOF']));
    for (const s of sales) {
      if (!s.date || s.date < startStr || s.date > endStr) continue;
      if (!matchesStore(s.store_id)) continue;
      const storeCur = storeMap.get(s.store_id) || 'XOF';
      if (metric === 'revenue') current += convert(s.amount_collected, storeCur, targetCurrency);
      else if (metric === 'net_revenue') current += convert((Number(s.amount_collected) || 0) - (Number(s.delivery_cost) || 0), storeCur, targetCurrency);
      else if (metric === 'products_sold') current += Number(s.products_sold) || 0;
    }
  }

  const pct = Math.round((current / target) * 100);
  const remaining = Math.max(0, target - current);
  const requiredPerDay = remaining > 0 ? remaining / daysLeft : 0;
  const isCurrency = metric === 'revenue' || metric === 'net_revenue' || metric === 'shopify_revenue';

  return { current, target, pct, remaining, requiredPerDay, daysLeft, isCurrency, currency: targetCurrency };
}

export default async function handler(req, res) {
  const cronSecret = (process.env.CRON_SECRET || '').trim();
  if (cronSecret) {
    const authHeader = String(req.headers.authorization || '').trim();
    if (authHeader !== `Bearer ${cronSecret}`) {
      return res.status(401).json({ error: 'Non autorisé (CRON_SECRET invalide).' });
    }
  }

  const supabaseUrl = normalizeUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const vapidPublic = (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || '').trim();
  const vapidPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();

  if (!supabaseUrl || !serviceKey || !vapidPublic || !vapidPrivate) {
    return res.status(500).json({ error: 'Variables serveur manquantes (Supabase ou VAPID).' });
  }

  const now = new Date();
  const requestedSlot = String(req.query?.slot || '').toLowerCase();
  const slot = requestedSlot === 'morning' || requestedSlot === 'evening'
    ? requestedSlot
    : now.getUTCHours() < 13
      ? 'morning'
      : 'evening';
  const slotTitle = slot === 'morning' ? 'Point du matin' : 'Bilan du soir';

  webpush.setVapidDetails('mailto:admin@qm-manager.app', vapidPublic, vapidPrivate);
  const sb = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: goals, error: goalsErr } = await sb.from('goals').select('*').eq('active', true);
  if (goalsErr) {
    return res.status(500).json({ error: `Erreur lecture goals : ${goalsErr.message}` });
  }

  const eligible = (goals || []).filter((g) => {
    const rem = g.reminders && typeof g.reminders === 'object' ? g.reminders : {};
    return Boolean(rem[slot]);
  });

  if (eligible.length === 0) {
    return res.status(200).json({ ok: true, slot, goals_checked: 0, push_sent: 0 });
  }

  const byUser = new Map();
  for (const g of eligible) {
    if (!byUser.has(g.user_id)) byUser.set(g.user_id, []);
    byUser.get(g.user_id).push(g);
  }

  let pushSent = 0;
  const expiredIds = [];

  for (const [userId, userGoals] of byUser.entries()) {
    const [subsRes, storesRes, salesRes, ordersRes] = await Promise.all([
      sb.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId),
      sb.from('stores').select('id, currency').eq('user_id', userId),
      sb.from('sales').select('store_id, date, products_sold, amount_collected, delivery_cost').eq('user_id', userId),
      sb.from('shopify_orders').select('store_id, order_date, total_price, currency, whatsapp_status').eq('user_id', userId),
    ]);

    const subs = subsRes.data || [];
    if (subs.length === 0) continue;

    for (const goal of userGoals) {
      const p = computeProgressForServer(goal, storesRes.data || [], salesRes.data || [], ordersRes.data || [], now);
      const fmt = (v) => (p.isCurrency ? formatMoney(v, p.currency) : `${Math.round(v)}`);
      const body =
        p.remaining > 0
          ? `${p.pct} % atteint (${fmt(p.current)} / ${fmt(p.target)}) • Reste ${fmt(p.remaining)} (${fmt(p.requiredPerDay)}/j)`
          : `Objectif atteint (${p.pct} %) — ${fmt(p.current)} sur ${fmt(p.target)} !`;

      const payload = JSON.stringify({
        title: `${slotTitle} — ${goal.title}`,
        body,
        url: '/?view=goals',
        tag: `qm-goal-${goal.id}-${slot}`,
      });

      await Promise.all(
        subs.map(async (sub) => {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
              payload
            );
            pushSent += 1;
          } catch (err) {
            if (err?.statusCode === 404 || err?.statusCode === 410) {
              expiredIds.push(sub.id);
            }
          }
        })
      );
    }
  }

  if (expiredIds.length > 0) {
    await sb.from('push_subscriptions').delete().in('id', [...new Set(expiredIds)]);
  }

  return res.status(200).json({
    ok: true,
    slot,
    goals_checked: eligible.length,
    push_sent: pushSent,
  });
}
