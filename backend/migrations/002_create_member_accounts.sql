CREATE TABLE public.members (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    email VARCHAR(254) NOT NULL UNIQUE,
    hacker_rank_id VARCHAR(100),
    leetcode_id VARCHAR(255),
    codeforces_id VARCHAR(255),
    github_profile_id VARCHAR(255),
    domains TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    avatar_url TEXT,
    avatar_data BYTEA,
    avatar_mime_type VARCHAR(32),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT members_email_lowercase_check CHECK (email = LOWER(email)),
    CONSTRAINT members_domains_check CHECK (domains <@ ARRAY['CP/DSA', 'Development', 'Design']::TEXT[])
);

CREATE TABLE public.member_oauth_accounts (
    provider VARCHAR(16) NOT NULL,
    provider_user_id VARCHAR(255) NOT NULL,
    member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (provider, provider_user_id),
    CONSTRAINT member_oauth_provider_check
        CHECK (provider IN ('google', 'github'))
);

CREATE TABLE public.member_sessions (
    sid VARCHAR NOT NULL PRIMARY KEY,
    sess JSON NOT NULL,
    expire TIMESTAMP(6) NOT NULL
);

CREATE INDEX idx_member_sessions_expire
    ON public.member_sessions (expire);
