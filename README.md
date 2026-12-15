# QM Manager — Quality Market

Application SaaS modulaire de gestion comptable, financière, commerciale et de stock multi-boutiques.

## Modules inclus
- **Vue d'ensemble (Dashboard Bento)** : Chiffre d'affaires, Rentabilité nette, Actions prioritaires, KPI alignés, Activité récente, Mes boutiques et graphiques interactifs (`Chart.js`).
- **Boutiques** : Gestion multi-boutiques indépendante (devises `XOF`, `EUR`, `USD`, couleurs identitaires, synthèse individuelle).
- **Ventes** : Résumé des ventes par boutique + saisie par **rapports journaliers** (Date, Boutique, Produits vendus, Montant encaissé, Livraison, Montant restant calculé automatiquement).
- **Stockage** : Catalogue produits, coût de revient, seuils d'alerte, transferts inter-boutiques, inventaire et historique des mouvements.
- **Approvisionnement** : Fournisseurs, commandes d'achat avec répartition automatique des frais (transport, douane, divers) et calcul du coût moyen pondéré (CMP) à la réception.
- **Finances** : Compte de Résultat automatique, Dépenses (avec raccourci épinglé dans la sidebar), Autres recettes, Comptes de trésorerie et transferts.
- **Publicité** : Suivi campagnes (Facebook, TikTok, Google Ads...), ROAS, CPA et marge après publicité.
- **Rapports** : Exports réels **CSV**, **Excel (`.xlsx`)** et **PDF**.
- **Équipe & Audit** : Rôles et permissions configurables, journal d'audit complet et sauvegarde/restauration JSON.

## Démarrage local

```bash
npm install
npm run dev
```

## Build production

```bash
npm run build
```
