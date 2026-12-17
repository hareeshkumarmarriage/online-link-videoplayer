import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { connectAndResolveOneDriveVideo } from "./onedrive";
import { prepareOneDriveHls } from "./mediaWorker";
import {
  Link2, Play, Pause, Radio, AudioLines, Info, ExternalLink,
  Volume2, VolumeX, Maximize, Minimize, PictureInPicture2,
  SkipBack, SkipForward, Gauge, Film
} from "lucide-react";

const STARTER_LINK = "https://1drv.ms/v/c/1D270B48FF4AB1D5/IQRaij_E7QJiSLh_4yC0l61-AdBFdvDnLLPegk9WFb5gYdA";

function getIframeSource(value) {
  const match = value.match(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/i);
  if (!match) return null;
  try {
    const url = new URL(match[1].replace(/&amp;/g, "&"));
    return ["http:", "https:"].includes(url.protocol) && isOneDriveHost(url.hostname) ? url.href : null;
  } catch { return null; }
}
function isOneDriveHost(host) {
  const value = host.toLowerCase();
  return value === "1drv.ms" || value.endsWith(".1drv.ms") ||
    value === "onedrive.live.com" || value.endsWith(".onedrive.live.com") ||
    value === "sharepoint.com" || value.endsWith(".sharepoint.com");
}
function isOneDriveLink(value) {
  try { return isOneDriveHost(new URL(value).hostname); } catch { return false; }
}
function isOneDriveEmbedUrl(value) {
  try {
    const url = new URL(value);
    return isOneDriveLink(value) && (url.pathname.toLowerCase().includes("embed") || url.searchParams.get("embed") === "1");
  } catch { return false; }
}
function isHlsLink(value) { return /\.m3u8(?:$|[?#])/i.test(value); }
function formatTime(value) {
  if (!Number.isFinite(value)) return "0:00";
  const mins = Math.floor(value / 60);
  const secs = Math.floor(value % 60).toString().padStart(2, "0");
  const hours = Math.floor(mins / 60);
  return hours ? `${hours}:${(mins % 60).toString().padStart(2, "0")}:${secs}` : `${mins}:${secs}`;
}

export default function App() {
  const [input, setInput] = useState(STARTER_LINK);
  const [source, setSource] = useState(STARTER_LINK);
  const [mode, setMode] = useState("onedrive-share");
  const [tracks, setTracks] = useState([]);
  const [selectedTrack, setSelectedTrack] = useState("-1");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState("1");
  const [oneDriveFileName, setOneDriveFileName] = useState("");
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || mode.startsWith("onedrive") || !source) return;
    let hls;
    const syncNativeTracks = () => {
      const nativeTracks = video.audioTracks;
      if (!nativeTracks || !nativeTracks.length) return;
      const list = Array.from(nativeTracks).map((track, index) => ({
        id: String(index), name: track.label || track.language || `Audio ${index + 1}`,
      }));
      setTracks(list);
      setSelectedTrack(String(Math.max(0, Array.from(nativeTracks).findIndex(t => t.enabled))));
    };
    if (isHlsLink(source) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(source);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const list = hls.audioTracks.map((track, index) => ({
          id: String(index), name: track.name || track.lang || `Audio ${index + 1}`,
        }));
        setTracks(list);
        setSelectedTrack(hls.audioTrack >= 0 ? String(hls.audioTrack) : (list.length ? "0" : "-1"));
        setMessage(list.length ? "Multiple audio tracks detected. Choose one below." : "This stream does not contain alternate audio tracks.");
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setMessage("The HLS stream could not be loaded. Check the URL, access permissions and CORS settings.");
      });
    } else {
      video.src = source;
      video.load();
      video.addEventListener("loadedmetadata", syncNativeTracks);
      const timer = window.setTimeout(syncNativeTracks, 1000);
      return () => {
        window.clearTimeout(timer);
        video.removeEventListener("loadedmetadata", syncNativeTracks);
        video.removeAttribute("src");
        video.load();
      };
    }
    return () => {
      if (hls) hls.destroy();
      hlsRef.current = null;
      setTracks([]);
    };
  }, [source, mode]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || mode.startsWith("onedrive")) return;
    const update = () => {
      setCurrentTime(video.currentTime || 0);
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      setPlaying(!video.paused);
      setVolume(video.volume);
      setMuted(video.muted);
    };
    ["timeupdate", "loadedmetadata", "durationchange", "play", "pause", "volumechange", "ended"].forEach(e => video.addEventListener(e, update));
    update();
    return () => ["timeupdate", "loadedmetadata", "durationchange", "play", "pause", "volumechange", "ended"].forEach(e => video.removeEventListener(e, update));
  }, [source, mode]);

  async function loadVideo(event) {
    event?.preventDefault();
    const value = input.trim();
    const iframeSource = getIframeSource(value);
    const candidate = iframeSource || value;
    try {
      const parsed = new URL(candidate);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
    } catch {
      setMessage("Paste a valid http/https video URL or a direct MP4/HLS URL.");
      return;
    }
    setTracks([]); setSelectedTrack("-1"); setMessage("");
    setCurrentTime(0); setDuration(0); setPlaying(false); setOneDriveFileName("");
    if (iframeSource) {
      setMode("onedrive-embed");
      setSource(iframeSource);
      setMessage("This is an embed URL. Paste the original OneDrive sharing link to connect through Microsoft Graph and use LinkPlay controls.");
      return;
    }
    if (isOneDriveLink(candidate)) {
      setIsLoading(true);
      try {
        const file = await connectAndResolveOneDriveVideo(candidate);
        setOneDriveFileName(file.name);
        setMode("direct");
        setSource(file.downloadUrl);
        const workerConfigured = Boolean(import.meta.env.VITE_MEDIA_WORKER_URL);
        if (workerConfigured) {
          setMessage("OneDrive connected. Preparing both audio tracks for LinkPlay…");
          try {
            const prepared = await prepareOneDriveHls(file.downloadUrl, file.accessToken, status => {
              const phase = status.status === "probing" ? "Inspecting video and audio tracks" :
                status.status === "processing" ? "Preparing video and audio streams" : "Waiting for media processor";
              setMessage(phase + "… " + (status.progress || 0) + "%");
            });
            setMode("hls");
            setSource(prepared.playlistUrl);
            setMessage("Ready: " + prepared.audioTracks.length + " audio track(s) detected. Choose a track in the Audio language control.");
          } catch (processingError) {
            setMessage("Video connected, but multi-audio preparation failed: " + (processingError?.message || "Unknown processing error") + " Direct playback is available, but track switching may not be supported by this browser.");
          }
        } else {
          setMessage("OneDrive connected. Direct playback is ready. To enable reliable switching between both audio tracks, deploy the media-worker service and configure VITE_MEDIA_WORKER_URL.");
        }
      } catch (error) {
        setMessage(error?.message || "Could not connect to OneDrive.");
      } finally {
        setIsLoading(false);
      }
      return;
    }
    setMode(isHlsLink(candidate) ? "hls" : "direct");
    setSource(candidate);
  }
  function changeAudioTrack(value) {
    setSelectedTrack(value);
    const index = Number(value);
    if (mode === "hls" && hlsRef.current && index >= 0) hlsRef.current.audioTrack = index;
    else if (videoRef.current?.audioTracks && index >= 0) {
      const nativeTracks = videoRef.current.audioTracks;
      for (let i = 0; i < nativeTracks.length; i++) nativeTracks[i].enabled = i === index;
    }
  }
  function togglePlay() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => setMessage("Playback could not start. Try pressing play on the video."));
    else video.pause();
  }
  function seek(value) { if (videoRef.current) videoRef.current.currentTime = Number(value); }
  function setPlayerVolume(value) {
    if (!videoRef.current) return;
    videoRef.current.volume = Number(value);
    videoRef.current.muted = Number(value) === 0;
  }
  function toggleMute() {
    if (!videoRef.current) return;
    videoRef.current.muted = !videoRef.current.muted;
  }
  function changeSpeed(value) {
    setSpeed(value);
    if (videoRef.current) videoRef.current.playbackRate = Number(value);
  }
  async function toggleFullscreen() {
    if (!frameRef.current) return;
    if (!document.fullscreenElement) await frameRef.current.requestFullscreen?.();
    else await document.exitFullscreen?.();
  }
  async function togglePip() {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch { setMessage("Picture-in-picture is not available for this source or browser."); }
  }

  const isOneDrive = mode.startsWith("onedrive");
  const progress = duration ? (currentTime / duration) * 100 : 0;

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="LinkPlay home">
          <span className="brand-mark"><Play size={17} fill="currentColor" /></span>
          <span>link<span className="brand-accent">play</span></span>
        </a>
        <span className="top-note"><span className="live-dot" /> ONLINE PLAYER</span>
      </header>

      <section className="hero">
        <div className="eyebrow"><Radio size={14} /> YOUR VIDEOS, ONE PLAYER</div>
        <h1>Watch from a <span>link.</span></h1>
        <p className="subtitle">Your video, your controls. Paste a link and enjoy.</p>
        <form className="link-form" onSubmit={loadVideo}>
          <div className="link-input-wrap">
            <Link2 size={19} />
            <input aria-label="Video URL or OneDrive embed code" value={input}
              onChange={event => setInput(event.target.value)}
              placeholder="Paste OneDrive, HLS or MP4 video link" spellCheck="false" />
          </div>
          <button className="load-button" type="submit"><Play size={16} fill="currentColor" /> Load video</button>
        </form>
        <div className="supported"><span>SUPPORTED</span><b>OneDrive personal</b><i /><b>HLS audio tracks</b><i /><b>MP4 / WebM</b></div>
      </section>

      <section className="player-section">
        <div className="player-heading">
          <div><span className="section-kicker">NOW PLAYING</span><h2>Your video</h2></div>
          <span className="source-pill"><span className="pill-dot" />{isOneDrive ? "ONEDRIVE PLAYER" : mode === "hls" ? "HLS STREAM" : "DIRECT VIDEO"}</span>
        </div>
        <div className={`player-frame ${isOneDrive ? "provider-frame" : ""}`} ref={frameRef}>
          {isOneDrive ? (
            <iframe key={source} src={source} title="OneDrive video player"
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin" />
          ) : (
            <>
              <video key={source} ref={videoRef} playsInline preload="metadata"
                onLoadStart={() => setIsLoading(true)} onCanPlay={() => setIsLoading(false)}
                onError={() => { setIsLoading(false); setMessage("Could not play this video. Check that the URL is a direct media file or HLS manifest and allows playback from this website."); }} />
              {isLoading && <div className="loading-overlay"><span className="spinner" /> Preparing your video…</div>}
              <div className="video-controls">
                <div className="seek-row">
                  <span>{formatTime(currentTime)}</span>
                  <input aria-label="Seek video" type="range" min="0" max={duration || 0} step="0.1" value={Math.min(currentTime, duration || 0)}
                    onChange={e => seek(e.target.value)} style={{ "--progress": `${progress}%` }} />
                  <span>{formatTime(duration)}</span>
                </div>
                <div className="control-row">
                  <div className="control-group">
                    <button className="icon-button primary-play" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>{playing ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" />}</button>
                    <button className="icon-button" onClick={() => seek(Math.max(0, currentTime - 10))} aria-label="Back 10 seconds"><SkipBack size={18} /></button>
                    <button className="icon-button" onClick={() => seek(Math.min(duration, currentTime + 10))} aria-label="Forward 10 seconds"><SkipForward size={18} /></button>
                    <div className="volume-control">
                      <button className="icon-button" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>{muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
                      <input aria-label="Volume" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={e => setPlayerVolume(e.target.value)} />
                    </div>
                  </div>
                  <div className="control-group right-controls">
                    <label className="speed-control"><Gauge size={15} /><select aria-label="Playback speed" value={speed} onChange={e => changeSpeed(e.target.value)}><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="1.75">1.75×</option><option value="2">2×</option></select></label>
                    <button className="icon-button" onClick={togglePip} aria-label="Picture in picture"><PictureInPicture2 size={18} /></button>
                    <button className="icon-button" onClick={toggleFullscreen} aria-label="Fullscreen"><Maximize size={18} /></button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="player-tools">
          <div className="audio-control">
            <span className="audio-icon"><AudioLines size={18} /></span>
            <div className="audio-label"><b>Audio language</b><small>{isOneDrive ? "Managed by OneDrive" : tracks.length ? `${tracks.length} audio tracks found` : "No alternate tracks detected"}</small></div>
            <select aria-label="Select audio track" value={selectedTrack} onChange={e => changeAudioTrack(e.target.value)}
              disabled={isOneDrive || tracks.length === 0}>
              <option value="-1">{isOneDrive ? "OneDrive controls" : tracks.length ? "Choose track" : "No alternate tracks"}</option>
              {tracks.map(track => <option value={track.id} key={track.id}>{track.name}</option>)}
            </select>
          </div>
          <div className="source-link"><a href={source} target="_blank" rel="noreferrer">Open source <ExternalLink size={14} /></a></div>
        </div>
        {isOneDrive && <div className="notice"><Info size={16} /><span><b>OneDrive audio limitation:</b> this video is playing inside Microsoft's embedded player. Its audio-track menu, if provided by Microsoft for this file, must be used inside that player. A website cannot add its own audio selector to an embedded cross-origin player. For LinkPlay's own audio selector, the source must provide an HLS stream with alternate audio tracks or a direct video format/browser that exposes them.</span></div>}
        {oneDriveFileName && <div className="notice"><Info size={16} /><span><b>OneDrive connected:</b> {oneDriveFileName}. The original file remains in your OneDrive; LinkPlay uses its temporary Microsoft Graph streaming URL.</span></div>}{message && <div className="notice"><Info size={16} /><span>{message}</span></div>}
      </section>

      <section className="help-card">
        <div className="help-icon"><Film size={20} /></div>
        <div><h3>A better way to watch</h3><p>Use the custom controls for seeking, volume, playback speed, picture-in-picture and fullscreen. HLS streams can also expose selectable audio languages. OneDrive embeds use Microsoft's own playback controls because their internal player cannot be controlled by an external website.</p></div>
      </section>
      <footer><span>LINKPLAY</span><span>Simple video playback from your links.</span></footer>
    </main>
  );
}
