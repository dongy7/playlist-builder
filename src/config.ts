import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";

export interface AppConfig {
  clientId: string;
  clientSecret: string;
  refreshToken?: string;
  redirectUri: string;
}

interface ConfigFile {
  clientId?: string;
  clientSecret?: string;
  refreshToken?: string;
  redirectUri?: string;
}

interface TokenCache {
  refreshToken?: string;
}

const DEFAULT_REDIRECT_URI = "http://127.0.0.1:8888/callback";

export const CONFIG_DIR = join(homedir(), ".config", "playlist-builder");
const TOKEN_CACHE_PATH = join(CONFIG_DIR, "tokens.json");

function nonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export async function loadConfig(configPath?: string): Promise<AppConfig> {
  const fileConfig = await readConfigFile(configPath);
  const tokenCache = await readTokenCache();

  const clientId = nonEmpty(process.env.SPOTIFY_CLIENT_ID) ?? fileConfig.clientId;
  const clientSecret = nonEmpty(process.env.SPOTIFY_CLIENT_SECRET) ?? fileConfig.clientSecret;
  const refreshToken =
    nonEmpty(process.env.SPOTIFY_REFRESH_TOKEN) ??
    fileConfig.refreshToken ??
    tokenCache.refreshToken;
  const redirectUri =
    nonEmpty(process.env.SPOTIFY_REDIRECT_URI) ??
    fileConfig.redirectUri ??
    DEFAULT_REDIRECT_URI;

  if (!clientId || !clientSecret) {
    throw new Error(
      "Missing Spotify credentials. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET " +
        "in the environment, or provide them in a JSON config file via --config.",
    );
  }

  return { clientId, clientSecret, refreshToken, redirectUri };
}

async function readConfigFile(explicitPath?: string): Promise<ConfigFile> {
  const candidates = explicitPath
    ? [explicitPath]
    : [join(CONFIG_DIR, "config.json"), join(process.cwd(), "playlist-builder.json")];

  for (const path of candidates) {
    const file = Bun.file(path);
    if (await file.exists()) {
      try {
        return (await file.json()) as ConfigFile;
      } catch (err) {
        throw new Error(`Failed to parse config file at ${path}: ${(err as Error).message}`);
      }
    }
  }
  if (explicitPath) throw new Error(`Config file not found at ${explicitPath}`);
  return {};
}

async function readTokenCache(): Promise<TokenCache> {
  const file = Bun.file(TOKEN_CACHE_PATH);
  if (!(await file.exists())) return {};
  try {
    return (await file.json()) as TokenCache;
  } catch {
    return {};
  }
}

export async function saveRefreshToken(refreshToken: string): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  const cache: TokenCache = { refreshToken };
  await Bun.write(TOKEN_CACHE_PATH, JSON.stringify(cache, null, 2));
}
