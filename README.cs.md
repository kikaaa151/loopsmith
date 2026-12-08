[English](README.md) | **Čeština**

# LoopSmith

[![CI](https://github.com/kikaaa151/loopsmith/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kikaaa151/loopsmith/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

LoopSmith je webová aplikace, která z krátkého zadání (téma, styl a jazyk) vyrobí krátké video na výšku s poměrem stran 9:16 (MP4, 1080x1920) pro TikTok, Instagram Reels a YouTube Shorts.

Je to open-source (MIT) monorepo v TypeScriptu postavené na Next.js, BullMQ, Prismě a FFmpegu. Bez jakýchkoli API klíčů běží v [demo režimu](#demo-režim-a-skuteční-poskytovatelé) a i tak vyrenderuje skutečné video. S klíči použije pro scénář LLM kompatibilní s OpenAI, pro namluvení ElevenLabs a pro obrázky Pexels.

## Obsah

- [Funkce](#funkce)
- [Architektura](#architektura)
- [Struktura repozitáře](#struktura-repozitáře)
- [Rychlý start s Dockerem](#rychlý-start-s-dockerem)
- [Lokální vývoj](#lokální-vývoj)
- [Demo režim a skuteční poskytovatelé](#demo-režim-a-skuteční-poskytovatelé)
- [Proměnné prostředí](#proměnné-prostředí)
- [HTTP API](#http-api)
- [Skripty](#skripty)
- [Testy a CI](#testy-a-ci)
- [Rozhodnutí a výchozí volby](#rozhodnutí-a-výchozí-volby)
- [Řešení potíží](#řešení-potíží)
- [Plány do budoucna](#plány-do-budoucna)
- [Jak přispět](#jak-přispět)
- [Licence](#licence)

## Funkce

- **Od zadání k videu** – na vstupu téma, jeden z pěti stylů (`educational`, `storytelling`, `motivational`, `humorous`, `news`) a jeden ze sedmi jazyků (`cs`, `en`, `sk`, `de`, `es`, `fr`, `pl`); na výstupu MP4 1080x1920, 30 fps, H.264 + AAC.
- **Strukturovaný scénář** – LLM napíše úvodní háček (hook), 3–5 bodů a výzvu k akci (CTA). Tolerantní parser si poradí s čistým JSON, s JSON zabaleným do textu nebo do bloku kódu, s jinak pojmenovanými klíči i s prostým textem s popisky.
- **Namluvení a obrázky** – hlas z ElevenLabs a fotografie z Pexels, jedna scéna na každý úsek scénáře.
- **Render ve FFmpegu** – titulky ASS vypálené do obrazu, prolínací přechody, efekt Ken Burns a hudba na pozadí.
- **Živý stav úlohy** – stav, fáze a průběh chodí přes Server-Sent Events, záložně přes polling. Hotové video lze v UI přehrát i stáhnout.
- **Vyměnitelní poskytovatelé** – LLM, převod textu na řeč i obrázky jsou schované za malými rozhraními a každé má záložní variantu bez klíče.
- **Demo režim** – API klíče nejsou potřeba: celá pipeline i tak proběhne a vznikne skutečné MP4 se zástupným obsahem.
- **Zpracování na pozadí** – úlohy se řadí do fronty BullMQ v Redisu a renderuje je samostatný proces workeru.
- **Spuštění jedním příkazem** – `docker compose up --build` nastartuje PostgreSQL, Redis, migrace, worker i web.
- **CLI demo** – `pnpm demo` vyrobí video bez PostgreSQL a Redisu; stačí mu FFmpeg.
- **Testy** – jednotkové testy ve Vitestu a end-to-end job v GitHub Actions, který přes Docker Compose vyrenderuje skutečné video.

## Architektura

Jak video vzniká:

1. Uživatel v UI zadá téma, styl a jazyk.
2. Backend v Next.js vytvoří řádek v PostgreSQL a úlohu BullMQ v Redisu.
3. Worker si od LLM (kompatibilního s OpenAI, záložně mock) vyžádá scénář: úvodní háček, 3–5 bodů a výzvu k akci.
4. Worker vytvoří namluvení (ElevenLabs, záložně ticho) a stáhne obrázky (Pexels, záložně lokálně generovaný gradient).
5. FFmpeg poskládá MP4 s vypálenými titulky ASS, prolínacími přechody, efektem Ken Burns a hudbou na pozadí.
6. UI ukazuje živý stav úlohy přes Server-Sent Events (se záložním pollingem) a nabídne přehrání a stažení.

Webová aplikace sama nic nerenderuje: úlohu uloží a její ID zařadí do fronty. Worker je samostatný proces Node.js, který provede celou pipeline a stav, fázi a průběh zapisuje zpět do PostgreSQL. Web a worker sdílejí jen databázi, frontu a adresář s médii (`STORAGE_DIR`).

```mermaid
flowchart TB
    browser["Prohlížeč<br/>UI LoopSmith"]

    subgraph webapp["apps/web"]
        web["Next.js<br/>UI + HTTP API"]
    end

    pg[("PostgreSQL<br/>řádky úloh")]
    redis[("Redis<br/>fronta BullMQ")]

    subgraph workerapp["apps/worker"]
        worker["BullMQ worker<br/>scénář, zvuk, obrázky, render"]
        ffmpeg["FFmpeg<br/>MP4 1080x1920"]
    end

    media[("Sdílený svazek s médii<br/>STORAGE_DIR")]

    subgraph providers["Rozhraní poskytovatelů v packages/shared"]
        llm["LlmProvider"]
        tts["TtsProvider"]
        img["ImageProvider"]
    end

    openai["Chat completions<br/>kompatibilní s OpenAI"]
    mock["Mock scénář"]
    elevenlabs["ElevenLabs"]
    silent["Tichý WAV"]
    pexels["Pexels"]
    gradient["Gradient PNG"]

    browser <-->|"HTTP API a stav přes SSE"| web
    web -->|"vytváření a čtení úloh"| pg
    web -->|"zařazení ID úlohy"| redis
    pg <-->|"data úlohy, stav, průběh"| worker
    redis -->|"předání úlohy"| worker
    worker -->|"spouští"| ffmpeg
    worker --> llm
    worker --> tts
    worker --> img
    ffmpeg -->|"zapisuje MP4"| media
    web -->|"čte MP4"| media
    llm -->|"skutečný"| openai
    llm -.->|"záloha"| mock
    tts -->|"skutečný"| elevenlabs
    tts -.->|"záloha"| silent
    img -->|"skutečný"| pexels
    img -.->|"záloha"| gradient

    %% každá záložní varianta zůstane pod skutečnou implementací
    openai ~~~ mock
    elevenlabs ~~~ silent
    pexels ~~~ gradient
```

Jedna úloha od požadavku po stažení:

```mermaid
sequenceDiagram
    actor U as Uživatel
    participant W as Next.js web/API
    participant DB as PostgreSQL
    participant Q as Redis/BullMQ
    participant K as Worker

    U->>W: POST /api/jobs
    W->>DB: vložení úlohy, stav queued
    W->>Q: zařazení ID úlohy do fronty
    W-->>U: 201 a úloha
    U->>W: GET /api/jobs/{id}/events
    par Pipeline workeru
        Q->>K: předání úlohy
        K->>K: LlmProvider napíše scénář
        K->>K: TtsProvider vytvoří namluvení
        K->>K: ImageProvider dodá obrázky
        K->>K: FFmpeg vyrenderuje MP4
        K->>DB: fáze a průběh po každém kroku, nakonec výsledný stav
    and Živý stav
        loop jednou za sekundu, dokud je stream otevřený
            W->>DB: čtení úlohy
            W-->>U: SSE: stav, fáze, průběh
        end
    end
    U->>W: GET /api/jobs/{id}/video
    W-->>U: MP4 ze svazku s médii
```

Úloha prochází těmito stavy a fázemi:

| Pole       | Hodnoty v pořadí                                          |
| ---------- | --------------------------------------------------------- |
| `status`   | `queued`, `processing`, nakonec `completed` nebo `failed` |
| `stage`    | `queued`, `script`, `audio`, `images`, `render`, `done`   |
| `progress` | celé číslo od 0 do 100                                    |

## Struktura repozitáře

```text
loopsmith/
├── apps/
│   ├── web/                Next.js 16 App Router, React 19, Tailwind CSS 4: UI + HTTP API
│   └── worker/             BullMQ worker v Node.js, samostatný proces
├── packages/
│   ├── shared/             Zod schémata, typy, konfigurace z prostředí, parser scénáře, rozhraní poskytovatelů
│   ├── db/                 Prisma 7: schéma, migrace, klient
│   └── video/              sestavení příkazu FFmpeg, titulky ASS, generátory zástupných podkladů
├── infra/                  Dockerfile.web, Dockerfile.worker, docker-compose.yml
├── scripts/                e2e-demo.mjs, end-to-end smoke test
├── .github/workflows/      ci.yml
├── compose.yaml            načítá infra/docker-compose.yml (include)
├── .env.example            všechny konfigurační proměnné s výchozími hodnotami
├── pnpm-workspace.yaml     balíčky workspace, allowBuilds, sdílený katalog verzí
└── package.json            skripty v kořeni
```

Balíčky ve workspace se jmenují `@loopsmith/web`, `@loopsmith/worker`, `@loopsmith/shared`, `@loopsmith/db` a `@loopsmith/video`.

## Rychlý start s Dockerem

Tohle je doporučený způsob, jak LoopSmith spustit. Potřebujete Docker s Docker Compose v2.24 nebo novějším (stack používá `include` a nepovinný `env_file`).

```bash
git clone https://github.com/kikaaa151/loopsmith.git
cd loopsmith
docker compose up --build
```

Pak otevřete <http://localhost:3000>. Soubor `.env` není potřeba: bez API klíčů běží stack v demo režimu. Skutečné poskytovatele zapnete tak, že zkopírujete `.env.example` do `.env` a doplníte klíče (viz [Demo režim a skuteční poskytovatelé](#demo-režim-a-skuteční-poskytovatelé)).

| Služba     | Obraz nebo Dockerfile     | Účel                                                                     |
| ---------- | ------------------------- | ------------------------------------------------------------------------ |
| `postgres` | `postgres:17-alpine`      | Databáze úloh, data ve svazku `pgdata`                                   |
| `redis`    | `redis:7-alpine`          | Fronta BullMQ, data ve svazku `redisdata`                                |
| `migrate`  | `infra/Dockerfile.worker` | Jednorázová služba: spustí `prisma migrate deploy` a skončí              |
| `worker`   | `infra/Dockerfile.worker` | Renderuje videa; obraz obsahuje FFmpeg a písma DejaVu                    |
| `web`      | `infra/Dockerfile.web`    | UI a HTTP API v Next.js, na hostiteli na portu `WEB_PORT` (výchozí 3000) |

Hotová videa leží v pojmenovaném svazku `media`, připojeném jako `/data` ve službě `worker` (zapisuje) i `web` (čte). Na hostiteli je zveřejněný jen port webu; PostgreSQL a Redis zůstávají ve vnitřní síti Compose.

```bash
docker compose up --build --detach    # spuštění na pozadí
docker compose logs --follow worker   # sledování workeru
docker compose down                   # zastavení, data zůstanou
docker compose down --volumes         # zastavení a smazání databáze, fronty i všech videí
```

Poznámky:

- Nepovinný `.env` se kontejnerům `web` a `worker` předá tak, jak je. Jen `DATABASE_URL`, `REDIS_URL` a `STORAGE_DIR` nastavuje vždy Compose, takže se hodnoty s `localhost` z `.env` do kontejnerů nedostanou.
- Cesty v `.env` proto musí platit uvnitř kontejnerů. Při použití Dockeru nechte `FFMPEG_PATH` a `FFPROBE_PATH` na výchozích hodnotách.
- Při vypínání worker nejdřív dokončí rozpracovaný render, takže `docker compose down` může trvat až dvě minuty.
- `compose.yaml` v kořeni jen načítá `infra/docker-compose.yml`. Bez něj použijte ekvivalentní příkaz:

```bash
docker compose --project-directory . -f infra/docker-compose.yml up --build
```

## Lokální vývoj

Předpoklady:

- Node.js 22.18 nebo novější (doporučená je verze 24, viz `.nvmrc`)
- pnpm 12 (přesnou verzi určuje pole `packageManager` v `package.json`)
- FFmpeg 6 nebo novější, s `ffmpeg` a `ffprobe` v `PATH`, nebo s cestami k binárkám v proměnných `FFMPEG_PATH` / `FFPROBE_PATH`
- dostupné PostgreSQL a Redis (výchozí hodnoty v `.env.example` počítají s oběma na `localhost`)

```bash
cp .env.example .env
pnpm install
pnpm db:migrate
pnpm dev
```

`pnpm dev` spustí web i worker najednou. Otevřete <http://localhost:3000>.

- `.env` se čte z kořene repozitáře. Proměnné, které už jsou v prostředí nastavené, mají přednost.
- `pnpm install` zároveň vygeneruje Prisma klienta. Po změně Prisma schématu spusťte `pnpm db:generate`.
- `pnpm db:migrate` aplikuje existující migrace. Novou vytvoříte příkazem `pnpm db:migrate:dev`.
- S výchozím `STORAGE_DIR=./data` se videa ukládají do `data/videos/` v kořeni repozitáře (Git tuto složku ignoruje).

Instalace nástrojů:

```bash
npm install --global pnpm@12        # pnpm
winget install Gyan.FFmpeg          # FFmpeg ve Windows
sudo apt-get install ffmpeg         # FFmpeg v Debianu / Ubuntu
```

Compose stack porty PostgreSQL a Redisu nezveřejňuje, takže jako databáze pro lokální vývoj neposlouží. Pokud nemáte nainstalované ani jedno, stačí dva jednorázové kontejnery, které odpovídají `.env.example`:

```bash
docker run --detach --name loopsmith-postgres --publish 5432:5432 --env POSTGRES_USER=loopsmith --env POSTGRES_PASSWORD=loopsmith --env POSTGRES_DB=loopsmith postgres:17-alpine
docker run --detach --name loopsmith-redis --publish 6379:6379 redis:7-alpine
```

## Demo režim a skuteční poskytovatelé

I úplně bez API klíčů všechno funguje od začátku do konce a vznikne skutečné MP4 1080x1920 se zástupným obsahem: scénář ze šablony, ticho místo namluvení (text nesou titulky), gradientová pozadí a syntetizovaná ambientní hudba.

Každá externí služba je schovaná za rozhraním v `packages/shared` a každé rozhraní má skutečnou implementaci i záložní variantu bez klíče:

| Část      | Rozhraní        | Skutečná implementace                  | Zapíná ji            | Záložní varianta (demo režim)   |
| --------- | --------------- | -------------------------------------- | -------------------- | ------------------------------- |
| Scénář    | `LlmProvider`   | Chat completions kompatibilní s OpenAI | `LLM_API_KEY`        | Mock scénář ze šablony          |
| Namluvení | `TtsProvider`   | ElevenLabs                             | `ELEVENLABS_API_KEY` | Tichý WAV                       |
| Obrázky   | `ImageProvider` | Pexels                                 | `PEXELS_API_KEY`     | Lokálně generovaný gradient PNG |

Jak se poskytovatel vybírá:

- `LLM_PROVIDER`, `TTS_PROVIDER` a `IMAGE_PROVIDER` mají výchozí hodnotu `auto`: skutečný poskytovatel se použije jen tehdy, když je nastavený jeho API klíč.
- Výslovně zadaná záložní hodnota (`mock`, `silent`, `gradient`) vynutí záložní variantu, i když klíč nastavený je.
- Výslovně zadaný skutečný poskytovatel (`openai`, `elevenlabs`, `pexels`) bez klíče aplikaci neshodí: LoopSmith přejde na záložní variantu a zapíše do logu varování.
- Jediná výjimka: `LLM_PROVIDER=openai` s `LLM_BASE_URL` směřující jinam než na oficiální endpoint OpenAI a bez klíče se bere jako server bez klíče, například Ollama nebo LM Studio, a volá se bez klíče.
- Všichni tři poskytovatelé jsou na sobě nezávislí, takže je lze kombinovat, například skutečné LLM s tichým zvukem a gradienty.

Každá úloha si v poli `providers` pamatuje, které implementace ji vyrobily, v demo režimu například `{"llm":"mock","tts":"silent","images":"gradient"}`.

### Zapnutí skutečných poskytovatelů

Zkopírujte `.env.example` do `.env` a doplňte klíče, které máte:

```env
LLM_API_KEY=your-openai-compatible-key
ELEVENLABS_API_KEY=your-elevenlabs-key
PEXELS_API_KEY=your-pexels-key
```

Potom restartujte stack (`docker compose up --build`), případně `pnpm dev`.

Lokální server kompatibilní s OpenAI klíč nepotřebuje:

```env
LLM_PROVIDER=openai
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3
```

Když LoopSmith běží v Dockeru, znamená `localhost` samotný kontejner. Nasměrujte proto `LLM_BASE_URL` na adresu, na kterou kontejner workeru dosáhne (v Docker Desktopu `http://host.docker.internal:11434/v1`).

Hudba na pozadí poskytovatelem není: do `BACKGROUND_MUSIC_PATH` nastavte vlastní skladbu, jinak se syntetizuje ambientní podkres. Soubor musí být čitelný pro proces workeru: relativní cesty se vztahují ke kořeni repozitáře a v Dockeru to musí být cesta uvnitř kontejneru workeru. Pokud soubor neexistuje, worker zapíše do logu varování a použije podkres.

### CLI demo

Nejrychlejší cesta k videu bez Dockeru. Nepotřebuje PostgreSQL ani Redis, jen FFmpeg:

```bash
pnpm install
pnpm demo --topic "How volcanoes work" --language en
```

`--style` je nepovinný. Příkaz vypíše cestu k vygenerovanému MP4.

## Proměnné prostředí

Konfigurace se bere z proměnných prostředí. Pro Docker i lokální vývoj je zapište do `.env` v kořeni repozitáře; šablonou je `.env.example`. Všechno je nepovinné kromě `DATABASE_URL`.

| Proměnná                | Výchozí hodnota                                             | Popis                                                                                                                                                   |
| ----------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | `postgresql://loopsmith:loopsmith@localhost:5432/loopsmith` | Připojovací řetězec k PostgreSQL. Vyžaduje ho web i worker; `pnpm demo` ho nepotřebuje.                                                                 |
| `REDIS_URL`             | `redis://localhost:6379`                                    | Redis pro frontu BullMQ (`redis://` nebo `rediss://`).                                                                                                  |
| `STORAGE_DIR`           | `./data`                                                    | Hotová videa a dočasné soubory úloh. Web a worker ho musí sdílet; relativní cesta se vztahuje ke kořeni repozitáře.                                     |
| `POSTGRES_USER`         | `loopsmith`                                                 | Jen Docker Compose: uživatel přibaleného kontejneru `postgres`. Přihlašovací údaje pouze pro lokální použití.                                           |
| `POSTGRES_PASSWORD`     | `loopsmith`                                                 | Jen Docker Compose: heslo tohoto uživatele.                                                                                                             |
| `POSTGRES_DB`           | `loopsmith`                                                 | Jen Docker Compose: název databáze.                                                                                                                     |
| `WEB_PORT`              | `3000`                                                      | Jen Docker Compose: port na hostiteli, na kterém je webové UI dostupné.                                                                                 |
| `LLM_PROVIDER`          | `auto`                                                      | Poskytovatel scénáře: `auto`, `openai` nebo `mock`. `auto` použije API kompatibilní s OpenAI, pokud je nastavený `LLM_API_KEY`, jinak mock.             |
| `LLM_API_KEY`           | _(prázdné)_                                                 | API klíč k endpointu kompatibilnímu s OpenAI.                                                                                                           |
| `LLM_BASE_URL`          | `https://api.openai.com/v1`                                 | Libovolný endpoint kompatibilní s OpenAI (OpenAI, Azure OpenAI, Ollama, LM Studio, ...).                                                                |
| `LLM_MODEL`             | `gpt-4o-mini`                                               | Model, který píše scénář.                                                                                                                               |
| `TTS_PROVIDER`          | `auto`                                                      | Poskytovatel namluvení: `auto`, `elevenlabs` nebo `silent`. `auto` použije ElevenLabs, pokud je nastavený `ELEVENLABS_API_KEY`, jinak tichý zvuk.       |
| `ELEVENLABS_API_KEY`    | _(prázdné)_                                                 | API klíč ElevenLabs.                                                                                                                                    |
| `ELEVENLABS_VOICE_ID`   | `21m00Tcm4TlvDq8ikWAM`                                      | Hlas ElevenLabs použitý pro namluvení.                                                                                                                  |
| `ELEVENLABS_MODEL_ID`   | `eleven_multilingual_v2`                                    | Řečový model ElevenLabs.                                                                                                                                |
| `IMAGE_PROVIDER`        | `auto`                                                      | Poskytovatel obrázků: `auto`, `pexels` nebo `gradient`. `auto` použije Pexels, pokud je nastavený `PEXELS_API_KEY`, jinak lokálně generované gradienty. |
| `PEXELS_API_KEY`        | _(prázdné)_                                                 | API klíč Pexels.                                                                                                                                        |
| `FFMPEG_PATH`           | `ffmpeg`                                                    | Binárka FFmpeg, kterou používá worker; výchozí hodnota předpokládá, že je v `PATH`.                                                                     |
| `FFPROBE_PATH`          | `ffprobe`                                                   | Binárka ffprobe, kterou používá worker; výchozí hodnota předpokládá, že je v `PATH`.                                                                    |
| `BACKGROUND_MUSIC_PATH` | _(prázdné)_                                                 | Nepovinná hudba na pozadí (mp3, wav, m4a). Prázdná hodnota znamená, že se syntetizuje jemný ambientní podkres.                                          |
| `MUSIC_VOLUME`          | `0.12`                                                      | Hlasitost hudby vůči namluvení, od 0 (vypnuto) do 1.                                                                                                    |
| `SUBTITLE_FONT`         | `DejaVu Sans`                                               | Písmo vypálených titulků; musí být nainstalované tam, kde běží worker.                                                                                  |
| `WORKER_CONCURRENCY`    | `1`                                                         | Počet videí, která jeden proces workeru renderuje souběžně (1 až 16).                                                                                   |

- Prázdné hodnoty se berou jako nenastavené, takže prázdné klíče zkopírované z `.env.example` nechávají demo režim zapnutý.
- Neplatné hodnoty (neznámý název poskytovatele, `MUSIC_VOLUME` mimo rozsah 0 až 1, `WORKER_CONCURRENCY` mimo rozsah 1 až 16) skončí chybou `Invalid environment configuration`, která danou proměnnou pojmenuje.
- V Docker Compose se `DATABASE_URL` skládá z hodnot `POSTGRES_*`, `REDIS_URL` míří na službu `redis` a `STORAGE_DIR` je `/data` na svazku `media`.
- Uvnitř `STORAGE_DIR` se hotová videa ukládají jako `videos/<id úlohy>.mp4` a dočasné soubory úloh do `work/<id úlohy>/`.

## HTTP API

API poskytuje webová aplikace pod `/api`. Nemá žádnou autentizaci (viz [Rozhodnutí a výchozí volby](#rozhodnutí-a-výchozí-volby)).

| Metoda | Cesta                   | Popis                                                                                                                                                                     |
| ------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/jobs`             | Vytvoří úlohu z těla ve formátu JSON a zařadí ji do fronty. Odpoví kódem `201` a úlohou.                                                                                  |
| `GET`  | `/api/jobs`             | Seznam posledních úloh.                                                                                                                                                   |
| `GET`  | `/api/jobs/{id}`        | Aktuální stav jedné úlohy.                                                                                                                                                |
| `GET`  | `/api/jobs/{id}/events` | Stream Server-Sent Events dané úlohy. Každý řádek `data:` nese úlohu jako JSON; jako první se pošle aktuální stav a stream skončí, jakmile je úloha dokončená nebo selže. |
| `GET`  | `/api/jobs/{id}/video`  | Vyrenderované MP4. Podporuje HTTP požadavky Range; s `?download=1` se soubor stáhne, místo aby se přehrál.                                                                |
| `GET`  | `/api/health`           | Kontrola stavu, kterou používá health check v Dockeru i smoke test.                                                                                                       |

Tělo požadavku `POST /api/jobs`:

| Pole       | Povinné | Hodnoty                                                                     |
| ---------- | ------- | --------------------------------------------------------------------------- |
| `topic`    | ano     | Text, 3 až 200 znaků                                                        |
| `style`    | ne      | `educational` (výchozí), `storytelling`, `motivational`, `humorous`, `news` |
| `language` | ne      | `en` (výchozí), `cs`, `sk`, `de`, `es`, `fr`, `pl`                          |

```bash
curl -X POST http://localhost:3000/api/jobs \
  -H "Content-Type: application/json" \
  -d '{"topic":"How volcanoes work","style":"educational","language":"en"}'
```

Stejný požadavek v PowerShellu:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/jobs -ContentType 'application/json' -Body '{"topic":"How volcanoes work","style":"educational","language":"en"}'
```

Nová úloha vypadá takto:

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

| Pole                     | Význam                                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `status`, `stage`        | Viz tabulka v části [Architektura](#architektura)                                      |
| `progress`               | 0 až 100                                                                               |
| `script`                 | `title`, `hook`, `points` (3 až 5), `cta` a `keywords`; `null`, dokud scénář nevznikne |
| `providers`              | Implementace použité pro `llm`, `tts` a `images`                                       |
| `durationSec`            | Délka videa v sekundách                                                                |
| `videoUrl`               | Relativní URL souboru MP4; nastaví se, jakmile je úloha `completed`                    |
| `error`                  | Chybová zpráva úlohy ve stavu `failed`                                                 |
| `createdAt`, `updatedAt` | Časové údaje ve formátu ISO 8601                                                       |

Sledování úlohy a stažení výsledku (`<id>` nahraďte ID úlohy):

```bash
curl -N http://localhost:3000/api/jobs/<id>/events
curl -o video.mp4 "http://localhost:3000/api/jobs/<id>/video?download=1"
```

## Skripty

Spouštějí se z kořene repozitáře.

| Příkaz                | Co dělá                                                      |
| --------------------- | ------------------------------------------------------------ |
| `pnpm dev`            | Spustí web a worker ve vývojovém režimu                      |
| `pnpm dev:web`        | Spustí jen web                                               |
| `pnpm dev:worker`     | Spustí jen worker                                            |
| `pnpm build`          | Sestaví všechny balíčky, které mají krok build               |
| `pnpm lint`           | ESLint nad celým repozitářem, žádná varování nejsou povolena |
| `pnpm format`         | Zformátuje vše Prettierem                                    |
| `pnpm format:check`   | Zkontroluje formátování, soubory nemění                      |
| `pnpm typecheck`      | Typová kontrola všech balíčků                                |
| `pnpm test`           | Spustí testy Vitest ve všech balíčcích                       |
| `pnpm db:generate`    | Vygeneruje Prisma klienta                                    |
| `pnpm db:migrate`     | Aplikuje čekající migrace (`prisma migrate deploy`)          |
| `pnpm db:migrate:dev` | Vytvoří a aplikuje migraci při vývoji (`prisma migrate dev`) |
| `pnpm demo`           | CLI demo bez klíčů, viz [CLI demo](#cli-demo)                |
| `pnpm docker:up`      | `docker compose up --build`                                  |
| `pnpm docker:down`    | `docker compose down`                                        |

Smoke test je obyčejný skript pro Node.js bez závislostí: `node scripts/e2e-demo.mjs`.

## Testy a CI

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test` spouští Vitest. Testy pokrývají parser scénáře, konfiguraci, sestavení příkazu FFmpeg, titulky ASS, poskytovatele a pipeline. Nepotřebují databázi ani Redis. Integrační test renderu v `packages/video` běží jen tehdy, když je k dispozici FFmpeg. Testy jednoho balíčku spustíte takto:

```bash
pnpm --filter @loopsmith/shared test
```

Smoke test proti běžícímu stacku:

```bash
docker compose up --build --detach
node scripts/e2e-demo.mjs
```

Skript počká na `/api/health`, vytvoří úlohu, počká na její dokončení, ověří stream SSE a požadavek Range a stáhne video. Do `e2e-output/` uloží `demo.mp4` a `job.json`. Cíl a výstupní adresář mění proměnné `LOOPSMITH_URL` (výchozí `http://localhost:3000`) a `E2E_OUTPUT_DIR` (výchozí `./e2e-output`).

GitHub Actions (`.github/workflows/ci.yml`) běží při každém pushi do `main` a u každého pull requestu:

| Job                                   | Co dělá                                                                                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lint, typecheck, test, build          | Nainstaluje FFmpeg a písma DejaVu a pak na verzi Node.js z `.nvmrc` spustí `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` a `pnpm build`.               |
| Docker Compose end-to-end (demo mode) | Spustí stack, přes `scripts/e2e-demo.mjs` vyrenderuje demo video, pomocí ffprobe ověří, že jde o H.264 1080x1920 se zvukem AAC, a nahraje ho jako artefakt `demo-video`. |

## Rozhodnutí a výchozí volby

Zadání projektu říkalo: kde něco není jasné, zvol rozumnou výchozí variantu a poznamenej ji sem.

1. **Aktuální stabilní verze.** Zadání vyžadovalo jen Next.js 14+; projekt používá Next.js 16, React 19, Prisma 7, Tailwind CSS 4, Zod 4 a BullMQ 6.
2. **Jeden balíček navíc.** `packages/db` je nad rámec požadované struktury; díky němu sdílejí web i worker jedno Prisma schéma a jednoho klienta.
3. **Umístění souboru Compose.** `docker-compose.yml` je podle zadání v `infra/`; drobný `compose.yaml` v kořeni ho jen načítá, takže z kořene repozitáře funguje obyčejné `docker compose up`.
4. **Živý stav.** Stav úlohy se posílá přes SSE (server se pro každý otevřený stream jednou za sekundu dotáže databáze), záložně se dotazuje klient sám (polling).
5. **Úložiště.** Videa se ukládají na lokální disk (`STORAGE_DIR`, sdílený svazek Dockeru). Objektové úložiště zatím chybí.
6. **Chování při chybách.** Selže-li poskytovatel obrázků, dostane daná scéna gradient. Chyba LLM, TTS nebo renderu ukončí úlohu jako neúspěšnou po 2 pokusech.
7. **Hudba.** Použije se `BACKGROUND_MUSIC_PATH`, pokud je nastavená; jinak se syntetizuje ambientní podkres, takže repozitář neobsahuje žádnou hudbu chráněnou autorským právem.
8. **Písmo titulků.** DejaVu Sans; je nainstalované v obrazu workeru a dá se změnit proměnnou `SUBTITLE_FONT`.
9. **Formát videa.** 1080x1920, 30 fps, H.264 + AAC, jedna scéna na každý úsek scénáře.
10. **Model LLM.** Výchozí je `gpt-4o-mini`; pro libovolný endpoint kompatibilní s OpenAI změňte `LLM_MODEL` a `LLM_BASE_URL`.
11. **Jazyky.** UI je v angličtině; dokumentace je anglicky a česky.
12. **Zabezpečení.** Autentizace ani omezení počtu požadavků (rate limiting) zatím nejsou. Instanci v této podobě nevystavujte do veřejného internetu.
13. **Dodavatelský řetězec.** V pnpm 12 smějí instalační skripty spouštět jen výslovně povolené závislosti (`allowBuilds` v `pnpm-workspace.yaml`).

## Řešení potíží

### FFmpeg nebyl nalezen

Worker nebo `pnpm demo` hlásí, že nedokáže spustit `ffmpeg` nebo `ffprobe`. Ověřte, že jsou oba v `PATH`:

```bash
ffmpeg -version
ffprobe -version
```

Nainstalujte FFmpeg (ve Windows `winget install Gyan.FFmpeg` a pak otevřete nový terminál), nebo cestu k binárkám nastavte v `.env`:

```env
FFMPEG_PATH=C:/ffmpeg/bin/ffmpeg.exe
FFPROBE_PATH=C:/ffmpeg/bin/ffprobe.exe
```

K vypálení titulků je potřeba sestavení FFmpegu s knihovnou libass. V Dockeru není třeba nic instalovat: obraz workeru už FFmpeg obsahuje.

### Port 3000 je obsazený

V Dockeru nastavte v `.env` jiný port na hostiteli, stack spusťte znovu a otevřete <http://localhost:3001>:

```env
WEB_PORT=3001
```

`WEB_PORT` mění jen port, který zveřejňuje Docker Compose. U `pnpm dev` nastavte místo toho v shellu proměnnou `PORT` (standardní chování Next.js).

### Úlohy zůstávají ve stavu `queued`

Worker neběží, nebo se nedostane k frontě. Pokud skončil, v jeho logu najdete důvod, například neplatnou konfiguraci nebo chybějící FFmpeg.

```bash
docker compose ps
docker compose logs worker
docker compose logs migrate
```

V Dockeru worker startuje až poté, co úspěšně doběhne `migrate` a služba `redis` projde kontrolou stavu. Lokálně samotný `pnpm dev:web` úlohy nezpracovává: spusťte `pnpm dev`, nebo ve druhém terminálu `pnpm dev:worker`. Web i worker musí používat stejné `REDIS_URL` a `DATABASE_URL`.

### Titulky mají jiné písmo nebo v nich chybí znaky

Písmo uvedené v `SUBTITLE_FONT` musí být nainstalované tam, kde běží worker. Obraz workeru obsahuje DejaVu Sans; na vlastním počítači si ho doinstalujte (Debian / Ubuntu: `sudo apt-get install fonts-dejavu-core`), nebo zvolte písmo, které už máte:

```env
SUBTITLE_FONT=Arial
```

### Windows PowerShell blokuje `pnpm.ps1`

Pokud PowerShell hlásí, že `pnpm.ps1` nelze načíst, protože je v systému zakázáno spouštění skriptů, volejte místo něj `pnpm.cmd` (nebo použijte `cmd.exe` či Git Bash):

```powershell
pnpm.cmd install
pnpm.cmd dev
```

## Plány do budoucna

- Autentizace a omezení počtu požadavků (rate limiting)
- Objektové úložiště kompatibilní s S3
- Další poskytovatelé TTS, LLM, obrázků a videa
- Časování titulků po jednotlivých slovech
- Uvedení autorů fotografií z Pexels uložené u úlohy a zobrazené v UI
- Šablony a branding
- Plánované publikování
- Rušení úloh a úklid po nich
- Lokalizace (i18n) uživatelského rozhraní

## Jak přispět

Issues i pull requesty jsou vítány.

1. Každou změnu držte úzce zaměřenou.
2. Před pushem spusťte kontroly:

   ```bash
   pnpm lint
   pnpm format:check
   pnpm typecheck
   pnpm test
   ```

3. Zprávy commitů pište podle [Conventional Commits](https://www.conventionalcommits.org/), například `feat(worker): add job cancellation` nebo `fix(web): reject an empty topic`.
4. Otevřete pull request do větve `main`. CI spustí stejné kontroly znovu, spolu s buildem a end-to-end jobem v Docker Compose.

## Licence

[MIT](LICENSE) © 2026 Kristína Suvákova
