-- Migration 007: Add validated roll_number and branch columns to public.members
-- Additive and idempotent: preserves all existing candidate records (NULL until updated)
-- and remains fully compatible with Migration 006 (RLS enabled, event_registrations.member_id FK).

ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS roll_number VARCHAR(20),
    ADD COLUMN IF NOT EXISTS branch VARCHAR(20);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'members_roll_number_format_check'
          AND conrelid = 'public.members'::regclass
    ) THEN
        ALTER TABLE public.members
            ADD CONSTRAINT members_roll_number_format_check
            CHECK (roll_number IS NULL OR roll_number ~ '^BTECH/10[0-9]{3}/2[0-9]$');
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'members_branch_check'
          AND conrelid = 'public.members'::regclass
    ) THEN
        ALTER TABLE public.members
            ADD CONSTRAINT members_branch_check
            CHECK (
                branch IS NULL
                OR branch = ANY (ARRAY[
                    'CSE',
                    'AIML',
                    'IT',
                    'ECE',
                    'EEE',
                    'MECH',
                    'CIVIL',
                    'CHEM',
                    'BIOTECH',
                    'PIE',
                    'QEDS'
                ]::TEXT[])
            );
    END IF;
END
$$;
