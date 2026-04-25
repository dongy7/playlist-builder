import { saveRefreshToken, type AppConfig } from "./config.ts";

const SCOPES = ["playlist-modify-private", "playlist-modify-public"];
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const AUTH_URL = "https://accounts.spotify.com/authorize";

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope?: string;
}

export async function getAccessToken(config: AppConfig): Promise<string> {
  if (config.refreshToken) {
    return await refreshAccessToken(config, config.refreshToken);
  }
  const refreshToken = await runOAuthFlow(config);
  await saveRefreshToken(refreshToken);
  config.refreshToken = refreshToken;
  return await refreshAccessToken(config, refreshToken);
}

export async function getClientCredentialsToken(config: AppConfig): Promise<string> {
  const body = new URLSearchParams({ grant_type: "client_credentials" });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${config.clientId}:${config.clientSecret}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Client-credentials token request failed (${res.status}): ${text}`);
  }
  const data = (await res.json()) as TokenResponse;
  return data.access_token;
}

async function refreshAccessToken(config: AppConfig, refreshToken: string): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${config.clientId}:${config.clientSecret}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `Failed to refresh access token (${res.status}): ${text}. ` +
        `If your refresh token was revoked, delete ~/.config/playlist-builder/tokens.json and re-run.`,
    );
  }
  const data = (await res.json()) as TokenResponse;
  if (data.refresh_token && data.refresh_token !== refreshToken) {
    await saveRefreshToken(data.refresh_token);
  }
  warnIfMissingScopes(data.scope);
  return data.access_token;
}

function warnIfMissingScopes(granted: string | undefined): void {
  const scopes = new Set((granted ?? "").split(/\s+/).filter(Boolean));
  console.log(`Token scopes: ${[...scopes].join(", ") || "(none reported)"}`);
  for (const required of SCOPES) {
    if (!scopes.has(required)) {
      console.warn(
        `warning: token is missing required scope "${required}". ` +
          `Delete ~/.config/playlist-builder/tokens.json and re-authorize to grant it.`,
      );
    }
  }
}

async function runOAuthFlow(config: AppConfig): Promise<string> {
  const url = new URL(config.redirectUri);
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error(
      `redirectUri must point to localhost or 127.0.0.1 for the CLI flow (got ${url.hostname}).`,
    );
  }
  const port = url.port ? Number(url.port) : 8888;
  const callbackPath = url.pathname || "/callback";
  const state = crypto.randomUUID();

  const authorizeUrl = new URL(AUTH_URL);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", config.clientId);
  authorizeUrl.searchParams.set("scope", SCOPES.join(" "));
  authorizeUrl.searchParams.set("redirect_uri", config.redirectUri);
  authorizeUrl.searchParams.set("state", state);

  const { promise, resolve, reject } = Promise.withResolvers<string>();

  const server = Bun.serve({
    port,
    hostname: url.hostname,
    fetch(req) {
      const reqUrl = new URL(req.url);
      if (reqUrl.pathname !== callbackPath) {
        return new Response("Not found", { status: 404 });
      }
      const error = reqUrl.searchParams.get("error");
      if (error) {
        const errorDesc = reqUrl.searchParams.get("error_description");
        const detail = errorDesc ? `${error}: ${errorDesc}` : error;
        reject(new Error(`Spotify authorization failed: ${detail}`));
        return new Response(`Authorization failed: ${detail}. You can close this window.`, {
          status: 400,
        });
      }
      const code = reqUrl.searchParams.get("code");
      const returnedState = reqUrl.searchParams.get("state");
      if (!code) {
        reject(new Error("Missing authorization code in callback"));
        return new Response("Missing code", { status: 400 });
      }
      if (returnedState !== state) {
        reject(new Error("State mismatch in OAuth callback"));
        return new Response("State mismatch", { status: 400 });
      }
      resolve(code);
      return new Response(
        "<html><body><h2>Authorization complete.</h2><p>You can close this tab and return to the terminal.</p></body></html>",
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });

  console.log("\nSpotify authorization required.");
  console.log("Open this URL in your browser to authorize:\n");
  console.log("  " + authorizeUrl.toString() + "\n");
  console.log(`Waiting for the redirect to ${config.redirectUri} ...`);

  let code: string;
  try {
    code = await promise;
  } finally {
    server.stop(true);
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${config.clientId}:${config.clientSecret}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed (${res.status}): ${text}`);
  }
  const data = (await res.json()) as TokenResponse;
  if (!data.refresh_token) {
    throw new Error("Spotify did not return a refresh token");
  }
  return data.refresh_token;
}
