DROP TABLE IF EXISTS public.member_email_change_verifications;
DROP TABLE IF EXISTS public.member_email_verifications;
ALTER TABLE public.members DROP COLUMN IF EXISTS email_verified;
