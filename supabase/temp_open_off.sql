-- Turns sign-in back on: removes the temporary open access.
begin;
drop policy if exists temp_open_all on hub.docs;
revoke select, insert, update, delete on hub.docs from anon;
revoke usage on schema hub from anon;
commit;
