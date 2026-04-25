#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { parseCsv } from "./csv.ts";
import { loadConfig } from "./config.ts";
import { getAccessToken, getClientCredentialsToken } from "./auth.ts";
import { SpotifyClient, type MatchedTrack, type UnmatchedTrack } from "./spotify.ts";

const USAGE = `playlist-builder — create a Spotify playlist from a CSV file

Usage:
  playlist-builder --file <path> --name <playlist> [--visibility public|private] [--config <path>]

Options:
  -f, --file <path>            Source CSV file (columns: Title, Artist, [Album], [Year])
  -n, --name <name>            Playlist name to create on Spotify
  -v, --visibility <vis>       Playlist visibility: public | private (default: private)
  -c, --config <path>          Path to a JSON config file with Spotify credentials
  -d, --description <text>     Optional playlist description
      --search-delay-ms <ms>   Delay between Spotify search calls (default: 250).
                               Lower values import faster but risk 429 rate limits;
                               raise this if you see "rate-limited by Spotify" lines.
      --dry-run                Search for tracks and print a match report without
                               creating a playlist. Skips the OAuth flow and uses
                               client credentials, so no browser login is needed.
  -h, --help                   Show this help message

Authentication:
  Provide SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET via environment variables or
  in a JSON config file ({"clientId": "...", "clientSecret": "..."}). On first run,
  a browser-based OAuth flow caches a refresh token at ~/.config/playlist-builder/tokens.json.
`;

interface CliArgs {
  file: string;
  name: string;
  visibility: "public" | "private";
  config?: string;
  description?: string;
  dryRun: boolean;
  searchDelayMs: number;
}

const DEFAULT_SEARCH_DELAY_MS = 250;

function parseCliArgs(): CliArgs {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      file: { type: "string", short: "f" },
      name: { type: "string", short: "n" },
      visibility: { type: "string", short: "v" },
      config: { type: "string", short: "c" },
      description: { type: "string", short: "d" },
      "search-delay-ms": { type: "string" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: false,
    strict: true,
  });

  if (values.help) {
    console.log(USAGE);
    process.exit(0);
  }

  const dryRun = values["dry-run"] ?? false;

  if (!values.file) fatal("Missing required option --file");
  if (!values.name && !dryRun) fatal("Missing required option --name");

  const visibility = (values.visibility ?? "private").toLowerCase();
  if (visibility !== "public" && visibility !== "private") {
    fatal(`Invalid --visibility "${values.visibility}". Use "public" or "private".`);
  }

  const rawDelay = values["search-delay-ms"];
  let searchDelayMs = DEFAULT_SEARCH_DELAY_MS;
  if (rawDelay !== undefined) {
    const parsed = Number(rawDelay);
    if (!Number.isFinite(parsed) || parsed < 0 || !Number.isInteger(parsed)) {
      fatal(`Invalid --search-delay-ms "${rawDelay}". Must be a non-negative integer.`);
    }
    searchDelayMs = parsed;
  }

  return {
    file: values.file!,
    name: values.name ?? "",
    visibility: visibility as "public" | "private",
    config: values.config,
    description: values.description,
    dryRun,
    searchDelayMs,
  };
}

function fatal(msg: string): never {
  console.error(`error: ${msg}`);
  console.error("Run with --help for usage.");
  process.exit(2);
}

async function main(): Promise<void> {
  const args = parseCliArgs();

  const csvFile = Bun.file(args.file);
  if (!(await csvFile.exists())) fatal(`CSV file not found: ${args.file}`);

  const csvText = await csvFile.text();
  const tracks = parseCsv(csvText);
  if (tracks.length === 0) fatal("No tracks found in CSV");
  console.log(`Loaded ${tracks.length} track(s) from ${args.file}`);

  const config = await loadConfig(args.config);
  const accessToken = args.dryRun
    ? await getClientCredentialsToken(config)
    : await getAccessToken(config);
  const client = new SpotifyClient(accessToken);

  if (args.dryRun) {
    console.log("Dry run: searching tracks only, no playlist will be created.");
  } else {
    const user = await client.getCurrentUser();
    console.log(`Authenticated as ${user.display_name ?? user.id}`);
  }

  const matched: MatchedTrack[] = [];
  const unmatched: UnmatchedTrack[] = [];

  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
    const label = `[${i + 1}/${tracks.length}] ${track.artist} — ${track.title}`;
    try {
      const result = await client.searchTrack(track);
      if (!result) {
        console.log(`  miss   ${label}`);
        unmatched.push({ query: track, reason: "no results" });
      } else {
        const found = `${result.artists.map((a) => a.name).join(", ")} — ${result.name}`;
        console.log(`  ok     ${label}  →  ${found}`);
        matched.push({ query: track, match: result });
      }
    } catch (err) {
      console.log(`  error  ${label}: ${(err as Error).message}`);
      unmatched.push({ query: track, reason: (err as Error).message });
    }
    if (i < tracks.length - 1 && args.searchDelayMs > 0) {
      await Bun.sleep(args.searchDelayMs);
    }
  }

  if (args.dryRun) {
    console.log(`\nDry run complete.`);
    console.log(`  matched:   ${matched.length}`);
    console.log(`  unmatched: ${unmatched.length}`);
    if (unmatched.length > 0) {
      console.log("\nUnmatched tracks:");
      for (const u of unmatched) {
        console.log(`  - ${u.query.artist} — ${u.query.title}  (${u.reason})`);
      }
    }
    return;
  }

  if (matched.length === 0) {
    fatal("No tracks matched on Spotify; aborting before creating an empty playlist.");
  }

  console.log(
    `\nCreating ${args.visibility} playlist "${args.name}" with ${matched.length} track(s)...`,
  );
  const playlist = await client.createPlaylist(
    args.name,
    args.visibility,
    args.description,
  );
  await client.addTracks(
    playlist.id,
    matched.map((m) => m.match.uri),
  );

  console.log(`\nDone. Playlist: ${playlist.external_urls.spotify}`);
  console.log(`  matched:   ${matched.length}`);
  console.log(`  unmatched: ${unmatched.length}`);
  if (unmatched.length > 0) {
    console.log("\nUnmatched tracks:");
    for (const u of unmatched) {
      console.log(`  - ${u.query.artist} — ${u.query.title}  (${u.reason})`);
    }
  }
}

main().catch((err: Error) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
