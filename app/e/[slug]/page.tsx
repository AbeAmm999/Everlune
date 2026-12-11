"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";

type EventData = { id: string; title: string; event_date: string | null; venue: string | null; welcome_message: string | null };
type Entry = { id: string; guest_name: string; message: string; created_at: string };
type Photo = { id: string; caption: string | null; created_at: string; image_url: string };

const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export default function GuestbookPage({ params }: { params: { slug: string } }) {
  const [event, setEvent] = useState<EventData | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [guestName, setGuestName] = useState("");
  const [message, setMessage] = useState("");
  const [caption, setCaption] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  async function loadGuestbook() {
    if (!apiUrl || !publicKey) { setStatus("Guestbook service is not configured yet."); setLoading(false); return; }
    try {
      const response = await fetch(apiUrl + "/functions/v1/everlune-guestbook?slug=" + encodeURIComponent(params.slug), {
        headers: { apikey: publicKey }, cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "This guestbook is unavailable.");
      setEvent(result.event); setEntries(result.entries || []); setPhotos(result.photos || []);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not load this guestbook.");
    } finally { setLoading(false); }
  }

  useEffect(() => { loadGuestbook(); }, [params.slug]);

  async function submitMemory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!apiUrl || !publicKey) return;
    setSending(true); setStatus("");
    const form = new FormData();
    form.set("guestName", guestName); form.set("message", message); form.set("caption", caption);
    const honeypot = e.currentTarget.elements.namedItem("website") as HTMLInputElement | null;
    form.set("website", honeypot?.value || "");
    if (photo) form.set("photo", photo);
    try {
      const response = await fetch(apiUrl + "/functions/v1/everlune-guestbook?slug=" + encodeURIComponent(params.slug), {
        method: "POST", headers: { apikey: publicKey }, body: form,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send your memory.");
      setStatus(result.message || "Thank you for sharing your memory.");
      setGuestName(""); setMessage(""); setCaption(""); setPhoto(null);
      const input = document.getElementById("guest-photo") as HTMLInputElement | null;
      if (input) input.value = "";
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
          <p className="guestMuted">Write a wish and, if you like, add a photo from the day.</p>
          <form className="guestForm" onSubmit={submitMemory}>
            <label>Your name<input required maxLength={100} value={guestName} onChange={e => setGuestName(e.target.value)} placeholder="Your name" /></label>
            <label>Your message<textarea required maxLength={2000} rows={5} value={message} onChange={e => setMessage(e.target.value)} placeholder="Write your wishes here..." /></label>
            <label>Photo (optional)<input id="guest-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setPhoto(e.target.files?.[0] || null)} /></label>
            <label>Photo caption (optional)<input maxLength={300} value={caption} onChange={e => setCaption(e.target.value)} placeholder="Add a short caption" /></label>
            <div className="guestHoneypot" aria-hidden="true"><label>Leave this field empty<input tabIndex={-1} autoComplete="off" name="website" /></label></div>
            <button className="button guestSubmit" disabled={sending}>{sending ? "Sending..." : "Send my memory"}</button>
          </form>
          {status && <p className="guestStatus" role="status">{status}</p>}
          <p className="guestPrivacy">Your message and photo will appear after the event owner approves them.</p>
        </div>
      </section>
      {(photos.length > 0 || entries.length > 0) && <section className="guestMemories">
        <div className="eyebrow centered">SHARED WITH LOVE</div><h2>Memories from the day</h2>
        {photos.length > 0 && <div className="guestPhotoGrid">{photos.map(item => <figure key={item.id}><img src={item.image_url} alt={item.caption || "A shared event memory"} />{item.caption && <figcaption>{item.caption}</figcaption>}</figure>)}</div>}
        {entries.length > 0 && <div className="guestEntryGrid">{entries.map(item => <article key={item.id}><p>“{item.message}”</p><strong>{item.guest_name}</strong></article>)}</div>}
      </section>}
      <footer className="guestFooter"><Link className="wordmark" href="/">Everlune<span>.</span></Link><p>Every Moment, A Beautiful Memory.</p></footer>
    </main>
  );
}
