-- Migration 008: Support manually entered candidate branch names on public.members
-- Widens branch column to VARCHAR(100) and drops the fixed branch enum check constraint
-- while preserving all existing roll_number and member records.

ALTER TABLE public.members
    DROP CONSTRAINT IF EXISTS members_branch_check;

ALTER TABLE public.members
    ALTER COLUMN branch TYPE VARCHAR(100);
