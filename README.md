# Starknet Gaming

**Onchain games for the post-quantum era.**

A public community hub and game directory for the Starknet gaming ecosystem. The site helps players discover games, follow official project links, join Starknet Gaming community channels, and explore the infrastructure behind onchain games.

## Live Site

The production site is deployed on **Vercel** and auto-updates from the `main` branch:

```text
https://starknet-gaming.com/
```

The project is fully static (no build step) and can also be hosted on GitHub Pages, Netlify, Cloudflare Pages, or any static server.

## Brand

The site follows the [@StarknetGaming](https://x.com/StarknetGaming) X profile:

| Token | Value | Use |
| --- | --- | --- |
| Background | `#06050d` → deep purple / navy glows | Page, cards |
| Coral | `#fd5f56` / `#ff7a5c` | Logo ring, accents, accent line |
| Pink | `#f36d97` | Gradient partner of coral |
| Amber | `#ffab53` → `#ffc58f` | Highlights ("post-quantum"), active states |
| Navy | `#010939` | Logo field |
| Display font | Poppins 600–800 | Headings, buttons, tagline |
| Body font | Inter 400–600 | Paragraphs |
| Label font | JetBrains Mono | Section indexes, chips, meta labels |

Brand assets live in `assets/brand/`: circular logo (`logo-192.png`, `logo-512.png`), favicons, Apple touch icon and the 1200×630 social card (`social-card.jpg`).

## Features

- Full-screen hero in the style of the X banner: metallic "Starknet Gaming" title, coral accent line, decrypting "post-quantum" tagline, and the headphone planet mascot inside animated orbit rings.
- Animated halftone dot wave and twinkling stars on a canvas that reacts to the cursor (paused off-screen and in background tabs).
- Two-row marquee with every listed game plus "Play · Build · Compete" words. Clicking a game jumps to it in the registry.
- Count-up stats computed from the game list (games, live games, genres).
- Featured carousel with auto-advance progress bars, arrows, swipe and keyboard support.
- Searchable game registry (**15 games tracked**) with status filters (`All`, `Live`, `New`, `Beta`) showing live counts, genre chips, and a `/` shortcut to focus search.
- Game cards with 3D tilt, cursor spotlight, status chips, official X and Play links. Games without banner art get a blurred-logo banner automatically.
- "Built for the post-quantum era" section (STARK proofs, Dojo, Cartridge, STRK20), events, and stack & partners (Dojo, Cartridge, Aegis, StarkRelay).
- Glass navigation that hides on scroll down, scrollspy, scroll progress bar, full-screen mobile menu, back-to-top button.
- Word-by-word heading reveals, text-scramble section labels, magnetic buttons, film grain.
- `prefers-reduced-motion` support: animations, the canvas and orbit motion stop.
- Open Graph and Twitter Card meta with the branded social card.
- `/analytics` dashboard with onchain data (see `analytics/pipeline/README.md`).

## Project Structure

```text
.
├── index.html                 # landing page (HTML, CSS and JS in one file)
├── site.webmanifest
├── analytics/                 # onchain analytics dashboard + data pipeline
├── api/
│   └── leaderboard.js         # serverless leaderboard endpoint
├── assets/
│   ├── art/                   # wide game banners
│   │   └── web/               # optimized WebP versions used by the landing page
│   ├── brand/                 # logo, favicons, social card
│   └── logos/                 # square game and partner logos
├── data/
│   └── rocket-jump-leaderboard.json
└── docs/
    └── project-links.txt
```

## Run Locally

Serve the folder with Python:

```bash
python3 -m http.server 8000
```

Then open:

```text
http://127.0.0.1:8000
```

## Updating Games

Game data lives in the `GAMES` array near the top of the `<script>` in `index.html`. Counts, filters, genre chips and the marquee are all generated from it.

Each game entry includes:

- `name`
- `cat` (genre, e.g. `Action / PvP`)
- `status` (`live`, `new` or `beta`)
- `desc`
- `twitter` (handle without `@`)
- `website` (optional, shows the Play button)
- `logo` (square image)
- `art` (optional wide banner, about 2:1; without it the card uses the logo)

The carousel shows the games named in `FEATURED_NAMES`, in that order.

Store new logos in `assets/logos/` and banners in `assets/art/` with clean lowercase file names using hyphens, for example:

```text
new-game-logo.png
```

Large banners should be exported as WebP around 1200px wide (see `assets/art/web/`).

## Deployment (Vercel)

The site is connected to Vercel and redeploys automatically on every push to `main`.

The leaderboard API needs these environment variables on the host:

```text
GITHUB_TOKEN=github fine-grained token with Contents read/write access
GITHUB_OWNER=blackaporia
GITHUB_REPO=starknet-gaming
GITHUB_BRANCH=main
```

## Leaderboard API

`api/leaderboard` reads and posts Rocket Jump scores when the site is deployed with serverless API support. It stores scores in `data/rocket-jump-leaderboard.json` through the GitHub Contents API.

## GitHub Pages Setup (alternative)

To publish this repository with GitHub Pages:

1. Open the repository on GitHub.
2. Go to `Settings`.
3. Open `Pages`.
4. Under `Build and deployment`, choose `Deploy from a branch`.
5. Select branch `main` and folder `/root`.
6. Save.

The included `.nojekyll` file keeps GitHub Pages from running Jekyll processing and serves the static assets directly.

## Source Links

The original collected project links are kept in:

```text
docs/project-links.txt
```

## Community Links

- [Telegram Channel](https://t.me/channel_starknet_gaming)
- [Official X](https://x.com/StarknetGaming)
- [Telegram Group](https://t.me/Starknet_Gaming)
- [Starknet Ecosystem](https://starknet-ecosystem.com/)
