-- =====================================================================
-- Cek Proxy DM Digital — Static Datacenter Proxy dari Pool (berkuota GB)
-- Jalankan di Supabase: Dashboard → SQL Editor → New query → paste → Run
-- Aman dijalankan ulang.
-- =====================================================================

-- 1. Izinkan order_type = 'static_pool' dan api_key + meter kuota untuknya.
alter table public.orders
  drop constraint if exists orders_order_type_check;

alter table public.orders
  add constraint orders_order_type_check
  check (order_type in ('static', 'rotating', 'static_pool'));

alter table public.orders
  drop constraint if exists orders_rotating_api_key_check;

alter table public.orders
  add constraint orders_rotating_api_key_check
  check (order_type not in ('rotating', 'static_pool') or api_key is not null);

alter table public.orders
  drop constraint if exists orders_metered_rotating_check;

alter table public.orders
  add constraint orders_metered_rotating_check check (
    (rotating_pool is null and rotating_bandwidth_gb is null and rotating_bytes_used = 0)
    or (
      order_type in ('rotating', 'static_pool')
      and rotating_pool is not null and rotating_pool in ('datacenter', 'residential', 'mix')
      and rotating_bandwidth_gb is not null and rotating_bandwidth_gb between 1 and 100000
      and rotating_bytes_used between 0 and rotating_bandwidth_gb::bigint * 1000000000
    )
  );

-- 2. Tabel slot IP static yang dialokasikan per pesanan static_pool.
--    Setiap slot terikat ke 1 IP upstream di pool (dan bisa failover otomatis
--    ke IP sehat lain di region yang sama jika akun sumber expired/limit).
create table if not exists public.static_pool_slots (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  slot_index    integer not null check (slot_index >= 1),
  country_code  text not null,
  account_id    uuid references public.webshare_accounts(id) on delete set null,
  proxy_ip      text not null,
  proxy_port    integer not null check (proxy_port between 1 and 65535),
  proxy_user    text not null,
  proxy_pass    text not null,
  updated_at    timestamptz not null default now(),
  unique (order_id, slot_index)
);

create index if not exists static_pool_slots_order_idx
  on public.static_pool_slots (order_id, slot_index);

alter table public.static_pool_slots enable row level security;

revoke all on public.static_pool_slots from anon, authenticated;
