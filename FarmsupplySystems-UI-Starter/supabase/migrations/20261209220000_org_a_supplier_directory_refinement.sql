-- Organization A supplier directory refinement.
-- Supplier numbers are internal identifiers; legal registration numbers remain separate.
alter table public.suppliers
  add column if not exists supplier_code text,
  add column if not exists record_type text not null default 'General Agricultural Supplier';

alter table public.suppliers drop constraint if exists suppliers_record_type_check;
alter table public.suppliers
  add constraint suppliers_record_type_check
  check (record_type in (
    'Equipment Supplier',
    'Agricultural Supplies Supplier',
    'Feeds Supplier',
    'Fertilizer and Chemicals Supplier',
    'Seeds and Planting Materials Supplier',
    'General Agricultural Supplier'
  ));

create unique index if not exists suppliers_org_supplier_code_uidx
  on public.suppliers (organization_id, supplier_code)
  where supplier_code is not null;

update public.suppliers
set supplier_code = case supplier_name
      when 'ANDRADA POULTRY & AGRIVET SUPPLY' then 'SUP-A-0001'
      when 'Bacolod Agri World Machineries Sales' then 'SUP-A-0002'
      when 'Bacolod Fertichem Inc.' then 'SUP-A-0003'
      when 'D''JADE' then 'SUP-A-0004'
      when 'Donato C. Cruz Trading Corp.' then 'SUP-A-0005'
    end,
    record_type = case supplier_name
      when 'ANDRADA POULTRY & AGRIVET SUPPLY' then 'Feeds Supplier'
      when 'Bacolod Agri World Machineries Sales' then 'Equipment Supplier'
      when 'Bacolod Fertichem Inc.' then 'Fertilizer and Chemicals Supplier'
      when 'D''JADE' then 'General Agricultural Supplier'
      when 'Donato C. Cruz Trading Corp.' then 'General Agricultural Supplier'
    end,
    registration_number = null,
    updated_at = now()
where organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'
  and supplier_name in (
    'ANDRADA POULTRY & AGRIVET SUPPLY',
    'Bacolod Agri World Machineries Sales',
    'Bacolod Fertichem Inc.',
    'D''JADE',
    'Donato C. Cruz Trading Corp.'
  );

-- Remove the five unselected seed records only when no Purchase Order references them.
-- Purchase Order supplier_id uses ON DELETE SET NULL; this guard also preserves history.
delete from public.suppliers s
where s.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'
  and s.supplier_name not in (
    'ANDRADA POULTRY & AGRIVET SUPPLY',
    'Bacolod Agri World Machineries Sales',
    'Bacolod Fertichem Inc.',
    'D''JADE',
    'Donato C. Cruz Trading Corp.'
  )
  and not exists (
    select 1 from public.purchase_orders po where po.supplier_id = s.id
  );

-- Any unselected record with an existing Purchase Order is retained but deactivated.
update public.suppliers s
set status = 'inactive', updated_at = now()
where s.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'
  and s.supplier_name not in (
    'ANDRADA POULTRY & AGRIVET SUPPLY',
    'Bacolod Agri World Machineries Sales',
    'Bacolod Fertichem Inc.',
    'D''JADE',
    'Donato C. Cruz Trading Corp.'
  );
