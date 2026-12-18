// Service Web Push PWA (Service Worker + abonnement VAPID stocké sur Supabase)
import { getSupabaseClient } from './supabase.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isIosNonStandalone() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
  return isIos && !isStandalone;
}

export function getVapidPublicKey() {
  return (import.meta.env.VITE_VAPID_PUBLIC_KEY || '').trim();
}

export async function registerServiceWorker() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return reg;
  } catch (err) {
    console.warn('Enregistrement Service Worker impossible:', err?.message);
    return null;
  }
}

export async function getPushState() {
  if (isIosNonStandalone()) return 'ios_install_required';
  if (!isPushSupported()) return 'unsupported';
  if (!getVapidPublicKey()) return 'missing_vapid';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') return 'subscribed';
  } catch {
    // ignore
  }
  return 'ready';
}

export async function enablePushNotifications(userId) {
  if (isIosNonStandalone()) {
    throw new Error('Sur iPhone, ajoutez d’abord QM Manager à l’écran d’accueil (Partager → Sur l’écran d’accueil), puis ouvrez l’icône pour activer les notifications.');
  }
  if (!isPushSupported()) {
    throw new Error('Votre navigateur ne supporte pas les notifications push.');
  }
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) {
    throw new Error('Clé VITE_VAPID_PUBLIC_KEY manquante dans Vercel Environment Variables.');
  }
  if (!userId) {
    throw new Error('Connectez-vous d’abord à votre compte Cloud Supabase.');
  }

  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Permission de notification refusée par le navigateur.');
  }

  const reg = (await registerServiceWorker()) || (await navigator.serviceWorker.ready);
  await navigator.serviceWorker.ready;

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }

  const json = sub.toJSON();
  const endpoint = json.endpoint;
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';
  if (!endpoint || !p256dh || !auth) {
    throw new Error('Abonnement push incomplet retourné par le navigateur.');
  }

  const sb = getSupabaseClient();
  if (!sb) throw new Error('Client Supabase non initialisé.');

  const id = `psub_${btoa(endpoint).replace(/[^a-zA-Z0-9]/g, '').slice(-28)}`;
  const deviceLabel = /iPhone|iPad/i.test(navigator.userAgent)
    ? 'iPhone / iPad'
    : /Android/i.test(navigator.userAgent)
      ? 'Android'
      : 'Ordinateur';

  const { error } = await sb.from('push_subscriptions').upsert(
    {
      id,
      user_id: userId,
      endpoint,
      p256dh,
      auth,
      device_label: deviceLabel,
    },
    { onConflict: 'endpoint' }
  );
  if (error) throw new Error(`Erreur Supabase (push_subscriptions) : ${error.message}`);

  return { ok: true, deviceLabel };
}
