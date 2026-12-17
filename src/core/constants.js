// Constantes métier de QM Manager

export const APP_NAME = 'QM Manager';
export const STORAGE_KEY = 'qm-manager:state:v2';
export const BASE_CURRENCY = 'XOF';

export const CURRENCY_RATES_TO_XOF = { XOF: 1, GNF: 0.07, EUR: 655.957, USD: 610 };
export const CURRENCIES = [
  { code: 'XOF', label: 'FCFA / XOF' },
  { code: 'GNF', label: 'Franc Guinéen (GNF)' },
  { code: 'EUR', label: 'Euro (€)' },
  { code: 'USD', label: 'Dollar US ($)' },
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Publicité Facebook Ads',
  'Publicité TikTok Ads',
  'Publicité Google Ads',
  'Achat de marchandises',
  'Transport et importation',
  'Dédouanement',
  'Livraison',
  'Salaires et commissions',
  'Hébergement et abonnements',
  'Frais bancaires',
  'Emballages',
  'Autres dépenses',
];

export const ORDER_STATUSES = [
  'Nouvelle commande',
  'Confirmée',
  'En préparation',
  'En livraison',
  'Livrée',
  'Annulée',
  'Échec de livraison',
  'Retournée',
];
/** Commandes encore « en cours » : comptent dans le CA estimé et réservent du stock */
export const PENDING_STATUSES = ['Nouvelle commande', 'Confirmée', 'En préparation', 'En livraison'];
export const DELIVERED = 'Livrée';
export const LOST_STATUSES = ['Annulée', 'Échec de livraison', 'Retournée'];

export const STATUS_TONE = {
  'Nouvelle commande': 'neutral',
  'Confirmée': 'info',
  'En préparation': 'violet',
  'En livraison': 'primary',
  'Livrée': 'success',
  'Annulée': 'danger',
  'Échec de livraison': 'danger',
  'Retournée': 'warning',
};

export const ACCOUNT_TYPES = ['Espèces', 'Banque', 'Mobile Money', 'Caisse physique'];
export const AD_PLATFORMS = ['Facebook Ads', 'TikTok Ads', 'Google Ads', 'Snapchat Ads', 'Instagram', 'Influenceur', 'Autre'];
export const PAYMENT_STATUSES = ['Non payé', 'Partiel', 'Payé'];
export const RECEIPT_STATUSES = ['En attente', 'Reçu'];

export const STOCK_MOVE_TYPES = {
  PURCHASE_IN: 'Entrée achat',
  SALE_OUT: 'Sortie vente livrée',
  RETURN_IN: 'Retour client',
  TRANSFER: 'Transfert',
  ADJUST: 'Ajustement inventaire',
  LOSS: 'Perte / Casse',
  INITIAL: 'Stock initial',
};

export const MODULES = [
  { id: 'dashboard', label: 'Tableau de bord', icon: 'layout-grid', group: 'Pilotage' },
  { id: 'stores', label: 'Boutiques', icon: 'store', group: 'Pilotage' },
  { id: 'shopify', label: 'Commandes Shopify', icon: 'shopping-cart', group: 'Opérations' },
  { id: 'sales', label: 'Ventes', icon: 'shopping-bag', group: 'Opérations' },
  { id: 'stock', label: 'Stockage', icon: 'boxes', group: 'Opérations' },
  { id: 'purchases', label: 'Approvisionnement', icon: 'ship', group: 'Opérations' },
  { id: 'finance', label: 'Finances', icon: 'landmark', group: 'Finances' },
  { id: 'ads', label: 'Publicité', icon: 'target', group: 'Finances' },
  { id: 'reports', label: 'Rapports', icon: 'chart-pie', group: 'Analyse' },
  { id: 'team', label: 'Paramètres & Équipe', icon: 'users-round', group: 'Administration', hiddenInNav: true },
];

export const SHOPIFY_WA_STATUSES = {
  pending: { label: 'À transférer', tone: 'warning' },
  sent: { label: 'Transférée WA', tone: 'success' },
  confirmed: { label: 'Confirmée', tone: 'info' },
  cancelled: { label: 'Annulée', tone: 'danger' },
};

export const DEFAULT_WA_TEMPLATE = `🛍️ *NOUVELLE COMMANDE {order_number}*
🏪 *Boutique :* {store}
👤 *Client :* {customer}
📞 *Téléphone :* {phone}
📍 *Adresse :* {address}
🏙️ *Ville :* {city}

📦 *Articles :*
{items}

💰 *Total à encaisser :* {total}
📝 *Note :* {note}`;

const all = (v) => Object.fromEntries(MODULES.map((m) => [m.id, v]));
export const ROLES_CONFIG = {
  'Administrateur': all(true),
  'Gestionnaire': { ...all(true), team: false },
  'Comptable': { ...all(false), dashboard: true, sales: true, finance: true, ads: true, reports: true, purchases: true },
  'Gestionnaire de stock': { ...all(false), dashboard: true, stock: true, purchases: true, sales: true, shopify: true, reports: true },
  'Livreur': { ...all(false), sales: true, shopify: true },
};

export const PERIODS = [
  { id: 'TODAY', label: "Aujourd'hui" },
  { id: 'WEEK', label: '7 derniers jours' },
  { id: 'MONTH', label: 'Ce mois' },
  { id: 'QUARTER', label: 'Ce trimestre' },
  { id: 'YEAR', label: 'Cette année' },
  { id: 'ALL', label: 'Tout' },
  { id: 'CUSTOM', label: 'Personnalisée' },
];
