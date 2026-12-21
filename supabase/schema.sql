-- ============================================================================
-- QM MANAGER — Schéma Relationnel PostgreSQL (Supabase) + Row Level Security
-- Exécutez ce script dans Supabase > SQL Editor > New Query > Run
-- ============================================================================

-- 1. Espaces de travail (métadonnées utilisateur)
create table if not exists public.workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_demo boolean not null default false,
  expense_categories jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Boutiques
create table if not exists public.stores (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  initials text not null default 'QM',
  color text not null default '#0D4EB8',
  country text default '',
  currency text not null default 'XOF',
  description text default '',
  created_at timestamptz not null default now()
);

-- 3. Produits (Stockage)
create table if not exists public.products (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text references public.stores(id) on delete set null,
  name text not null,
  sku text not null default '',
  category text default 'Général',
  purchase_price numeric(14,2) not null default 0,
  landed_cost numeric(14,2) not null default 0,
  sale_price numeric(14,2) not null default 0,
  qty_available integer not null default 0,
  qty_reserved integer not null default 0,
  alert_threshold integer not null default 5,
  created_at timestamptz not null default now()
);

-- 4. Rapports Journaliers de Vente
create table if not exists public.sales (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text references public.stores(id) on delete set null,
  product_id text default '',
  date date not null,
  products_sold integer not null default 0,
  amount_collected numeric(14,2) not null default 0,
  delivery_cost numeric(14,2) not null default 0,
  remaining_amount numeric(14,2) not null default 0,
  cogs numeric(14,2) not null default 0,
  account_id text default '',
  note text default '',
  created_at timestamptz not null default now()
);

-- 5. Comptes de Trésorerie
create table if not exists public.accounts (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null default 'Espèces',
  currency text not null default 'XOF',
  balance numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 6. Mouvements de Trésorerie
create table if not exists public.treasury_moves (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  type text not null,
  account_id text default '',
  to_account_id text default '',
  amount numeric(14,2) not null default 0,
  note text default '',
  created_at timestamptz not null default now()
);

-- 7. Dépenses
create table if not exists public.expenses (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text default 'ALL',
  date date not null,
  category text not null,
  amount numeric(14,2) not null default 0,
  account_id text default '',
  payment_method text default 'Espèces',
  note text default '',
  created_at timestamptz not null default now()
);

-- 8. Autres Recettes & Avoirs
create table if not exists public.revenues (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text default 'ALL',
  date date not null,
  category text not null,
  amount numeric(14,2) not null default 0,
  account_id text default '',
  payment_method text default 'Espèces',
  note text default '',
  created_at timestamptz not null default now()
);

-- 9. Fournisseurs
create table if not exists public.suppliers (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  country text default '',
  phone text default '',
  email text default '',
  notes text default '',
  created_at timestamptz not null default now()
);

-- 10. Approvisionnements (Achats)
create table if not exists public.purchases (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reference text not null,
  supplier_id text default '',
  store_id text default '',
  product_id text default '',
  qty integer not null default 1,
  unit_price numeric(14,2) not null default 0,
  shipping_cost numeric(14,2) not null default 0,
  customs_cost numeric(14,2) not null default 0,
  other_cost numeric(14,2) not null default 0,
  total_cost numeric(14,2) not null default 0,
  unit_landed_cost numeric(14,2) not null default 0,
  payment_status text not null default 'Non payé',
  receipt_status text not null default 'En attente',
  date date not null,
  created_at timestamptz not null default now()
);

-- 11. Mouvements de Stock
create table if not exists public.stock_moves (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  product_id text default '',
  store_id text default '',
  type text not null,
  qty integer not null default 0,
  origin text default '',
  destination text default '',
  reason text default '',
  created_at timestamptz not null default now()
);

-- 12. Campagnes Publicitaires
create table if not exists public.ads (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null,
  campaign text not null,
  store_id text default '',
  product_id text default '',
  date date not null,
  spend numeric(14,2) not null default 0,
  attributed_sales integer not null default 0,
  attributed_revenue numeric(14,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 13. Membres d'Équipe & Permissions
create table if not exists public.team_members (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  role text not null default 'Gestionnaire',
  assigned_stores jsonb not null default '["ALL"]'::jsonb,
  permissions jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 14. Journal d'Audit
create table if not exists public.audit_logs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  timestamp timestamptz not null default now(),
  actor text not null default '',
  module text not null default '',
  action text not null default '',
  detail text default ''
);

-- 15. Boutiques Shopify connectées (Webhooks multi-boutiques)
create table if not exists public.shopify_stores (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id text default '',
  name text not null,
  shop_domain text not null,
  webhook_secret text default '',
  webhook_token text not null,
  whatsapp_phone text default '',
  message_template text default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 16. Commandes Shopify reçues + suivi anti-doublon WhatsApp
create table if not exists public.shopify_orders (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  shopify_store_id text default '',
  store_id text default '',
  shop_domain text default '',
  shopify_order_id text not null,
  order_number text not null,
  customer_name text not null default '',
  customer_phone text default '',
  customer_email text default '',
  shipping_address text default '',
  shipping_city text default '',
  items jsonb not null default '[]'::jsonb,
  total_price numeric(14,2) not null default 0,
  currency text not null default 'XOF',
  financial_status text default 'pending',
  note text default '',
  order_date timestamptz not null default now(),
  whatsapp_status text not null default 'pending',
  whatsapp_sent_at timestamptz,
  whatsapp_sent_by text default '',
  whatsapp_sent_count integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, shopify_order_id)
);

-- 17. Abonnements Web Push (Notifications natives téléphone Android & iOS PWA)
create table if not exists public.push_subscriptions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text default '',
  created_at timestamptz not null default now()
);

-- 18. Objectifs intelligents & Rappels (Journalier / Hebdomadaire / Mensuel)
create table if not exists public.goals (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  metric text not null default 'revenue',
  period text not null default 'weekly',
  store_id text not null default 'ALL',
  target_amount numeric(14,2) not null default 0,
  currency text not null default 'XOF',
  start_date date not null default current_date,
  reminders jsonb not null default '{"morning":true,"morningTime":"08:00","evening":true,"eveningTime":"19:00"}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (Isolation stricte multi-tenant par utilisateur)
-- ============================================================================
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'workspaces','stores','products','sales','accounts','treasury_moves',
    'expenses','revenues','suppliers','purchases','stock_moves','ads',
    'team_members','audit_logs','shopify_stores','shopify_orders','push_subscriptions','goals'
  ] loop
    execute format('alter table public.%I enable row level security;', tbl);
    execute format('drop policy if exists "Users manage own %s" on public.%I;', tbl, tbl);
    execute format(
      'create policy "Users manage own %s" on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id);',
      tbl, tbl
    );
  end loop;
end $$;

-- Index de performance sur user_id et date
create index if not exists idx_sales_user_date on public.sales(user_id, date desc);
create index if not exists idx_expenses_user_date on public.expenses(user_id, date desc);
create index if not exists idx_products_user_store on public.products(user_id, store_id);
create index if not exists idx_audit_user_ts on public.audit_logs(user_id, timestamp desc);
create index if not exists idx_shopify_orders_user_date on public.shopify_orders(user_id, order_date desc);
create index if not exists idx_shopify_stores_token on public.shopify_stores(webhook_token);
create index if not exists idx_push_subs_user on public.push_subscriptions(user_id);
create index if not exists idx_goals_user_active on public.goals(user_id, active);

-- Privilèges PostgreSQL pour les utilisateurs connectés et le webhook serveur (service_role)
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated, service_role;

-- Activer Supabase Realtime sur shopify_orders (réception instantanée dans QM Manager)
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shopify_orders'
  ) then
    alter publication supabase_realtime add table public.shopify_orders;
  end if;
exception when others then
  null;
end $$;
