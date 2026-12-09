-- Migration 013: optional real end time for events.
-- event_date / event_time stay as free-text display fields. When event_end_at is set and has
-- passed, registration closes automatically and the event shows as Completed.
-- Non-destructive: existing events keep NULL and behave exactly as before.
ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS event_end_at TIMESTAMPTZ;
