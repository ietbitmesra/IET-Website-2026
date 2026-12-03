ALTER TABLE public.users ADD COLUMN admin_level SMALLINT;

UPDATE public.users SET admin_level = 1 WHERE role = 'admin';

ALTER TABLE public.users ADD CONSTRAINT users_admin_level_check
    CHECK (
        (role = 'admin' AND admin_level IS NOT NULL AND admin_level IN (1, 2))
        OR (role = 'candidate' AND admin_level IS NULL)
    );
