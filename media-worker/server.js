import express from "express";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT || 8080);
const dataDir = process.env.DATA_DIR || "/data";
const hlsDir = path.join(dataDir, "hls");
const jobs = new Map();
let activeJobs = 0;
const maxConcurrentJobs = Number(process.env.MAX_CONCURRENT_JOBS || 1);
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
const maxBytes = Number(process.env.MAX_SOURCE_BYTES || 20 * 1024 * 1024 * 1024);
const retentionMs = Number(process.env.RETENTION_HOURS || 24) * 60 * 60 * 1000;

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed"));
  },
  exposedHeaders: ["Content-Length", "Content-Range", "Accept-Ranges"],
}));
app.use(express.json({ limit: "16kb" }));
app.use("/hls", express.static(hlsDir, {
  setHeaders(res, filePath) {
    res.setHeader("Cache-Control", "public, max-age=3600");
    if (filePath.endsWith(".m3u8")) res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
    if (filePath.endsWith(".ts")) res.setHeader("Content-Type", "video/mp2t");
  },
}));
app.use("/api/", rateLimit({ windowMs: 60_000, limit: 8, standardHeaders: "draft-7", legacyHeaders: false }));

function run(command, args, timeoutMs = 6 * 60 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-12000); });
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr || command + " exited with code " + code));
    });
  });
}

function validateSource(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new Error("A valid OneDrive streaming URL is required."); }
  const host = url.hostname.toLowerCase();
  const allowed = host === "1drv.ms" || host.endsWith(".1drv.ms") ||
    host === "1drv.com" || host.endsWith(".1drv.com") ||
    host === "onedrive.live.com" || host.endsWith(".onedrive.live.com") ||
    host === "sharepoint.com" || host.endsWith(".sharepoint.com");
  if (url.protocol !== "https:" || !allowed || url.username || url.password) {
    throw new Error("Only HTTPS streaming URLs issued by Microsoft OneDrive/SharePoint are accepted.");
  }
  return url.toString();
}


async function downloadSource(initialUrl, destination) {
  let current = validateSource(initialUrl);
  let response;
  for (let redirects = 0; redirects <= 5; redirects++) {
    response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(2 * 60 * 60 * 1000) });
    if ([301,302,303,307,308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("OneDrive returned an invalid download redirect.");
      current = validateSource(new URL(location, current).toString());
      continue;
    }
    break;
  }
  if (!response?.ok || !response.body) throw new Error("Could not download the OneDrive video to the temporary processing disk (HTTP " + (response?.status || "unknown") + ").");
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize && declaredSize > maxBytes) throw new Error("This video exceeds the configured worker source-size limit.");
  let received = 0;
  const meter = new TransformStream({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maxBytes) throw new Error("This video exceeds the configured worker source-size limit.");
      controller.enqueue(chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body.pipeThrough(meter)), createWriteStream(destination));
  } catch (error) {
    await rm(destination, { force:true }).catch(() => {});
    throw error;
  }
  return received;
}

async function processJob(job, sourceUrl) {
  const outputDir = path.join(hlsDir, job.id);
  await mkdir(outputDir, { recursive: true });
  const sourcePath = path.join(outputDir, "source-video");
  job.status = "downloading";
  job.progress = 2;
  job.sourceBytes = await downloadSource(sourceUrl, sourcePath);
  job.status = "probing";
  const probeJson = await new Promise((resolve, reject) => {
    const child = spawn("ffprobe", ["-v","error","-show_streams","-show_format","-of","json",sourcePath], { stdio:["ignore","pipe","pipe"] });
    let out = "", err = "";
    child.stdout.on("data", c => out += c.toString());
    child.stderr.on("data", c => err = (err + c.toString()).slice(-8000));
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(out) : reject(new Error(err || "Could not inspect this video.")));
  });
  const metadata = JSON.parse(probeJson);
  const sourceSize = Number(metadata.format?.size || 0);
  if (sourceSize && sourceSize > maxBytes) throw new Error("This video exceeds the configured worker source-size limit.");
  const video = metadata.streams.find(s => s.codec_type === "video");
  const audio = metadata.streams.filter(s => s.codec_type === "audio");
  if (!video) throw new Error("The OneDrive file does not contain a video stream.");
  if (!audio.length) throw new Error("No audio tracks were found in this video.");
  if (audio.length > 8) throw new Error("This video has more than 8 audio tracks; this worker currently supports up to 8.");
  const duration = Number(metadata.format?.duration || 0);
  if (duration > 4 * 60 * 60) throw new Error("Videos longer than 4 hours are not supported by this worker yet.");
  job.status = "processing";
  job.progress = 5;
  await run("ffmpeg", [
    "-y","-hide_banner","-loglevel","error","-i",sourcePath,
    "-map","0:"+video.index,"-an","-c:v","libx264","-preset","veryfast","-crf","23",
    "-pix_fmt","yuv420p","-force_key_frames","expr:gte(t,n_forced*6)",
    "-f","hls","-hls_time","6","-hls_playlist_type","vod","-hls_flags","independent_segments",
    "-hls_segment_filename",path.join(outputDir,"video_%05d.ts"),path.join(outputDir,"video.m3u8")
  ]);
  job.progress = 25;
  const audioNames = [];
  for (let i = 0; i < audio.length; i++) {
    const stream = audio[i];
    const language = (stream.tags?.language || "").toLowerCase();
    const title = stream.tags?.title || (language && language !== "und" ? language.toUpperCase() : "Audio " + (i + 1));
    audioNames.push({ index:i, title, language: language || "und" });
    await run("ffmpeg", [
      "-y","-hide_banner","-loglevel","error","-i",sourcePath,
      "-map","0:"+stream.index,"-vn","-c:a","aac","-b:a","160k","-ac","2",
      "-f","hls","-hls_time","6","-hls_playlist_type","vod","-hls_flags","independent_segments",
      "-hls_segment_filename",path.join(outputDir,"audio_"+i+"_%05d.ts"),
      path.join(outputDir,"audio_"+i+".m3u8")
    ]);
    job.progress = 25 + Math.round(((i + 1) / audio.length) * 65);
  }
  const mediaLines = audioNames.map((track, i) => {
    const language = track.language.replace(/[^a-z0-9-]/g, "") || "und";
    const name = track.title.replace(/[",\r\n]/g, "").slice(0, 80);
    return '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="' + name + '",LANGUAGE="' + language + '",DEFAULT=' + (i === 0 ? "YES" : "NO") + ',AUTOSELECT=' + (i === 0 ? "YES" : "NO") + ',URI="audio_' + i + '.m3u8"';
  }).join("\n");
  const master = "#EXTM3U\n#EXT-X-VERSION:3\n" + mediaLines +
    '\n#EXT-X-STREAM-INF:BANDWIDTH=6500000,AVERAGE-BANDWIDTH=4500000,AUDIO="aud"\nvideo.m3u8\n';
  await writeFile(path.join(outputDir,"master.m3u8"), master);
  await rm(sourcePath, { force:true });
  job.status = "ready";
  job.progress = 100;
  job.audioTracks = audioNames;
  job.playlistUrl = "/hls/" + job.id + "/master.m3u8";
  job.finishedAt = Date.now();
  job.expiresAt = Date.now() + retentionMs;
  // Keep only public status data; never return the temporary OneDrive URL.
}

app.get("/health", (_req,res) => res.json({ ok:true, service:"linkplay-media-worker" }));

app.post("/api/jobs", async (req,res) => {
  let sourceUrl;
  try {
    const authorization = req.get("authorization") || "";
    if (!authorization.startsWith("Bearer ")) return res.status(401).json({ error:"Sign in to your personal Microsoft account before preparing this video." });
    const identityResponse = await fetch("https://graph.microsoft.com/v1.0/me?$select=id", {
      headers: { Authorization: authorization },
      signal: AbortSignal.timeout(10000),
    });
    if (!identityResponse.ok) return res.status(401).json({ error:"Your Microsoft sign-in has expired. Reconnect OneDrive and try again." });
    if (activeJobs >= maxConcurrentJobs) return res.status(429).json({ error:"The media worker is busy processing another video. Please wait and try again." });
    sourceUrl = validateSource(req.body?.sourceUrl);
    const id = randomUUID();
    const job = { id, status:"queued", progress:0, createdAt:Date.now(), audioTracks:[] };
    jobs.set(id, job);
    res.status(202).json({ id, status:job.status });
    activeJobs++;
    processJob(job, sourceUrl).catch(async error => {
      job.status = "error";
      job.error = String(error?.message || "Media processing failed").slice(0, 500);
      job.finishedAt = Date.now();
      await rm(path.join(hlsDir,id), { recursive:true, force:true }).catch(() => {});
    }).finally(() => { activeJobs = Math.max(0, activeJobs - 1); });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get("/api/jobs/:id", (req,res) => {
  const job = jobs.get(req.params.id);
  if (!job) return res.status(404).json({ error:"Job not found. Processing jobs are held in memory; redeploy/restart may clear their status." });
  res.json({
    id:job.id, status:job.status, progress:job.progress, error:job.error || null,
    playlistUrl:job.playlistUrl || null, audioTracks:job.audioTracks || [],
    expiresAt:job.expiresAt || null,
  });
});

setInterval(async () => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.expiresAt && job.expiresAt < now) {
      jobs.delete(id);
      await rm(path.join(hlsDir,id), { recursive:true, force:true }).catch(() => {});
    }
  }
}, 30 * 60 * 1000).unref();

await mkdir(hlsDir, { recursive:true });
app.listen(port, () => console.log("LinkPlay media worker listening on " + port));
