// Jeu de données de démonstration réaliste et cohérent (séparé du mode réel)
import { DEFAULT_EXPENSE_CATEGORIES, ROLES_CONFIG } from './constants.js';
import { daysAgo } from './utils.js';

export function buildDemoState() {
  return {
    isDemo: true,
    stores: [
      { id: 'st-qm', name: 'Quality Market', initials: 'QM', color: '#4F46E5', country: 'Togo', currency: 'XOF', description: 'Accessoires maison, cuisine et lifestyle grand public' },
      { id: 'st-mg', name: 'Mali Gadgets', initials: 'MG', color: '#0EA5E9', country: 'Mali', currency: 'XOF', description: 'High-tech, montres connectées et gadgets tendance' },
      { id: 'st-pj', name: 'PERLINEA Jewelry', initials: 'PJ', color: '#8B5CF6', country: 'France', currency: 'EUR', description: 'Bijoux fins en acier inoxydable et perles naturelles' },
      { id: 'st-nc', name: 'NoorCraft', initials: 'NC', color: '#10B981', country: 'Sénégal', currency: 'XOF', description: 'Artisanat moderne et décoration intérieure premium' },
    ],
    products: [
      { id: 'pr-1', storeId: 'st-qm', name: 'Mini Mixeur Portable USB', sku: 'QM-MIX-01', category: 'Cuisine', purchasePrice: 4500, landedCost: 6200, salePrice: 15000, qtyAvailable: 42, qtyReserved: 2, alertThreshold: 10 },
      { id: 'pr-2', storeId: 'st-qm', name: 'Lampe Solaire Détecteur', sku: 'QM-LAM-02', category: 'Maison', purchasePrice: 3200, landedCost: 4500, salePrice: 12000, qtyAvailable: 8, qtyReserved: 1, alertThreshold: 12 },
      { id: 'pr-3', storeId: 'st-mg', name: 'Smartwatch Ultra Pro', sku: 'MG-SW-01', category: 'Tech', purchasePrice: 8000, landedCost: 10500, salePrice: 25000, qtyAvailable: 25, qtyReserved: 2, alertThreshold: 8 },
      { id: 'pr-4', storeId: 'st-mg', name: 'Écouteurs ANC Pods', sku: 'MG-AUD-02', category: 'Audio', purchasePrice: 5000, landedCost: 6800, salePrice: 18000, qtyAvailable: 0, qtyReserved: 0, alertThreshold: 10 },
      { id: 'pr-5', storeId: 'st-pj', name: 'Collier Perles Dorées', sku: 'PJ-COL-01', category: 'Bijoux', purchasePrice: 9, landedCost: 14, salePrice: 49, qtyAvailable: 35, qtyReserved: 1, alertThreshold: 10 },
      { id: 'pr-6', storeId: 'st-nc', name: 'Vase Céramique Minimal', sku: 'NC-VAS-01', category: 'Déco', purchasePrice: 6000, landedCost: 7500, salePrice: 19500, qtyAvailable: 18, qtyReserved: 2, alertThreshold: 5 },
    ],
    sales: [
      { id: 'sal-1', date: daysAgo(12), storeId: 'st-qm', productsSold: 6, amountCollected: 90000, deliveryCost: 9000, remainingAmount: 81000, cogs: 34200, note: 'Ventes WhatsApp + Facebook Lomé' },
      { id: 'sal-2', date: daysAgo(9), storeId: 'st-qm', productsSold: 5, amountCollected: 66000, deliveryCost: 7500, remainingAmount: 58500, cogs: 25500, note: 'Rapport journée — Livreur Koffi' },
      { id: 'sal-3', date: daysAgo(7), storeId: 'st-mg', productsSold: 4, amountCollected: 100000, deliveryCost: 12000, remainingAmount: 88000, cogs: 42000, note: 'Campagne Smartwatch Bamako' },
      { id: 'sal-4', date: daysAgo(5), storeId: 'st-pj', productsSold: 4, amountCollected: 196, deliveryCost: 20, remainingAmount: 176, cogs: 56, note: 'Commandes WhatsApp & Site' },
      { id: 'sal-5', date: daysAgo(3), storeId: 'st-qm', productsSold: 4, amountCollected: 60000, deliveryCost: 6000, remainingAmount: 54000, cogs: 24800, note: 'Clôture journée Lomé' },
      { id: 'sal-6', date: daysAgo(2), storeId: 'st-nc', productsSold: 3, amountCollected: 58500, deliveryCost: 6000, remainingAmount: 52500, cogs: 22500, note: 'Livraisons Dakar' },
      { id: 'sal-7', date: daysAgo(1), storeId: 'st-mg', productsSold: 3, amountCollected: 75000, deliveryCost: 9000, remainingAmount: 66000, cogs: 31500, note: 'Rapport fin de journée' },
    ],
    orders: [],
    driverRemittances: [
      { id: 'rem-1', driver: 'Koffi Livraison', amount: 66000, currency: 'XOF', accountId: 'acc-momo', date: daysAgo(6), note: 'Reversement semaine 1' },
      { id: 'rem-2', driver: 'Moussa Express', amount: 30000, currency: 'XOF', accountId: 'acc-cash', date: daysAgo(4), note: 'Acompte encaissements Bamako' },
    ],
    expenses: [
      { id: 'exp-1', storeId: 'st-qm', date: daysAgo(11), category: 'Publicité Facebook Ads', amount: 22000, accountId: 'acc-bank', paymentMethod: 'Banque Principale', note: 'Campagne Mixeur USB' },
      { id: 'exp-2', storeId: 'st-mg', date: daysAgo(8), category: 'Publicité TikTok Ads', amount: 15000, accountId: 'acc-bank', paymentMethod: 'Banque Principale', note: 'Vidéo virale Smartwatch' },
      { id: 'exp-3', storeId: 'st-qm', date: daysAgo(6), category: 'Emballages', amount: 7500, accountId: 'acc-cash', paymentMethod: 'Espèces', note: 'Cartons & scotch' },
      { id: 'exp-4', storeId: 'st-pj', date: daysAgo(4), category: 'Publicité Facebook Ads', amount: 35, accountId: 'acc-bank', paymentMethod: 'Banque Principale', note: 'Ads Collection Perles' },
      { id: 'exp-5', storeId: 'st-nc', date: daysAgo(2), category: 'Salaires et commissions', amount: 12000, accountId: 'acc-momo', paymentMethod: 'Mobile Money (TMoney/Flooz/OM)', note: 'Commissions closing' },
      { id: 'exp-6', storeId: 'ALL', date: daysAgo(1), category: 'Hébergement et abonnements', amount: 15000, accountId: 'acc-bank', paymentMethod: 'Banque Principale', note: 'Outils SaaS & domaines' },
    ],
    expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
    revenues: [
      { id: 'rev-1', storeId: 'st-qm', date: daysAgo(4), category: 'Autres revenus', amount: 12000, accountId: 'acc-cash', paymentMethod: 'Espèces', note: 'Vente directe showroom Lomé' },
    ],
    accounts: [
      { id: 'acc-cash', name: 'Espèces', type: 'Espèces', currency: 'XOF', balance: 215000 },
      { id: 'acc-bank', name: 'Banque Principale', type: 'Banque', currency: 'XOF', balance: 940000 },
      { id: 'acc-momo', name: 'Mobile Money (TMoney/Flooz/OM)', type: 'Mobile Money', currency: 'XOF', balance: 365000 },
      { id: 'acc-caisse', name: 'Caisse physique', type: 'Caisse physique', currency: 'XOF', balance: 110000 },
    ],
    treasuryMoves: [
      { id: 'tm-1', date: daysAgo(6), type: 'Entrée', accountId: 'acc-momo', amount: 66000, note: 'Reversement COD — Koffi Livraison' },
      { id: 'tm-2', date: daysAgo(4), type: 'Entrée', accountId: 'acc-cash', amount: 30000, note: 'Reversement COD — Moussa Express' },
      { id: 'tm-3', date: daysAgo(2), type: 'Transfert', accountId: 'acc-momo', toAccountId: 'acc-bank', amount: 100000, note: 'Approvisionnement compte bancaire' },
    ],
    suppliers: [
      { id: 'sup-1', name: 'Shenzhen Direct Co.', country: 'Chine', phone: '+86 138 0000 1234', email: 'sales@shenzhendirect.cn', notes: 'Délai moyen 12 jours cargo' },
      { id: 'sup-2', name: 'Atelier Bijoux Paris', country: 'France', phone: '+33 1 42 00 00 00', email: 'pro@atelierbijoux.fr', notes: 'Livraison express 48h' },
    ],
    purchases: [
      { id: 'pur-1', reference: 'ACH-2026-001', supplierId: 'sup-1', storeId: 'st-qm', productId: 'pr-1', qty: 50, unitPrice: 4500, shippingCost: 55000, customsCost: 25000, otherCost: 5000, totalCost: 310000, unitLandedCost: 6200, paymentStatus: 'Payé', receiptStatus: 'Reçu', date: daysAgo(15) },
      { id: 'pur-2', reference: 'ACH-2026-002', supplierId: 'sup-1', storeId: 'st-mg', productId: 'pr-4', qty: 30, unitPrice: 5000, shippingCost: 35000, customsCost: 15000, otherCost: 4000, totalCost: 204000, unitLandedCost: 6800, paymentStatus: 'Partiel', receiptStatus: 'En attente', date: daysAgo(2) },
    ],
    ads: [
      { id: 'ad-1', platform: 'Facebook Ads', campaign: 'Mixeur USB — Conversion', storeId: 'st-qm', productId: 'pr-1', date: daysAgo(10), spend: 22000, attributedSales: 5, attributedRevenue: 75000 },
      { id: 'ad-2', platform: 'TikTok Ads', campaign: 'Smartwatch Ultra — UGC', storeId: 'st-mg', productId: 'pr-3', date: daysAgo(7), spend: 15000, attributedSales: 3, attributedRevenue: 75000 },
      { id: 'ad-3', platform: 'Facebook Ads', campaign: 'Collier Perles — Lookalike', storeId: 'st-pj', productId: 'pr-5', date: daysAgo(4), spend: 35, attributedSales: 4, attributedRevenue: 196 },
    ],
    stockMoves: [
      { id: 'sm-1', date: daysAgo(15), productId: 'pr-1', storeId: 'st-qm', type: 'Entrée achat', qty: 50, origin: 'Shenzhen Direct Co.', destination: 'Quality Market', reason: 'Approvisionnement ACH-2026-001' },
      { id: 'sm-2', date: daysAgo(12), productId: 'pr-1', storeId: 'st-qm', type: 'Sortie vente livrée', qty: -2, origin: 'Quality Market', destination: 'Client COD', reason: 'Commande CMD-2026-001' },
      { id: 'sm-3', date: daysAgo(3), productId: 'pr-1', storeId: 'st-qm', type: 'Sortie vente livrée', qty: -3, origin: 'Quality Market', destination: 'Client COD', reason: 'Commande CMD-2026-005' },
    ],
    team: [
      { id: 'usr-admin', name: 'Admin Principal', email: 'admin@qm-manager.app', role: 'Administrateur', assignedStores: ['ALL'], permissions: { ...ROLES_CONFIG['Administrateur'] } },
      { id: 'usr-gest', name: 'Amina Koné', email: 'amina@qm-manager.app', role: 'Gestionnaire', assignedStores: ['st-qm', 'st-nc'], permissions: { ...ROLES_CONFIG['Gestionnaire'] } },
      { id: 'usr-comp', name: 'Fatou Diallo', email: 'fatou@qm-manager.app', role: 'Comptable', assignedStores: ['ALL'], permissions: { ...ROLES_CONFIG['Comptable'] } },
      { id: 'usr-stock', name: 'Kofi Mensah', email: 'kofi@qm-manager.app', role: 'Gestionnaire de stock', assignedStores: ['st-qm', 'st-mg'], permissions: { ...ROLES_CONFIG['Gestionnaire de stock'] } },
      { id: 'usr-liv', name: 'Koffi Livraison', email: 'koffi@qm-manager.app', role: 'Livreur', assignedStores: ['st-qm'], permissions: { ...ROLES_CONFIG['Livreur'] } },
    ],
    auditLogs: [
      { id: 'log-init', timestamp: new Date().toISOString(), user: 'Admin Principal (Administrateur)', module: 'Système', action: 'Initialisation Démo', detail: 'Jeu de données de démonstration chargé (4 boutiques)' },
    ],
  };
}
