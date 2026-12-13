"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";

type Category = "love_story" | "wedding_day" | "guest_memories";
type Slide = { id: string; url: string; caption: string; category: Category; message?: string };
const frameStyles = ["memory-polaroid", "memory-classic", "memory-film", "memory-botanical", "memory-editorial", "memory-soft"];

export default function OfficialGallery({ slug, eventId }: { slug: string; eventId: string }) {
  const [slides, setSlides] = useState<Slide[]>([]);
  const [wishes, setWishes] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState("");
  const [music, setMusic] = useState("");
  const [musicName, setMusicName] = useState("");
  const [section, setSection] = useState<"all" | Category>("all");
  const [frameSeed, setFrameSeed] = useState(0);

  useEffect(() => {
    if (!supabase || !eventId) return;
    let active = true;
    async function load() {
      try {
        const [official, guestPhotos, guestWishes, settings] = await Promise.all([
          supabase!.from("official_gallery_photos").select("id,storage_path,file_name,content_type,caption,category,sort_order").eq("event_id", eventId).eq("is_published", true).order("sort_order"),
          supabase!.from("guest_photos").select("id,storage_path,file_name,content_type,caption,category").eq("event_id", eventId).eq("moderation_status", "approved").eq("media_type", "image").order("created_at"),
          supabase!.from("guestbook_entries").select("id,guest_name,message").eq("event_id", eventId).eq("moderation_status", "approved").order("created_at"),
          supabase!.from("official_gallery_settings").select("music_storage_path,music_file_name").eq("event_id", eventId).maybeSingle()
        ]);
        if (official.error || guestPhotos.error || guestWishes.error) throw new Error("Could not load wedding memories.");
        const officialSlides = await Promise.all((official.data || []).map(async photo => {
          const { data } = await supabase!.storage.from("everlune-official-gallery").createSignedUrl(photo.storage_path, 3600);
          return data?.signedUrl ? { id: photo.id, url: data.signedUrl, caption: photo.caption || photo.file_name, category: photo.category === "love_story" ? "love_story" as const : "wedding_day" as const } : null;
        }));
        const guestSlides = await Promise.all((guestPhotos.data || []).map(async photo => {
          const { data } = await supabase!.storage.from("everlune-guest-photos").createSignedUrl(photo.storage_path, 3600);
          const category = photo.category === "love_story" || photo.category === "wedding_day" ? photo.category : "guest_memories";
          return data?.signedUrl ? { id: photo.id, url: data.signedUrl, caption: photo.caption || photo.file_name || "A memory shared by our guest", category } : null;
        }));
        if (!active) return;
        const messages = (guestWishes.data || []).map(row => row.message?.trim()).filter(Boolean) as string[];
        setWishes(messages);
        const all = [...officialSlides, ...guestSlides].filter(Boolean) as Slide[];
        setSlides(all.map((photo, i) => ({ ...photo, message: messages.length ? messages[i % messages.length] : undefined })));
        if (settings.data?.music_storage_path) {
          const { data } = await supabase!.storage.from("everlune-official-gallery").createSignedUrl(settings.data.music_storage_path, 3600);
          setMusic(data?.signedUrl || "");
          setMusicName(settings.data.music_file_name || "");
        }
      } catch (error) { if (active) setStatus(error instanceof Error ? error.message : "Gallery unavailable."); }
    }
    void load();
    return () => { active = false; };
  }, [eventId]);

  const visible = useMemo(() => section === "all" ? slides : slides.filter(slide => slide.category === section), [slides, section]);
  useEffect(() => { setIndex(0); }, [section]);
  useEffect(() => {
    if (!playing || visible.length < 2) return;
    const timer = window.setInterval(() => { setIndex(i => (i + 1) % visible.length); setFrameSeed(n => n + 1); }, 6500);
    return () => window.clearInterval(timer);
  }, [playing, visible.length]);
  const current = visible[index];
  const frame = frameStyles[frameSeed % frameStyles.length];
  const change = (next: number) => { setIndex((next + visible.length) % visible.length); setFrameSeed(n => n + 1); };
  if (!slides.length) return <p className="officialGalleryStatus">{status || "Wedding memories will appear here once photos are published or approved."}</p>;
  return <section className="officialGallery">
    <div className="eyebrow centered">EVERLUNE · WEDDING MEMORIES</div>
    <h2>Our Wedding Story</h2>
    <nav className="memorySectionTabs" aria-label="Slideshow categories">
      <button className={section === "all" ? "active" : ""} onClick={() => setSection("all")}>All moments</button>
      <button className={section === "love_story" ? "active" : ""} onClick={() => setSection("love_story")}>Our Love Story</button>
      <button className={section === "wedding_day" ? "active" : ""} onClick={() => setSection("wedding_day")}>The Wedding Day</button>
      <button className={section === "guest_memories" ? "active" : ""} onClick={() => setSection("guest_memories")}>Guest Memories</button>
    </nav>
    {current && <>
      <p className="memorySectionEyebrow">{current.category === "love_story" ? "OUR LOVE STORY" : current.category === "wedding_day" ? "THE WEDDING DAY" : "GUEST MEMORIES"}</p>
      <div className={"officialGalleryStage memoryFrame " + frame}>
        <img src={current.url} alt={current.caption} />
        <span className="memoryFrameCaption">{current.caption}</span>
        {current.message && <blockquote className="memoryWishOverlay">“{current.message}”</blockquote>}
      </div>
      {wishes.length > 0 && <p className="memoryWishCredit">With love, from your guests</p>}
      {music && <div className="officialGalleryMusic"><span>Wedding soundtrack · {musicName}</span><audio src={music} controls loop preload="none" /></div>}
      <div className="officialGalleryControls">
        <button onClick={() => change(index - 1)}>Previous</button>
        <button onClick={() => setPlaying(v => !v)}>{playing ? "Pause" : "Play slideshow"}</button>
        <button onClick={() => change(index + 1)}>Next</button>
        <button onClick={() => { const node = document.querySelector(".officialGalleryStage"); if (node?.requestFullscreen) void node.requestFullscreen(); }}>Full screen</button>
      </div>
      <small>{index + 1} / {visible.length} · Slideshow loops automatically</small>
    </>}
  </section>;
}
