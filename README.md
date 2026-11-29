# Watch Later Organizer

A hosted web app that shows one person's YouTube Watch Later backlog broken down by genre, length, channel and
upload date, so choosing what to watch is easy. YouTube's API cannot read Watch Later, so the list is meant to
arrive through a bookmarklet; a Cloudflare Worker will enrich it, classify it and store it.

Live: https://dehrlich122.github.io/youtube-watch-later-ui/

The live site currently shows sample data (milestone M1, the browse view). There is one Pages site for the
repository, so the link shows whichever branch deployed last.

## Run it locally

```
npm install
npm run dev:web     # Vite dev server
npm run check       # typecheck, lint, dead code, duplication, tests, build
```

## The three parts

- `web/`: the static site (Vite, React, TypeScript), hosted on GitHub Pages.
- `worker/`: the Cloudflare Worker for auth, enrichment, classification and storage.
- `bookmarklet/`: the script that sends the Watch Later list from youtube.com.
