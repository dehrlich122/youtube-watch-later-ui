# M3 account setup: step by step

One-time setup by the owner (M3 decision 7). Parts A and B can be done at any time; part C waits until the
orchestrator says the Worker is deployed. Needed before QA1, not before the build.

The consoles rename their menus now and then. If a label below is not where it says, look for the nearest match
or ask; the things to end up with are listed at the end of each part.

**Never paste a key or secret into the chat, a file in this repository, or a `!` command.** Type secrets only at
the prompts in part C, in your own terminal window.

## A. Cloudflare (about 5 minutes)

1. Go to https://dash.cloudflare.com/sign-up and create a free account. Confirm the email it sends.
   No domain and no payment method are needed; skip any offer to add a site.
2. In this project, in the Claude Code prompt, type:
   `! npx wrangler login`
   A browser page opens asking to allow Wrangler. Choose **Allow**. The terminal then says it logged in.
3. Check it: `! npx wrangler whoami` shows your account's email and an account id.

**You end up with:** a Cloudflare account, and this computer logged in to it. Tell the orchestrator it is done.
The orchestrator then creates the storage (a KV namespace) and, on the first deploy, Cloudflare asks once for a
`workers.dev` subdomain name: pick any short name (it becomes part of the Worker's address, which is public).

## B. Google Cloud (about 15 minutes)

Use the Google account that should own the project (yours). Everything here is free.

### B1. The project

1. Go to https://console.cloud.google.com/ and accept the terms if asked.
2. Top bar, the project picker (left of the search box) → **New project**. Name: `watch-later-organizer`.
   Organisation: leave as it is. **Create**, then select the new project in the picker.

### B2. The YouTube API and its key

1. Menu (☰) → **APIs & Services** → **Library**. Search for `YouTube Data API v3`, open it, **Enable**.
2. Menu → **APIs & Services** → **Credentials** → **Create credentials** → **API key**.
   A key is shown. Leave the dialog open or copy the key somewhere temporary outside this repository
   (it is needed once, in part C).
3. Open the new key (click its name) and restrict it:
   - **API restrictions** → **Restrict key** → tick only **YouTube Data API v3**.
   - **Application restrictions** → leave **None** (the key is used from Cloudflare's servers, which have no
     fixed address; it is protected by living only in the Worker).
   - **Save**.

### B3. The sign-in screen

1. Menu → **APIs & Services** → **OAuth consent screen** (it may open as **Google Auth Platform**) → **Get
   started**.
2. App name: `Watch Later Organizer`. User support email: yours. Audience: **External**. Contact email: yours.
   Agree and **Create**.
3. Under **Audience** → **Test users** → **Add users**: add both Google addresses (yours and hers).
   Leave the publishing status at **Testing**.
4. Under **Data access** (scopes): add nothing. The app asks only for the basic sign-in identity.

### B4. The Client ID

1. **Clients** (or **Credentials** → **Create credentials** → **OAuth client ID**) → **Create client**.
2. Application type: **Web application**. Name: `Watch Later Organizer web`.
3. **Authorised JavaScript origins**, add both, exactly, with no path and no trailing slash:
   - `https://dehrlich122.github.io`
   - `http://localhost:5173`
4. **Authorised redirect URIs**: leave empty.
5. **Create**. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). Ignore the client secret: the
   app does not use it.

**You end up with:** an API key (secret, kept for part C) and a Client ID. The Client ID is public: paste it
into the chat for the orchestrator, who builds it into the site.

## C. The Worker's secrets (about 5 minutes, after the orchestrator has deployed the Worker)

Do this in **your own terminal** (PowerShell), not through the chat, so the values never appear in the session.

1. `cd "C:\Users\USER\Desktop\Claude Projects\YouTube Watch Later UI\worker"`
2. `npx wrangler secret put YOUTUBE_API_KEY` and paste the API key from B2 at the prompt.
3. `npx wrangler secret put ALLOWED_EMAILS` and type the two Google addresses separated by a comma, no spaces.
4. Make a random session secret: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   Copy what it prints, then `npx wrangler secret put SESSION_SECRET` and paste it. It does not need to be kept
   anywhere else; replacing it later only signs everyone out.
5. Check: `npx wrangler secret list` shows the three names (never the values).
6. Delete any temporary copy of the API key.

`GEMINI_API_KEY` and Google AI Studio wait for M4. **For M4's draft** *(Owner, 2026-12-05)*: the owner expects
the Gemini key to come from his wife's account, which has a paid Gemini subscription. Whether a consumer
subscription gives any API allowance, or an AI Studio key is separate either way, is to be checked against
Google's documentation and put to the owner as a decision (whose account, free tier or billed). The YouTube key
and the Client ID in part B are the owner's own and are not affected.

For local development the same three values go in `worker/.dev.vars` (gitignored), copied from
`worker/.dev.vars.example`. That is only needed if you want to run the Worker on this computer yourself.

## If something goes wrong

- **Sign-in says "Access blocked" or "app is not verified":** the account is not in the test users list (B3
  step 3), or the origin in B4 step 3 has a typo or a trailing slash.
- **The app says the account has no access:** the address is missing from `ALLOWED_EMAILS` (C step 3).
- **A key was pasted somewhere it should not be:** delete it in the Credentials page and create a new one; then
  repeat C step 2.
