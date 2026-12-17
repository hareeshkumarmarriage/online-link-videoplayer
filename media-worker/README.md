# LinkPlay media worker

This is a separate Docker service for converting a temporary Microsoft Graph OneDrive download URL into HLS with one selectable rendition per audio stream. The original source remains in OneDrive. The worker temporarily copies the Microsoft download stream to its mounted disk while transcoding, then deletes that temporary source copy. The generated HLS output is also temporary and stored on the worker's mounted disk.

## Deploy

Deploy this repository using the included `render.yaml` Blueprint, or deploy `media-worker/` as a Docker web service on a host that supports long-running containers and a persistent disk. Mount persistent storage at `/data`, expose port `8080`, and set:

- `ALLOWED_ORIGINS=https://online-link-videoplayer.vercel.app`
- `RETENTION_HOURS=24` (optional)
- `MAX_SOURCE_BYTES=21474836480` (optional; enforced during download)
- `MAX_CONCURRENT_JOBS=1` (recommended)

The image installs FFmpeg and ffprobe. The worker needs outbound HTTPS access to Microsoft OneDrive/SharePoint download hosts. It must have enough disk for temporary HLS output and enough CPU for H.264 encoding. A persistent disk is required because HLS segments must remain available after the job is processed.

## LinkPlay frontend configuration

Set these Vite build-time variables in the Vercel project:

- `VITE_MEDIA_WORKER_URL=https://YOUR-WORKER-HOST`

Then redeploy the frontend. Do not add a client secret. The worker URL is public by design; the API validates Microsoft-hosted HTTPS URLs and rate-limits job creation. For a public production service, add stronger user authentication, per-user quotas, monitoring, and storage cleanup before opening it to unrestricted traffic.

## API

- `GET /health`
- `POST /api/jobs` with `Authorization: Bearer <Microsoft Graph access token>` and JSON: `{"sourceUrl":"https://...temporary-Microsoft-download-url..."}`. The worker validates the delegated token against Microsoft Graph before starting a job.
- `GET /api/jobs/:id` returns `queued | probing | processing | ready | error`
- When ready, `playlistUrl` is an HLS master manifest with separate audio playlists.

The OneDrive download URL is temporary and is never returned by this service. Jobs and status are in memory, so restarting the worker loses job status; completed HLS output remains on disk until expiry cleanup. This first version supports up to 8 audio tracks and videos up to 4 hours. It transcodes to H.264/AAC and can take a while for large videos. The worker is intentionally limited to one concurrent transcode by default. Job creation requires a valid Microsoft Graph delegated access token; completed HLS paths use unguessable job IDs and expire automatically. Before public production use, add per-user quotas, monitoring, and durable job state. CORS and IP rate limits are additional protections, not authentication.
