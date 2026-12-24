-- Consumers authenticate with email + password (bcrypt hash, cost 12).
-- Existing rows keep a null hash and must re-register; the hash column is
-- never granted to anon/authenticated roles (service-role server routes only).
alter table public.consumers
  add column password_hash text;
