import { useEffect, useRef, useState } from "react";
import Hls from "hls.js";
import { Link2, Play, Radio, AudioLines, Info, ExternalLink } from "lucide-react";

const STARTER_LINK = "https://1drv.ms/v/c/1D270B48FF4AB1D5/IQRaij_E7QJiSLh_4yC0l61-AdBFdvDnLLPegk9WFb5gYdA";

function getIframeSource(value) {
  const match = value.match(/<iframe\\b[^>]*\\bsrc\\s*=\\s*["']([^"']+)["'][^>]*>/i);
  if (!match) return null;
  try {
    const url = new URL(match[1].replace(/&amp;/g, "&"));
    return ["http:", "https:"].includes(url.protocol) && isOneDriveHost(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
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
    return isOneDriveLink(value) &&
      (url.pathname.toLowerCase().includes("embed") || url.searchParams.get("embed") === "1");
  } catch { return false; }
}

function isHlsLink(value) {
  return /\\.m3u8(?:$|[?#])/i.test(value);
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
    if (!video || mode.startsWith("onedrive") || !source) return;
    let hls;

    const updateNativeTracks = () => {
      const nativeTracks = video.audioTracks;
      if (!nativeTracks || !nativeTracks.length) return;
      const list = Array.from(nativeTracks).map((track, index) => ({
        id: String(index), name: track.label || track.language || `Audio ${index + 1}`,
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
          id: String(index), name: track.name || track.lang || `Audio ${index + 1}`,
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
    const iframeSource = getIframeSource(value);
    const candidate = iframeSource || value;
    try {
      const parsed = new URL(candidate);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
    } catch {
      setMessage("Paste a valid http/https video URL or the complete OneDrive iframe embed code.");
      return;
    }

    setTracks([]);
    setSelectedTrack("-1");
    setMessage("");
    setIsLoading(false);

    if (iframeSource) {
      setMode("onedrive-embed");
      setSource(iframeSource);
    } else if (isOneDriveLink(candidate)) {
      // Try the share URL in an iframe. Some OneDrive links permit this; others
      // block framing and require a provider-generated Embed URL/code instead.
      setMode(isOneDriveEmbedUrl(candidate) ? "onedrive-embed" : "onedrive-share");
      setSource(candidate);
    } else {
      setMode(isHlsLink(candidate) ? "hls" : "direct");
      setSource(candidate);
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

  const isOneDrive = mode.startsWith("onedrive");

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
              aria-label="Video URL or OneDrive embed code"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Paste OneDrive link, iframe code, HLS or MP4 URL"
              spellCheck="false"
            />
          </div>
          <button className="load-button" type="submit"><Play size={16} fill="currentColor" /> Load video</button>
        </form>

        <div className="supported">
          <span>Works with</span><b>OneDrive links / embed code</b><i /> <b>HLS (.m3u8)</b><i /> <b>MP4 / WebM</b>
        </div>
      </section>

      <section className="player-section">
        <div className="player-heading">
          <div><span className="section-kicker">NOW PLAYING</span><h2>Your video</h2></div>
          <span className="source-pill">{isOneDrive ? (mode === "onedrive-embed" ? "ONEDRIVE EMBED" : "ONEDRIVE LINK · EMBED ATTEMPT") : mode === "hls" ? "HLS STREAM" : "DIRECT VIDEO"}</span>
        </div>

        <div className="player-frame">
          {isOneDrive ? (
            <iframe
              key={source}
              src={source}
              title="OneDrive video player"
              allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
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
          {isLoading && <div className="loading-overlay">Loading video…</div>}
        </div>

        <div className="player-tools">
          <div className="audio-control">
            <span className="audio-icon"><AudioLines size={18} /></span>
            <div className="audio-label"><b>Audio track</b><small>{tracks.length ? `${tracks.length} track${tracks.length === 1 ? "" : "s"} available` : "Track switching depends on the video source"}</small></div>
            <select
              aria-label="Select audio track"
              value={selectedTrack}
              onChange={(event) => changeAudioTrack(event.target.value)}
              disabled={isOneDrive || tracks.length === 0}
            >
              <option value="-1">{isOneDrive ? "Use OneDrive player" : tracks.length ? "Select track" : "No tracks detected"}</option>
              {tracks.map((track) => <option value={track.id} key={track.id}>{track.name}</option>)}
            </select>
          </div>
          <div className="source-link">
            <a href={source} target="_blank" rel="noreferrer">Open source <ExternalLink size={14} /></a>
          </div>
        </div>
        {isOneDrive && (
          <div className="notice">
            <Info size={16} />
            <span>If the player area is blank or says it refused to connect, OneDrive is blocking this share link from being embedded. In OneDrive, use <b>Embed</b> (if available) and paste the complete iframe code here. The player will extract its safe OneDrive URL automatically.</span>
          </div>
        )}
        {message && <div className="notice"><Info size={16} /><span>{message}</span></div>}
      </section>

      <section className="help-card">
        <div className="help-icon"><AudioLines size={20} /></div>
        <div>
          <h3>About OneDrive and audio tracks</h3>
          <p>LinkPlay now tries to show OneDrive share links in the player and accepts the complete iframe embed code generated by OneDrive. Microsoft may block ordinary share links from being framed on external websites, so a provider-generated embed URL is the reliable option where your account offers it. OneDrive's internal audio controls remain inside OneDrive and cannot be controlled by this website. For selectable audio in LinkPlay, use an HLS <code>.m3u8</code> link with alternate audio renditions.</p>
        </div>
      </section>

      <footer><span>LINKPLAY</span><span>Simple video playback from your links.</span></footer>
    </main>
  );
}
