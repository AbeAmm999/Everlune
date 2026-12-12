"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";

type EventData = { id: string; title: string; event_date: string | null; venue: string | null; welcome_message: string | null };
type Entry = { id: string; guest_name: string; message: string; created_at: string };
type GuestMedia = { id: string; caption: string | null; created_at: string; media_type: "image" | "video" | "audio" | "file"; content_type?: string | null; file_name?: string | null; media_url: string };

const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export default function GuestbookPage({ params }: { params: { slug: string } }) {
  const [event, setEvent] = useState<EventData | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [mediaItems, setMediaItems] = useState<GuestMedia[]>([]);
  const [guestName, setGuestName] = useState("");
  const [message, setMessage] = useState("");
  const [caption, setCaption] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [recordingFile, setRecordingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [recordingKind, setRecordingKind] = useState<"video" | "audio" | "audio-ready" | "">("");
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);
  const [storyFilter, setStoryFilter] = useState<"original" | "warm" | "soft" | "mono">("warm");
  const [storyTemplate, setStoryTemplate] = useState<"classic" | "blush" | "minimal">("blush");
  const [storyBusy, setStoryBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordedBytesRef = useRef(0);
  const limitReachedRef = useRef(false);
  const MAX_RECORDING_BYTES = 50 * 1024 * 1024;

  useEffect(() => {
    const file = photo || recordingFile;
    if (!file) { setPreviewUrl(""); return; }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo, recordingFile]);

  useEffect(() => {
    if (cameraPreviewRef.current && cameraStream) {
      cameraPreviewRef.current.srcObject = cameraStream;
      void cameraPreviewRef.current.play().catch(() => {});
    }
  }, [cameraStream, recordingKind]);

  const MAX_MEDIA_BYTES = 49 * 1024 * 1024;

  async function compressPhoto(file: File): Promise<File> {
    if (file.size <= MAX_MEDIA_BYTES) return file;
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    let scale = Math.min(1, 3000 / Math.max(bitmap.width, bitmap.height));
    let quality = 0.88;
    let blob: Blob | null = null;
    for (let attempt = 0; attempt < 14; attempt++) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot compress the selected photo.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_MEDIA_BYTES) break;
      if (quality > 0.5) quality -= 0.1;
      else scale *= 0.78;
    }
    bitmap.close();
    if (!blob || blob.size > MAX_MEDIA_BYTES) throw new Error("This photo could not be reduced below 50 MB. Please choose another photo.");
    const base = file.name.replace(/\\.[^.]+$/, "") || "photo";
    return new File([blob], base + "-compressed.jpg", { type: "image/jpeg", lastModified: Date.now() });
  }

  async function compressVideo(file: File): Promise<File> {
    if (file.size <= MAX_MEDIA_BYTES) return file;
    if (typeof MediaRecorder === "undefined") throw new Error("Video compression is not supported by this browser. Please choose a smaller video.");
    const video = document.createElement("video");
    const sourceUrl = URL.createObjectURL(file);
    video.preload = "auto";
    video.playsInline = true;
    video.muted = false;
    video.volume = 0;
    video.src = sourceUrl;
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("Could not read this video."));
      });
      const capture = (video as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream });
      const stream = capture.captureStream?.() || capture.mozCaptureStream?.();
      if (!stream) throw new Error("Video compression is not supported on this device. Please choose a smaller video.");
      const mime = ["video/webm;codecs=vp8,opus", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
      if (!mime) throw new Error("This browser cannot compress this video format. Please choose a smaller video.");
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1200000, audioBitsPerSecond: 96000 });
      const chunks: Blob[] = [];
      const finished = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => reject(new Error("Video compression failed. Please choose a smaller video."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: "video/webm" }));
        video.onended = () => { if (recorder.state !== "inactive") recorder.stop(); };
      });
      recorder.start(1000);
      await video.play();
      setStatus("Compressing video to fit the 50 MB upload limit. Keep this page open...");
      const compressed = await finished;
      stream.getTracks().forEach(track => track.stop());
      if (compressed.size > MAX_MEDIA_BYTES) throw new Error("This video is still over 50 MB after compression. Please choose a shorter video.");
      const base = file.name.replace(/\\.[^.]+$/, "") || "video";
      return new File([compressed], base + "-compressed.webm", { type: "video/webm", lastModified: Date.now() });
    } finally {
      video.pause();
      video.removeAttribute("src");
      URL.revokeObjectURL(sourceUrl);
    }
  }

  async function loadGuestbook() {
    if (!apiUrl || !publicKey) { setStatus("Guestbook service is not configured yet."); setLoading(false); return; }
    try {
      const response = await fetch(apiUrl + "/functions/v1/everlune-guestbook?slug=" + encodeURIComponent(params.slug), {
        headers: { apikey: publicKey }, cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "This guestbook is unavailable.");
      setEvent(result.event); setEntries(result.entries || []); setMediaItems(result.media || []);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not load this guestbook.");
    } finally { setLoading(false); }
  }

  useEffect(() => { loadGuestbook(); }, [params.slug]);

  async function startRecording(kind: "video" | "audio") {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setStatus("Recording is not supported by this browser. You can still take or upload a photo.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === "video" ? { video: { facingMode: "environment" }, audio: true } : { audio: true }
      );
      if (kind === "audio") {
        streamRef.current = stream;
        setRecordingKind("audio-ready");
        setStatus("Microphone ready. Press the red record button when you are ready.");
        return;
      }
      const candidates = kind === "video"
        ? ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
        : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      streamRef.current = stream;
      if (kind === "video") setCameraStream(stream);
      chunksRef.current = [];
      recordedBytesRef.current = 0;
      limitReachedRef.current = false;
      recorderRef.current = recorder;
      setRecordingKind(kind);
      setStatus(kind === "video" ? "Recording video. Recording stops automatically at 50 MB." : "Recording audio. Recording stops automatically at 50 MB.");
      recorder.ondataavailable = event => {
        if (event.data.size <= 0 || limitReachedRef.current) return;
        if (recordedBytesRef.current + event.data.size > MAX_RECORDING_BYTES) {
          limitReachedRef.current = true;
          setStatus("50 MB recording limit reached. Finishing your recording...");
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        chunksRef.current.push(event.data);
        recordedBytesRef.current += event.data.size;
        if (recordedBytesRef.current >= MAX_RECORDING_BYTES) {
          limitReachedRef.current = true;
          setStatus("50 MB recording limit reached. Finishing your recording...");
          if (recorder.state !== "inactive") recorder.stop();
        }
      };
      recorder.onstop = () => {
        const rawType = recorder.mimeType || (kind === "video" ? "video/webm" : "audio/webm");
        const contentType = rawType.split(";")[0];
        const blob = new Blob(chunksRef.current, { type: contentType });
        if (blob.size > 0) {
          const extension = contentType === "video/mp4" ? "mp4" : contentType === "audio/mp4" ? "m4a" : contentType === "audio/ogg" ? "ogg" : "webm";
          setRecordingFile(new File([blob], "everlune-" + kind + "-" + Date.now() + "." + extension, { type: contentType }));
          setPhoto(null);
          setStatus(limitReachedRef.current ? "50 MB limit reached. Your recording is ready. Preview it before submitting." : "Recording ready. Preview it before submitting.");
        } else {
          setStatus("No recording was captured. Please try again.");
        }
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        setCameraStream(null);
        recorderRef.current = null;
        setRecordingKind("");
      };
      recorder.start(500);
    } catch {
      setStatus("Camera or microphone permission was denied or unavailable. Allow access in your browser settings and try again.");
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      setCameraStream(null);
      setRecordingKind("");
    }
  }

  function beginAudioRecording() {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") return;
    try {
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recordedBytesRef.current = 0;
      limitReachedRef.current = false;
      recorderRef.current = recorder;
      setRecordingKind("audio");
      setStatus("Recording audio. Recording stops automatically at 50 MB.");
      recorder.ondataavailable = event => {
        if (event.data.size <= 0 || limitReachedRef.current) return;
        if (recordedBytesRef.current + event.data.size > MAX_RECORDING_BYTES) {
          limitReachedRef.current = true;
          setStatus("50 MB recording limit reached. Finishing your recording...");
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        chunksRef.current.push(event.data);
        recordedBytesRef.current += event.data.size;
        if (recordedBytesRef.current >= MAX_RECORDING_BYTES) {
          limitReachedRef.current = true;
          setStatus("50 MB recording limit reached. Finishing your recording...");
          if (recorder.state !== "inactive") recorder.stop();
        }
      };
      recorder.onstop = () => {
        const contentType = (recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type: contentType });
        if (blob.size > 0) {
          const extension = contentType === "audio/mp4" ? "m4a" : contentType === "audio/ogg" ? "ogg" : "webm";
          setRecordingFile(new File([blob], "everlune-audio-" + Date.now() + "." + extension, { type: contentType }));
          setPhoto(null);
          setStatus(limitReachedRef.current ? "50 MB limit reached. Your recording is ready. Preview it before submitting." : "Recording ready. Preview it before submitting.");
        } else setStatus("No recording was captured. Please try again.");
        stream.getTracks().forEach(track => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecordingKind("");
      };
      recorder.start(500);
    } catch {
      stream.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      setRecordingKind("");
      setStatus("Could not start audio recording. Please try again.");
    }
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }

  useEffect(() => () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
  }, []);

  async function createStoryFile() {
    if (!photo) { setStatus("Choose a photo first to create your Story."); return null; }
    setStoryBusy(true);
    try {
      const image = await createImageBitmap(photo);
      const canvas = document.createElement("canvas");
      canvas.width = 1080; canvas.height = 1920;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Story editor is not supported on this device.");
      const palettes = {
        classic: { bg: "#f7eee9", ink: "#754c50", accent: "#c9a77c" },
        blush: { bg: "#f8e9e8", ink: "#754c50", accent: "#d9a7a5" },
        minimal: { bg: "#fffdf9", ink: "#49383a", accent: "#c9a77c" },
      } as const;
      const palette = palettes[storyTemplate];
      ctx.fillStyle = palette.bg; ctx.fillRect(0, 0, 1080, 1920);
      const frame = { x: 76, y: 190, w: 928, h: 1180 };
      ctx.fillStyle = "#fffdfc"; ctx.fillRect(frame.x - 24, frame.y - 24, frame.w + 48, frame.h + 48);
      const scale = Math.max(frame.w / image.width, frame.h / image.height);
      const sw = frame.w / scale, sh = frame.h / scale;
      const sx = (image.width - sw) / 2, sy = (image.height - sh) / 2;
      ctx.save();
      ctx.filter = storyFilter === "mono" ? "grayscale(1) contrast(1.04)" : storyFilter === "warm" ? "sepia(.18) saturate(1.12)" : storyFilter === "soft" ? "saturate(.82) brightness(1.06)" : "none";
      ctx.drawImage(image, sx, sy, sw, sh, frame.x, frame.y, frame.w, frame.h);
      ctx.restore(); image.close();
      const shade = ctx.createLinearGradient(0, frame.y + frame.h * .58, 0, frame.y + frame.h);
      shade.addColorStop(0, "rgba(30,15,18,0)"); shade.addColorStop(1, "rgba(30,15,18,.5)");
      ctx.fillStyle = shade; ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
      ctx.textAlign = "center";
      ctx.fillStyle = palette.ink;
      ctx.font = "italic 42px Georgia, serif";
      ctx.fillText("A beautiful day to remember", 540, 105);
      ctx.fillStyle = "#fff";
      ctx.font = "600 52px Georgia, serif";
      const title = event?.title || "Our Wedding Day";
      ctx.fillText(title.length > 30 ? title.slice(0, 27) + "…" : title, 540, 1260);
      ctx.font = "30px Arial, sans-serif";
      ctx.fillText("Captured with love · Everlune", 540, 1320);
      ctx.fillStyle = palette.accent;
      ctx.fillRect(420, 1420, 240, 3);
      ctx.fillStyle = palette.ink;
      ctx.font = "italic 40px Georgia, serif";
      ctx.fillText("Every moment, a beautiful memory.", 540, 1510);
      ctx.font = "26px Arial, sans-serif";
      ctx.fillText("SHARE THE LOVE", 540, 1770);
      return await new Promise<File>((resolve, reject) => canvas.toBlob(blob => {
        if (!blob) { reject(new Error("Could not export your Story.")); return; }
        resolve(new File([blob], "everlune-story.png", { type: "image/png" }));
      }, "image/png"));
    } finally { setStoryBusy(false); }
  }

  async function downloadStory() {
    try {
      const file = await createStoryFile();
      if (!file) return;
      const url = URL.createObjectURL(file);
      const link = document.createElement("a"); link.href = url; link.download = file.name; link.click();
      URL.revokeObjectURL(url);
      setStatus("Your wedding Story is ready to share.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Could not create your Story."); }
  }

  async function shareStory() {
    try {
      const file = await createStoryFile();
      if (!file) return;
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Wedding memory", text: "A memory shared with Everlune." });
      } else {
        const url = URL.createObjectURL(file);
        const link = document.createElement("a"); link.href = url; link.download = file.name; link.click();
        URL.revokeObjectURL(url);
        setStatus("Direct sharing is not available here. Your Story was downloaded instead.");
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") setStatus(error.message);
    }
  }

  async function submitMemory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!apiUrl || !publicKey) return;
    setSending(true); setStatus("");
    const form = new FormData();
    form.set("guestName", guestName); form.set("message", message); form.set("caption", caption);
    const honeypot = e.currentTarget.elements.namedItem("website") as HTMLInputElement | null;
    form.set("website", honeypot?.value || "");
    if (photo) form.set("photo", photo);
    else if (recordingFile) form.set("media", recordingFile);
    else if (attachedFile) form.set("attachment", attachedFile);
    try {
      const response = await fetch(apiUrl + "/functions/v1/everlune-guestbook?slug=" + encodeURIComponent(params.slug), {
        method: "POST", headers: { apikey: publicKey }, body: form,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send your memory.");
      setStatus(result.message || "Thank you for sharing your memory.");
      setGuestName(""); setMessage(""); setCaption(""); setPhoto(null); setRecordingFile(null); setAttachedFile(null);
      const input = document.getElementById("guest-photo") as HTMLInputElement | null;
      if (input) input.value = "";
      const attachmentInput = document.getElementById("guest-attachment") as HTMLInputElement | null;
      if (attachmentInput) attachmentInput.value = "";
      await loadGuestbook();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not send your memory.");
    } finally { setSending(false); }
  }

  if (loading) return <main className="guestPage"><p>Opening your guestbook...</p></main>;
  if (!event) return <main className="guestPage"><div className="guestCard"><Link className="wordmark" href="/">Everlune<span>.</span></Link><h1>Guestbook unavailable</h1><p>{status || "This event link may be incorrect or the guestbook is not published."}</p></div></main>;

  return (
    <main className="guestPage">
      <header className="guestHeader"><Link className="wordmark" href="/">Everlune<span>.</span></Link><span>EVERY MOMENT, A BEAUTIFUL MEMORY</span></header>
      <section className="guestHero">
        <div className="eyebrow centered">A LITTLE SPACE FOR YOUR WISHES</div>
        <h1>{event.title}</h1>
        <p>{[event.event_date, event.venue].filter(Boolean).join(" · ")}</p>
        {event.welcome_message && <p className="guestWelcome">{event.welcome_message}</p>}
      </section>
      <section className="guestContent">
        <div className="guestCard">
          <div className="eyebrow">SHARE A MEMORY</div><h2>Leave a little love</h2>
          <p className="guestMuted">Write a wish, take an instant photo, record a video with your phone camera, or leave a voice message.</p>
          <form className="guestForm" onSubmit={submitMemory}>
            <label>Your name<input required maxLength={100} value={guestName} onChange={e => setGuestName(e.target.value)} placeholder="Your name" /></label>
            <label>Your message<textarea maxLength={2000} rows={5} value={message} onChange={e => setMessage(e.target.value)} placeholder="Write your wishes here... (optional when attaching media)" required={!photo && !recordingFile && !attachedFile} /></label>
            <div className="guestMediaActions">
              <label className="mediaActionButton">📁 Attach file<input id="guest-attachment" className="mediaFileInput" type="file" disabled={sending || !!recordingKind} onChange={e => { setAttachedFile(e.target.files?.[0] || null); setPhoto(null); setRecordingFile(null); setStatus(e.target.files?.[0] ? "File ready. Confirm the filename before submitting." : ""); }} /></label>
              <label className="mediaActionButton">📸 Take a photo<input id="guest-photo" className="mediaFileInput" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={async e => { const file = e.target.files?.[0] || null; setRecordingFile(null); setAttachedFile(null); if (!file) { setPhoto(null); return; } try { setStatus(file.size > MAX_MEDIA_BYTES ? "Compressing photo..." : "Photo ready."); const optimized = await compressPhoto(file); setPhoto(optimized); setStatus(optimized.size < file.size ? `Photo compressed: ${(file.size / 1048576).toFixed(1)} MB → ${(optimized.size / 1048576).toFixed(1)} MB.` : "Photo ready."); } catch (error) { setPhoto(null); setStatus(error instanceof Error ? error.message : "Could not process this photo."); e.target.value = ""; } }} /></label>
              {recordingKind === "audio-ready" ? <><button type="button" className="mediaActionButton recordingActive" onClick={beginAudioRecording}>🔴 Start recording</button><button type="button" className="mediaActionButton" onClick={() => { streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; setRecordingKind(""); setStatus(""); }}>Cancel</button></> : recordingKind ? <button type="button" className="mediaActionButton recordingActive" onClick={stopRecording}>■ Stop recording</button> : <>
                <label className="mediaActionButton">🎥 Open camera<input id="guest-video" className="mediaFileInput" type="file" accept="video/*" capture="environment" disabled={sending} onChange={async e => { const file = e.target.files?.[0] || null; setPhoto(null); setAttachedFile(null); if (!file) { setRecordingFile(null); return; } try { setStatus(file.size > MAX_MEDIA_BYTES ? "Compressing video..." : "Video ready."); const optimized = await compressVideo(file); setRecordingFile(optimized); setStatus(optimized.size < file.size ? `Video compressed: ${(file.size / 1048576).toFixed(1)} MB → ${(optimized.size / 1048576).toFixed(1)} MB.` : "Video ready."); } catch (error) { setRecordingFile(null); setStatus(error instanceof Error ? error.message : "Could not process this video."); e.target.value = ""; } }} /></label>
                <button type="button" className="mediaActionButton" disabled={sending} onClick={() => startRecording("audio")}>🎙️ Record audio</button>
              </>}
            </div>
            {recordingKind === "video" && cameraStream && <div className="guestMediaPreview liveCameraPreview">
              <p>Live camera preview</p>
              <video ref={cameraPreviewRef} autoPlay muted playsInline />
              <span className="liveRecordingLabel">● Recording in progress</span>
            </div>}
            {(recordingKind === "audio" || recordingKind === "audio-ready") && <div className="guestMediaPreview liveAudioPreview" role="status" aria-live="polite">
              <div className="liveAudioMic" aria-hidden="true">🎙</div>
              <p>{recordingKind === "audio-ready" ? "Microphone ready" : "Live audio recording"}</p>
              <div className="audioWaveform" aria-hidden="true">{Array.from({ length: 24 }, (_, index) => <span key={index} />)}</div>
              <span className="liveRecordingLabel">{recordingKind === "audio-ready" ? "● Ready to record" : "● Microphone is recording"}</span>
              <small>{recordingKind === "audio-ready" ? "Press Start recording when you are ready." : "Speak clearly. Tap “Stop recording” when finished."}</small>
            </div>}
            {(photo || recordingFile) && previewUrl && <div className="guestMediaPreview">
              <p>{photo ? "Photo preview" : "Recording preview"}</p>
              {photo ? <img src={previewUrl} alt="Your photo preview" /> : recordingFile?.type.startsWith("video/") ? <video src={previewUrl} controls playsInline /> : <audio src={previewUrl} controls />}
              <button type="button" className="removeMediaButton" onClick={() => { setPhoto(null); setRecordingFile(null); const input = document.getElementById("guest-photo") as HTMLInputElement | null; if (input) input.value = ""; }}>Remove attachment</button>
            </div>}
            {photo && <section className="storyStudio">
              <div className="eyebrow">EVERLUNE STORY STUDIO</div>
              <h3>Make your wedding Story</h3>
              <p>Choose a look for your photo, then download or share your ready-made 9:16 Story.</p>
              <div className="storyStudioPreview">
                <img src={previewUrl} alt="Story preview" className={"storyPreviewImage filter-" + storyFilter} />
                <div className={"storyPreviewOverlay template-" + storyTemplate}>
                  <small>A beautiful day to remember</small>
                  <strong>{event.title}</strong>
                  <span>Captured with love · Everlune</span>
                </div>
              </div>
              <div className="storyChoiceGroup"><b>Template</b><div className="storyChoices">
                <button type="button" className={storyTemplate === "classic" ? "selected" : ""} onClick={() => setStoryTemplate("classic")}>Classic</button>
                <button type="button" className={storyTemplate === "blush" ? "selected" : ""} onClick={() => setStoryTemplate("blush")}>Blush</button>
                <button type="button" className={storyTemplate === "minimal" ? "selected" : ""} onClick={() => setStoryTemplate("minimal")}>Minimal</button>
              </div></div>
              <div className="storyChoiceGroup"><b>Photo filter</b><div className="storyChoices">
                <button type="button" className={storyFilter === "original" ? "selected" : ""} onClick={() => setStoryFilter("original")}>Original</button>
                <button type="button" className={storyFilter === "warm" ? "selected" : ""} onClick={() => setStoryFilter("warm")}>Warm</button>
                <button type="button" className={storyFilter === "soft" ? "selected" : ""} onClick={() => setStoryFilter("soft")}>Soft</button>
                <button type="button" className={storyFilter === "mono" ? "selected" : ""} onClick={() => setStoryFilter("mono")}>Mono</button>
              </div></div>
              <div className="storyStudioActions">
                <button type="button" className="button" onClick={downloadStory} disabled={storyBusy}>{storyBusy ? "Preparing..." : "Download Story"}</button>
                <button type="button" className="storyShareButton" onClick={shareStory} disabled={storyBusy}>Share Story ↗</button>
              </div>
            </section>}
            {attachedFile && <div className="guestMediaPreview fileAttachmentPreview">
              <p>File attachment</p><div className="fileAttachmentIcon">📄</div>
              <strong>{attachedFile.name}</strong><small>{(attachedFile.size / (1024 * 1024)).toFixed(2)} MB · {attachedFile.type || "Unknown file type"}</small>
              <button type="button" className="removeMediaButton" onClick={() => { setAttachedFile(null); const input = document.getElementById("guest-attachment") as HTMLInputElement | null; if (input) input.value = ""; }}>Remove attachment</button>
            </div>}
            <label>Caption (optional)<input maxLength={300} value={caption} onChange={e => setCaption(e.target.value)} placeholder="Add a short caption" /></label>
            <div className="guestHoneypot" aria-hidden="true"><label>Leave this field empty<input tabIndex={-1} autoComplete="off" name="website" /></label></div>
            <button className="button guestSubmit" disabled={sending || !!recordingKind}>{sending ? "Sending..." : "Share my memory"}</button>
          </form>
          {status && <p className="guestStatus" role="status">{status}</p>}
          <p className="guestPrivacy">Your message, photo, video or audio will be published automatically when submitted. Please share only memories you are comfortable making visible to everyone with this guestbook link.</p>
        </div>
      </section>
      {(mediaItems.length > 0 || entries.length > 0) && <section className="guestMemories">
        <div className="eyebrow centered">SHARED WITH LOVE</div><h2>Memories from the day</h2>
        {mediaItems.length > 0 && <div className="guestPhotoGrid">{mediaItems.map(item => <figure key={item.id}>
          {item.media_type === "video" ? <video src={item.media_url} controls playsInline /> : item.media_type === "audio" ? <audio src={item.media_url} controls /> : item.media_type === "file" ? <a className="galleryFileCard" href={item.media_url} target="_blank" rel="noreferrer"><span>📄</span><strong>{item.file_name || item.caption || "Open attachment"}</strong><small>Open or download file</small></a> : <img src={item.media_url} alt={item.caption || "A shared event memory"} />}
          {item.caption && <figcaption>{item.caption}</figcaption>}
        </figure>)}</div>}
        {entries.length > 0 && <div className="guestEntryGrid">{entries.map(item => <article key={item.id}><p>“{item.message}”</p><strong>{item.guest_name}</strong></article>)}</div>}
      </section>}
      <footer className="guestFooter"><Link className="wordmark" href="/">Everlune<span>.</span></Link><p>Every Moment, A Beautiful Memory.</p></footer>
    </main>
  );
}
