-- Manual extensions use the time of the request. Invoice renewals keep their
-- existing behavior through the three-argument function.
create or replace function public.extend_order(
  p_order_id uuid, p_days integer, p_new_order_no text, p_from_now boolean
)
returns public.orders
language plpgsql
set search_path = public
as $$
declare
  v orders;
  v_note text;
  v_started_at timestamptz := statement_timestamp();
begin
  select * into v from orders where id = p_order_id for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND';
  end if;

  v_note := '[' || to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD') || '] Diperpanjang '
            || p_days || ' hari';
  if coalesce(p_new_order_no, '') <> '' and p_new_order_no <> v.shopee_order_no then
    v_note := v_note || '. Nomor pesanan lama: ' || v.shopee_order_no;
  end if;

  update orders
     set expires_at = case
           when p_from_now then v_started_at + make_interval(hours => 24 * p_days)
           else greatest(expires_at, now()) + make_interval(days => p_days)
         end,
         shopee_order_no = coalesce(nullif(p_new_order_no, ''), shopee_order_no),
         catatan = case when coalesce(catatan, '') = '' then v_note else catatan || E'\n' || v_note end
   where id = p_order_id
  returning * into v;

  return v;
end;
$$;

create or replace function public.extend_order(p_order_id uuid, p_days integer, p_new_order_no text)
returns public.orders
language sql
set search_path = public
as $$
  select public.extend_order(p_order_id, p_days, p_new_order_no, false);
$$;

revoke all on function public.extend_order(uuid, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.extend_order(uuid, integer, text, boolean) to service_role;
