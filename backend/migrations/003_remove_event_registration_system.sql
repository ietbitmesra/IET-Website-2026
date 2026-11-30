ALTER TABLE public.events
DROP COLUMN IF EXISTS custom_fields;

ALTER TABLE public.events
DROP COLUMN IF EXISTS google_sheet_url;

DROP TABLE IF EXISTS public.event_registrations;
