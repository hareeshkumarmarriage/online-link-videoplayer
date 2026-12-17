import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Link2, Play, Radio, AudioLines, Info, ExternalLink } from "lucide-react";

const STARTER_LINK = "https://1drv.ms/v/c/1D270B48FF4AB1D5/IQBaij_E7QJiSLh_4yC0l61-ASbdl2zyvbfuvgkY_MC-vNo?e=q5C3Px";

function isOneDriveLink(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host.includes("1drv.ms") || host.includes("onedrive.live.com") || host.includes("sharepoint.com");
  } catch { return false; }
}

function isOneDriveEmbedUrl(value) {
  try {
    const url = new URL(value);
    return /(^|\.)onedrive\.live\.com$/i.test(url.hostname) && url.pathname.toLowerCase().includes("embed");
  } catch {
    return false;
  }
}

function isHlsLink(value) {
  return /\.m3u8(?:$|[?#])/i.test(value);
}

export default function App() {
  const [input, setInput] = useState(STARTER_LINK);
  const [source, setSource] = useState(STARTER_LINK);
  const [mode, setMode] = useState("onedrive-share");
  const [tracks, setTracks] = useState([]);
  const [selectedTrack, setSelectedTrack] = useState("-1");
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const videoRef = useRef(null);
  const hlsRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || mode === "onedrive-share" || mode === "onedrive-embed" || !source) return;
    let hls;

    const updateNativeTracks = () => {
      const nativeTracks = video.audioTracks;
      if (!nativeTracks || !nativeTracks.length) return;
      const list = Array.from(nativeTracks).map((track, index) => ({
        id: String(index),
        name: track.label || track.language || `Audio ${index + 1}`,
      }));
      setTracks(list);
      setSelectedTrack("0");
      setMessage("Audio tracks detected by your browser.");
    };

    if (isHlsLink(source) && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true });
      hlsRef.current = hls;
      hls.loadSource(source);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        const list = hls.audioTracks.map((track, index) => ({
          id: String(index),
          name: track.name || track.lang || `Audio ${index + 1}`,
        }));
        setTracks(list);
        setSelectedTrack(hls.audioTrack >= 0 ? String(hls.audioTrack) : "0");
        setMessage(list.length ? "Choose an audio language from the selector." : "This stream has no alternate audio tracks.");
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) setMessage("The HLS stream could not be loaded. Check that the URL is public and allows playback from this website (CORS).");
      });
    } else {
      video.src = source;
      video.load();
      video.addEventListener("loadedmetadata", updateNativeTracks);
      const timer = window.setTimeout(updateNativeTracks, 1200);
      return () => {
        window.clearTimeout(timer);
        video.removeEventListener("loadedmetadata", updateNativeTracks);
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

  function loadVideo(event) {
    event?.preventDefault();
    const value = input.trim();
    try {
      const parsed = new URL(value);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
    } catch {
      setMessage("Enter a valid public http or https video link.");
      return;
    }

    setTracks([]);
    setSelectedTrack("-1");
    setMessage("");
    setIsLoading(false);
    if (isOneDriveLink(value)) {
      setMode(isOneDriveEmbedUrl(value) ? "onedrive-embed" : "onedrive-share");
      setSource(value);
    } else {
      setMode(isHlsLink(value) ? "hls" : "direct");
      setSource(value);
    }
  }

  function changeAudioTrack(value) {
    setSelectedTrack(value);
    const index = Number(value);
    if (mode === "hls" && hlsRef.current && index >= 0) {
      hlsRef.current.audioTrack = index;
    } else if (videoRef.current?.audioTracks && index >= 0) {
      const nativeTracks = videoRef.current.audioTracks;
      for (let i = 0; i < nativeTracks.length; i++) nativeTracks[i].enabled = i === index;
    }
  }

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
        <p className="subtitle">Paste a shared video URL and play it in a clean, distraction-free space.</p>

        <form className="link-form" onSubmit={loadVideo}>
          <div className="link-input-wrap">
            <Link2 size={19} />
            <input
              aria-label="Video URL"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Paste OneDrive, HLS or direct video URL"
              spellCheck="false"
            />
          </div>
          <button className="load-button" type="submit"><Play size={16} fill="currentColor" /> Load video</button>
        </form>

        <div className="supported">
          <span>Works with</span><b>OneDrive links</b><i /> <b>HLS (.m3u8)</b><i /> <b>MP4 / WebM</b>
        </div>
      </section>

      <section className="player-section">
        <div className="player-heading">
          <div><span className="section-kicker">NOW PLAYING</span><h2>Your video</h2></div>
          <span className="source-pill">{mode.startsWith("onedrive") ? (mode === "onedrive-embed" ? "ONEDRIVE EMBED" : "ONEDRIVE LINK") : mode === "hls" ? "HLS STREAM" : "DIRECT VIDEO"}</span>
        </div>

        <div className="player-frame">
          {mode === "onedrive-share" ? (
            <div className="embed-fallback">
              <div className="fallback-symbol"><ExternalLink size={25} /></div>
              <h3>Open this video in OneDrive</h3>
              <p>OneDrive sharing links usually cannot play inside another website. Open the video directly, or paste a genuine Embed URL from OneDrive.</p>
              <a className="open-onedrive" href={source} target="_blank" rel="noreferrer">Open in OneDrive <ExternalLink size={14} /></a>
            </div>
          ) : mode === "onedrive-embed" ? (
            <iframe
              key={source}
              src={source}
              title="OneDrive embedded video"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
            />
          ) : (
            <video
              key={source}
              ref={videoRef}
              controls
              playsInline
              preload="metadata"
              onLoadStart={() => setIsLoading(true)}
              onCanPlay={() => setIsLoading(false)}
              onError={() => { setIsLoading(false); setMessage("Could not play this video. Make sure the URL points to a media file or HLS manifest and permits cross-origin playback."); }}
            />
          )}
          {mode !== "onedrive" && isLoading && <div className="loading-overlay">Loading video…</div>}
        </div>

        <div className="player-tools">
          <div className="audio-control">
            <span className="audio-icon"><AudioLines size={18} /></span>
            <div className="audio-label"><b>Audio track</b><small>{tracks.length ? `${tracks.length} track${tracks.length === 1 ? "" : "s"} available` : "Track switching depends on the video source"}</small></div>
            <select
              aria-label="Select audio track"
              value={selectedTrack}
              onChange={(event) => changeAudioTrack(event.target.value)}
              disabled={mode.startsWith("onedrive") || tracks.length === 0}
            >
              <option value="-1">{mode.startsWith("onedrive") ? "Use OneDrive player" : tracks.length ? "Select track" : "No tracks detected"}</option>
              {tracks.map((track) => <option value={track.id} key={track.id}>{track.name}</option>)}
            </select>
          </div>
          <div className="source-link">
            <a href={source} target="_blank" rel="noreferrer">Open source <ExternalLink size={14} /></a>
          </div>
        </div>
        {message && <div className="notice"><Info size={16} /><span>{message}</span></div>}
      </section>

      <section className="help-card">
        <div className="help-icon"><AudioLines size={20} /></div>
        <div>
          <h3>About audio track switching</h3>
          <p>Ordinary OneDrive share links may block iframe playback; use the Open in OneDrive action or paste a genuine OneDrive Embed URL. OneDrive audio tracks remain controlled by OneDrive. For selectable audio in this player, use a direct HLS <code>.m3u8</code> link with alternate audio renditions, or a direct video file whose browser exposes multiple audio tracks.</p>
        </div>
      </section>

      <footer><span>LINKPLAY</span><span>Simple video playback from your links.</span></footer>
    </main>
  );
}