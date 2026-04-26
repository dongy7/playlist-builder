# playlist-builder

A small CLI for creating a Spotify playlist from a CSV file. Built with TypeScript on the [Bun](https://bun.sh) runtime.

## Requirements

- [Bun](https://bun.sh) 1.0+ — runs `src/index.ts` directly and provides `Bun.file`, `Bun.sleep`, and `.env` loading.
- A Spotify Developer app for the Client ID and Secret (see [Spotify credentials](#spotify-credentials)).

The CLI has no runtime npm dependencies — it relies on Bun's built-ins and the global `fetch` API. The only `devDependencies` are `typescript` and `@types/bun` for type checking.

## Install

```bash
bun install
```

## CSV format

Two CSV layouts are supported. The format is detected from the header row.

### Popular music

The header must include `Title` and `Artist`. `Album` and `Year` are optional and ignored at search time. Fields may be quoted; standard RFC-4180 quoting (`""` for an embedded quote) is supported.

```csv
"Title","Artist","Album","Year"
"Hey Jude","The Beatles","Hey Jude","1968"
"Bohemian Rhapsody","Queen","A Night at the Opera","1975"
"Billie Jean","Michael Jackson","Thriller","1982"
"Smells Like Teen Spirit","Nirvana","Nevermind","1991"
```

### Classical music

If the header contains `Composer`, `Work`, `Movement`, and `Performer`, the row is treated as a classical track. The CLI builds a movement-aware query against Spotify and prefers results that match the movement marker (e.g., `II.`) and the work's catalog number (BWV/Op./K./S./Hob.).

```csv
"Composer","Work","Movement","Performer"
"Beethoven","Piano Concerto No. 5 in E-flat Major, Op. 73, 'Emperor'","I. Allegro","Krystian Zimerman"
"Beethoven","Piano Concerto No. 5 in E-flat Major, Op. 73, 'Emperor'","II. Adagio un poco mosso","Krystian Zimerman"
"Beethoven","Piano Concerto No. 5 in E-flat Major, Op. 73, 'Emperor'","III. Rondo: Allegro","Krystian Zimerman"
"Mozart","Piano Concerto No. 21 in C Major, K. 467, 'Elvira Madigan'","II. Andante","Mitsuko Uchida"
```

## Spotify credentials

1. Create an app at <https://developer.spotify.com/dashboard>.
2. In the app's settings, add a redirect URI: `http://127.0.0.1:8888/callback` (or set your own and pass it via `SPOTIFY_REDIRECT_URI`).
3. Copy the **Client ID** and **Client Secret**.

You can supply credentials in two ways.

### Option A: environment variables

```bash
export SPOTIFY_CLIENT_ID=...
export SPOTIFY_CLIENT_SECRET=...
# Optional — skips the browser flow if you already have a refresh token:
export SPOTIFY_REFRESH_TOKEN=...
# Optional — defaults to http://127.0.0.1:8888/callback
export SPOTIFY_REDIRECT_URI=...
```

A `.env.example` is included; copy it to `.env` and load it however you prefer (Bun loads `.env` automatically).

### Option B: JSON config file

By default the CLI looks for `~/.config/playlist-builder/config.json` and `./playlist-builder.json`. You can also pass an explicit path with `--config`.

```json
{
  "clientId": "...",
  "clientSecret": "...",
  "redirectUri": "http://127.0.0.1:8888/callback"
}
```

Environment variables take priority over the config file.

### First-run OAuth

If no refresh token is available, the CLI starts a local HTTP server on the redirect URI and prints an authorization URL. Open it in a browser, approve the requested scopes (`playlist-modify-private`, `playlist-modify-public`), and Spotify will redirect back to the local server. The refresh token is cached at `~/.config/playlist-builder/tokens.json` for subsequent runs. If the cached token is ever revoked, delete that file and re-run.

## Usage

```bash
bun run src/index.ts --file playlist.csv --name "Classic Rock"
```

Options:

| Flag | Description | Default |
|---|---|---|
| `-f, --file <path>` | Source CSV file (required) | — |
| `-n, --name <name>` | Playlist name (required unless `--dry-run`) | — |
| `-v, --visibility <vis>` | `public` or `private` | `private` |
| `-c, --config <path>` | Path to a JSON config file | — |
| `-d, --description <text>` | Playlist description | — |
| `--search-delay-ms <ms>` | Delay between Spotify search calls. Lower values import faster but risk 429 rate limits; raise this if you see `rate-limited by Spotify` lines. | `250` |
| `--dry-run` | Search only; print match report and exit. Skips OAuth — uses client credentials. | `false` |
| `-h, --help` | Show usage | — |

Examples:

```bash
# Private playlist
bun run src/index.ts -f playlist.csv -n "Classic Rock"

# Public playlist with a description
bun run src/index.ts -f playlist.csv -n "Classic Rock" -v public -d "From the CSV"

# Classical playlist (composer/work/movement/performer columns)
bun run src/index.ts -f piano.csv -n "Piano Concertos"

# Use a specific config file
bun run src/index.ts -f playlist.csv -n "Classic Rock" -c ./creds.json

# Dry run — no browser login required, just check which tracks match
bun run src/index.ts -f playlist.csv --dry-run

# Slower import to avoid rate limits on large CSVs
bun run src/index.ts -f playlist.csv -n "Classic Rock" --search-delay-ms 500
```

## How it works

1. Parses the CSV and detects whether it's a popular or classical track list from the header.
2. Loads credentials and either uses a cached refresh token or runs the OAuth flow (skipped under `--dry-run`).
3. Looks up each track via `GET /v1/search?type=track`:
   - **Popular:** `track:"…" artist:"…"` and takes the top result.
   - **Classical:** queries by work + movement + primary performer, then scores the top 10 results by movement marker (Roman numeral) and catalog number to pick the best match.
4. Pauses between searches by `--search-delay-ms` to stay under Spotify's rate limit. If a 429 still comes back, the CLI waits out the `Retry-After` header and continues automatically.
5. Creates the playlist (`POST /v1/me/playlists`) and adds the matched track URIs in batches of 100 (`POST /v1/playlists/{id}/items`).

Tracks that don't match are listed at the end so you can fix the CSV and re-run.
