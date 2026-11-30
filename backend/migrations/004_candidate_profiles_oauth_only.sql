ALTER TABLE public.members
    ADD COLUMN IF NOT EXISTS hacker_rank_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS leetcode_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS codeforces_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS github_profile_id VARCHAR(255),
    ADD COLUMN IF NOT EXISTS domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    DROP COLUMN IF EXISTS password_hash;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'members_domains_check'
          AND conrelid = 'public.members'::regclass
    ) THEN
        ALTER TABLE public.members
            ADD CONSTRAINT members_domains_check
            CHECK (domains <@ ARRAY['CP/DSA', 'Development', 'Design']::TEXT[]);
    END IF;
END
$$;
