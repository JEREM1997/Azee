alter table public.order_items add column if not exists box_id text;
alter table public.order_items alter column variety_id drop not null;
alter table public.order_items add constraint order_items_variety_or_box check (variety_id is not null or box_id is not null);
