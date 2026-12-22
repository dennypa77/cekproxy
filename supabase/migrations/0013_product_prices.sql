-- =====================================================================
-- Cek Proxy DM Digital — pengaturan harga produk dari dashboard admin
-- Jalankan di Supabase: Dashboard → SQL Editor → New query → paste → Run
-- Aman dijalankan ulang.
-- =====================================================================

create table if not exists public.product_prices (
  sku        text primary key,
  harga_rp   integer not null check (harga_rp >= 1000 and harga_rp <= 1000000000),
  updated_at timestamptz not null default now()
);

alter table public.product_prices enable row level security;

revoke all on public.product_prices from anon, authenticated;
