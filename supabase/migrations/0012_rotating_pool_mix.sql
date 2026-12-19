-- =====================================================================
-- Cek Proxy DM Digital — tambah opsi pool 'mix' (Datacenter + Residential)
-- Jalankan di Supabase: Dashboard → SQL Editor → New query → paste → Run
-- Aman dijalankan ulang.
-- =====================================================================

alter table public.orders
  drop constraint if exists orders_metered_rotating_check;

alter table public.orders
  add constraint orders_metered_rotating_check check (
    (rotating_pool is null and rotating_bandwidth_gb is null and rotating_bytes_used = 0)
    or (
      order_type = 'rotating'
      and rotating_pool is not null and rotating_pool in ('datacenter', 'residential', 'mix')
      and rotating_bandwidth_gb is not null and rotating_bandwidth_gb between 1 and 100000
      and rotating_bytes_used between 0 and rotating_bandwidth_gb::bigint * 1000000000
    )
  );
