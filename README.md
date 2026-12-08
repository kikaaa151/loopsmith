**English** | [Čeština](README.cs.md)

# LoopSmith

[![CI](https://github.com/kikaaa151/loopsmith/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kikaaa151/loopsmith/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

LoopSmith is a web app that turns a short prompt (a topic, a style and a language) into a vertical 9:16 short video (1080x1920 MP4) for TikTok, Instagram Reels and YouTube Shorts.

It is an open-source (MIT) TypeScript monorepo built on Next.js, BullMQ, Prisma and FFmpeg. Without any API keys it runs in [demo mode](#demo-mode-and-real-providers) and still renders a real video. With keys it uses an OpenAI-compatible LLM for the script, ElevenLabs for the narration and Pexels for the images.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Quick start with Docker](#quick-start-with-docker)
- [Local development](#local-development)
- [Demo mode and real providers](#demo-mode-and-real-providers)
- [Environment variables](#environment-variables)
- [HTTP API](#http-api)
- [Scripts](#scripts)
- [Testing and CI](#testing-and-ci)
- [Decisions and defaults](#decisions-and-defaults)
- [Troubleshooting](#troubleshooting)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Prompt to video** – a topic, one of five styles (`educational`, `storytelling`, `motivational`, `humorous`, `news`) and one of seven languages (`cs`, `en`, `sk`, `de`, `es`, `fr`, `pl`) go in; a 1080x1920, 30 fps, H.264 + AAC MP4 comes out.
- **Structured script** – the LLM writes a hook, 3–5 points and a call to action. A tolerant parser accepts strict JSON, JSON wrapped in prose or code fences, alternative key names and labelled plain text.
- **Narration and images** – ElevenLabs voice-over and Pexels photos, one scene per script segment.
- **FFmpeg rendering** – burned-in ASS subtitles, crossfade transitions, Ken Burns motion and background music.
- **Live job status** – status, stage and progress arrive over Server-Sent Events, with polling as a fallback. The finished video can be played and downloaded in the UI.
- **Swappable providers** – LLM, text to speech and images sit behind small interfaces, each with a key-less fallback.
- **Demo mode** – no API keys required: the whole pipeline still runs and produces a real MP4 with placeholder content.
- **Background processing** – jobs are queued with BullMQ in Redis and rendered by a separate worker process.
- **One-command start** – `docker compose up --build` brings up PostgreSQL, Redis, the migrations, the worker and the web app.
- **CLI demo** – `pnpm demo` renders a video without PostgreSQL or Redis; it only needs FFmpeg.
- **Tested** – Vitest unit tests plus a Docker Compose end-to-end job in GitHub Actions that renders a real video.

## Architecture

How a video is made:

1. The user submits a topic, a style and a language in the UI.
2. The Next.js backend creates a row in PostgreSQL and a BullMQ job in Redis.
3. The worker asks an LLM (OpenAI-compatible, mock fallback) for a script: a hook, 3–5 points and a call to action.
4. The worker creates the narration (ElevenLabs, silent fallback) and fetches images (Pexels, locally generated gradient fallback).
5. FFmpeg assembles the MP4 with burned-in ASS subtitles, crossfade transitions, Ken Burns motion and background music.
6. The UI shows the live job status over Server-Sent Events (with a polling fallback) and offers playback and download.

The web app never renders anything itself: it stores the job and puts its id on the queue. The worker is a separate Node.js process that runs the pipeline and writes status, stage and progress back to PostgreSQL. Web and worker share only the database, the queue and the media directory (`STORAGE_DIR`).

```mermaid
flowchart TB
    browser["Browser<br/>LoopSmith UI"]

    subgraph webapp["apps/web"]
        web["Next.js<br/>UI + HTTP API"]
    end

    pg[("PostgreSQL<br/>job rows")]
    redis[("Redis<br/>BullMQ queue")]

    subgraph workerapp["apps/worker"]
        worker["BullMQ worker<br/>script, audio, images, render"]
        ffmpeg["FFmpeg<br/>1080x1920 MP4"]
    end

    media[("Shared media volume<br/>STORAGE_DIR")]

    subgraph providers["Provider interfaces in packages/shared"]
        llm["LlmProvider"]
        tts["TtsProvider"]
        img["ImageProvider"]
    end

    openai["OpenAI-compatible<br/>chat completions"]
    mock["Mock script"]
    elevenlabs["ElevenLabs"]
    silent["Silent WAV"]
    pexels["Pexels"]
    gradient["Gradient PNG"]

    browser <-->|"HTTP API and SSE status"| web
    web -->|"create and read jobs"| pg
    web -->|"enqueue job id"| redis
    pg <-->|"job data, status, progress"| worker
    redis -->|"deliver job"| worker
    worker -->|"runs"| ffmpeg
    worker --> llm
    worker --> tts
    worker --> img
    ffmpeg -->|"writes MP4"| media
    web -->|"reads MP4"| media
    llm -->|"real"| openai
    llm -.->|"fallback"| mock
    tts -->|"real"| elevenlabs
    tts -.->|"fallback"| silent
    img -->|"real"| pexels
    img -.->|"fallback"| gradient

    %% keep each fallback below its real implementation
    openai ~~~ mock
    elevenlabs ~~~ silent
    pexels ~~~ gradient
```

One job from request to download:

```mermaid
sequenceDiagram
    actor U as User
    participant W as Next.js web/API
    participant DB as PostgreSQL
    participant Q as Redis/BullMQ
    participant K as Worker

    U->>W: POST /api/jobs
    W->>DB: insert job, status queued
    W->>Q: enqueue job id
    W-->>U: 201 with the job
    U->>W: GET /api/jobs/{id}/events
    par Worker pipeline
        Q->>K: deliver job
        K->>K: LlmProvider writes the script
        K->>K: TtsProvider creates the narration
        K->>K: ImageProvider fetches the images
        K->>K: FFmpeg renders the MP4
        K->>DB: stage and progress after each step, then final status
    and Live status
        loop once per second while the stream is open
            W->>DB: read job
            W-->>U: SSE: status, stage, progress
        end
    end
    U->>W: GET /api/jobs/{id}/video
    W-->>U: MP4 from the media volume
```

A job moves through these statuses and stages:

| Field      | Values in order                                         |
| ---------- | ------------------------------------------------------- |
| `status`   | `queued`, `processing`, then `completed` or `failed`    |
| `stage`    | `queued`, `script`, `audio`, `images`, `render`, `done` |
| `progress` | integer from 0 to 100                                   |

## Repository layout

```text
loopsmith/
├── apps/
│   ├── web/                Next.js 16 App Router, React 19, Tailwind CSS 4: UI + HTTP API
│   └── worker/             Node.js BullMQ worker, a separate process
├── packages/
│   ├── shared/             Zod schemas, types, env config, script parser, provider interfaces
│   ├── db/                 Prisma 7 schema, migrations, client
│   └── video/              FFmpeg command builder, ASS subtitles, placeholder asset generators
├── infra/                  Dockerfile.web, Dockerfile.worker, docker-compose.yml
├── scripts/                e2e-demo.mjs, the end-to-end smoke test
├── .github/workflows/      ci.yml
├── compose.yaml            includes infra/docker-compose.yml
├── .env.example            every configuration variable with its default
├── pnpm-workspace.yaml     workspace packages, allowBuilds, shared version catalog
└── package.json            root scripts
```

The workspace packages are named `@loopsmith/web`, `@loopsmith/worker`, `@loopsmith/shared`, `@loopsmith/db` and `@loopsmith/video`.

## Quick start with Docker

This is the recommended way to run LoopSmith. You need Docker with Docker Compose v2.24 or newer (the stack uses `include` and an optional `env_file`).

```bash
git clone https://github.com/kikaaa151/loopsmith.git
cd loopsmith
docker compose up --build
```

Then open <http://localhost:3000>. No `.env` file is needed: without API keys the stack runs in demo mode. To enable real providers, copy `.env.example` to `.env` and fill in the keys (see [Demo mode and real providers](#demo-mode-and-real-providers)).

| Service    | Image or Dockerfile       | Role                                                                      |
| ---------- | ------------------------- | ------------------------------------------------------------------------- |
| `postgres` | `postgres:17-alpine`      | Job database, stored in the `pgdata` volume                               |
| `redis`    | `redis:7-alpine`          | BullMQ queue, stored in the `redisdata` volume                            |
| `migrate`  | `infra/Dockerfile.worker` | One-shot job: runs `prisma migrate deploy`, then exits                    |
| `worker`   | `infra/Dockerfile.worker` | Renders the videos; the image contains FFmpeg and the DejaVu fonts        |
| `web`      | `infra/Dockerfile.web`    | Next.js UI and HTTP API, published on host port `WEB_PORT` (default 3000) |

Rendered videos live in the named volume `media`, mounted at `/data` in both `worker` (writes) and `web` (serves). Only the web port is published to the host; PostgreSQL and Redis stay on the internal Compose network.

```bash
docker compose up --build --detach    # run in the background
docker compose logs --follow worker   # watch the worker
docker compose down                   # stop, keep the data
docker compose down --volumes         # stop and delete the database, the queue and all videos
```

Notes:

- The optional `.env` is passed to the `web` and `worker` containers as is. Only `DATABASE_URL`, `REDIS_URL` and `STORAGE_DIR` are always set by Compose, so the `localhost` values from `.env` never reach the containers.
- Paths in `.env` must therefore be valid inside the containers. Leave `FFMPEG_PATH` and `FFPROBE_PATH` at their defaults when you use Docker.
- On shutdown the worker finishes the render in progress before it exits, so `docker compose down` can take up to two minutes.
- The root `compose.yaml` only includes `infra/docker-compose.yml`. Without it the equivalent command is:

```bash
docker compose --project-directory . -f infra/docker-compose.yml up --build
```

## Local development

Prerequisites:

- Node.js 22.18 or newer (24 recommended, see `.nvmrc`)
- pnpm 12 (the exact version is pinned in the `packageManager` field of `package.json`)
- FFmpeg 6 or newer, with `ffmpeg` and `ffprobe` on `PATH` or `FFMPEG_PATH` / `FFPROBE_PATH` pointing to the binaries
- PostgreSQL and Redis reachable from your machine (the defaults in `.env.example` expect both on `localhost`)

```bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm dev
```

`pnpm dev` starts the web app and the worker together. Open <http://localhost:3000>.

- `.env` is read from the repository root. Variables that are already set in the environment win.
- `pnpm install` also generates the Prisma client. Run `pnpm db:generate` after you change the Prisma schema.
- `pnpm db:migrate` applies the existing migrations. Use `pnpm db:migrate:dev` to create a new one.
- With the default `STORAGE_DIR=./data`, videos are written to `data/videos/` in the repository root (ignored by Git).

Installing the tools:

```bash
npm install --global pnpm@12        # pnpm
winget install Gyan.FFmpeg          # FFmpeg on Windows
sudo apt-get install ffmpeg         # FFmpeg on Debian / Ubuntu
```

The Compose stack does not publish the PostgreSQL and Redis ports, so it cannot serve as the database for local development. If you have neither installed, two throwaway containers that match `.env.example` are enough:

```bash
docker run --detach --name loopsmith-postgres --publish 5432:5432 --env POSTGRES_USER=loopsmith --env POSTGRES_PASSWORD=loopsmith --env POSTGRES_DB=loopsmith postgres:17-alpine
docker run --detach --name loopsmith-redis --publish 6379:6379 redis:7-alpine
```

## Demo mode and real providers

With no API keys at all, everything still works end to end and produces a real 1080x1920 MP4 with placeholder content: a template script, silent narration with captions, gradient backgrounds and synthesized ambient music.

Every external service is hidden behind an interface in `packages/shared`, and every interface has a real implementation and a key-less fallback:

| Part      | Interface       | Real implementation                | Enabled by           | Fallback (demo mode)           |
| --------- | --------------- | ---------------------------------- | -------------------- | ------------------------------ |
| Script    | `LlmProvider`   | OpenAI-compatible chat completions | `LLM_API_KEY`        | Mock script from a template    |
| Narration | `TtsProvider`   | ElevenLabs                         | `ELEVENLABS_API_KEY` | Silent WAV                     |
| Images    | `ImageProvider` | Pexels                             | `PEXELS_API_KEY`     | Locally generated gradient PNG |

How a provider is selected:

- `LLM_PROVIDER`, `TTS_PROVIDER` and `IMAGE_PROVIDER` default to `auto`: the real provider is used only when its API key is set.
- An explicit fallback value (`mock`, `silent`, `gradient`) forces the fallback even when a key is set.
- An explicit real value (`openai`, `elevenlabs`, `pexels`) without its key never crashes: LoopSmith falls back and logs a warning.
- One exception: `LLM_PROVIDER=openai` with `LLM_BASE_URL` pointing anywhere other than the official OpenAI endpoint and no key is treated as a key-less server such as Ollama or LM Studio and is called without a key.
- The three providers are independent, so you can mix them, for example a real LLM with silent audio and gradients.

Every job records which implementations produced it in its `providers` field, for example `{"llm":"mock","tts":"silent","images":"gradient"}` in demo mode.

### Enabling real providers

Copy `.env.example` to `.env` and fill in the keys you have:

```env
LLM_API_KEY=your-openai-compatible-key
ELEVENLABS_API_KEY=your-elevenlabs-key
PEXELS_API_KEY=your-pexels-key
```

Then restart the stack (`docker compose up --build`) or `pnpm dev`.

A local OpenAI-compatible server needs no key:

```env
LLM_PROVIDER=openai
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3
```

When LoopSmith runs in Docker, `localhost` is the container itself, so point `LLM_BASE_URL` at an address the worker container can reach (with Docker Desktop: `http://host.docker.internal:11434/v1`).

Background music is not a provider: set `BACKGROUND_MUSIC_PATH` to your own track, otherwise an ambient pad is synthesized. The file must be readable by the worker process: relative paths are resolved against the repository root, and in Docker it has to be a path inside the worker container. If the file does not exist, the worker logs a warning and uses the pad.

### CLI demo

The fastest way to see a video without Docker. It needs neither PostgreSQL nor Redis, only FFmpeg:

```bash
pnpm install
pnpm demo --topic "How volcanoes work" --language en
```

`--style` is optional. The command prints the path of the generated MP4.

## Environment variables

Configuration comes from environment variables. For Docker and local development put them in `.env` in the repository root; `.env.example` is the template. Everything is optional except `DATABASE_URL`.

| Variable                | Default                                                     | Description                                                                                                                             |
| ----------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | `postgresql://loopsmith:loopsmith@localhost:5432/loopsmith` | PostgreSQL connection string. Required by web and worker; `pnpm demo` does not need it.                                                 |
| `REDIS_URL`             | `redis://localhost:6379`                                    | Redis used by the BullMQ queue (`redis://` or `rediss://`).                                                                             |
| `STORAGE_DIR`           | `./data`                                                    | Rendered videos and temporary job files. Web and worker must share it; relative paths are resolved against the repository root.         |
| `POSTGRES_USER`         | `loopsmith`                                                 | Docker Compose only: user of the bundled `postgres` container. Local-only credentials.                                                  |
| `POSTGRES_PASSWORD`     | `loopsmith`                                                 | Docker Compose only: password of that user.                                                                                             |
| `POSTGRES_DB`           | `loopsmith`                                                 | Docker Compose only: database name.                                                                                                     |
| `WEB_PORT`              | `3000`                                                      | Docker Compose only: host port the web UI is published on.                                                                              |
| `LLM_PROVIDER`          | `auto`                                                      | Script provider: `auto`, `openai` or `mock`. `auto` uses the OpenAI-compatible API when `LLM_API_KEY` is set, otherwise the mock.       |
| `LLM_API_KEY`           | _(empty)_                                                   | API key for the OpenAI-compatible endpoint.                                                                                             |
| `LLM_BASE_URL`          | `https://api.openai.com/v1`                                 | Any OpenAI-compatible endpoint (OpenAI, Azure OpenAI, Ollama, LM Studio, ...).                                                          |
| `LLM_MODEL`             | `gpt-4o-mini`                                               | Model that writes the script.                                                                                                           |
| `TTS_PROVIDER`          | `auto`                                                      | Narration provider: `auto`, `elevenlabs` or `silent`. `auto` uses ElevenLabs when `ELEVENLABS_API_KEY` is set, otherwise silent audio.  |
| `ELEVENLABS_API_KEY`    | _(empty)_                                                   | ElevenLabs API key.                                                                                                                     |
| `ELEVENLABS_VOICE_ID`   | `21m00Tcm4TlvDq8ikWAM`                                      | ElevenLabs voice used for the narration.                                                                                                |
| `ELEVENLABS_MODEL_ID`   | `eleven_multilingual_v2`                                    | ElevenLabs speech model.                                                                                                                |
| `IMAGE_PROVIDER`        | `auto`                                                      | Image provider: `auto`, `pexels` or `gradient`. `auto` uses Pexels when `PEXELS_API_KEY` is set, otherwise locally generated gradients. |
| `PEXELS_API_KEY`        | _(empty)_                                                   | Pexels API key.                                                                                                                         |
| `FFMPEG_PATH`           | `ffmpeg`                                                    | FFmpeg binary used by the worker; the default expects it on `PATH`.                                                                     |
| `FFPROBE_PATH`          | `ffprobe`                                                   | ffprobe binary used by the worker; the default expects it on `PATH`.                                                                    |
| `BACKGROUND_MUSIC_PATH` | _(empty)_                                                   | Optional background track (mp3, wav, m4a). Empty means a soft ambient pad is synthesized.                                               |
| `MUSIC_VOLUME`          | `0.12`                                                      | Music loudness relative to the narration, from 0 (off) to 1.                                                                            |
| `SUBTITLE_FONT`         | `DejaVu Sans`                                               | Font of the burned-in subtitles; it must be installed where the worker runs.                                                            |
| `WORKER_CONCURRENCY`    | `1`                                                         | Number of videos rendered in parallel by one worker process (1 to 16).                                                                  |

- Blank values count as not set, so the empty keys copied from `.env.example` keep demo mode on.
- Invalid values (an unknown provider name, `MUSIC_VOLUME` outside 0 to 1, `WORKER_CONCURRENCY` outside 1 to 16) are rejected with an `Invalid environment configuration` error that names the variable.
- In Docker Compose, `DATABASE_URL` is built from the `POSTGRES_*` values, `REDIS_URL` points to the `redis` service and `STORAGE_DIR` is `/data` on the `media` volume.
- Inside `STORAGE_DIR`, finished videos are stored as `videos/<job id>.mp4` and temporary job files under `work/<job id>/`.

## HTTP API

The API is served by the web app under `/api`. It has no authentication (see [Decisions and defaults](#decisions-and-defaults)).

| Method | Path                    | Description                                                                                                                                                               |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/jobs`             | Create a job from a JSON body and queue it. Responds with `201` and the job.                                                                                              |
| `GET`  | `/api/jobs`             | List recent jobs.                                                                                                                                                         |
| `GET`  | `/api/jobs/{id}`        | Current state of one job.                                                                                                                                                 |
| `GET`  | `/api/jobs/{id}/events` | Server-Sent Events stream of the job. Each `data:` line carries the job as JSON; the current state is sent first and the stream ends once the job is completed or failed. |
| `GET`  | `/api/jobs/{id}/video`  | The rendered MP4. Supports HTTP Range requests; add `?download=1` to download the file instead of playing it.                                                             |
| `GET`  | `/api/health`           | Health check, used by the Docker health check and by the smoke test.                                                                                                      |

Request body of `POST /api/jobs`:

| Field      | Required | Values                                                                      |
| ---------- | -------- | --------------------------------------------------------------------------- |
| `topic`    | yes      | Text, 3 to 200 characters                                                   |
| `style`    | no       | `educational` (default), `storytelling`, `motivational`, `humorous`, `news` |
| `language` | no       | `en` (default), `cs`, `sk`, `de`, `es`, `fr`, `pl`                          |

```bash
curl -X POST http://localhost:3000/api/jobs \
  -H "Content-Type: application/json" \
  -d '{"topic":"How volcanoes work","style":"educational","language":"en"}'
```

The same request in PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/jobs -ContentType 'application/json' -Body '{"topic":"How volcanoes work","style":"educational","language":"en"}'
```

A new job looks like this:

```json
{
  "id": "cmiz3k9f20000u8x4h2o7q1ab",
  "topic": "How volcanoes work",
  "style": "educational",
  "language": "en",
  "status": "queued",
  "stage": "queued",
  "progress": 0,
  "script": null,
  "providers": null,
  "durationSec": null,
  "videoUrl": null,
  "error": null,
  "createdAt": "2026-12-08T15:30:00.000Z",
  "updatedAt": "2026-12-08T15:30:00.000Z"
}
```

| Field                    | Meaning                                                                        |
| ------------------------ | ------------------------------------------------------------------------------ |
| `status`, `stage`        | See the table in [Architecture](#architecture)                                 |
| `progress`               | 0 to 100                                                                       |
| `script`                 | `title`, `hook`, `points` (3 to 5), `cta` and `keywords`; `null` until written |
| `providers`              | Implementations used for `llm`, `tts` and `images`                             |
| `durationSec`            | Length of the video in seconds                                                 |
| `videoUrl`               | Relative URL of the MP4, set once the job is `completed`                       |
| `error`                  | Error message of a `failed` job                                                |
| `createdAt`, `updatedAt` | ISO 8601 timestamps                                                            |

Follow a job and download the result (replace `<id>` with the job id):

```bash
curl -N http://localhost:3000/api/jobs/<id>/events
curl -o video.mp4 "http://localhost:3000/api/jobs/<id>/video?download=1"
```

## Scripts

Run from the repository root.

| Command               | What it does                                                           |
| --------------------- | ---------------------------------------------------------------------- |
| `pnpm dev`            | Start the web app and the worker in development mode                   |
| `pnpm dev:web`        | Start only the web app                                                 |
| `pnpm dev:worker`     | Start only the worker                                                  |
| `pnpm build`          | Build every package that has a build step                              |
| `pnpm lint`           | ESLint over the whole repository, no warnings allowed                  |
| `pnpm format`         | Format everything with Prettier                                        |
| `pnpm format:check`   | Check the formatting without changing files                            |
| `pnpm typecheck`      | Type-check every package                                               |
| `pnpm test`           | Run the Vitest suites of all packages                                  |
| `pnpm db:generate`    | Generate the Prisma client                                             |
| `pnpm db:migrate`     | Apply pending migrations (`prisma migrate deploy`)                     |
| `pnpm db:migrate:dev` | Create and apply a migration during development (`prisma migrate dev`) |
| `pnpm demo`           | Key-less CLI demo, see [CLI demo](#cli-demo)                           |
| `pnpm docker:up`      | `docker compose up --build`                                            |
| `pnpm docker:down`    | `docker compose down`                                                  |

The smoke test is a plain Node.js script without dependencies: `node scripts/e2e-demo.mjs`.

## Testing and CI

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` runs Vitest. The suites cover the script parser, the configuration, the FFmpeg command builder, ASS subtitles, the providers and the pipeline. They need neither a database nor Redis. The render integration test in `packages/video` runs only when FFmpeg is available. To test a single package:

```bash
pnpm --filter @loopsmith/shared test
```

Smoke test against a running stack:

```bash
docker compose up --build --detach
node scripts/e2e-demo.mjs
```

The script waits for `/api/health`, creates a job, waits until it is completed, checks the SSE stream and a Range request, and downloads the video. It writes `demo.mp4` and `job.json` to `e2e-output/`. `LOOPSMITH_URL` (default `http://localhost:3000`) and `E2E_OUTPUT_DIR` (default `./e2e-output`) change the target and the output directory.

GitHub Actions (`.github/workflows/ci.yml`) runs on every push to `main` and on every pull request:

| Job                                   | What it does                                                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, typecheck, test, build          | Installs FFmpeg and the DejaVu fonts, then runs `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` and `pnpm build` on the Node.js version from `.nvmrc`.           |
| Docker Compose end-to-end (demo mode) | Starts the stack, renders a demo video with `scripts/e2e-demo.mjs`, verifies with ffprobe that it is H.264 1080x1920 with AAC audio and uploads it as the `demo-video` artifact. |

## Decisions and defaults

The project brief asked to pick a sensible default wherever something was unclear and to note it here.

1. **Current stable versions.** The brief only required Next.js 14+; the project uses Next.js 16, React 19, Prisma 7, Tailwind CSS 4, Zod 4 and BullMQ 6.
2. **One extra package.** `packages/db` goes beyond the requested layout so that web and worker share one Prisma schema and client.
3. **Compose file location.** `docker-compose.yml` lives in `infra/` as requested; a tiny root `compose.yaml` includes it so that a plain `docker compose up` works from the repository root.
4. **Live status.** Job status uses SSE (the server polls the database once per second per open stream), with client-side polling as a fallback.
5. **Storage.** Videos are stored on the local filesystem (`STORAGE_DIR`, a shared Docker volume). There is no object storage yet.
6. **Failure policy.** An image provider error degrades to a gradient for that scene. LLM, TTS and render errors fail the job after 2 attempts.
7. **Music.** `BACKGROUND_MUSIC_PATH` is used when set; otherwise an ambient pad is synthesized, so no copyrighted audio ships with the repository.
8. **Subtitle font.** DejaVu Sans, installed in the worker image and configurable via `SUBTITLE_FONT`.
9. **Video format.** 1080x1920, 30 fps, H.264 + AAC, one scene per script segment.
10. **LLM model.** `gpt-4o-mini` by default; change `LLM_MODEL` and `LLM_BASE_URL` to use any OpenAI-compatible endpoint.
11. **Languages.** The UI is in English; the documentation is in English and Czech.
12. **Security.** There is no authentication or rate limiting yet. Do not expose an instance to the public internet as is.
13. **Supply chain.** With pnpm 12, only explicitly allowed dependencies may run install scripts (`allowBuilds` in `pnpm-workspace.yaml`).

## Troubleshooting

### FFmpeg not found

The worker or `pnpm demo` reports that it cannot run `ffmpeg` or `ffprobe`. Check that both are on `PATH`:

```bash
ffmpeg -version
ffprobe -version
```

Install FFmpeg (on Windows `winget install Gyan.FFmpeg`, then open a new terminal) or point LoopSmith at the binaries in `.env`:

```env
FFMPEG_PATH=C:/ffmpeg/bin/ffmpeg.exe
FFPROBE_PATH=C:/ffmpeg/bin/ffprobe.exe
```

Burning in the subtitles requires an FFmpeg build with libass. In Docker nothing has to be installed: the worker image already contains FFmpeg.

### Port 3000 is already in use

For Docker, set another host port in `.env`, start the stack again and open <http://localhost:3001>:

```env
WEB_PORT=3001
```

`WEB_PORT` only changes the port published by Docker Compose. With `pnpm dev`, set `PORT` in your shell instead (standard Next.js behaviour).

### Jobs stay in `queued`

The worker is not running or cannot reach the queue. If it exited, its log says why, for example an invalid configuration or missing FFmpeg.

```bash
docker compose ps
docker compose logs worker
docker compose logs migrate
```

In Docker the worker starts only after `migrate` has finished successfully and `redis` is healthy. Locally, `pnpm dev:web` alone does not process jobs: run `pnpm dev`, or start `pnpm dev:worker` in a second terminal. Web and worker must use the same `REDIS_URL` and `DATABASE_URL`.

### Subtitles use a different font or miss characters

The font named in `SUBTITLE_FONT` must be installed where the worker runs. The worker image contains DejaVu Sans; on your own machine install it (Debian / Ubuntu: `sudo apt-get install fonts-dejavu-core`) or choose a font you already have:

```env
SUBTITLE_FONT=Arial
```

### Windows PowerShell blocks `pnpm.ps1`

If PowerShell reports that `pnpm.ps1` cannot be loaded because running scripts is disabled on this system, call the `.cmd` shim instead (or use `cmd.exe` or Git Bash):

```powershell
pnpm.cmd install
pnpm.cmd dev
```

## Roadmap

- Authentication and rate limiting
- S3-compatible object storage
- More TTS, LLM, image and video providers
- Word-level caption timing
- Photo credits for Pexels images stored with the job and shown in the UI
- Templates and branding
- Scheduled publishing
- Job cancellation and cleanup
- Internationalization (i18n) of the UI

## Contributing

Issues and pull requests are welcome.

1. Keep each change focused.
2. Run the checks before you push:

   ```bash
   pnpm lint
   pnpm format:check
   pnpm typecheck
   pnpm test
   ```

3. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/), for example `feat(worker): add job cancellation` or `fix(web): reject an empty topic`.
4. Open a pull request against `main`. CI runs the same checks again, together with the build and the Docker Compose end-to-end job.

## License

[MIT](LICENSE) © 2026 Kristína Suvákova
