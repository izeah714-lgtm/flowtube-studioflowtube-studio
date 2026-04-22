# FlowTube Studio

FlowTube Studio is now a small full-stack starter app for YouTube automation. It includes:

- a Node backend with JSON API routes
- persistent saved automations stored on disk
- live integration status cards
- a backend generation route that can use OpenAI
- setup links for OpenAI, YouTube Data API v3, and Google OAuth

## Files

- `index.html` - UI shell
- `styles.css` - styling
- `app.js` - browser logic
- `server.js` - backend server and API routes
- `data/automations.json` - persisted saved automations
- `.env.example` - environment variable template

## Run it

No dependencies are required.

1. Copy `.env.example` to `.env`
2. Fill in any keys you already have
3. Start the server:

```bash
npm start
```

4. Open `http://localhost:3000`

Important:

- Do not open `index.html` directly with `file://` if you want the real app features.
- The backend routes only work when the Node server is running on `localhost`.

## Deploy it

This project is ready for a simple Render web service deploy.

1. Push the repo to GitHub
2. Create a new Render Web Service from the repo
3. Render will detect `render.yaml`
4. Keep the default start command as `npm start`
5. Add any environment variables you want to enable:

- `OPENAI_API_KEY`
- `OPENAI_MODEL`
- `YOUTUBE_API_KEY`
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `YOUTUBE_REDIRECT_URI`

Important:

- Set `YOUTUBE_REDIRECT_URI` to your deployed callback URL, for example `https://your-app.onrender.com/oauth/callback`
- After changing env vars in Render, redeploy the service

## Environment variables

- `OPENAI_API_KEY` - enables live generation on the backend
- `OPENAI_MODEL` - defaults to `gpt-5`
- `YOUTUBE_API_KEY` - for future channel reads and metadata features
- `GOOGLE_CLIENT_ID` - for future YouTube OAuth
- `GOOGLE_CLIENT_SECRET` - for future YouTube OAuth
- `YOUTUBE_REDIRECT_URI` - callback URL for OAuth setup

## What is live right now

- The app checks backend integration readiness
- The planner saves automations to `data/automations.json`
- The planner calls `POST /api/generate`
- If `OPENAI_API_KEY` is set, the server attempts live OpenAI generation
- If OpenAI is not configured or the request fails, the server falls back to a local planner

## API routes

- `GET /api/status`
- `GET /api/channel`
- `GET /api/automations`
- `POST /api/automations`
- `POST /api/generate`
- `POST /api/publish`
- `GET /api/publish/:jobId`
- `GET /auth/google/start`
- `GET /oauth/callback`

## Official setup links

- OpenAI quickstart: https://platform.openai.com/developer-quickstart
- OpenAI API keys: https://platform.openai.com/api-keys
- YouTube Data API overview: https://developers.google.com/youtube/v3/getting-started
- Enable YouTube Data API v3: https://console.cloud.google.com/apis/library/youtube.googleapis.com
- YouTube authentication guide: https://developers.google.com/youtube/v3/guides/authentication
- OAuth consent setup: https://developers.google.com/workspace/guides/configure-oauth-consent
- YouTube upload guide: https://developers.google.com/youtube/v3/guides/uploading_a_video
- `videos.insert` reference: https://developers.google.com/youtube/v3/docs/videos/insert

## Honest next step

This starter now includes the Google OAuth start/callback flow, can read the connected user's YouTube channel details, and can upload a video through the connected account. The current upload path sends the selected file through the Node backend first, so it is best treated as a starter implementation rather than a large-scale production uploader.

## OAuth setup notes

- In Google Cloud, create a Web application OAuth client.
- Add `http://localhost:3000/oauth/callback` as an authorized redirect URI for local development.
- The backend requests offline access so it can store a refresh token locally.
- The OAuth flow requests both `youtube.readonly` and `youtube.upload`.
- Connected tokens are stored in `data/youtube-auth.json`, which is ignored by Git.

## Upload and scheduling UX

- The browser now shows real progress while the file uploads to the app server.
- After that, the UI polls a backend upload job while the server hands the file off to YouTube.
- If you choose a scheduled publish time, the app forces the video to stay `private`, because YouTube only allows `status.publishAt` on private videos.
- This starter blocks past schedule times to avoid accidental immediate publishing.
