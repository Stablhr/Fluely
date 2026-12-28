<p align="center">
  <img src="docs/assets/banner.png" alt="Fluely: a team task and content planner" width="100%" />
</p>

<p align="center">
  <a href="https://fluely.vercel.app"><b>Live site</b></a> ·
  <a href="#-features">Features</a> ·
  <a href="#-run-it-locally">Run it locally</a> ·
  <a href="#-constraints">Constraints</a> ·
  <a href="#-important-info">Important info</a>
</p>

<p align="center">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-2563eb?logo=nextdotjs&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-2563eb?logo=react&logoColor=white" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-2563eb?logo=typescript&logoColor=white" />
  <img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind_CSS-4-2563eb?logo=tailwindcss&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/Express-4-2563eb?logo=express&logoColor=white" />
  <img alt="MongoDB" src="https://img.shields.io/badge/MongoDB-Mongoose_8-2563eb?logo=mongodb&logoColor=white" />
  <img alt="Vercel" src="https://img.shields.io/badge/Deployed_on-Vercel-2563eb?logo=vercel&logoColor=white" />
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-2563eb" /></a>
</p>

---

## 💡 What it's about

Small teams lose track of work when tasks live in chat threads and spreadsheets. The team lead keeps
asking "is this done yet?", and social posts go out late or not at all.

Fluely gives the team one place to work. Every task is a card on a shared board, with who it's
assigned to, when it's due, files and comments. The same app plans and schedules social media posts,
then publishes them to Facebook, Instagram and LinkedIn at the chosen time. A team lead can open the board and
see what everyone is doing without asking.

| Who | How they get in | What they can do |
|-----|-----------------|------------------|
| **Board owner** | Signs up and creates a board | Everything on the board: lists, cards, members, sharing, visibility, delete |
| **Editor** | Invited by email to a board | Add and edit lists and cards, comment, upload files |
| **Viewer** | Invited by email, or opens a public board link | Read the board and its cards |
| **Admin** | Seeded account (`npm run seed:admin`) | The admin dashboard at `/admin/dashboard` |

## ✨ Features

**For the team**
- **Boards with five views**: Board (Kanban drag and drop), Calendar, Table, Timeline and Map.
- **Cards with everything in one place**: description, labels, members, due date, location, cover
  image or video, file and video attachments, and threaded comments with @mentions and reactions.
- **Videos play inside the card**: uploaded videos and YouTube, Vimeo, Google Drive or video links
  play right in the card.
- **Filter by member, label or due date**, so a lead can see one person's tasks at a glance.
- **Live updates**: boards refresh every few seconds, so everyone sees each other's changes.

**For planning and posting**
- **Schedule**: a day-column planner (today, 3 days, week, month, year) where cards are dragged onto a day.
- **Social Posting**: calendar, board and table views over all posts, with per-platform counts.
- **Publishing** to Facebook Pages, Instagram professional accounts and LinkedIn at the scheduled time, with retries and failure
  notifications. TikTok and YouTube are built in but still waiting on platform approval.

**Across the app**
- **Dashboard** with open tasks, what's due this week, overdue work, and upcoming posts.
- **Workspaces, invitations and notifications** (in-app bell plus email).
- **Accounts**: sign up with email verification, password reset, profile with avatar, light and dark theme.

| Dashboard | Board |
|-----------|-------|
| <img src="docs/assets/screenshot-dashboard.jpg" alt="Dashboard with task stats and upcoming posts" /> | <img src="docs/assets/screenshot-board.jpg" alt="Kanban board with lists and cards" /> |
| **Card details** | **Social Posting** |
| <img src="docs/assets/screenshot-card.jpg" alt="Card modal with description, comments and details" /> | <img src="docs/assets/screenshot-social.jpg" alt="Social posting calendar across platforms" /> |

<sub>Screenshots use fictional demo data.</sub>

## 🧰 Skills and technologies

| Area | What we used and why |
|------|----------------------|
| **Frontend** | Next.js 16 (App Router), React 19 and TypeScript 5 for a typed, fast app. Tailwind CSS v4 with our own design tokens, `@hello-pangea/dnd` for drag and drop, TanStack Query for server state, Axios for API calls |
| **Backend** | Express.js and MongoDB (Mongoose 8) with a routes → controllers → services → repositories layout. Zod checks every request body |
| **Security** | JWT access and refresh tokens in HTTP-only cookies, bcrypt password hashing, CSRF tokens, Helmet, CORS allow-list, rate limits backed by MongoDB, input sanitizing, encrypted social tokens |
| **Media** | Cloudinary for every upload (nothing is stored on our server). Large videos upload in chunks straight from the browser |
| **Social** | OAuth with Meta (Facebook and Instagram), Instagram Login, LinkedIn, TikTok and Google; Upstash QStash for exact-time publishing |
| **Email** | Nodemailer with HTML templates for verification, password reset and invitations |
| **Testing** | 239 Jest tests across 13 backend suites (in-memory MongoDB) and 22 Vitest frontend tests. GitHub Actions runs lint, build and tests on every push |
| **Deployment** | Two Vercel projects: the frontend and the API, with a daily cron job |

## 🚧 Constraints

Limits that exist on purpose:

| Limit | Value | Why |
|-------|-------|-----|
| File size per upload | 500 MB (`MEDIA_MAX_FILE_SIZE_MB`) | Keeps Cloudinary usage in check |
| Storage per account | 2 GB (`MEDIA_QUOTA_MB`) | One account can't fill the shared Cloudinary plan |
| Avatar size | 5 MB | Avatars are small images |
| Password | 8+ characters with upper, lower, digit and symbol | Basic protection against guessing |
| Sign-in attempts | 10 per 15 minutes | Slows down password guessing |
| Emails to one address | 5 per hour | Stops the app being used to spam someone |
| Link previews per text | 3 | Keeps a card fast to open |
| Done cards | Removed after 2 days (`DONE_CARD_RETENTION_DAYS`) | Keeps boards tidy |

Known limitations:
- **Live updates use polling**, not websockets, because Vercel's serverless functions can't hold
  open connections. Changes appear within a few seconds instead of instantly.
- **Facebook can only post to Pages**, not personal profiles, and **Instagram only to professional
  (Business or Creator) accounts**, with an image or video. Those are Meta API rules.
- **TikTok** posts are visible only to the account owner until TikTok audits the app. **YouTube** needs its
  Google keys first.
- **Without QStash**, production posts go out with the daily cron instead of at the exact minute.
- **The media library** in Social Posting is still stored in the browser only.

## 🚀 Run it locally

**You need:** Node.js 18+, npm, Git, a MongoDB database (local or Atlas), SMTP credentials (e.g.
Gmail, Resend, Mailtrap) and a Cloudinary account.

1. **Clone the repository**

   ```bash
   git clone https://github.com/Stablhr/Fluely.git
   cd Fluely
   ```

2. **Set up the backend**

   ```bash
   cd backend
   npm install
   cp .env.example .env
   ```

   Fill in `MONGO_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, the `SMTP_*` values and the three
   `CLOUDINARY_*` keys. `backend/.env.example` lists every setting. Generate secrets with:

   ```bash
   node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
   ```

   Then create an admin account and start the API on `http://localhost:5000`:

   ```bash
   npm run seed:admin
   npm run dev
   ```

3. **Set up the frontend** (in a second terminal)

   ```bash
   cd frontend
   npm install
   cp .env.example .env
   npm run dev
   ```

   `NEXT_PUBLIC_API_URL` already points to `http://localhost:5000/api`. Open
   `http://localhost:3000`, sign up, and verify your email. The public landing page is at `/landing`.

4. **Run the tests**

   ```bash
   cd backend && npm test     # Jest, uses an in-memory MongoDB
   cd frontend && npm test    # Vitest
   ```

**Gotchas**
- Set `RATE_LIMIT_ENABLED=false` while testing locally, or repeated sign-ins will lock you out for 15 minutes.
- Another app on localhost signing you out? Set a unique `COOKIE_PREFIX` in `backend/.env`.
- Social publishing is optional. Platforms default to `dryrun` outside production. See
  [docs/SOCIAL_SCHEDULING_SETUP.md](docs/SOCIAL_SCHEDULING_SETUP.md) to connect real accounts.

<details>
<summary><b>All scripts</b></summary>

| Backend | Does |
|---------|------|
| `npm run dev` | Start the API with hot reload |
| `npm run build` / `npm start` | Compile TypeScript / run the build |
| `npm run seed:admin` | Create the admin account from `SEED_ADMIN_*` |
| `npm run migrate:media-to-cloudinary` | One-off: move old local files to Cloudinary |
| `npm run migrate:card-positions` | One-off: backfill card positions |
| `npm run fix:slug-index` | One-off: repair the public board slug index |
| `npm run lint` / `npm test` | ESLint / Jest |

| Frontend | Does |
|----------|------|
| `npm run dev` | Start Next.js |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` / `npm test` | ESLint / Vitest |
| `npx tsc --noEmit` | Type-check only |

</details>

## 📌 Important info

### Project structure

```
Fluely/
├── frontend/                 # Next.js app
│   ├── app/
│   │   ├── (app)/            # Signed-in app: dashboard, boards, schedule, social posting, settings
│   │   ├── (auth)/           # Sign in, sign up, verify email, reset password
│   │   ├── (admin)/          # Admin dashboard
│   │   ├── (public)/         # Landing, docs, privacy, terms
│   │   └── kali.css          # App design system
│   ├── components/kali/      # App UI: boards, card modal, planner, social, layout
│   └── lib/                  # API client, store, hooks, utilities
├── backend/                  # Express API
│   ├── api/
│   │   ├── routes/ → controllers/ → services/ → repositories/ → models/
│   │   ├── dtos/             # Zod request schemas
│   │   ├── middleware/       # Auth, CSRF, board access, rate limits, uploads
│   │   └── templates/        # Email templates
│   ├── scripts/              # Admin seed and one-off migrations
│   └── tests/                # Jest suites
└── docs/                     # Setup guides, brand files, README images
```

### Deployment

Production runs on Vercel as two projects, deployed automatically from the `production` branch:
- **Frontend** at [fluely.vercel.app](https://fluely.vercel.app). It sets `NEXT_PUBLIC_API_URL=/api`
  and `API_PROXY_ORIGIN` to the backend, so API calls stay on the same site and cookies stay first-party.
- **Backend** with the same variables as `backend/.env`. `backend/vercel.json` schedules the daily
  done-card cleanup. Set `CRON_SECRET` so only Vercel can call it.

### Security notes

- Never commit `.env` files. Only the `.env.example` files are tracked.
- `SOCIAL_TOKEN_KEY` encrypts connected social accounts. Don't change it after accounts are
  connected, or they'll have to reconnect.
- Tokens live in HTTP-only cookies, never in `localStorage`.

### Branches and commits

- `production` is what's deployed. `development` is where day-to-day work lands.
- Branch from `development` as `feature/…`, `fix/…` or `chore/…`, and open a pull request back into it.
  Urgent fixes branch from `production` as `hotfix/…` and get merged back into `development`.
- `main` is a leftover and no longer updated.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/)
  (`feat:`, `fix:`, `docs:`, `chore:` …). See [.github/COMMIT_CONVENTION.md](.github/COMMIT_CONVENTION.md).

More detail for contributors lives in [AGENTS.md](AGENTS.md), [frontend/AGENTS.md](frontend/AGENTS.md)
and [backend/AGENTS.md](backend/AGENTS.md).

## 📄 License

Released under the [MIT License](LICENSE).

The board and planner interface is adapted from [Stablhr/Kali](https://github.com/Stablhr/Kali), and
the backend started from an Express + JWT auth boilerplate.
