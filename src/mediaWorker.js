const workerUrl = (import.meta.env.VITE_MEDIA_WORKER_URL || "").replace(/\/$/, "");

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export async function prepareOneDriveHls(sourceUrl, accessToken, onStatus = () => {}) {
  if (!workerUrl) throw new Error("The multi-audio processing service is not configured yet. Deploy media-worker and set VITE_MEDIA_WORKER_URL in Vercel.");
  const response = await fetch(workerUrl + "/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + accessToken },
    body: JSON.stringify({ sourceUrl }),
  });
  const created = await response.json().catch(() => ({}));
  if (!response.ok || !created.id) throw new Error(created.error || "Could not start multi-audio processing.");
  const startedAt = Date.now();
  while (Date.now() - startedAt < 4 * 60 * 60 * 1000) {
    await sleep(2500);
    const statusResponse = await fetch(workerUrl + "/api/jobs/" + encodeURIComponent(created.id));
    const status = await statusResponse.json().catch(() => ({}));
    if (!statusResponse.ok) throw new Error(status.error || "Lost the media-processing job. Please try again.");
    onStatus(status);
    if (status.status === "ready" && status.playlistUrl) {
      return {
        playlistUrl: new URL(status.playlistUrl, workerUrl).href,
        audioTracks: status.audioTracks || [],
        expiresAt: status.expiresAt || null,
      };
    }
    if (status.status === "error") throw new Error(status.error || "The video could not be converted to HLS.");
  }
  throw new Error("Video processing is taking too long. Please try again or use a smaller file.");
}
