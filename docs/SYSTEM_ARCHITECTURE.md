# IET Coding Club Website — Complete System Architecture

> **Status**: Reflects inspected codebase (`backend/` + `frontend/`), hardened changes implemented on working tree, and audited live PostgreSQL state (`schema_migrations` count: 10 pre-`009`). Uninspected items or pending rollout steps (`009_security_rls_and_scale_indexes.sql`) are explicitly labeled.

---

## 1. Executive Architectural Overview

The **IET Coding Club** web platform is a dual-persona full-stack application serving:
1. **Public visitors & candidates**: club landing showcase, domain pages, event discovery (`/events`, `/events/:slug`), guest registration, Google/GitHub OAuth onboarding (`/account`), candidate profile management (`/profile`), and one-click event registration with historical snapshot preservation.
2. **Club administrators**: email/password portal (`/login`), event CRUD lifecycle management (`Draft`, `Published`, `Completed`, `Cancelled`, soft `Archived`), event-wise registration inspection (`/admin/events/:id/registrations`), cross-event registration directory (`/admin/registrations`), candidate detail drawer, and CSV reporting.

### Active Stack

| Layer | Technology | Version / Package | Notes |
| --- | --- | --- | --- |
| Frontend UI | React + Vite | `frontend/` (`vite build`) | Custom `window.history.pushState` router in [`main.jsx`](../frontend/src/main.jsx) (`react-router-dom` in `package.json` is currently unused) |
| Styling & Motion | Vanilla CSS + GSAP + Lenis | CSS custom properties | Audited with ESLint + Stylelint (`npm run lint:css`) |
| Backend Runtime | Node.js + Express (ESM) | Express 5, Zod 4, Helmet 8 | All source and CLI scripts operate under `"type": "module"` |
| Sessions | `express-session` + `connect-pg-simple` | PostgreSQL-backed | Dual isolated stores (`admin_sessions`, `member_sessions`) |
| Database | Supabase PostgreSQL | Pooler port `5432` | Connected via [`db.js`](../backend/src/config/db.js) (`pg.Pool`); zero client-side Supabase SDK in `frontend/` |

---

## 2. Existing Architecture vs. Hardened Target Architecture

```mermaid
flowchart LR
    subgraph Clients["Browser Clients (React SPA)"]
        Public["Public Visitor / Candidate"]
        AdminUI["Club Admin Browser"]
    end

    subgraph Edge["CORS, TLS & Origin Boundary"]
        Proxy["Reverse Proxy (trust proxy = 1 in prod)"]
        CORS["CORS Allowlist (FRONTEND_URL CSV)"]
        CSRF["Origin / Referer Guards\n(requireTrustedOrigin / rejectUntrustedOrigin)"]
    end

    subgraph Express["Node.js / Express 5 API"]
        Health["/api/health & /api/health/ready"]
        AdminSess["Admin Session Middleware\n(connect.sid -> admin_sessions, path=/)"]
        MemberSess["Member Session Middleware\n(iet.member.sid -> member_sessions, path=/api/member)"]
        Limiters["Rate Limiters\n(loginLimiter, registrationLimiter,\nprofileUpdateLimiter, eventRegistrationLimiter,\nregistrationSubmitLimiter)"]
        Validators["Input Validators (Zod & Strict Patterns)"]
        Repos["Transactional Repositories\n(admin, member, event)"]
    end

    subgraph Postgres["Supabase PostgreSQL (public schema)"]
        DB["Pooler (`max=10`, `query_timeout=15s`)"]
        AdminTbls["admins, admin_sessions, admin_activity_logs*, site_features*"]
        MemberTbls["members, member_oauth_accounts, member_sessions"]
        EventTbls["events, event_registrations (JSONB data)"]
        MetaTbl["schema_migrations"]
    end

    subgraph PostgREST["Supabase PostgREST Roles (anon / authenticated)"]
        PGAPI["Direct PostgREST / Data API Surface"]
    end

    Public --> Proxy
    AdminUI --> Proxy
    Proxy --> CORS --> CSRF --> Health
    CSRF --> AdminSess
    CSRF --> MemberSess
    AdminSess --> Limiters --> Validators --> Repos --> DB
    MemberSess --> Limiters
    DB --> AdminTbls
    DB --> MemberTbls
    DB --> EventTbls
    DB --> MetaTbl
    PGAPI -. "Blocked after Migration 009\n(except events_public_read_published)" .-> EventTbls
    PGAPI -. "Blocked after Migration 009\n(RLS enabled + REVOKE ALL)" .-> AdminTbls
    PGAPI -. "Blocked after Migration 009\n(RLS enabled + REVOKE ALL)" .-> MemberTbls
```

*\*Note: `site_features` and `admin_activity_logs` were created in production by external migration `006_site_features_and_audit_logs.sql`, whose SQL file is absent from this repository.*

### Key Architectural Improvements Implemented

1. **Bounded Connection Pooling & Query Timeouts** ([`db.js`](../backend/src/config/db.js)): Enforces explicit defaults (`DB_POOL_MAX=10`, `DB_IDLE_TIMEOUT_MS=30000`, `DB_CONNECT_TIMEOUT_MS=10000`, `DB_QUERY_TIMEOUT_MS=15000`) to avoid exhausting Supabase Session Pooler's `max_connections = 60`.
2. **DB Readiness & Clean Shutdown** ([`app.js`](../backend/src/app.js), [`server.js`](../backend/src/server.js)): Adds `GET /api/health/ready` (`SELECT 1`), calls `server.closeIdleConnections?.()`, and applies a 10s forced exit deadline on `SIGTERM`/`SIGINT`.
3. **CSRF Origin Protection on Admin & Public Mutating Endpoints** ([`security.js`](../backend/src/config/security.js), [`auth.routes.js`](../backend/src/routes/auth.routes.js), [`event.routes.js`](../backend/src/routes/event.routes.js)): Extends CSRF origin checking beyond `/api/member` via `rejectUntrustedOrigin` on `/api/auth/login`, `/api/auth/logout`, `/api/events/register/:slugOrId`, and `/api/events/admin/*`.
4. **Numeric Overflow Protection (`22003`)**: `parsePositiveBigInt` in [`security.js`](../backend/src/config/security.js) prevents values above `9223372036854775807` from being bound as SQL `BIGINT`.
5. **Server-Side Pagination & Indexed Queries**: Event registration lists (`/api/events/admin/:id/registrations`), cross-event directory (`/api/events/admin/registrations/all`), and candidate registration history (`/api/member/registrations`) paginate in PostgreSQL using correlated `COUNT(*)`, indexed `ORDER BY created_at DESC, id DESC`, escaped `ILIKE ... ESCAPE '\'` predicates, and capped `limit <= 200`.
6. **Migration Tooling Safety & ESM Alignment** ([`scripts/migrate.js`](../backend/scripts/migrate.js)): Converted broken CommonJS `require` to ESM, fixed broken `localeCompare` sort comparator that ran migrations in reverse order, added `--dry-run`, destructive SQL safety blocking (`--allow-destructive`), and duplicate prefix warnings.

---

## 3. Request Lifecycle & Middleware Pipeline

Every incoming API request passes through the Express 5 middleware stack configured in [`backend/src/app.js`](../backend/src/app.js):

1. `app.disable('x-powered-by')` + `helmet()` security headers.
2. `app.set('trust proxy', isProduction ? 1 : false)` for accurate client IP rate limiting behind one reverse proxy hop in production.
3. `cors({ origin, credentials: true })` matching `FRONTEND_URL` (comma-separated normalized origins).
4. `express.json({ limit: '100kb' })` preventing large JSON DoS payloads.
5. Health checks (`/api/health` liveness, `/api/health/ready` DB readiness) — intentionally mounted before session middleware so orchestration probes do not touch session tables.
6. Admin session middleware (`connect.sid`, `path: '/'`, 8h `maxAge`, backed by `public.admin_sessions`).
7. Member session middleware (`iet.member.sid`, `path: '/api/member'`, 30d `maxAge`, backed by `public.member_sessions`). Note that scoping `path: '/api/member'` prevents member session lookup on non-member routes.
8. Route-level CSRF origin checks (`requireTrustedOrigin` on mutating `/api/member/*` routes; `rejectUntrustedOrigin` on `/api/auth/*` and `/api/events/admin/*` and `/api/events/register/:slugOrId`).
9. Route-level rate limiters (`loginLimiter`, `registrationLimiter`, `profileUpdateLimiter`, `eventRegistrationLimiter`, `registrationSubmitLimiter`).
10. Auth guards (`requireAdmin`, `requireMember`), validation, transactional repositories, centralized `errorHandler` ([`errorHandler.js`](../backend/src/middleware/errorHandler.js)).

---

## 4. Authentication & Dual-Session Architecture

Admin and candidate sessions are intentionally decoupled at cookie name, cookie path, PostgreSQL session table, and identity table levels:

| Dimension | Admin Portal (`/api/auth`, `/api/admin`, `/api/events/admin`) | Candidate / Member Accounts (`/api/member`) |
| --- | --- | --- |
| Identity Table | `public.admins` | `public.members` + `public.member_oauth_accounts` |
| Auth Mechanism | `@bitmesra.ac.in` `.24`/`.25` email + `bcryptjs` hash ([`auth.service.js`](../backend/src/services/auth.service.js)) | Google OAuth 2.0 / GitHub OAuth 2.0 ([`memberAuth.controllers.js`](../backend/src/controllers/memberAuth.controllers.js)) |
| Cookie Name & Path | `connect.sid`, `path: '/'` | `iet.member.sid`, `path: '/api/member'` |
| Session Store Table | `public.admin_sessions` (`maxAge`: 8h) | `public.member_sessions` (`maxAge`: 30d) |
| Cookie Flags | `httpOnly: true`, `secure: isProduction`, `sameSite: getCookieSameSite()` | `httpOnly: true`, `secure: isProduction`, `sameSite: getCookieSameSite()` |
| Session Regeneration | Calls `req.session.regenerate()` before login/OAuth attach & `saveSession()` | Calls `req.session.regenerate()` on OAuth callback & explicit `saveSession()` before redirect |

```mermaid
sequenceDiagram
    autonumber
    actor C as Candidate Browser
    participant FE as Frontend (/account)
    participant API as Express (/api/member)
    participant DB as PostgreSQL (members / sessions)
    participant OAuth as Google / GitHub OAuth

    alt New Registration (/auth/oauth/:provider/register)
        C->>FE: Enters Name, HackerRank ID, Roll Number, Branch, Domains
        FE->>API: POST /api/member/auth/oauth/:provider/register (Origin checked)
        API->>API: Validate profile payload + save pendingSignup + state + PKCE verifier in req.session
        API->>DB: persist member_sessions (saveSession)
        API-->>FE: 200 { authUrl }
        FE->>OAuth: Redirect to Provider Authorize URL
    else Existing Sign-In (/auth/oauth/:provider)
        C->>FE: Clicks Continue with Google / GitHub
        FE->>API: GET /api/member/auth/oauth/:provider
        API->>API: Store OAuth state + PKCE verifier in req.session
        API->>DB: persist member_sessions (saveSession)
        API-->>C: 302 Redirect to OAuth Provider
    end

    OAuth-->>API: GET /api/member/auth/oauth/:provider/callback?code=...&state=...
    API->>API: Verify state, exchange code + code_verifier, fetch verified provider email & subject
    API->>DB: Lookup member_oauth_accounts / members (create or link under transaction)
    API->>DB: Regenerate member_sessions with memberId
    API-->>C: 302 Redirect -> FRONTEND_URL/profile (or postLoginRedirect allowlisted path)
```

---

## 5. Event Lifecycle & Registration Availability State Machine

Event publishing visibility and candidate registration acceptance are computed cleanly by `computeRegistrationAvailability` and `computeDisplayState` in [`event.repository.js`](../backend/src/repositories/event.repository.js):

```mermaid
stateDiagram-v2
    [*] --> Draft: POST /api/events/admin (default status='draft', is_published=false)
    Draft --> Published_Closed: PATCH /publish (is_published=true, registration_enabled=false)
    Draft --> Registration_Open: PATCH /publish + /registration (both true & inside window)
    Published_Closed --> Registration_Open: PATCH /registration (true & capacity/window valid)
    Registration_Open --> Published_Closed: PATCH /registration (false) or window expired or capacity full
    Registration_Open --> Completed: PUT /admin/:id (status='completed')
    Registration_Open --> Cancelled: PUT /admin/:id (status='cancelled')
    Published_Closed --> Draft: PATCH /publish (is_published=false)
    Draft --> Archived: PATCH /admin/:id/archive (sets deleted_at)
    Published_Closed --> Archived: PATCH /admin/:id/archive (preserves registrations)
    Completed --> Archived: PATCH /admin/:id/archive
    Cancelled --> Archived: PATCH /admin/:id/archive
    Archived --> Draft: PATCH /admin/:id/restore (clears deleted_at, draft/unpub)
```

### Public vs. Admin Visibility Rules
- **Public (`GET /api/events`, `GET /api/events/view/:slugOrId`)**: Returns `toPublicEvent` rows where `deleted_at IS NULL AND is_published = TRUE AND status <> 'draft'`. Strips internal columns (`google_sheet_url`, `created_by`, `updated_by`, `archived_by`, `deleted_at`).
- **Admin (`GET /api/events/admin/all`)**: Returns `enrichEvent` rows with `deleted_at` filtered unless `?includeArchived=true`.

---

## 6. Event Registration Flows & Concurrency Protection

The platform supports **two** registration paths that share the same locking and deduplication transaction guarantees in [`event.repository.js`](../backend/src/repositories/event.repository.js):

1. **Guest / Public Registration (`POST /api/events/register/:slugOrId` -> `createRegistrationTransactional`)**:
   - Validates submitted fields against `event.custom_fields` (or `DEFAULT_CUSTOM_FIELDS`), allows up to 50 additional scalar keys (`<= 2000` chars each), validates email fields, inserts with `member_id = NULL`.
2. **Authenticated One-Click Member Registration (`POST /api/member/events/:slugOrId/register` -> `createMemberRegistrationTransactional`)**:
   - Uses `req.member` loaded strictly from `member_sessions` (never trusts forged `member_id` from request body).
   - Builds a **registration-time snapshot** (`buildMemberRegistrationData`) capturing `name`, `email`, `roll_no`, `branch`, `hacker_rank_id`, `leetcode_id`, `codeforces_id` / `cf_handle`, `github_profile_id`, `domains` in `event_registrations.data`.
   - Future edits to `public.members` (`/api/member/profile`) **do not** mutate historical `event_registrations.data` snapshots.
   - Historical guest rows with matching email remain intact with `member_id = NULL` and are surfaced read-only in `/api/member/registrations` via `UNION ALL`.

```mermaid
sequenceDiagram
    autonumber
    actor User as Candidate / Guest
    participant Route as Express Route + Rate Limiter
    participant Repo as event.repository.js
    participant PG as PostgreSQL Transaction

    User->>Route: POST register (guest body OR member session)
    Route->>Repo: Begin transaction (`BEGIN`)
    Repo->>PG: SELECT * FROM events WHERE ... FOR UPDATE
    alt Event archived / draft / closed / cancelled / completed / outside window
        PG-->>Repo: Rejected inside fetchLockedEligibleEvent
        Repo->>PG: ROLLBACK
        Repo-->>User: 403 / 404
    else Eligible event locked
        Repo->>PG: Check duplicate member_id or LOWER(user_email) on event_id
        Repo->>PG: SELECT COUNT(*) FROM event_registrations WHERE event_id = $1
        alt currentCount >= max_capacity
            Repo->>PG: ROLLBACK
            Repo-->>User: 409 Maximum capacity reached
        else Duplicate or Trigger DB Guard
            PG-->>Repo: Unique violation (23505) or trigger (P0001/P0002)
            Repo->>PG: ROLLBACK
            Repo-->>User: 409 / 403 / 404
        else Slot acquired
            Repo->>PG: INSERT INTO event_registrations (...)
            Repo->>PG: COMMIT (releases event row lock)
            Repo-->>User: 201 Registration successful
        end
    end
```

---

## 7. PostgreSQL Database Schema & Entity-Relationship Diagram

### Known Schema History Discrepancies Found During Audit
- **Duplicate `002_` migration prefix**: Both `002_create_events_and_registrations_tables.sql` and `002_create_member_accounts.sql` share prefix `002`.
- **Missing local file for `006_site_features_and_audit_logs.sql`**: Recorded in live production `public.schema_migrations` (`id` present, applied outside local repo; `site_features` holds 12 rows, `admin_activity_logs` holds 0 rows), while `backend/migrations/` contains `006_one_click_member_event_registration.sql` under the `006` prefix.
- **Unapplied deleted local draft `003_remove_event_registration_system.sql`**: Present in git HEAD (`9d18073`), deleted in working tree (`D`), never applied to Supabase production; must remain deleted/unapplied as it would drop `event_registrations`.

```mermaid
erDiagram
    admins ||--o{ events : "created_by / updated_by / archived_by"
    admins ||--o{ admin_activity_logs : "logs actions (ext 006)"
    events ||--o{ event_registrations : "has registrations"
    members ||--o{ member_oauth_accounts : "linked providers"
    members ||--o{ event_registrations : "optional member_id snapshot"

    admins {
        bigint id PK
        varchar name
        varchar college_email UK
        text password_hash
        varchar role
        boolean is_active
        timestamptz created_at
    }

    admin_sessions {
        varchar sid PK
        json sess
        timestamptz expire
    }

    members {
        bigserial id PK
        varchar name
        varchar email UK "lowercase check"
        varchar roll_number "BTECH/10XXX/2X check"
        varchar branch "free-text max 100"
        varchar hacker_rank_id
        varchar leetcode_id
        varchar codeforces_id
        varchar github_profile_id
        text_arr domains "CP/DSA, Development, Design"
        timestamptz created_at
        timestamptz updated_at
    }

    member_oauth_accounts {
        varchar provider PK
        varchar provider_user_id PK
        bigint member_id FK
        timestamptz created_at
    }

    member_sessions {
        varchar sid PK
        json sess
        timestamptz expire
    }

    events {
        bigserial id PK
        varchar title
        varchar slug UK
        varchar event_type
        date event_date
        varchar status "draft|published|completed|cancelled"
        boolean is_published
        boolean registration_enabled
        timestamptz registration_start_at
        timestamptz registration_end_at
        integer max_capacity
        text google_sheet_url
        jsonb custom_fields
        timestamptz deleted_at "soft delete"
    }

    event_registrations {
        bigserial id PK
        bigint event_id FK
        bigint member_id FK "nullable guest vs member"
        jsonb data "immutable snapshot"
        varchar user_email
        boolean synced_to_sheet
        timestamptz created_at
    }

    site_features {
        varchar key PK
        varchar label
        text description
        varchar category "sections|events|registrations|recruitment"
        boolean is_enabled
        boolean is_important
        integer display_order
        bigint updated_by FK
        varchar updated_by_email
        timestamptz updated_at
    }

    admin_activity_logs {
        bigint id PK "GENERATED ALWAYS AS IDENTITY"
        bigint admin_id FK
        varchar actor_email
        varchar actor_role
        varchar action
        varchar entity_type
        varchar entity_id
        jsonb metadata
        varchar ip_address
        text user_agent
        timestamptz created_at
    }

    schema_migrations {
        serial id PK
        varchar name UK
        timestamptz applied_at
    }
```

---

## 8. Row-Level Security (RLS) & PostgREST Isolation Model

- Express connects via Supabase Session Pooler as role `postgres` (`rolbypassrls = true`, `rolsuper = false`).
- Supabase PostgREST exposes the `public` schema under roles `anon` and `authenticated` unless RLS + privilege revocations block them.
- **Pre-`009` Production Gap**: Verified read-only against live `pg_class` & `information_schema.role_table_grants` — `admins`, `admin_sessions`, `admin_activity_logs`, `site_features`, and `schema_migrations` had `relrowsecurity = false` AND full `anon`/`authenticated` table grants, while even RLS-enabled tables retained underlying table grants.
- **Migration `009_security_rls_and_scale_indexes.sql` Model** (ready in repo, pending production apply):
  - Enables `ROW LEVEL SECURITY` across all 5 unprotected tables (`admins`, `admin_sessions`, `admin_activity_logs`, `site_features`, `schema_migrations`). Zero permissive policies are added on these tables -> default deny for PostgREST.
  - Executes `REVOKE ALL` on private/PII/internal tables from `anon` and `authenticated`, and `REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER` on `events`, preserving only the `SELECT` grant governed by policy `events_public_read_published` (`is_published = TRUE AND deleted_at IS NULL AND status <> 'draft'`).

---

## 9. Indexing, Query Optimization & 2,000+ Scale Design

### Key Indexes (Migrations `005`, `006`, `009`)
- `idx_event_registrations_event_created` (`009`): `(event_id, created_at DESC, id DESC)` — eliminates external filesorts during paginated event registration retrieval.
- `idx_event_registrations_created_id` (`009`): `(created_at DESC, id DESC)` — accelerates cross-event `/admin/registrations/all` pagination.
- `idx_event_registrations_guest_email` (`009`): `(LOWER(user_email), created_at DESC) WHERE member_id IS NULL AND user_email IS NOT NULL` — accelerates guest email matching in `/api/member/registrations` `UNION ALL`.
- `idx_member_oauth_accounts_member_id` (`009`): `(member_id)` — indexes FK joins/cascade lookups.
- `idx_events_active_order` (`009`): `(deleted_at, created_at DESC)` — speeds live/non-archived event catalog scans.
- `uq_event_registrations_event_member` / `uq_event_registrations_event_email` (`006` & earlier): Database-level duplicate prevention.

### Query Refactoring
- Replaced wide `GROUP BY e.id` joins in `findLiveEvents`, `findAllEvents`, `findEventBySlugOrId`, and `updateEventRecord` with correlated indexed `COUNT(*)` subqueries (`WHERE r.event_id = e.id`).
- Rewrote `findRegistrationsByMember` `OR LOWER(r.user_email) = LOWER($2)` predicate as an index-friendly `UNION ALL` CTE (`member_id = $1` + `member_id IS NULL AND LOWER(user_email) = LOWER($2)`).
- Escaped `%`, `_`, and `\` wildcards (`ESCAPE '\'`) in `buildRegistrationSearchPredicate`.

---

## 10. Pagination, CSV Exports & Frontend UI Integration

- **API Pagination Contract**: [`parsePaginationParams`](../backend/src/config/security.js) normalizes `page >= 1`, caps `limit <= 200`, and [`formatPaginationMeta`](../backend/src/config/security.js) returns `{ page, limit, total, totalPages, hasNext, hasPrev }`.
- **Frontend UI**: [`PaginationBar.jsx`](../frontend/src/components/PaginationBar.jsx) drives paged navigation, page-size selectors (`25`, `50`, `100` for admins; `10`, `20`, `50` on [`ProfilePage.jsx`](../frontend/src/pages/account/ProfilePage.jsx)), and debounced server-side search in [`AdminEventRegistrationsPage.jsx`](../frontend/src/pages/login/components/AdminEventRegistrationsPage.jsx) and [`AdminAllRegistrationsPage.jsx`](../frontend/src/pages/login/components/AdminAllRegistrationsPage.jsx).
- **CSV Reporting**: [`buildRegistrationsCsv`](../backend/src/controllers/event.controllers.js) sanitizes CSV formula injection (`^[=+\-@\t\r]` prefixed with `'`) and RFC-4180 quotes cells before streaming/downloading via [`downloadAuthenticatedCsv`](../frontend/src/lib/csvExport.js). For datasets beyond ~20,000 rows, migrating CSV export from array assembly to a PostgreSQL `pg-query-stream` response stream is recommended.

---

## 11. Migration Management & Operational Tooling

- [`backend/src/migrate.js`](../backend/src/migrate.js) delegates cleanly to [`backend/scripts/migrate.js`](../backend/scripts/migrate.js).
- Features implemented in `scripts/migrate.js`:
  - Strict numeric ascending order comparator (`a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })`).
  - `--dry-run`: Prints full ordered pending queue and flags destructive migrations without modifying the DB.
  - Destructive DDL guard: Rejects unapplied migrations containing `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, or `DROP SCHEMA` unless `--allow-destructive` is explicitly passed.
  - Per-migration transaction (`BEGIN` -> SQL -> `INSERT INTO schema_migrations` -> `COMMIT` / `ROLLBACK`).
  - `CREATE TABLE (?!IF NOT EXISTS)` table-collision precheck & historical duplicate-prefix warnings (`002`).

---

## 12. Security Posture Summary

| Control | Implementation | Reference |
| --- | --- | --- |
| Helmet Security Headers | Global Express middleware | [`app.js`](../backend/src/app.js) |
| Fail-Closed Prod Env Validation | Requires `SESSION_SECRET` (`>=32`), `FRONTEND_URL`, `BACKEND_URL` in prod; blocks `COOKIE_SAME_SITE=none` in dev | [`app.js`](../backend/src/app.js) |
| CSRF Origin Checks | `requireTrustedOrigin` (strict `Origin`) on `/api/member/*` mutations; `rejectUntrustedOrigin` (`Origin` or `Referer`) on `/api/auth/*`, `/api/events/admin/*`, `/api/events/register/*` | [`security.js`](../backend/src/config/security.js) |
| Brute-Force Rate Limiting | `loginLimiter`, `registrationLimiter`, `profileUpdateLimiter`, `eventRegistrationLimiter`, `registrationSubmitLimiter` | [`member.routes.js`](../backend/src/routes/member.routes.js), [`event.routes.js`](../backend/src/routes/event.routes.js) |
| Parameterized SQL & LIKE Escaping | Zero SQL string interpolation; `parsePositiveBigInt`; `ESCAPE '\'` wildcards | [`event.repository.js`](../backend/src/repositories/event.repository.js) |
| CSV Formula Neutralization | Neutralizes `=`, `+`, `-`, `@`, tab, CR | [`event.controllers.js`](../backend/src/controllers/event.controllers.js) |
| Seed Script Guard | `seed-dummy-admin.js` throws if `NODE_ENV === 'production'` | [`seed-dummy-admin.js`](../backend/scripts/seed-dummy-admin.js) |

---

## 13. Scalability, Deployment & Disaster Recovery Notes

- **Connection Budget**: Supabase Session Pooler reported `max_connections = 60` (`8` active during audit, `statement_timeout = 120000ms`). Application defaults (`DB_POOL_MAX = 10` per Node instance, `query_timeout = 15000ms`) safely support up to ~4–5 app replicas (`10 * 5 = 50 < 60`). Switch to Supabase Transaction Pooler (port `6543`) if horizontal scaling beyond 5 backend instances is needed (note `connect-pg-simple` session queries and `pg` prepared statements compatibility).
- **In-Memory Rate Limiter Caveat**: Default `express-rate-limit` `MemoryStore` is per-process. Multi-replica horizontal scaling requires an external store (e.g., Redis) if strict global rate limits across instances are required.
- **Deployment Rollout Sequence**:
  1. Take a manual Supabase backup/snapshot prior to schema changes.
  2. Preview `npm run db:migrate -- --dry-run` against target environment and confirm only `009_security_rls_and_scale_indexes.sql` is pending.
  3. Apply `009_security_rls_and_scale_indexes.sql` (`npm run db:migrate`) and run RLS verification queries (`anon`/`authenticated` blocked).
  4. Deploy backend with verified `NODE_ENV=production`, `SESSION_SECRET` (`>=32` random chars), `FRONTEND_URL`, `BACKEND_URL`, and `DB_SSL_REJECT_UNAUTHORIZED=true` (with Supabase CA bundle if custom proxy requires).
  5. Deploy built Vite SPA (`frontend/dist`), run `/api/health/ready`, OAuth smoke test, and admin CSV smoke test.
- **Disaster Recovery**: Maintain Supabase automated PITR/daily snapshots + scheduled `pg_dump` export of `public` tables prior to major migrations; archive-first deletion policy on `events` (`deleted_at`) prevents accidental loss of historical `event_registrations`.
