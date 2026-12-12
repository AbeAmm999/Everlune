"use client";

import { useEffect, useState } from "react";

type Photo = { id: string; file_name: string; content_type: string | null; caption: string | null; sort_order: number; url: string };
export default function OfficialGallery({ slug }: { slug: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState("");
  const [music, setMusic] = useState("");
  const [musicName, setMusicName] = useState("");

  useEffect(() => {
    fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/everlune-official-gallery?slug=" + encodeURIComponent(slug), { cache: "no-store" })
      .then(async response => { const result = await response.json(); if (!response.ok) throw new Error(result.error); setPhotos(result.photos || []); setMusic(result.music || ""); setMusicName(result.musicName || ""); })
      .catch(() => setStatus("Official gallery is temporarily unavailable."));
  }, [slug]);

  useEffect(() => {
    if (!playing || photos.length < 2) return;
    const timer = window.setInterval(() => setIndex(current => (current + 1) % photos.length), 5000);
    return () => window.clearInterval(timer);
  }, [playing, photos.length]);

  if (!photos.length) return status ? <p className="officialGalleryStatus">{status}</p> : null;
  const current = photos[index];
  const isDisplayable = /^(image\/(jpeg|png|webp|gif|avif))$/i.test(current.content_type || "");
  return <section className="officialGallery">
    <div className="eyebrow centered">THE OFFICIAL COLLECTION</div>
    <h2>Wedding Gallery</h2>
    <div className="officialGalleryStage">
      {isDisplayable ? <img src={current.url} alt={current.caption || current.file_name} /> :
        <a href={current.url} target="_blank" rel="noreferrer" className="officialGalleryDownload">Download original file<br/><strong>{current.file_name}</strong></a>}
    </div>
    <p className="officialGalleryCaption">{current.caption || current.file_name}</p>
    {music && <div className="officialGalleryMusic"><span>Wedding soundtrack · {musicName}</span><audio src={music} controls loop preload="none" /></div>}
    <div className="officialGalleryControls">
      <button onClick={() => setIndex(value => (value - 1 + photos.length) % photos.length)}>Previous</button>
      <button onClick={() => setPlaying(value => !value)}>{playing ? "Pause" : "Play slideshow"}</button>
      <button onClick={() => setIndex(value => (value + 1) % photos.length)}>Next</button>
      <button onClick={() => { const node = document.querySelector(".officialGalleryStage"); if (node?.requestFullscreen) void node.requestFullscreen(); }}>Full screen</button>
    </div>
    <small>{index + 1} / {photos.length} · Slideshow loops automatically</small>
  </section>;
}