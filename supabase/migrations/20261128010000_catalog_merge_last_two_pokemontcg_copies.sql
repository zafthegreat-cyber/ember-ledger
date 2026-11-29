-- The last two pokemontcg.io cards that had a clear TCGplayer twin.

-- neo2-11 Smeargle (pokemontcg.io, 1st Edition Holo) was left visible because TCGplayer had no
-- 1st Edition Holofoil price for "Smeargle (11)" (product 89350). It has one now ($108.74 on
-- 2026-11-28), so the old copy is merged into that card like the other 20,113: same ids,
-- tcgplayer id written, hidden as a duplicate. Nothing user-owned points at it.

with twin as (
  select mci.id as mci_id, pc.source_group_id, pc.source_group_name
  from public.master_catalog_items mci
  join public.product_catalog pc on pc.id = mci.legacy_product_catalog_id
  where pc.tcgplayer_product_id = '89350' and pc.external_product_id = '89350'
    and mci.archived_at is null and mci.duplicate_of is null
  limit 1
), old as (
  select mci.id as mci_id, pc.id as pc_id
  from public.master_catalog_items mci
  join public.product_catalog pc on pc.id = mci.legacy_product_catalog_id
  where pc.external_product_id = 'neo2-11' and mci.archived_at is null
), upd_pc as (
  update public.product_catalog pc set
    tcgplayer_product_id = '89350',
    source_group_id = twin.source_group_id,
    source_group_name = twin.source_group_name,
    price_subtype = '1st Edition Holofoil',
    updated_at = now()
  from old, twin
  where pc.id = old.pc_id and coalesce(pc.tcgplayer_product_id, '') = ''
  returning pc.id
)
update public.master_catalog_items mci set
  tcgplayer_product_id = coalesce(nullif(mci.tcgplayer_product_id, ''), '89350'),
  duplicate_of = twin.mci_id,
  archived_at = now(),
  updated_at = now()
from old, twin
where mci.id = old.mci_id;

-- zsv10pt5-80 Antique Cover Fossil (Black Bolt) had card_number "60" in the source data, so it
-- never matched. It is Black Bolt 080/086: TCGplayer product 642529 ("SV: Black Bolt", plain
-- print, not the Poke Ball Pattern). Merged the same way. Nothing user-owned points at it.
with twin as (
  select mci.id as mci_id, pc.source_group_id, pc.source_group_name
  from public.master_catalog_items mci
  join public.product_catalog pc on pc.id = mci.legacy_product_catalog_id
  where pc.tcgplayer_product_id = '642529' and pc.external_product_id = '642529'
    and mci.archived_at is null and mci.duplicate_of is null
  limit 1
), old as (
  select mci.id as mci_id, pc.id as pc_id
  from public.master_catalog_items mci
  join public.product_catalog pc on pc.id = mci.legacy_product_catalog_id
  where pc.external_product_id = 'zsv10pt5-80' and mci.archived_at is null
), upd_pc as (
  update public.product_catalog pc set
    tcgplayer_product_id = '642529',
    source_group_id = twin.source_group_id,
    source_group_name = twin.source_group_name,
    card_number = '080/086',
    price_subtype = 'Normal',
    updated_at = now()
  from old, twin
  where pc.id = old.pc_id and coalesce(pc.tcgplayer_product_id, '') = ''
  returning pc.id
)
update public.master_catalog_items mci set
  tcgplayer_product_id = coalesce(nullif(mci.tcgplayer_product_id, ''), '642529'),
  duplicate_of = twin.mci_id,
  archived_at = now(),
  updated_at = now()
from old, twin
where mci.id = old.mci_id;
