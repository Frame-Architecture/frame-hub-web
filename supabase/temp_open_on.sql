-- TEMPORARY: lets the Hub work with sign-in off. Anyone with the web address can read and change Hub data.
-- Undo with temp_open_off.sql.
begin;
grant usage on schema hub to anon;
grant select, insert, update, delete on hub.docs to anon;
create policy temp_open_all on hub.docs for all to anon using (true) with check (true);
commit;
