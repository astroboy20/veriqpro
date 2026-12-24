-- OTP was removed from the product. Databases created from the original
-- schema still carry the (now unused) otp_challenges table, its RLS policy,
-- and indexes — dropping the table removes all of them. No-op on databases
-- already created from the adjusted migrations, which never create it.
drop table if exists public.otp_challenges cascade;
