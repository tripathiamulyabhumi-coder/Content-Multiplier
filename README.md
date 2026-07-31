# elets Content Multiplier

Turn every elets interview into a week's worth of content. The Content
Multiplier reads the transcripts + AI summaries your **YouTube Transcript
Dashboard** already produced and, in one click, "multiplies" each video into
**7 publishable pieces**:

| Format | What you get |
|---|---|
| 📝 Blog Article | A 700–1100 word, publication-ready article |
| 💼 LinkedIn Posts | Three ready-to-post variations |
| 🐦 X / Twitter Thread | A 6–9 tweet thread with a hook |
| 📸 Instagram Caption | A punchy caption + hashtags |
| 💬 Quote Cards | 4–6 verbatim pull-quotes for graphics |
| ✉️ Newsletter Blurb | Subject line + blurb + CTA |
| 🎬 YouTube Chapters | Timestamped chapters from the transcript |

**1 video → 7 pieces, zero extra recording.**

---

## How it fits with the dashboard

This app is a **standalone companion** to `youtube-dashboard`. It does not
re-ingest anything — it connects to the **same PostgreSQL database** and reads
the `videos`, `transcripts` and `summaries` tables the dashboard fills. The only
table it creates and owns is **`content_pieces`**.

```
youtube-dashboard  ──►  Postgres (elets_transcripts)  ◄── Content Multiplier
   (writes transcripts/summaries)        (reads them, writes content_pieces)
```

- **Shared login** — same `users` table + `SECRET_KEY`, so your dashboard admin
  account works here too.
- **Isolated runtime** — API on **:8100**, web on **:3100**, Redis DBs **3/4**
  (the dashboard uses 8000 / 3000 / 1&2). Nothing collides.
- **Read-only** on the dashboard's tables; it never modifies your transcripts.

---

## Tech stack

Same stack as the dashboard, for consistency:

| Layer | Tech |
|---|---|
| Frontend | Next.js 14 (App Router), React 18, TypeScript, Tailwind, React Query |
| Backend | FastAPI, SQLAlchemy 2 (async), Pydantic v2 |
| Worker | Celery + Redis |
| Database | PostgreSQL 16 (shared with the dashboard) |
| LLM | OpenAI-compatible client → **Ollama** (`llama3.2:3b`) or **OpenAI** |

---

## Quick start (Docker)

The dashboard stack must be running first (it owns Postgres, Redis and Ollama).

```bash
# from this folder
cp .env.example .env        # a ready .env is already included for local use
docker compose up --build
```

Then open **http://localhost:3100** and sign in with your dashboard admin
account (default `admin@elets.in` / `ChangeMe123!`).

- Backend API + docs: http://localhost:8100/docs
- The `content_pieces` table is created automatically on first boot.

## Local dev (without Docker)

```bash
# Backend
cd backend
python -m venv .venv && . .venv/Scripts/activate   # Windows
pip install -r requirements.txt
# point the DB/Redis/Ollama at localhost (see .env.example note), then:
uvicorn app.main:app --reload --port 8100
celery -A app.workers.celery_app.celery worker -l info --concurrency=1   # 2nd terminal

# Frontend
cd frontend
npm install
npm run dev        # http://localhost:3100
```

---

## Using it

1. **Content Library** — browse every interview that has a transcript. Filter by
   generation status (Not started / In progress / Complete) or search by title
   or speaker.
2. Open a video → **Generate all 7** (or generate a single format).
3. Watch each format fill in live (Queued → Generating → Ready).
4. **Copy**, **download (.md)**, **edit**, or **regenerate** any piece.

---

## Generation speed & the LLM

Generation runs in the background (Celery), so you can queue a video and walk
away. Speed depends entirely on the LLM:

- **Ollama `llama3.2:3b` on CPU** (the current dashboard setup) is slow —
  minutes per piece — because the model isn't offloaded to a GPU
  (`/api/ps` shows `size_vram: 0`). To speed it up: enable GPU offload for
  Ollama, or use a smaller model.
- **OpenAI** — set `CONTENT_PROVIDER=openai` and `OPENAI_API_KEY=…` in `.env`
  for fast, high-quality generation.

Tuning knobs live in `.env`: `CONTENT_MAX_TRANSCRIPT_CHARS`,
`CONTENT_MAX_OUTPUT_TOKENS`, `CONTENT_TEMPERATURE`, `OLLAMA_NUM_CTX`,
`CONTENT_LANGUAGE`.

---

## Project layout

```
Content Multiplier/
├── docker-compose.yml         # backend + worker + frontend (reuses host DB/Redis/Ollama)
├── .env / .env.example
├── backend/
│   └── app/
│       ├── main.py            # FastAPI app
│       ├── core/              # config, db (async+sync), security, logging
│       ├── models/            # read-only mirrors + content_pieces (owned)
│       ├── services/
│       │   ├── formats.py     # the 7 formats: prompts, schemas, renderers
│       │   └── generation.py  # LLM client + per-format generation
│       ├── api/routes/        # auth, videos, content
│       └── workers/           # celery app + generate_content task
└── frontend/
    ├── app/                   # login, (app)/library, (app)/videos/[id]
    ├── components/            # ui/, layout/, content/
    └── lib/                   # api client, types, react-query hooks
```

## Adding a new format

Add one `FormatSpec` to `backend/app/services/formats.py` (label, icon,
instruction, JSON schema, and a `render()` function). It automatically appears
in the API catalogue and the UI — no other changes needed.
