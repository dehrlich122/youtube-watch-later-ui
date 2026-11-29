# Watch Later Organizer — prototype plan

## Context

Your wife saves far more to YouTube Watch Later than she watches, and the flat list makes it hard to pick something. The goal is a hosted web app, usable on her phone and computer, that shows her backlog broken down by genre, length, channel, upload date and similar, so choosing is easy.

Three constraints shape the design:

- **YouTube's API cannot read Watch Later** (it has returned empty since 2016). So the list comes in through a one-click bookmarklet she runs on her Watch Later page.
- **Gemini does the classification**, through a free Google AI Studio API key.
- **Keys must not be exposed, and the repo is public.** A static site cannot hide a key: anything in a `.env` gets baked into the JavaScript that every visitor downloads. So the keys live in a small serverless backend (a Cloudflare Worker, free tier) as encrypted secrets, and the browser never sees them. Local development uses a gitignored `.dev.vars` file, which is the Worker equivalent of `.env`.

## Architecture

```
Bookmarklet (youtube.com/playlist?list=WL)
   │  postMessage: video IDs + scraped fields
   ▼
Frontend — React/Vite static site on GitHub Pages (public repo)
   │  Google sign-in → session token
   ▼
Cloudflare Worker (secrets: YouTube API key, Gemini API key, allowed emails)
   ├─ YouTube Data API  → full metadata per video
   ├─ Gemini API        → genre / topic / format / summary
   └─ Workers KV        → her library, synced across devices
```

Sign-in is plain "Sign in with Google" (identity only, no YouTube permissions), so there is no unverified-app warning. The Worker only serves emails on an allowlist, which stops strangers from using the keys.

## Components

### 1. Bookmarklet (`bookmarklet/`)
- Self-contained inline script (YouTube's content policy blocks loading external scripts); built and minified into a draggable link shown on the app's Import page.
- On click: opens the app's import tab first (while the click still counts as a user gesture), auto-scrolls the Watch Later page until every item has loaded, then collects per video: ID, title, channel name and ID, duration, playlist position, unavailable/private flag.
- Sends the result to the app tab with `postMessage`; the app checks the sender is `https://www.youtube.com`.
- Fallback: copies the JSON to the clipboard, and the app has a paste box.

### 2. Worker (`worker/`)
- `POST /auth` — verifies the Google ID token (signature, audience, allowlisted email) and returns a 30-day signed session token.
- `POST /import` — takes the bookmarklet payload and merges it with the stored library:
  - new videos are enriched via YouTube `videos.list` (50 per call): exact upload date, duration, category, tags, description, view count, thumbnails, language, topic categories
  - new videos are then classified by Gemini in batches with a JSON schema: genre (fixed, editable taxonomy), sub-topics, format (tutorial, essay, podcast, music, and so on), energy level, one-line summary
  - results are cached per video, so re-exports only process what is new
  - videos no longer in Watch Later move to an archive
  - each video gets a "first seen" date, since YouTube does not expose when it was added
- `GET /library`, `PATCH /video/:id` (mark watched, hide, correct a genre).
- The Gemini model name is a Worker config variable; I will confirm the current free-tier model against Google's docs during implementation rather than hardcode from memory.

### 3. Frontend (`web/`)
- Vite + React + TypeScript, deployed to GitHub Pages by a GitHub Actions workflow.
- Library view: thumbnail cards; group or filter by genre, channel, length bucket (under 5, 5–20, 20–60, over 60 minutes), upload date, date first seen, format; sort and text search.
- "I have N minutes" picker and a random pick within the current filter.
- Tapping a card opens the video in YouTube. Mark watched/hidden locally (the app cannot remove items from Watch Later itself).
- Import page: the bookmarklet link, short instructions, and progress while enrichment runs.
- Responsive for phone and desktop; a demo mode with fixture data so the UI can be reviewed before any accounts are set up.

## Build order

1. Scaffold repo, frontend with fixture data and all browse views.
2. Bookmarklet plus import flow.
3. Worker: auth, YouTube enrichment, KV storage, then Gemini classification.
4. Create the public GitHub repo (`youtube-watch-later-ui`), Pages workflow, deploy the Worker.

## What you will need to do (one time, I will walk you through each)

- Google Cloud project: enable YouTube Data API v3, create an API key, create an OAuth web client ID for the GitHub Pages address.
- Google AI Studio: create a free Gemini API key.
- Cloudflare: free account, then `wrangler login`. I set the secrets with `wrangler secret put`.
- Confirm `gh` is logged in to the GitHub account that should own the repo.

## Verification

- Unit tests (Vitest) for the merge logic, duration parsing and the bookmarklet's scraping function against a saved page fixture.
- Run `wrangler dev` plus the Vite dev server locally; import a fixture payload and confirm enrichment, classification and the views.
- Live test: run the bookmarklet on a real Watch Later page in Chrome, confirm the count matches YouTube's, then open the deployed site on a phone and confirm the same library appears after sign-in.
- Confirm a non-allowlisted Google account is rejected and that no key appears in the built site or the repo.

## Known limits

- The bookmarklet depends on YouTube's page layout and may need a fix if YouTube changes it.
- Export must be run from a desktop browser; browsing works anywhere.
- The Gemini free tier has daily request limits; a first import of a very large backlog may finish classifying over more than one run.
