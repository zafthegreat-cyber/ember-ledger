-- Traditional Chinese cards: a twin must agree with what its Chinese name means elsewhere.
--
-- Why: the live dry run of 20261129150000_catalog_traditional_chinese_cards.sql (Dec 6 2026, load 1,
-- owner: "Yes, run it here") matched 5,685 of 7,436 cards to a Japanese card by set code and number.
-- 4,794 of those agree with the English name the same Chinese name has in other sets and 103 do not.
-- Nearly all of those are in the SV-P promos and four starter decks (SVAW, SVHM, SVHK, SVAM), which
-- TCGdex numbers differently from the Japanese catalog: there the Chinese "Switch" (寶可夢交替) matched
-- Cleffa, Jacq and Pidgeot ex. The 151 set the rehearsal used numbers the same way in both, so the
-- rehearsal could not show this.
--
-- What changes: catalog_tcgdex_cards_apply only. After the set-code and number match, a twin is kept
-- only when it agrees with the English name most twins of its Chinese name have. A set where 1 in 5
-- of the checked twins or more disagree loses all its twins; a single disagreeing twin elsewhere is
-- dropped. A card that loses its twin keeps the set's English name and takes a learned English name.
-- Learned names leave out a "(... Stamped)" ending. A card with no twin in a promo set with no
-- official count (SV-P, SP5) is numbered as printed, "024/SV-P", not "024/000". The report adds
-- twins_dropped, twin_sets_dropped and a dropped count per set. Nothing is filed by this migration; no
-- catalog row changes.

-- Files TCGdex's Traditional Chinese card list. Returns what it did (or, with p_dry_run, what it would do).
create or replace function public.catalog_tcgdex_cards_apply(p_cards jsonb, p_sets jsonb, p_dry_run boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  c_language constant text := 'Chinese (Traditional)';
  v_owner uuid;
  v_added integer := 0;
  v_renamed integer := 0;
  v_linked integer := 0;
  v_pictures integer := 0;
  v_printings integer := 0;
  v_result jsonb;
begin
  if jsonb_typeof(p_cards) is distinct from 'array' or jsonb_array_length(p_cards) = 0 then
    raise exception 'the TCGdex card list is empty or not a list';
  end if;

  -- New rows belong to the account that owns the rest of the shared catalog.
  select pc.user_id into v_owner from public.product_catalog pc where pc.market_source = 'TCGCSV' limit 1;
  if v_owner is null then
    raise exception 'the catalog has no TCGCSV items, so there is no owner for new ones';
  end if;

  create temp table if not exists _tw_sets (set_id text primary key, name text, official integer) on commit drop;
  create temp table if not exists _tw_cards (
    ext_id text primary key, tcgdex_id text, set_id text, local_id text, number_key text, zh_name text,
    image_url text, raw jsonb,
    twin_id uuid, twin_name text, twin_number text, twin_rarity text, twin_set_name text,
    en_name text, name text, card_number text, set_name text, how text,
    pc_id uuid, mci_id uuid, old_name text, old_generated text, old_image text, old_twin text,
    twin_core text, twin_check text
  ) on commit drop;
  truncate _tw_sets;
  truncate _tw_cards;

  insert into _tw_sets
  select btrim(s->>'id'), nullif(btrim(coalesce(s->>'name', '')), ''),
    case when (s#>>'{cardCount,official}') ~ '^[0-9]{1,5}$' then (s#>>'{cardCount,official}')::integer end
  from jsonb_array_elements(case when jsonb_typeof(p_sets) = 'array' then p_sets else '[]'::jsonb end) s
  where coalesce(btrim(s->>'id'), '') <> ''
  on conflict do nothing;

  -- TCGdex ids are "<set id>-<number>"; the number is localId ("055", or "DAR" for an energy).
  insert into _tw_cards (ext_id, tcgdex_id, set_id, local_id, number_key, zh_name, image_url, raw)
  select distinct on (x->>'id')
    'zh-tw:' || (x->>'id'), x->>'id',
    left(x->>'id', length(x->>'id') - length(x->>'localId') - 1),
    x->>'localId',
    case when (x->>'localId') ~ '^[0-9]{1,6}$' then ((x->>'localId')::integer)::text end,
    btrim(x->>'name'),
    case when coalesce(x->>'image', '') ~ '^https://assets\.tcgdex\.net/[A-Za-z0-9/._-]+$' then (x->>'image') || '/low.webp' end,
    x
  from jsonb_array_elements(p_cards) x
  where coalesce(x->>'id', '') <> '' and coalesce(x->>'localId', '') <> ''
    and coalesce(btrim(x->>'name'), '') <> ''
    and length(x->>'id') > length(x->>'localId') + 1
    and right(x->>'id', length(x->>'localId') + 1) = '-' || (x->>'localId')
  order by x->>'id';

  -- The Japanese twin: same set code and number, the base printing only. A "(Poke Ball Pattern)" or
  -- "(Mirror Foil)" item is a printing TCGdex does not list, so it is never a twin.
  with pick as (
    select distinct on (t.ext_id) t.ext_id, m.id, m.name, m.card_number, m.rarity, m.set_name
    from _tw_cards t
    join public.master_catalog_items m
      on m.language = 'Japanese' and m.game = 'pokemon' and m.catalog_item_type = 'card'
     and m.archived_at is null and m.duplicate_of is null
     and upper(m.set_code) = upper(t.set_id)
     and split_part(m.card_number, '/', 1) ~ '^[0-9]{1,6}$'
     and (split_part(m.card_number, '/', 1)::integer)::text = t.number_key
     and m.name !~* '\((poke ball|master ball|energy|friend ball|love ball|quick ball|dusk ball)[^)]*pattern\)|\((mirror foil|reverse holo[a-z]*|cosmos holo|holo[a-z]*)\)'
    where t.number_key is not null
    order by t.ext_id, (position('(' in m.name) > 0), length(m.name), m.name, m.id
  )
  update _tw_cards t set
    twin_id = p.id, twin_name = p.name, twin_number = p.card_number, twin_rarity = nullif(p.rarity, ''),
    twin_set_name = p.set_name
  from pick p
  where p.ext_id = t.ext_id;

  -- Set names: the English set name of the set-code matches (taken before the twin check below, as the
  -- set is right even where its numbers are not), else "<code>: <Chinese name>".
  with set_names as (
    select distinct on (t.set_id) t.set_id, t.twin_set_name
    from _tw_cards t
    where t.twin_set_name is not null
    group by t.set_id, t.twin_set_name
    order by t.set_id, count(*) desc, t.twin_set_name
  )
  update _tw_cards t set set_name = coalesce(
    (select n.twin_set_name from set_names n where n.set_id = t.set_id),
    t.set_id || coalesce(': ' || (select s.name from _tw_sets s where s.set_id = t.set_id), ''));

  -- Twin check (live dry run, Dec 6 2026). TCGdex numbers the SV-P promos and some starter decks
  -- differently from the Japanese catalog, so there the same set code and number can be another card
  -- (the Chinese "Switch" matched Cleffa, Jacq and Pidgeot ex). A Chinese name means one card, so a twin
  -- must agree with the English name most twins of that Chinese name have (2 twins or more, 60% or
  -- more; "Snorlax (Pikachu Stamped)" counts as Snorlax). First, a set where 1 in 5 of the checked twins
  -- or more disagree loses all its twins; then, with those gone, a single twin that disagrees is
  -- dropped. Such a card takes a learned English name instead.
  update _tw_cards set twin_core = btrim(regexp_replace(
      regexp_replace(twin_name, '\s+-\s+[A-Za-z0-9-]*[0-9]+/[A-Za-z0-9-]+\s*$', ''), '\s*\([^)]*\)\s*$', ''))
  where twin_id is not null;

  with consensus as (
    select zh_name, twin_core from (
      select zh_name, twin_core, count(*) as n, sum(count(*)) over (partition by zh_name) as total,
        row_number() over (partition by zh_name order by count(*) desc, twin_core) as rk
      from _tw_cards where twin_id is not null group by zh_name, twin_core) v
    where rk = 1 and n >= 2 and n::numeric / total >= 0.6
  ), bad_sets as (
    select t.set_id
    from _tw_cards t join consensus c on c.zh_name = t.zh_name
    where t.twin_id is not null
    group by t.set_id
    having count(*) filter (where c.twin_core <> t.twin_core) > 0
       and count(*) filter (where c.twin_core <> t.twin_core) * 5 >= count(*)
  )
  update _tw_cards t set twin_check = 'set', twin_id = null
  where t.twin_id is not null and t.set_id in (select set_id from bad_sets);

  with consensus as (
    select zh_name, twin_core from (
      select zh_name, twin_core, count(*) as n, sum(count(*)) over (partition by zh_name) as total,
        row_number() over (partition by zh_name order by count(*) desc, twin_core) as rk
      from _tw_cards where twin_id is not null group by zh_name, twin_core) v
    where rk = 1 and n >= 2 and n::numeric / total >= 0.6
  )
  update _tw_cards t set twin_check = 'card', twin_id = null
  from consensus c
  where t.twin_id is not null and c.zh_name = t.zh_name and c.twin_core <> t.twin_core;

  update _tw_cards set twin_name = null, twin_number = null, twin_rarity = null, twin_set_name = null, twin_core = null
  where twin_check is not null;

  -- English names learned from the checked twins ("Bulbasaur - 001/165" and "Bulbasaur (Pikachu
  -- Stamped)" -> "Bulbasaur"), where a Chinese name always meant the same English name.
  with learned as (
    select t.zh_name, min(t.twin_core) as base
    from _tw_cards t
    where t.twin_id is not null and coalesce(t.twin_core, '') <> ''
    group by t.zh_name
    having count(distinct t.twin_core) = 1
  )
  update _tw_cards t set en_name = l.base
  from learned l
  where t.twin_id is null and l.zh_name = t.zh_name;

  -- A card with no twin: its number over the set's official count, or over the set code in a promo
  -- set with no official count ("024/SV-P", as printed).
  update _tw_cards t set
    card_number = case
      when t.twin_id is not null then t.twin_number
      when t.number_key is not null then
        lpad(t.local_id, 3, '0')
          || coalesce('/' || lpad((select nullif(s.official, 0) from _tw_sets s where s.set_id = t.set_id)::text, 3, '0'),
                      case when (select s.official from _tw_sets s where s.set_id = t.set_id) = 0 then '/' || t.set_id else '' end)
    end,
    how = case when t.twin_id is not null then 'twin' when t.en_name is not null then 'learned' else 'chinese' end;

  update _tw_cards t set name = case
    when t.how = 'twin' then t.twin_name
    when t.how = 'learned' then t.en_name || coalesce(' - ' || t.card_number, '')
    else t.zh_name || coalesce(' - ' || t.card_number, '')
  end;

  -- Rows an earlier load filed.
  update _tw_cards t set
    pc_id = pc.id, mci_id = m.id, old_name = m.name, old_generated = m.raw_source->>'generated_name',
    old_image = m.image_url, old_twin = m.external_links->>'japanese_twin_catalog_item_id'
  from public.product_catalog pc
  left join public.master_catalog_items m on m.legacy_product_catalog_id = pc.id
  where pc.market_source = 'TCGdex' and pc.external_product_id = t.ext_id;

  v_result := jsonb_build_object(
    'dry_run', p_dry_run,
    'cards_in_list', jsonb_array_length(p_cards),
    'sets_in_list', (select count(*) from _tw_sets),
    'sets_with_cards', (select count(distinct set_id) from _tw_cards),
    'cards_read', (select count(*) from _tw_cards),
    'with_twin', (select count(*) from _tw_cards where how = 'twin'),
    'english_name_learned', (select count(*) from _tw_cards where how = 'learned'),
    'chinese_name_only', (select count(*) from _tw_cards where how = 'chinese'),
    'with_picture', (select count(*) from _tw_cards where image_url is not null),
    'twins_dropped', (select count(*) from _tw_cards where twin_check is not null),
    'twin_sets_dropped', (select coalesce(jsonb_agg(s order by s), '[]'::jsonb) from (select distinct set_id as s from _tw_cards where twin_check = 'set') q),
    'new_items', (select count(*) from _tw_cards where pc_id is null),
    'already_filed', (select count(*) from _tw_cards where pc_id is not null),
    'would_rename', (select count(*) from _tw_cards
                     where pc_id is not null and old_name = old_generated and old_name is distinct from name),
    'would_link_twin', (select count(*) from _tw_cards where pc_id is not null and twin_id is not null and old_twin is null),
    'would_fill_picture', (select count(*) from _tw_cards
                           where pc_id is not null and old_image is null and image_url is not null),
    'by_set', (select jsonb_object_agg(set_id, jsonb_build_object('cards', n, 'twin', tw, 'learned', le, 'dropped', dr))
               from (select set_id, count(*) n, count(*) filter (where how = 'twin') tw,
                            count(*) filter (where how = 'learned') le, count(*) filter (where twin_check is not null) dr
                     from _tw_cards group by set_id) q),
    'sample', (select jsonb_agg(row_to_json(q)) from (
                 (select tcgdex_id, how, name, zh_name, set_name, card_number, twin_rarity as rarity, image_url is not null as picture
                  from _tw_cards where how = 'twin' order by md5(ext_id) limit 4)
                 union all
                 (select tcgdex_id, how, name, zh_name, set_name, card_number, twin_rarity, image_url is not null
                  from _tw_cards where how = 'learned' order by md5(ext_id) limit 3)
                 union all
                 (select tcgdex_id, how, name, zh_name, set_name, card_number, twin_rarity, image_url is not null
                  from _tw_cards where how = 'chinese' order by md5(ext_id) limit 3)) q)
  );

  if p_dry_run then
    return v_result;
  end if;

  -- New cards.
  with ins as (
    insert into public.product_catalog as pc (
      user_id, name, category, set_name, product_type, market_source, external_product_id,
      market_url, image_url, market_price, low_price, mid_price, high_price,
      set_code, expansion, product_line, pack_count, source_group_name,
      is_sealed, product_kind, is_pokemon_center_exclusive, contents,
      card_number, card_number_prefix, card_number_suffix, card_number_sort, printed_total, rarity,
      raw_source, region, language)
    select v_owner, t.name, 'Pokemon', t.set_name, 'Card', 'TCGdex', t.ext_id,
      null, t.image_url, null, null, null, null,
      t.set_id, t.set_name, 'Pokemon', 0, t.set_name,
      false, 'single_card', false, '{}'::jsonb,
      t.card_number, n.prefix, n.suffix, n.sort, n.total, t.twin_rarity,
      jsonb_build_object('tcgdex', t.raw, 'chinese_name', t.zh_name, 'generated_name', t.name,
        'japanese_twin_catalog_item_id', t.twin_id),
      'TW', c_language
    from _tw_cards t
    cross join lateral (
      select
        case when t.card_number is not null
          then upper(coalesce(substring(split_part(t.card_number, '/', 1) from '^[A-Za-z]+'), '')) end as prefix,
        case when t.card_number is not null
          then upper(coalesce(substring(split_part(t.card_number, '/', 1) from '^[A-Za-z]*[0-9]+\s*([A-Za-z]+)$'), '')) end as suffix,
        left(substring(t.card_number from '[0-9]+'), 9)::integer as sort,
        left(substring(split_part(t.card_number, '/', 2) from '[0-9]+'), 9)::integer as total
    ) n
    where t.pc_id is null
    on conflict (market_source, external_product_id) do nothing
    returning pc.id, pc.external_product_id
  )
  update _tw_cards t set pc_id = ins.id from ins where ins.external_product_id = t.ext_id and t.pc_id is null;
  get diagnostics v_added = row_count;

  with ins as (
    insert into public.master_catalog_items (
      legacy_product_catalog_id, catalog_item_type, name, product_name, set_name, set_code, series,
      product_type, product_line, card_number, rarity, image_url, msrp, tcgplayer_product_id,
      external_links, data_confidence_score, source, raw_source, language, game)
    select pc.id, 'card', t.name, t.zh_name, t.set_name, t.set_id, 'Pokemon',
      'Card', 'Pokemon', t.card_number, t.twin_rarity, t.image_url, null, null,
      jsonb_strip_nulls(jsonb_build_object('tcgdex_id', t.tcgdex_id, 'tcgdex_language', 'zh-tw',
        'japanese_twin_catalog_item_id', t.twin_id)),
      0.60, 'TCGdex', pc.raw_source, c_language, 'pokemon'
    from _tw_cards t
    join public.product_catalog pc on pc.id = t.pc_id
    where t.mci_id is null
    on conflict (legacy_product_catalog_id) do nothing
    returning id, legacy_product_catalog_id
  )
  update _tw_cards t set mci_id = ins.id from ins where ins.legacy_product_catalog_id = t.pc_id;

  insert into public.master_catalog_identifiers
    (catalog_item_id, identifier_type, identifier_value, source, status, confidence_score)
  select t.mci_id, v.identifier_type, v.identifier_value, 'TCGdex', 'source_imported', 0.70
  from _tw_cards t
  cross join lateral (values ('CARD_NUMBER', t.card_number), ('SET_CODE', t.set_id))
    as v(identifier_type, identifier_value)
  where t.mci_id is not null and v.identifier_value is not null
  on conflict do nothing;

  -- Printings: the twin's, in Chinese, without the twin's TCGplayer id or price.
  insert into public.master_catalog_variants
    (catalog_item_id, variant_type, variant_name, finish, printing, language, condition_name,
     is_default, external_ids, display_order)
  select t.mci_id, v.variant_type, v.variant_name, v.finish, v.printing, c_language, '',
    v.is_default, '{}'::jsonb, v.display_order
  from _tw_cards t
  join public.master_catalog_variants v on v.catalog_item_id = t.twin_id and v.condition_name = ''
  where t.mci_id is not null
  on conflict (catalog_item_id, variant_name, language, condition_name) do nothing;
  get diagnostics v_printings = row_count;

  insert into public.catalog_product_variants
    (catalog_product_id, variant_name, printing, finish, language, condition_name, is_default)
  select t.pc_id, v.variant_name, v.printing, v.finish, c_language, '', v.is_default
  from _tw_cards t
  join public.master_catalog_variants v on v.catalog_item_id = t.mci_id and v.language = c_language
  where t.pc_id is not null
  on conflict (catalog_product_id, variant_name, language, condition_name) do nothing;

  -- A later load: a twin found since is linked (its printings were added above), and its rarity fills
  -- a blank one.
  update public.master_catalog_items m set
    rarity = coalesce(m.rarity, t.twin_rarity),
    raw_source = m.raw_source || jsonb_build_object('japanese_twin_catalog_item_id', t.twin_id),
    external_links = m.external_links || jsonb_build_object('japanese_twin_catalog_item_id', t.twin_id)
  from _tw_cards t
  where m.id = t.mci_id and t.old_name is not null and t.twin_id is not null
    and m.external_links->>'japanese_twin_catalog_item_id' is null;
  get diagnostics v_linked = row_count;

  update public.product_catalog pc set
    rarity = coalesce(pc.rarity, t.twin_rarity), updated_at = now(),
    raw_source = pc.raw_source || jsonb_build_object('japanese_twin_catalog_item_id', t.twin_id)
  from _tw_cards t
  where pc.id = t.pc_id and t.old_name is not null and t.twin_id is not null
    and pc.raw_source->>'japanese_twin_catalog_item_id' is null;

  -- A name that is still the one a load generated follows a twin or English name found since.
  update public.master_catalog_items m set
    name = t.name, card_number = t.card_number, set_name = t.set_name,
    raw_source = m.raw_source || jsonb_build_object('generated_name', t.name)
  from _tw_cards t
  where m.id = t.mci_id and t.old_name is not null and t.old_name = t.old_generated and t.old_name is distinct from t.name;
  get diagnostics v_renamed = row_count;

  update public.product_catalog pc set
    name = t.name, card_number = t.card_number, set_name = t.set_name, expansion = t.set_name, updated_at = now(),
    raw_source = pc.raw_source || jsonb_build_object('generated_name', t.name)
  from _tw_cards t
  where pc.id = t.pc_id and t.old_name is not null and t.old_name = t.old_generated and t.old_name is distinct from t.name
    and pc.name = t.old_name;

  -- A picture TCGdex did not have before.
  update public.master_catalog_items m set image_url = t.image_url
  from _tw_cards t
  where m.id = t.mci_id and t.old_name is not null and m.image_url is null and t.image_url is not null;
  get diagnostics v_pictures = row_count;

  update public.product_catalog pc set image_url = t.image_url, updated_at = now()
  from _tw_cards t
  where pc.id = t.pc_id and t.old_name is not null and pc.image_url is null and t.image_url is not null;

  return v_result || jsonb_build_object('added', v_added, 'twins_linked', v_linked, 'renamed', v_renamed,
    'pictures_filled', v_pictures, 'printings_added', v_printings);
end;
$$;

revoke all on function public.catalog_tcgdex_cards_apply(jsonb, jsonb, boolean) from public, anon, authenticated;
