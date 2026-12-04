-- ============================================================
-- 021 — Atomic checkout_intent approval RPC
--
-- Replaces the multi-request JS read-modify-write loop in
-- app/admin/orders/actions.ts with a single transactional RPC:
--   1. Locks the checkout_intents row FOR UPDATE and verifies
--      status = 'pending' (prevents double-approval & approve/cancel races).
--   2. Parses + aggregates duplicate product IDs from items jsonb.
--   3. Locks referenced products FOR UPDATE in ascending id order
--      (prevents lost stock updates & AB-BA deadlocks across orders).
--   4. Optionally aborts with zero writes on conflicts (already sold,
--      draft, missing, or insufficient stock) unless p_allow_conflicts = true.
--   5. Updates stock_qty / status (firing trg_products_status_timestamps)
--      and marks checkout_intents approved in the same transaction.
--
-- Rollout: apply BEFORE deploying the updated approveOrder action.
-- Idempotent: safe to re-run.
-- ============================================================

create or replace function public.approve_checkout_intent(
  p_intent_id uuid,
  p_admin_id uuid,
  p_allow_conflicts boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_intent     record;
  v_item       record;
  v_prod       record;
  v_next_stock integer;
  v_slugs      text[] := '{}';
  v_conflicts  jsonb  := '[]'::jsonb;
  v_updated    integer := 0;
begin
  -- 1) Lock the order row first so concurrent approve/cancel calls serialize.
  select id, items, status
    into v_intent
    from public.checkout_intents
   where id = p_intent_id
     for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_found',
      'reason', 'Order not found'
    );
  end if;

  if v_intent.status <> 'pending' then
    return jsonb_build_object(
      'ok', false,
      'code', 'not_pending',
      'reason', format('Order already %s', v_intent.status)
    );
  end if;

  -- Collect any slugs stored in the intent payload for cache revalidation.
  if jsonb_typeof(v_intent.items) = 'array' then
    select coalesce(array_agg(distinct elem->>'slug'), '{}')
      into v_slugs
      from jsonb_array_elements(v_intent.items) as elem
     where jsonb_typeof(elem) = 'object'
       and nullif(elem->>'slug', '') is not null;
  end if;

  -- 2) Pass 1: Lock all referenced products in ascending UUID order
  --    (eliminates AB-BA deadlocks) and inspect for conflicts BEFORE writing.
  for v_item in
    with parsed as (
      select
        case
          when jsonb_typeof(elem) = 'object'
           and coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (elem->>'id')::uuid
          else null
        end as product_id,
        case
          when jsonb_typeof(elem) = 'object'
           and jsonb_typeof(elem->'qty') = 'number' then
            case
              when (elem->>'qty')::numeric >= 1
               and (elem->>'qty')::numeric <= 1000000
              then floor((elem->>'qty')::numeric)::int
              else 1
            end
          else 1
        end as qty
      from jsonb_array_elements(
        case
          when jsonb_typeof(v_intent.items) = 'array' then v_intent.items
          else '[]'::jsonb
        end
      ) as elem
    )
    select product_id, sum(qty)::int as total_qty
      from parsed
     where product_id is not null
     group by product_id
     order by product_id
  loop
    select id, slug, name, status, stock_qty
      into v_prod
      from public.products
     where id = v_item.product_id
       for update;

    if not found then
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object('product_id', v_item.product_id, 'issue', 'missing')
      );
      continue;
    end if;

    if nullif(v_prod.slug, '') is not null and not (v_prod.slug = any(v_slugs)) then
      v_slugs := array_append(v_slugs, v_prod.slug);
    end if;

    if v_prod.status = 'sold' then
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object('product_id', v_prod.id, 'name', v_prod.name, 'issue', 'already_sold')
      );
    elsif v_prod.status = 'draft' then
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object('product_id', v_prod.id, 'name', v_prod.name, 'issue', 'draft')
      );
    elsif coalesce(v_prod.stock_qty, 0) < v_item.total_qty then
      v_conflicts := v_conflicts || jsonb_build_array(
        jsonb_build_object(
          'product_id', v_prod.id,
          'name', v_prod.name,
          'issue', 'insufficient_stock',
          'available', coalesce(v_prod.stock_qty, 0),
          'requested', v_item.total_qty
        )
      );
    end if;
  end loop;

  -- If strict mode is enabled and any conflict exists, abort with zero writes.
  if not p_allow_conflicts and jsonb_array_length(v_conflicts) > 0 then
    return jsonb_build_object(
      'ok', false,
      'code', 'conflict',
      'reason', 'One or more items are unavailable, already sold, or short on stock',
      'conflicts', v_conflicts
    );
  end if;

  -- 3) Pass 2: Apply stock decrements / status flips on the already-locked rows.
  for v_item in
    with parsed as (
      select
        case
          when jsonb_typeof(elem) = 'object'
           and coalesce(elem->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then (elem->>'id')::uuid
          else null
        end as product_id,
        case
          when jsonb_typeof(elem) = 'object'
           and jsonb_typeof(elem->'qty') = 'number' then
            case
              when (elem->>'qty')::numeric >= 1
               and (elem->>'qty')::numeric <= 1000000
              then floor((elem->>'qty')::numeric)::int
              else 1
            end
          else 1
        end as qty
      from jsonb_array_elements(
        case
          when jsonb_typeof(v_intent.items) = 'array' then v_intent.items
          else '[]'::jsonb
        end
      ) as elem
    )
    select product_id, sum(qty)::int as total_qty
      from parsed
     where product_id is not null
     group by product_id
     order by product_id
  loop
    select id, status, stock_qty
      into v_prod
      from public.products
     where id = v_item.product_id;

    -- Skip deleted, already-sold, or draft products (never publish a draft as sold).
    if not found or v_prod.status in ('sold', 'draft') then
      continue;
    end if;

    v_next_stock := greatest(coalesce(v_prod.stock_qty, 0) - v_item.total_qty, 0);

    if v_next_stock <= 0 then
      update public.products
         set stock_qty = 0,
             status    = 'sold'
       where id = v_prod.id;
    else
      update public.products
         set stock_qty = v_next_stock
       where id = v_prod.id;
    end if;

    v_updated := v_updated + 1;
  end loop;

  -- 4) Mark the order approved in the same transaction.
  update public.checkout_intents
     set status     = 'approved',
         decided_at = now(),
         decided_by = p_admin_id
   where id = p_intent_id
     and status = 'pending';

  return jsonb_build_object(
    'ok', true,
    'updated_count', v_updated,
    'slugs', to_jsonb(v_slugs),
    'warnings', v_conflicts
  );
end;
$$;

revoke all on function public.approve_checkout_intent(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.approve_checkout_intent(uuid, uuid, boolean)
  to service_role;
