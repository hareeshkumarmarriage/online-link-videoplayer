# LinkPlay — Online Video Player

A React + Vite online video player for shared OneDrive links, direct video files, and HLS streams.

## Features

- Paste a video URL and load it in the player.
- OneDrive / SharePoint links open using the provider's embedded player.
- Direct MP4 and WebM URLs play with native browser controls.
- HLS `.m3u8` streams play with [hls.js](https://github.com/video-dev/hls.js).
- Select alternate audio renditions when the HLS manifest exposes them.
- Responsive dark interface for desktop and mobile.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Create a production build:

```bash
npm run build
npm run preview
```

## Deploy to Vercel

1. Open [Vercel](https://vercel.com/new).
2. Import `hareeshkumarmarriage/online-link-videoplayer` from GitHub.
3. Keep the project root as `./`.
4. Use the Vite preset, build command `npm run build`, and output directory `dist` (Vercel normally detects these automatically).
5. Click **Deploy**.

Future commits to the connected production branch will trigger deployments automatically. See the [Vite deployment guide](https://vite.dev/guide/static-deploy#vercel).

## Audio track support — important

**A OneDrive iframe cannot expose its internal media element or audio-track API to this React app.** The browser's same-origin security boundary prevents this app from reading or changing tracks inside the OneDrive player. The OneDrive player may have its own audio/language menu, depending on the file and OneDrive UI.

For the custom audio selector in LinkPlay, provide either:

- An HLS `.m3u8` URL whose playlist contains alternate audio renditions; or
- A direct video URL where the browser exposes multiple audio tracks (support varies by browser).

HLS streams must be publicly reachable and permit cross-origin requests (CORS) from the deployed site. A normal OneDrive share URL is not a direct MP4/HLS media URL, so it is played as an embed instead.

## Supported URL types

| URL type | Playback | Custom audio selector |
|---|---|---|
| OneDrive / SharePoint share link | Provider iframe | Not accessible to this app |
| HLS `.m3u8` | hls.js or native browser | Yes, if alternate tracks exist |
| Direct MP4 / WebM | HTML video element | Only where browser exposes tracks |

## Project structure

```text
src/
  App.jsx
  main.jsx
  styles.css
index.html
package.json
vite.config.js
vercel.json
```
