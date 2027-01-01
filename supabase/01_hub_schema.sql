-- Frame Hub database. Run once in the Supabase SQL editor.
--
-- This project also holds another app's data, so everything here stays inside
-- its own "hub" schema. Nothing in "public" is read, changed or removed.
-- No access is granted to anon or service_role: the other app's keys cannot
-- read Hub data through the API.

begin;

create schema hub;

-- Who may use the Hub. rank: 0 view, 1 interact, 2 admin, 3 owner
create table hub.members (
  email  text primary key check (email = lower(email)),
  name   text not null,
  rank   int  not null check (rank between 0 and 3),
  grants text[] not null default '{}'   -- extra collections beyond the rank
);

-- Lowest rank that may read or write each collection
create table hub.rules (
  col        text primary key,
  read_rank  int not null check (read_rank  between 0 and 3),
  write_rank int not null check (write_rank between 0 and 3)
);

insert into hub.rules (col, read_rank, write_rank) values
  ('config',        0, 2),
  ('projects',      0, 1),
  ('hours',         0, 2),
  ('tasks',         0, 1),
  ('feedback',      1, 1),
  ('billing',       2, 2),   -- the accountant gets this through members.grants
  ('fin',           2, 2),
  ('sales',         2, 2),
  ('mailseen',      2, 2),
  ('contacts',      2, 2),
  ('outreach',      2, 2),
  ('measures',      2, 2),
  ('lagopps',       2, 2),
  ('bench',         2, 2),
  ('approvals',     2, 2),   -- plus each person's own record, see policies
  ('growth',        2, 2),
  ('social',        2, 2),
  ('socialideas',   2, 2),
  ('socialmetrics', 2, 2),
  ('socialset',     2, 2);

create table hub.docs (
  col        text not null references hub.rules (col),
  id         text not null check (id <> ''),
  data       jsonb not null check (jsonb_typeof(data) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (col, id)
);

-- The signed-in person's email, taken only from a Microsoft sign-in.
-- An email-and-password account made with a staff address gets nothing.
create function hub.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(i.identity_data ->> 'email')
  from auth.identities i
  where i.user_id = (select auth.uid()) and i.provider = 'azure'
  order by i.created_at
  limit 1
$$;

create function hub.my_rank() returns int
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.rank from hub.members m where m.email = hub.my_email()), -1)
$$;

-- Collections the signed-in person may read (false) or write (true)
create function hub.my_cols(for_write boolean) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.col), '{}')
  from hub.rules r
  join hub.members m on m.email = hub.my_email()
  where m.rank >= case when for_write then r.write_rank else r.read_rank end
     or r.col = any (m.grants)
$$;

-- What the page asks for right after sign-in. Returns null for a non-member.
create function hub.me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('uid', auth.uid(), 'email', m.email, 'name', m.name, 'rank', m.rank)
  from hub.members m where m.email = hub.my_email()
$$;

create function hub.stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(hub.my_email(), session_user);
  return new;
end $$;

create trigger docs_stamp before insert or update on hub.docs
  for each row execute function hub.stamp();

alter table hub.members enable row level security;  -- no policies: not readable through the API
alter table hub.rules   enable row level security;
alter table hub.docs    enable row level security;

create policy docs_read on hub.docs for select to authenticated using (
  col = any ((select hub.my_cols(false))::text[])
  or (col = 'approvals' and id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
);
create policy docs_insert on hub.docs for insert to authenticated with check (
  col = any ((select hub.my_cols(true))::text[])
  or (col = 'approvals' and id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
);
create policy docs_update on hub.docs for update to authenticated using (
  col = any ((select hub.my_cols(true))::text[])
  or (col = 'approvals' and id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
) with check (
  col = any ((select hub.my_cols(true))::text[])
  or (col = 'approvals' and id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
);
create policy docs_delete on hub.docs for delete to authenticated using (
  col = any ((select hub.my_cols(true))::text[])
  or (col = 'approvals' and id = (select auth.uid())::text and (select hub.my_rank()) >= 1)
);

revoke all on all tables in schema hub from public, anon, authenticated, service_role;
revoke all on all functions in schema hub from public, anon, authenticated, service_role;
grant usage on schema hub to authenticated;
grant select, insert, update, delete on hub.docs to authenticated;
grant execute on function hub.my_email(), hub.my_rank(), hub.my_cols(boolean), hub.me() to authenticated;

-- Live updates between people who have the Hub open
alter publication supabase_realtime add table hub.docs;

commit;
