# playlist-builder

A small CLI for creating a Spotify playlist from a CSV file. Built with TypeScript on the [Bun](https://bun.sh) runtime.

## Install

```bash
bun install
```

## CSV format

The CSV must have a header row with at least `Title` and `Artist` columns. `Album` and `Year` are optional and ignored at search time. Fields may be quoted; standard RFC-4180 quoting (`""` for an embedded quote) is supported.

```csv
"Title","Artist","Album","Year"
"Good Day","IU","Real","2010"
"Tonight","BIGBANG","Tonight","2011"
```

See [`playlist.csv`](./playlist.csv) for a full example.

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
bun run src/index.ts --file playlist.csv --name "K-Pop Mix"
```

Options:

| Flag | Description | Default |
|---|---|---|
| `-f, --file <path>` | Source CSV file (required) | — |
| `-n, --name <name>` | Playlist name (required) | — |
| `-v, --visibility <vis>` | `public` or `private` | `private` |
| `-c, --config <path>` | Path to a JSON config file | — |
| `-d, --description <text>` | Playlist description | — |
| `--dry-run` | Search only; print match report and exit. Skips OAuth — uses client credentials. | `false` |
| `-h, --help` | Show usage | — |

Examples:

```bash
# Private playlist
bun run src/index.ts -f playlist.csv -n "K-Pop Mix"

# Public playlist with a description
bun run src/index.ts -f playlist.csv -n "K-Pop Mix" -v public -d "From the CSV"

# Use a specific config file
bun run src/index.ts -f playlist.csv -n "K-Pop Mix" -c ./creds.json

# Dry run — no browser login required, just check which tracks match
bun run src/index.ts -f playlist.csv --dry-run
```

## How it works

1. Parses the CSV.
2. Loads credentials and either uses a cached refresh token or runs the OAuth flow.
3. Looks up each track via `GET /v1/search?type=track&q=track:"…" artist:"…"` and takes the top result.
4. Creates a playlist (`POST /v1/users/{id}/playlists`) and adds the matched track URIs in batches of 100.

Tracks that don't match are listed at the end so you can fix the CSV and re-run.
