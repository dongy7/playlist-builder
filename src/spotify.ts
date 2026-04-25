import type { Track } from "./csv.ts";

const API_BASE = "https://api.spotify.com/v1";

interface SpotifyUser {
  id: string;
  display_name?: string;
}

interface SpotifyTrack {
  uri: string;
  name: string;
  artists: { name: string }[];
  album: { name: string; release_date?: string };
}

interface SearchResponse {
  tracks: { items: SpotifyTrack[] };
}

interface PlaylistResponse {
  id: string;
  external_urls: { spotify: string };
}

export interface MatchedTrack {
  query: Track;
  match: SpotifyTrack;
}

export interface UnmatchedTrack {
  query: Track;
  reason: string;
}

export class SpotifyClient {
  constructor(private readonly accessToken: string) {}

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
    const MAX_TOTAL_BACKOFF_MS = 5 * 60_000;
    let totalBackoffMs = 0;
    while (true) {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });

      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("Retry-After") ?? "1");
        const waitMs = Math.max(retryAfter * 1000, 1000);
        if (totalBackoffMs + waitMs > MAX_TOTAL_BACKOFF_MS) {
          throw new Error(
            `Spotify ${method} ${path} rate-limited; cumulative backoff would exceed ${MAX_TOTAL_BACKOFF_MS / 1000}s`,
          );
        }
        console.log(
          `  rate-limited by Spotify, waiting ${waitMs / 1000}s before retry (cumulative: ${(totalBackoffMs + waitMs) / 1000}s)`,
        );
        await sleep(waitMs);
        totalBackoffMs += waitMs;
        continue;
      }
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Spotify ${method} ${path} failed (${res.status}): ${text}`);
      }
      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    }
  }

  getCurrentUser(): Promise<SpotifyUser> {
    return this.request<SpotifyUser>("GET", "/me");
  }

  async searchTrack(track: Track): Promise<SpotifyTrack | null> {
    const query = buildSearchQuery(track);
    const params = new URLSearchParams({ q: query, type: "track", limit: "1" });
    const res = await this.request<SearchResponse>("GET", `/search?${params}`);
    return res.tracks.items[0] ?? null;
  }

  async createPlaylist(
    userId: string,
    name: string,
    visibility: "public" | "private",
    description?: string,
  ): Promise<PlaylistResponse> {
    try {
      return await this.request<PlaylistResponse>("POST", `/users/${userId}/playlists`, {
        name,
        public: visibility === "public",
        description: description ?? "",
      });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.includes("(403)")) {
        throw new Error(
          `${msg}\n\n` +
            `403 on createPlaylist usually means one of:\n` +
            `  1. Your Spotify app is in Development Mode and your account is not in the\n` +
            `     User Management list. Add it at https://developer.spotify.com/dashboard\n` +
            `     under your app -> User Management.\n` +
            `  2. The access token does not include "playlist-modify-private" /\n` +
            `     "playlist-modify-public" scope. Delete\n` +
            `     ~/.config/playlist-builder/tokens.json and re-run to re-authorize.`,
        );
      }
      throw err;
    }
  }

  async addTracks(playlistId: string, uris: string[]): Promise<void> {
    for (let i = 0; i < uris.length; i += 100) {
      const chunk = uris.slice(i, i + 100);
      await this.request("POST", `/playlists/${playlistId}/tracks`, { uris: chunk });
    }
  }
}

function buildSearchQuery(track: Track): string {
  const cleanedTitle = stripParenthetical(track.title);
  const parts = [`track:${quote(cleanedTitle)}`, `artist:${quote(track.artist)}`];
  return parts.join(" ");
}

function stripParenthetical(title: string): string {
  return title.replace(/\s*[\(\[][^)\]]*[\)\]]\s*/g, " ").trim() || title;
}

function quote(s: string): string {
  return `"${s.replace(/"/g, "")}"`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
