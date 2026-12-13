-- Price-drop alerts find the product's name by key, not through the search views (Dec 12 2026).
--
-- Why: code3_queue_price_drop_alerts runs for each price that falls 10% and $1 or more in the daily
-- job's insert into product_market_price_current. It read the name from catalog_search_lightweight with
-- "id = X or master_catalog_item_id = X". In that view id is coalesce(legacy_product_catalog_id, id), so
-- no index applies and every lookup walks the view stack (catalog_search_lightweight ->
-- catalog_search_all_languages -> catalog_search_all_games -> catalog_private.catalog_search_keys +
-- master_catalog_items) until it finds a row. 145,650 of the 177,845 priced products are other games or
-- Japanese cards, which that view leaves out, so their lookups walked all of it. Measured live on Dec 12,
-- run as the function runs it (a plpgsql variable): 4.5 s for a Yu-Gi-Oh! card or a Japanese Pokémon card
-- (no match), 2.9 to 4.3 s for an English Pokémon card. On Dec 11, after 264 new products, the job's apply
-- hit its 120 s statement timeout 9 times; Nov 29 had 12 such failures.
--
-- What changes: that one lookup. It reads master_catalog_items by id or legacy_product_catalog_id (both
-- unique indexes) and catalog_private.catalog_search_keys by id (its primary key), with the filters the
-- views apply: not archived, not a duplicate, Pokémon, English. Measured live: 0.02 to 9 ms (the first
-- call plans the query), match or not. The views and everything else in the function are unchanged.
--
-- Rules:
--   * Same name for every product: checked live on Dec 12 for all 33,281 rows of catalog_search_lightweight
--     (same rows, same id, same text). coalesce(nullif(k.product_name, ''), nullif(k.name, '')) equals the
--     old coalesce(nullif(c.product_name, ''), nullif(c.name, '')), because the view's product_name is
--     coalesce(nullif(k.product_name, ''), k.name). No uuid is one item's id and another's legacy id
--     (checked live: 0), so at most one row matches.
--   * Products the view left out still get no alert.
--   * Running it again changes nothing.
--   * Undo: the function as 20261125090000_catalog_price_refresh.sql defines it.

create or replace function public.code3_queue_price_drop_alerts()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_name text;
  v_old numeric := old.market_price;
  v_new numeric := new.market_price;
  v_pct numeric;
  v_recipients uuid[];
begin
  if v_old is null or v_new is null or v_old <= 0 or v_new >= v_old * 0.90 or (v_old - v_new) < 1 then
    return new;
  end if;
  if old.checked_at is null or old.checked_at < now() - interval '3 days' then
    return new;
  end if;
  -- The rows catalog_search_lightweight shows, read by key (20261212210000_price_drop_alert_name_lookup.sql).
  select coalesce(nullif(k.product_name, ''), nullif(k.name, '')) || coalesce(' — ' || nullif(k.set_name, ''), '')
    into v_name
    from public.master_catalog_items mci
    join catalog_private.catalog_search_keys k on k.id = mci.id
    where (mci.id = new.catalog_product_id or mci.legacy_product_catalog_id = new.catalog_product_id)
      and mci.archived_at is null and mci.duplicate_of is null
      and k.game = 'pokemon' and k.language = 'English'
    limit 1;
  if v_name is null then
    return new;
  end if;
  v_pct := round((v_old - v_new) / v_old * 100);

  select array_agg(distinct m.user_id) into v_recipients
  from public.code3_saved_search_matches(v_name) m
  where not exists (select 1 from public.notification_preferences p
      where p.user_id = m.user_id and (p.wishlist_matches = false or p.inventory_value_changes = false))
    and not exists (select 1 from public.notifications n
      where n.user_id = m.user_id and n.type = 'price_drop'
        and n.related_entity_id = new.catalog_product_id
        and n.created_at > now() - interval '24 hours')
    and (select count(*) from public.notifications n
      where n.user_id = m.user_id and n.type = 'price_drop'
        and n.created_at > now() - interval '24 hours') < 8;

  if v_recipients is not null then
    insert into public.notifications (user_id, type, channel, title, message, action_url, related_entity_type, related_entity_id)
    select r, 'price_drop', 'in_app',
      left('Price drop: ' || v_name, 120),
      left(v_name || ' is down ' || v_pct || '% to $' || to_char(v_new, 'FM999999990.00') || ' (was $' || to_char(v_old, 'FM999999990.00') || ').', 400),
      '/market?q=' || replace(split_part(v_name, ' — ', 1), ' ', '+'),
      'catalog_product', new.catalog_product_id
    from unnest(v_recipients) r;
  end if;
  return new;
exception when others then
  raise warning 'price drop alerts not queued for product %: %', new.catalog_product_id, sqlerrm;
  return new;
end;
$function$;

revoke all on function public.code3_queue_price_drop_alerts() from public, anon, authenticated;
