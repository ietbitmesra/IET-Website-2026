# IET Club Website ⚡

Welcome to the official IET club website — a place for us to build, experiment, learn, and occasionally break things along the way. 🚀 This project is open to all club members who want to contribute, whether you're fixing a tiny bug, designing a new page, adding a cool feature, or just trying something new. **Have fun, experiment, and make it yours.** 💻🔥

## Repository Structure

```text
IET-Website-2026/
├── frontend/          # Frontend client application (React + Vite)
│   ├── public/        # Static assets
│   ├── src/           # Application source code and components
│   ├── index.html     # HTML entry point
│   ├── package.json   # Frontend dependencies and scripts
│   └── ...
├── backend/           # Express API, authentication, and PostgreSQL migrations
│   └── src/
└── README.md
```

## Getting Started

### Frontend Development

To run the frontend locally:

```bash
cd frontend
npm install
npm run dev
```

### Build & Linting

```bash
cd frontend
npm run lint
npm run lint:css
npm run build
```

### Recruitment Registration

The recruitment registration page is available at `/account`; candidates register or sign in with Google or GitHub. A HackerRank ID is required to register. Candidate profiles at `/profile` store HackerRank, LeetCode, Codeforces, GitHub, and domain interests.
The existing `/login` route remains the separate administrator portal.

To run the API locally, create `backend/.env` from `backend/.env.example`, then set
the database connection and a strong session secret. Google and GitHub sign-in are enabled after adding their client credentials and registering callbacks at `/api/member/auth/oauth/google/callback` and
`/api/member/auth/oauth/github/callback` on the API host.

```bash
cd backend
npm install
npm run db:migrate
npm run dev
```
