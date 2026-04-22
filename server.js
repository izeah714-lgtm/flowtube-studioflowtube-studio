import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const DATA_DIR = join(__dirname, "data");
const AUTOMATIONS_FILE = join(DATA_DIR, "automations.json");
const OAUTH_STATE_FILE = join(DATA_DIR, "oauth-state.json");
const YOUTUBE_AUTH_FILE = join(DATA_DIR, "youtube-auth.json");
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YOUTUBE_CHANNELS_URL = "https://www.googleapis.com/youtube/v3/channels";
const YOUTUBE_UPLOAD_URL = "https://www.googleapis.com/upload/youtube/v3/videos";
const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.upload",
];
const uploadJobs = new Map();

await loadDotEnv(join(__dirname, ".env"));
const PORT = Number(process.env.PORT || 3000);
await ensureDataFile();

const staticFiles = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
]);

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url || "/", `http://${request.headers.host}`);

    if (request.method === "GET" && staticFiles.has(url.pathname)) {
      return serveStatic(response, staticFiles.get(url.pathname));
    }

    if (request.method === "GET" && url.pathname === "/api/status") {
      return sendJson(response, 200, buildStatusResponse());
    }

    if (request.method === "GET" && url.pathname === "/api/channel") {
      const channel = await getChannelStatus();
      return sendJson(response, 200, { channel });
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/publish/")) {
      const jobId = url.pathname.slice("/api/publish/".length);
      const job = uploadJobs.get(jobId);

      if (!job) {
        return sendJson(response, 404, { error: "Upload job not found" });
      }

      return sendJson(response, 200, { job: serializeUploadJob(job) });
    }

    if (request.method === "GET" && url.pathname === "/api/automations") {
      const items = await readAutomations();
      return sendJson(response, 200, { items });
    }

    if (request.method === "GET" && url.pathname === "/auth/google/start") {
      return redirectToGoogle(response);
    }

    if (request.method === "GET" && url.pathname === "/oauth/callback") {
      return handleOAuthCallback(url, response);
    }

    if (request.method === "POST" && url.pathname === "/api/generate") {
      const body = await readJsonBody(request);
      validateGenerationInput(body);

      const plan = await buildPlan(body);
      return sendJson(response, 200, { plan });
    }

    if (request.method === "POST" && url.pathname === "/api/publish") {
      const formData = await readFormData(request);
      const job = await createUploadJob(formData);
      return sendJson(response, 202, { job: serializeUploadJob(job) });
    }

    if (request.method === "POST" && url.pathname === "/api/automations") {
      const body = await readJsonBody(request);
      validateSavedPlan(body);

      const items = await readAutomations();
      items.unshift({
        ...body,
        id: body.id || crypto.randomUUID(),
        createdAt: body.createdAt || new Date().toISOString(),
      });

      await writeAutomations(items.slice(0, 20));
      return sendJson(response, 201, { ok: true });
    }

    sendJson(response, 404, { error: "Route not found" });
  } catch (error) {
    sendJson(response, error.statusCode || 500, {
      error: error.message || "Server error",
    });
  }
});

server.listen(PORT, () => {
  console.log(`FlowTube Studio running at http://localhost:${PORT}`);
});

async function serveStatic(response, filename) {
  const filePath = join(__dirname, filename);
  const content = await readFile(filePath);
  const extension = extname(filename);
  const contentType =
    extension === ".css"
      ? "text/css; charset=utf-8"
      : extension === ".js"
        ? "application/javascript; charset=utf-8"
        : "text/html; charset=utf-8";

  response.writeHead(200, { "Content-Type": contentType });
  response.end(content);
}

async function ensureDataFile() {
  await mkdir(DATA_DIR, { recursive: true });

  try {
    await readFile(AUTOMATIONS_FILE, "utf8");
  } catch {
    await writeFile(AUTOMATIONS_FILE, "[]\n", "utf8");
  }

  try {
    await readFile(OAUTH_STATE_FILE, "utf8");
  } catch {
    await writeFile(OAUTH_STATE_FILE, "{}\n", "utf8");
  }

  try {
    await readFile(YOUTUBE_AUTH_FILE, "utf8");
  } catch {
    await writeFile(YOUTUBE_AUTH_FILE, "{}\n", "utf8");
  }
}

async function readAutomations() {
  const raw = await readFile(AUTOMATIONS_FILE, "utf8");
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeAutomations(items) {
  await writeFile(AUTOMATIONS_FILE, `${JSON.stringify(items, null, 2)}\n`, "utf8");
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  const chunks = [];

  for await (const chunk of request) {
    chunks.push(chunk);
  }

  if (!chunks.length) {
    return {};
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    const error = new Error("Invalid JSON body");
    error.statusCode = 400;
    throw error;
  }
}

async function readFormData(request) {
  const req = new Request(`http://localhost:${PORT}${request.url || "/"}`, {
    method: request.method,
    headers: request.headers,
    body: Readable.toWeb(request),
    duplex: "half",
  });

  return req.formData();
}

function validateGenerationInput(body) {
  if (!body.niche || !body.audience || !body.idea || !body.template) {
    const error = new Error("niche, audience, idea, and template are required");
    error.statusCode = 400;
    throw error;
  }
}

function validateSavedPlan(body) {
  if (!body.title || !body.summary || !Array.isArray(body.pipeline)) {
    const error = new Error("Invalid plan payload");
    error.statusCode = 400;
    throw error;
  }
}

function buildStatusResponse() {
  const openAiReady = Boolean(process.env.OPENAI_API_KEY);
  const youtubeApiReady = Boolean(process.env.YOUTUBE_API_KEY);
  const oauthReady = Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.YOUTUBE_REDIRECT_URI
  );

  const services = [
    {
      id: "openai",
      label: "OpenAI API",
      status: openAiReady ? "connected" : "missing",
      statusLabel: openAiReady ? "Connected" : "Needs setup",
      connected: openAiReady,
      purpose: "Generation",
      summary: openAiReady
        ? "The backend can generate live hooks, scripts, and packaging ideas."
        : "Add an OpenAI API key to unlock live generation on the server.",
      env: ["OPENAI_API_KEY", "OPENAI_MODEL"],
      steps: [
        "Create an API key in OpenAI.",
        "Add it to the server environment or .env file.",
        "Restart the server so the backend picks it up.",
      ],
      links: [
        {
          label: "Developer quickstart",
          url: "https://platform.openai.com/developer-quickstart",
        },
        {
          label: "Create API key",
          url: "https://platform.openai.com/api-keys",
        },
      ],
    },
    {
      id: "youtube-data-api",
      label: "YouTube Data API v3",
      status: youtubeApiReady ? "connected" : "missing",
      statusLabel: youtubeApiReady ? "Connected" : "Needs setup",
      connected: youtubeApiReady,
      purpose: "Channel data",
      summary: youtubeApiReady
        ? "The backend has a YouTube API key configured for channel and metadata features."
        : "Add a YouTube API key for channel reads, metadata, and future publishing features.",
      env: ["YOUTUBE_API_KEY"],
      steps: [
        "Create a Google Cloud project for the app.",
        "Enable YouTube Data API v3.",
        "Create an API key for server-side reads and metadata work.",
      ],
      links: [
        {
          label: "YouTube API overview",
          url: "https://developers.google.com/youtube/v3/getting-started",
        },
        {
          label: "Enable API",
          url: "https://console.cloud.google.com/apis/library/youtube.googleapis.com",
        },
      ],
    },
    {
      id: "google-oauth",
      label: "Google OAuth 2.0",
      status: oauthReady ? "partial" : "missing",
      statusLabel: oauthReady ? "Configured" : "Needs setup",
      connected: oauthReady,
      purpose: "Uploads",
      summary: oauthReady
        ? "OAuth credentials are configured. The next step is adding token exchange and upload actions."
        : "Add Google OAuth credentials before enabling channel connections or uploads.",
      env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "YOUTUBE_REDIRECT_URI"],
      steps: [
        "Configure the OAuth consent screen in Google Cloud.",
        "Create OAuth credentials for the app.",
        "Use only the scopes required for channel actions.",
      ],
      links: [
        {
          label: "Authentication guide",
          url: "https://developers.google.com/youtube/v3/guides/authentication",
        },
        {
          label: "Consent screen",
          url: "https://developers.google.com/workspace/guides/configure-oauth-consent",
        },
      ],
    },
  ];

  return {
    modeLabel: openAiReady ? "Live backend mode" : "Starter backend mode",
    modeSummary: openAiReady
      ? "OpenAI is configured, so the server can generate real workflow plans."
      : "No OpenAI key detected, so the server is using a built-in fallback generator.",
    authUrl: oauthReady ? "/auth/google/start" : null,
    features: {
      liveGeneration: openAiReady,
      channelReadiness: youtubeApiReady && oauthReady,
    },
    services,
  };
}

async function buildPlan(input) {
  const fallbackPlan = buildFallbackPlan(input);

  if (!process.env.OPENAI_API_KEY) {
    return fallbackPlan;
  }

  try {
    return await buildPlanWithOpenAI(input, fallbackPlan);
  } catch (error) {
    return {
      ...fallbackPlan,
      note: `OpenAI request failed, so the server used the local fallback generator instead. ${error.message}`,
    };
  }
}

async function redirectToGoogle(response) {
  assertOAuthConfigured();

  const state = crypto.randomUUID();
  await writeJsonFile(OAUTH_STATE_FILE, {
    state,
    createdAt: new Date().toISOString(),
  });

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: process.env.YOUTUBE_REDIRECT_URI,
    response_type: "code",
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    scope: YOUTUBE_SCOPES.join(" "),
    state,
  });

  response.writeHead(302, {
    Location: `${GOOGLE_AUTH_URL}?${params.toString()}`,
    "Cache-Control": "no-store",
  });
  response.end();
}

async function handleOAuthCallback(url, response) {
  assertOAuthConfigured();

  const error = url.searchParams.get("error");
  if (error) {
    return sendCallbackHtml(
      response,
      "Google authorization was not completed.",
      `Google returned: ${error}. You can close this tab and try connecting again from FlowTube Studio.`,
      false
    );
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const savedState = await readJsonFile(OAUTH_STATE_FILE, {});

  if (!code || !state || state !== savedState.state) {
    return sendCallbackHtml(
      response,
      "OAuth state could not be verified.",
      "The authorization response did not match the expected state. Start the connection flow again from the app.",
      false
    );
  }

  const existingAuth = await readJsonFile(YOUTUBE_AUTH_FILE, {});
  const tokenResult = await exchangeAuthorizationCode(code);
  const tokens = mergeTokens(existingAuth.tokens || {}, tokenResult);
  const channel = await fetchOwnChannel(tokens);

  await writeJsonFile(YOUTUBE_AUTH_FILE, {
    connected: true,
    connectedAt: new Date().toISOString(),
    scope: YOUTUBE_SCOPES,
    tokens,
    channel,
  });

  await writeJsonFile(OAUTH_STATE_FILE, {});

  return sendCallbackHtml(
    response,
    "YouTube channel connected.",
    `Connected ${channel.title}. Return to FlowTube Studio and click Refresh channel if the dashboard does not update automatically.`,
    true
  );
}

function sendCallbackHtml(response, title, copy, isSuccess) {
  const tone = isSuccess ? "#7ef0c3" : "#ffb7b7";
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #08111e;
        color: #f5f7fb;
        font-family: system-ui, sans-serif;
      }
      .card {
        width: min(560px, calc(100% - 2rem));
        padding: 2rem;
        border-radius: 24px;
        background: rgba(13, 26, 46, 0.9);
        border: 1px solid rgba(255,255,255,0.08);
      }
      .pill {
        display: inline-block;
        padding: 0.35rem 0.7rem;
        border-radius: 999px;
        background: rgba(255,255,255,0.06);
        border: 1px solid rgba(255,255,255,0.08);
        color: ${tone};
        font-size: 0.82rem;
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }
      a {
        color: #fff1de;
      }
    </style>
  </head>
  <body>
    <div class="card">
      <span class="pill">${isSuccess ? "Connected" : "Attention"}</span>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(copy)}</p>
      <p><a href="/">Return to FlowTube Studio</a></p>
    </div>
  </body>
</html>`);
}

async function getChannelStatus() {
  const auth = await readJsonFile(YOUTUBE_AUTH_FILE, {});

  if (!auth.connected || !auth.tokens) {
    return {
      connected: false,
      summary:
        "No YouTube channel is connected yet. Start the Google OAuth flow after you configure Google OAuth credentials.",
    };
  }

  try {
    const tokens = await ensureFreshTokens(auth.tokens);
    const channel = await fetchOwnChannel(tokens);
    const uploadReady = hasUploadScope(tokens.scope || auth.tokens.scope || "");

    await writeJsonFile(YOUTUBE_AUTH_FILE, {
      ...auth,
      tokens,
      channel,
      connected: true,
    });

    return {
      connected: true,
      uploadReady,
      ...channel,
      summary: uploadReady
        ? channel.summary
        : `${channel.summary} Reconnect the app to grant upload access.`,
    };
  } catch (error) {
    return {
      connected: false,
      summary: `Stored YouTube credentials could not be used. ${error.message}`,
    };
  }
}

function assertOAuthConfigured() {
  if (
    !process.env.GOOGLE_CLIENT_ID ||
    !process.env.GOOGLE_CLIENT_SECRET ||
    !process.env.YOUTUBE_REDIRECT_URI
  ) {
    const error = new Error(
      "Google OAuth is not configured. Add GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and YOUTUBE_REDIRECT_URI."
    );
    error.statusCode = 400;
    throw error;
  }
}

async function exchangeAuthorizationCode(code) {
  const body = new URLSearchParams({
    code,
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    redirect_uri: process.env.YOUTUBE_REDIRECT_URI,
    grant_type: "authorization_code",
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error_description || data.error || "Token exchange failed");
  }

  return normalizeGoogleTokens(data);
}

async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    client_secret: process.env.GOOGLE_CLIENT_SECRET,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(20000),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error_description || data.error || "Token refresh failed");
  }

  return normalizeGoogleTokens(data);
}

function normalizeGoogleTokens(data) {
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    scope: data.scope,
    token_type: data.token_type,
    expiry_date:
      typeof data.expires_in === "number"
        ? Date.now() + data.expires_in * 1000
        : data.expiry_date || null,
  };
}

function mergeTokens(existing, incoming) {
  return {
    ...existing,
    ...incoming,
    refresh_token: incoming.refresh_token || existing.refresh_token,
  };
}

function hasUploadScope(scopeValue) {
  const scopeText = Array.isArray(scopeValue) ? scopeValue.join(" ") : String(scopeValue || "");
  return [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube",
    "https://www.googleapis.com/auth/youtubepartner",
    "https://www.googleapis.com/auth/youtube.force-ssl",
  ].some((scope) => scopeText.includes(scope));
}

async function ensureFreshTokens(tokens) {
  if (!tokens.refresh_token && !tokens.access_token) {
    throw new Error("No stored Google OAuth tokens are available.");
  }

  const aboutToExpire =
    typeof tokens.expiry_date === "number" &&
    tokens.expiry_date - Date.now() < 60_000;

  if (!tokens.access_token || aboutToExpire) {
    if (!tokens.refresh_token) {
      throw new Error("A refresh token is not available for this connection.");
    }

    return mergeTokens(tokens, await refreshAccessToken(tokens.refresh_token));
  }

  return tokens;
}

async function fetchOwnChannel(tokens) {
  const params = new URLSearchParams({
    part: "snippet,statistics,status",
    mine: "true",
  });

  const response = await fetch(`${YOUTUBE_CHANNELS_URL}?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
    },
    signal: AbortSignal.timeout(20000),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.error?.message || "Failed to fetch the connected YouTube channel."
    );
  }

  const item = data.items?.[0];
  if (!item) {
    throw new Error("No YouTube channel was returned for the connected account.");
  }

  return {
    id: item.id,
    title: item.snippet?.title || "Connected YouTube channel",
    description: item.snippet?.description || "",
    customUrl: item.snippet?.customUrl || "",
    thumbnails: item.snippet?.thumbnails || {},
    statistics: {
      subscriberCount: item.statistics?.subscriberCount || "0",
      videoCount: item.statistics?.videoCount || "0",
      viewCount: item.statistics?.viewCount || "0",
    },
    summary: item.snippet?.customUrl
      ? `Connected as ${item.snippet.title} (${item.snippet.customUrl}).`
      : `Connected as ${item.snippet?.title || "your YouTube channel"}.`,
  };
}

async function publishVideo(formData) {
  assertOAuthConfigured();

  const auth = await readJsonFile(YOUTUBE_AUTH_FILE, {});
  if (!auth.connected || !auth.tokens) {
    const error = new Error("Connect a YouTube channel before uploading.");
    error.statusCode = 400;
    throw error;
  }

  const tokens = await ensureFreshTokens(auth.tokens);
  if (!hasUploadScope(tokens.scope || auth.tokens.scope || "")) {
    const error = new Error(
      "The connected channel is missing upload access. Reconnect the channel to grant the youtube.upload scope."
    );
    error.statusCode = 400;
    throw error;
  }

  const file = formData.get("videoFile");
  const title = String(formData.get("title") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const tags = String(formData.get("tags") || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  const categoryId = String(formData.get("categoryId") || "22").trim() || "22";
  let privacyStatus = String(formData.get("privacyStatus") || "private").trim();
  const publishAtInput = String(formData.get("publishAt") || "").trim();
  const notifySubscribers = formData.get("notifySubscribers") !== null;
  const madeForKids = formData.get("madeForKids") !== null;

  if (!(file instanceof File) || file.size === 0) {
    const error = new Error("Choose a video file to upload.");
    error.statusCode = 400;
    throw error;
  }

  if (!title) {
    const error = new Error("A video title is required.");
    error.statusCode = 400;
    throw error;
  }

  let publishAtIso = null;
  if (publishAtInput) {
    const publishAt = new Date(publishAtInput);
    if (Number.isNaN(publishAt.getTime())) {
      const error = new Error("The scheduled publish time is invalid.");
      error.statusCode = 400;
      throw error;
    }

    if (publishAt.getTime() <= Date.now()) {
      const error = new Error(
        "The scheduled publish time must be in the future."
      );
      error.statusCode = 400;
      throw error;
    }

    privacyStatus = "private";
    publishAtIso = publishAt.toISOString();
  }

  const metadata = {
    snippet: {
      title,
      description,
      categoryId,
    },
    status: {
      privacyStatus,
      selfDeclaredMadeForKids: madeForKids,
    },
  };

  if (tags.length) {
    metadata.snippet.tags = tags;
  }

  if (publishAtIso) {
    metadata.status.publishAt = publishAtIso;
  }

  const binary = Buffer.from(await file.arrayBuffer());

  return {
    auth,
    tokens,
    title,
    privacyStatus,
    notifySubscribers,
    publishAt: publishAtIso,
    fileInfo: {
      name: file.name || "upload",
      size: binary.byteLength,
      type: file.type || "application/octet-stream",
      binary,
    },
    metadata,
  };
}

async function createUploadJob(formData) {
  const payload = await publishVideo(formData);
  const job = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    status: "queued",
    stageLabel: "Upload queued",
    sourceLabel: "App server",
    progressPercent: 50,
    title: payload.title,
    publishAt: payload.publishAt,
    error: null,
    result: null,
  };

  uploadJobs.set(job.id, job);
  void runUploadJob(job.id, payload);
  return job;
}

function serializeUploadJob(job) {
  return {
    id: job.id,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    status: job.status,
    stageLabel: job.stageLabel,
    sourceLabel: job.sourceLabel,
    progressPercent: job.progressPercent,
    title: job.title,
    publishAt: job.publishAt,
    error: job.error,
    result: job.result,
  };
}

function updateUploadJob(jobId, changes) {
  const existing = uploadJobs.get(jobId);
  if (!existing) {
    return null;
  }

  const updated = {
    ...existing,
    ...changes,
    updatedAt: new Date().toISOString(),
  };
  uploadJobs.set(jobId, updated);
  return updated;
}

async function runUploadJob(jobId, payload) {
  try {
    updateUploadJob(jobId, {
      status: "running",
      stageLabel: "Opening YouTube upload session",
      sourceLabel: "YouTube upload",
      progressPercent: 62,
    });

    const upload = await uploadVideoToYouTube(
      payload.tokens,
      payload.metadata,
      payload.fileInfo,
      payload.notifySubscribers,
      (progress) => {
        updateUploadJob(jobId, progress);
      }
    );

    await writeJsonFile(YOUTUBE_AUTH_FILE, {
      ...payload.auth,
      tokens: payload.tokens,
      connected: true,
    });

    updateUploadJob(jobId, {
      status: "completed",
      stageLabel: "Upload completed",
      sourceLabel: "YouTube upload",
      progressPercent: 100,
      result: {
        id: upload.id,
        title: upload.snippet?.title || payload.title,
        privacyStatus: upload.status?.privacyStatus || payload.privacyStatus,
        publishAt: upload.status?.publishAt || payload.publishAt || null,
        url: `https://www.youtube.com/watch?v=${upload.id}`,
        summary:
          upload.status?.publishAt || payload.publishAt
            ? "Upload completed and scheduled on YouTube."
            : upload.status?.privacyStatus === "private"
              ? "Upload completed. The video is currently private."
              : "Upload completed. Review the video on YouTube to confirm processing and availability.",
      },
    });
  } catch (error) {
    updateUploadJob(jobId, {
      status: "failed",
      stageLabel: "Upload failed",
      sourceLabel: "YouTube upload",
      progressPercent: 100,
      error: error.message || "Upload failed",
    });
  }
}

async function uploadVideoToYouTube(
  tokens,
  metadata,
  fileInfo,
  notifySubscribers,
  onProgress
) {
  const initParams = new URLSearchParams({
    uploadType: "resumable",
    part: "snippet,status",
    notifySubscribers: notifySubscribers ? "true" : "false",
  });

  onProgress?.({
    stageLabel: "Creating resumable upload session",
    progressPercent: 68,
  });

  const initResponse = await fetch(`${YOUTUBE_UPLOAD_URL}?${initParams.toString()}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokens.access_token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(fileInfo.size),
      "X-Upload-Content-Type": fileInfo.type,
    },
    body: JSON.stringify(metadata),
    signal: AbortSignal.timeout(30000),
  });

  if (!initResponse.ok) {
    throw new Error(await formatGoogleError(initResponse, "Could not start the YouTube upload."));
  }

  const uploadUrl = initResponse.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube did not return an upload session URL.");
  }

  onProgress?.({
    stageLabel: "Transferring file to YouTube",
    progressPercent: 82,
  });

  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Length": String(fileInfo.binary.byteLength),
      "Content-Type": fileInfo.type,
    },
    body: fileInfo.binary,
    signal: AbortSignal.timeout(300_000),
  });

  if (!uploadResponse.ok) {
    throw new Error(await formatGoogleError(uploadResponse, "The YouTube upload failed."));
  }

  onProgress?.({
    stageLabel: "Finalizing video details",
    progressPercent: 94,
  });

  return uploadResponse.json();
}

async function formatGoogleError(response, fallback) {
  try {
    const data = await response.json();
    return data.error?.message || fallback;
  } catch {
    const text = await response.text();
    return text || fallback;
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildFallbackPlan(input) {
  const templates = {
    "content-engine": {
      label: "Content Engine",
      cadence: ["Tuesday research", "Thursday production", "Saturday publish"],
    },
    "faceless-channel": {
      label: "Faceless Channel",
      cadence: ["Monday topic batch", "Wednesday edit batch", "Friday upload"],
    },
    "personal-brand": {
      label: "Personal Brand",
      cadence: ["Tuesday talking points", "Thursday filming", "Sunday publish"],
    },
    "clip-factory": {
      label: "Clip Factory",
      cadence: ["Wednesday source review", "Thursday clipping", "Daily distribution"],
    },
  };

  const selectedTemplate = templates[input.template] || templates["content-engine"];
  const goalCopy = input.goal ? ` The main goal is ${input.goal}.` : "";

  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source: "fallback",
    template: input.template,
    templateLabel: selectedTemplate.label,
    title: `${selectedTemplate.label} workflow for ${input.niche}`,
    summary: `A backend-generated automation system for ${input.niche}, focused on ${input.audience}, anchored around "${input.idea}".${goalCopy}`,
    angles: [
      `${input.niche}: the fastest path for ${input.audience.toLowerCase()}`,
      `A realistic breakdown of "${input.idea}"`,
      `3 mistakes creators make in ${input.niche}`,
      `The repeatable weekly system behind ${input.niche} growth`,
    ],
    pipeline: [
      `Research trend gaps and viewer pain points for ${input.niche}`,
      `Generate titles, hooks, and positioning for ${input.audience}`,
      `Draft a script outline centered on "${input.idea}"`,
      "Create thumbnail, description, and chapter prompts",
      "Queue publish tasks and performance review notes",
    ],
    assets: [
      `Title bank for ${input.idea}`,
      `Hook sheet tailored to ${input.audience}`,
      `Script outline for ${input.idea}`,
      `Thumbnail brief for ${input.niche}`,
      "Description and CTA pack",
    ],
    prompts: [
      {
        label: "Title prompt",
        prompt: `Write 10 clickable YouTube titles for a ${input.niche} channel targeting ${input.audience}.`,
      },
      {
        label: "Hook prompt",
        prompt: `Write 5 opening hooks for a video about "${input.idea}" with a high-retention first 20 seconds.`,
      },
      {
        label: "Script prompt",
        prompt: `Create a script outline for "${input.idea}" with intro, proof, examples, and CTA.`,
      },
    ],
    scheduleTitle: `${selectedTemplate.cadence.length}-step weekly cadence`,
    schedule: selectedTemplate.cadence,
    nextSteps: [
      "Connect OpenAI for live generation instead of fallback planning.",
      "Add YouTube Data API credentials for channel-side automation.",
      "Implement OAuth token storage before enabling uploads.",
      "Add a queue worker for scheduled publishing tasks.",
    ],
    note:
      "This plan came from the server's fallback generator. Add OPENAI_API_KEY to switch to live generation.",
  };
}

async function buildPlanWithOpenAI(input, fallbackPlan) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-5",
      input: [
        {
          role: "system",
          content: [
            {
              type: "input_text",
              text:
                "You generate JSON for a YouTube automation planning app. Return only valid JSON with keys: title, summary, angles, pipeline, assets, prompts, scheduleTitle, schedule, nextSteps. prompts must be an array of objects with label and prompt. schedule, angles, pipeline, assets, and nextSteps should each have 3 to 5 items.",
            },
          ],
        },
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: JSON.stringify(input),
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`OpenAI returned ${response.status}: ${errorText.slice(0, 180)}`);
  }

  const data = await response.json();
  const rawText = extractResponseText(data);
  const parsed = JSON.parse(extractJson(rawText));

  return {
    ...fallbackPlan,
    ...parsed,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    source: "openai",
    template: input.template,
    templateLabel: fallbackPlan.templateLabel,
    note: "This plan was generated live by OpenAI on the backend.",
  };
}

function extractResponseText(data) {
  if (typeof data.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }

  const parts = [];

  for (const outputItem of data.output || []) {
    for (const contentItem of outputItem.content || []) {
      if (contentItem.type === "output_text" && contentItem.text) {
        parts.push(contentItem.text);
      }
    }
  }

  return parts.join("\n").trim();
}

function extractJson(text) {
  const fencedMatch = text.match(/```json\s*([\s\S]*?)```/i);
  if (fencedMatch) {
    return fencedMatch[1];
  }

  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    return jsonMatch[0];
  }

  throw new Error("The OpenAI response did not contain valid JSON.");
}

async function loadDotEnv(filePath) {
  try {
    const content = await readFile(filePath, "utf8");

    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }

      const separatorIndex = trimmed.indexOf("=");
      if (separatorIndex === -1) {
        continue;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed
        .slice(separatorIndex + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .replace(/^'(.*)'$/, "$1");

      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}
