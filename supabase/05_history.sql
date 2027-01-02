-- Frame Hub: edit history. Run once in the Supabase SQL editor, after 01_hub_schema.sql.
--
-- Adds one new table, hub.history. Nothing existing is changed.
-- Every save on the Hub page writes a row: which record, who, when, and the
-- fields that changed (before and after).
-- Anyone who may write a collection may add history rows for it.
-- Only admins (rank 2 and up) may read history. Nobody may change or delete it
-- through the API. No access for anon or service_role.

begin;

create table hub.history (
  id       bigint generated always as identity primary key,
  col      text not null references hub.rules (col),
  doc_id   text not null check (doc_id <> ''),
  action   text not null default 'update' check (action in ('create', 'update', 'delete')),
  changes  jsonb not null default '{}'::jsonb check (jsonb_typeof(changes) = 'object'),
  who_name text,
  who      text,
  at       timestamptz not null default now()
);

create index history_doc on hub.history (col, doc_id, at desc);

-- who and at come from the signed-in Microsoft account and the server clock, never the page
create function hub.history_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.at := now();
  new.who := coalesce(hub.my_email(), session_user);
  return new;
end $$;

create trigger history_stamp before insert on hub.history
  for each row execute function hub.history_stamp();

alter table hub.history enable row level security;

create policy history_insert on hub.history for insert to authenticated with check (
  col = any ((select hub.my_cols(true))::text[])
  or (col = 'approvals' and doc_id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
);
create policy history_read on hub.history for select to authenticated using (
  (select hub.my_rank()) >= 2
  and col = any ((select hub.my_cols(false))::text[])
);

revoke all on hub.history from public, anon, authenticated, service_role;
revoke all on function hub.history_stamp() from public, anon, authenticated, service_role;
grant select, insert on hub.history to authenticated;

commit;
