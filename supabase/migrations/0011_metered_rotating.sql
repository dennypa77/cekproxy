alter table public.orders
  add column if not exists rotating_pool text,
  add column if not exists rotating_bandwidth_gb integer,
  add column if not exists rotating_bytes_used bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
      where conname = 'orders_metered_rotating_check' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders add constraint orders_metered_rotating_check check (
      (rotating_pool is null and rotating_bandwidth_gb is null and rotating_bytes_used = 0)
      or (
        order_type = 'rotating'
        and rotating_pool is not null and rotating_pool in ('datacenter', 'residential')
        and rotating_bandwidth_gb is not null and rotating_bandwidth_gb between 1 and 100000
        and rotating_bytes_used between 0 and rotating_bandwidth_gb::bigint * 1000000000
      )
    );
  end if;
end;
$$;

create table if not exists public.rotating_meter_sessions (
  id uuid primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  granted_bytes bigint not null default 0,
  closed boolean not null default false
);

alter table public.rotating_meter_sessions enable row level security;

-- Debit credits before forwarding traffic. All concurrent streams for an
-- order share the same balance. Closing credits back only the unused bytes.
create or replace function public.meter_rotating_traffic(
  p_order_id uuid, p_api_key text, p_session_id uuid, p_bytes bigint, p_close boolean
)
returns bigint
language plpgsql
set search_path = public
as $$
declare
  v_order orders;
  v_session rotating_meter_sessions;
  v_grant bigint;
begin
  select * into v_order from orders where id = p_order_id for update;
  if not found or v_order.rotating_bandwidth_gb is null then
    return 0;
  end if;

  if p_close then
    insert into rotating_meter_sessions(id, order_id)
      values (p_session_id, p_order_id) on conflict (id) do nothing;
    select * into v_session from rotating_meter_sessions where id = p_session_id for update;
    if v_session.order_id <> p_order_id or v_session.closed
        or p_bytes < 0 or p_bytes > v_session.granted_bytes then
      return 0;
    end if;

    update orders set rotating_bytes_used = rotating_bytes_used - (v_session.granted_bytes - p_bytes)
      where id = p_order_id;
    update rotating_meter_sessions set closed = true where id = p_session_id;
    return 0;
  end if;

  if p_api_key is distinct from v_order.api_key or not v_order.is_active
      or v_order.expires_at <= clock_timestamp() or p_bytes < 1 or p_bytes > 2000000 then
    return 0;
  end if;

  v_grant := least(p_bytes, v_order.rotating_bandwidth_gb::bigint * 1000000000 - v_order.rotating_bytes_used);
  if v_grant <= 0 then
    return 0;
  end if;

  insert into rotating_meter_sessions(id, order_id)
    values (p_session_id, p_order_id) on conflict (id) do nothing;
  select * into v_session from rotating_meter_sessions where id = p_session_id for update;
  if v_session.order_id <> p_order_id or v_session.closed then
    return 0;
  end if;

  update orders set rotating_bytes_used = rotating_bytes_used + v_grant where id = p_order_id;
  update rotating_meter_sessions set granted_bytes = granted_bytes + v_grant where id = p_session_id;
  return v_grant;
end;
$$;

revoke all on function public.meter_rotating_traffic(uuid, text, uuid, bigint, boolean) from public, anon, authenticated;
grant execute on function public.meter_rotating_traffic(uuid, text, uuid, bigint, boolean) to service_role;
