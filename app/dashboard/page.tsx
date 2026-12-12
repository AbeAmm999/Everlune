"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "../../lib/supabase";

type EventItem = {
  id: string; title: string; slug: string; event_date: string | null;
  venue: string | null; recipient_email: string | null; is_published: boolean; archived_at: string | null;
};
type Entry = { id: string; event_id: string; guest_name: string; message: string; created_at: string; moderation_status: string };
type Photo = { id: string; event_id: string; storage_path: string; caption: string | null; created_at: string; moderation_status: string; media_type: "image" | "video" | "audio" | "file"; content_type: string | null; file_size: number | null; file_name?: string | null; previewUrl?: string };

export default function DashboardPage() {
  const router = useRouter();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [title, setTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [venue, setVenue] = useState("");
  const [emails, setEmails] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [workingId, setWorkingId] = useState("");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState(false);
  const [reviewingId, setReviewingId] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [reviewBusy, setReviewBusy] = useState(false);

  async function loadEvents() {
    if (!supabase) return;
    const { data, error } = await supabase.from("events")
      .select("id,title,slug,event_date,venue,recipient_email,is_published,archived_at")
      .order("created_at", { ascending: false });
    if (error) setMessage(error.message);
    else setEvents((data || []) as EventItem[]);
  }

  useEffect(() => {
    if (!supabase) { setMessage("Supabase is not configured."); setReady(true); return; }
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session) router.replace("/login");
      else { setReady(true); loadEvents(); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      // INITIAL_SESSION may be null while Supabase restores saved browser storage.
      if (event === "SIGNED_OUT" && !session) router.replace("/login");
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [router]);

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !title.trim()) return;
    setBusy(true); setMessage("");
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) { router.replace("/login"); return; }
    const baseSlug = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "event";
    const slug = `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`;
    const { error } = await supabase.from("events").insert({
      owner_id: userData.user.id, title: title.trim(), slug,
      event_date: eventDate || null, venue: venue.trim() || null,
    });
    setBusy(false);
    if (error) setMessage(error.message);
    else { setTitle(""); setEventDate(""); setVenue(""); setMessage("Event created."); await loadEvents(); }
  }

  async function loadReview(eventItem: EventItem) {
    if (!supabase) return;
    if (reviewingId === eventItem.id) { setReviewingId(""); setEntries([]); setPhotos([]); return; }
    setReviewingId(eventItem.id); setReviewBusy(true); setMessage("");
    const [{ data: entryData, error: entryError }, { data: photoData, error: photoError }] = await Promise.all([
      supabase.from("guestbook_entries").select("id,event_id,guest_name,message,created_at,moderation_status")
        .eq("event_id", eventItem.id).order("created_at", { ascending: false }),
      supabase.from("guest_photos").select("id,event_id,storage_path,caption,created_at,moderation_status,media_type,content_type,file_size,file_name")
        .eq("event_id", eventItem.id).order("created_at", { ascending: false }),
    ]);
    if (entryError || photoError) setMessage("Could not load submissions. Please try again.");
    const photoRows = (photoData || []) as Photo[];
    const withPreviews = await Promise.all(photoRows.map(async photo => {
      const { data } = await supabase!.storage.from("everlune-guest-photos").createSignedUrl(photo.storage_path, 300);
      return { ...photo, previewUrl: data?.signedUrl };
    }));
    setEntries((entryData || []) as Entry[]);
    setPhotos(withPreviews);
    setReviewBusy(false);
  }

  async function setEntryStatus(entry: Entry, status: "approved" | "rejected") {
    if (!supabase) return;
    const { error } = await supabase.from("guestbook_entries").update({ moderation_status: status }).eq("id", entry.id);
    if (error) setMessage("Could not update this message.");
    else setEntries(current => current.map(item => item.id === entry.id ? { ...item, moderation_status: status } : item));
  }

  async function setPhotoStatus(photo: Photo, status: "approved" | "rejected") {
    if (!supabase) return;
    const { error } = await supabase.from("guest_photos").update({ moderation_status: status }).eq("id", photo.id);
    if (error) setMessage("Could not update this photo.");
    else setPhotos(current => current.map(item => item.id === photo.id ? { ...item, moderation_status: status } : item));
  }

  async function sendCollection(eventItem: EventItem) {
    if (!supabase) return;
    const recipientEmail = (emails[eventItem.id] ?? eventItem.recipient_email ?? "").trim();
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(recipientEmail)) {
      setMessage("Please enter a valid recipient email address."); return;
    }
    setWorkingId(eventItem.id); setMessage("");
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) { setWorkingId(""); router.replace("/login"); return; }
    try {
      const response = await fetch("/api/events/export-email", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ eventId: eventItem.id, recipientEmail }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send the collection.");
      setMessage(result.message);
      setEvents(current => current.map(item => item.id === eventItem.id ? { ...item, recipient_email: recipientEmail } : item));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send the collection.");
    } finally { setWorkingId(""); }
  }


  async function archiveEvent(eventItem: EventItem) {
    if (!supabase) return;
    const confirmed = window.confirm("Archive this event? It will be hidden from active events, but the event and guest submissions will not be deleted. You can restore it later.");
    if (!confirmed) return;
    setWorkingId(eventItem.id); setMessage("");
    const archivedAt = new Date().toISOString();
    const { error } = await supabase.from("events").update({ archived_at: archivedAt, is_published: false }).eq("id", eventItem.id);
    if (error) setMessage("Could not archive this event. Please try again.");
    else {
      setEvents(current => current.map(item => item.id === eventItem.id ? { ...item, archived_at: archivedAt, is_published: false } : item));
      if (reviewingId === eventItem.id) { setReviewingId(""); setEntries([]); setPhotos([]); }
      setMessage("Event archived. Guest submissions are retained.");
    }
    setWorkingId("");
  }

  async function restoreEvent(eventItem: EventItem) {
    if (!supabase) return;
    setWorkingId(eventItem.id); setMessage("");
    const { error } = await supabase.from("events").update({ archived_at: null }).eq("id", eventItem.id);
    if (error) setMessage("Could not restore this event. Please try again.");
    else {
      setEvents(current => current.map(item => item.id === eventItem.id ? { ...item, archived_at: null } : item));
      setMessage("Event restored.");
    }
    setWorkingId("");
  }

  async function togglePublish(eventItem: EventItem) {
    if (!supabase) return;
    setWorkingId(eventItem.id); setMessage("");
    const { error } = await supabase.from("events")
      .update({ is_published: !eventItem.is_published })
      .eq("id", eventItem.id);
    if (error) setMessage("Could not update publishing status. Please try again.");
    else {
      setEvents(current => current.map(item => item.id === eventItem.id ? { ...item, is_published: !item.is_published } : item));
      setMessage(eventItem.is_published ? "Event unpublished." : "Event published. Your guestbook link is ready.");
    }
    setWorkingId("");
  }

  async function signOut() {
    await supabase?.auth.signOut();
    router.replace("/login");
  }

  if (!ready) return <main className="authPage"><p>Loading your Everlune space...</p></main>;

  return (
    <main className="dashboardPage">
      <header className="dashboardHeader">
        <Link className="wordmark" href="/">Everlune<span>.</span></Link>
        <button className="dashboardSignOut" onClick={signOut}>Log out</button>
      </header>
      <section className="dashboardContent">
        <div className="eyebrow">YOUR PRIVATE WORKSPACE</div>
        <h1>Event dashboard</h1>
        <p className="dashboardIntro">Create and manage your wedding guestbook collections.</p>
        <section className="dashboardPanel">
          <h2>Create an event</h2>
          <form className="eventCreateForm" onSubmit={createEvent}>
            <label>Event or couple name<input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Aisha & Daniel" /></label>
            <div className="eventFormGrid">
              <label>Event date<input type="date" value={eventDate} onChange={e => setEventDate(e.target.value)} /></label>
              <label>Venue<input value={venue} onChange={e => setVenue(e.target.value)} placeholder="Venue (optional)" /></label>
            </div>
            <button className="button" disabled={busy}>{busy ? "Creating..." : "Create event"}</button>
          </form>
        </section>
        <section className="eventListSection">
          <div className="eventCardTop">
            <h2>{showArchived ? "Archived events" : "Your events"}</h2>
            <button type="button" className="reviewToggle" onClick={() => setShowArchived(value => !value)}>
              {showArchived ? "Show active events" : "View archived events"}
            </button>
          </div>
          {events.filter(item => showArchived ? !!item.archived_at : !item.archived_at).length === 0
            ? <p className="dashboardEmpty">{showArchived ? "No archived events." : "No events yet. Create your first event above."}</p>
            : events.filter(item => showArchived ? !!item.archived_at : !item.archived_at).map(item => (
            <article className="eventCard" key={item.id}>
              <div className="eventCardTop">
                <div><h3>{item.title}</h3><p>{[item.event_date, item.venue].filter(Boolean).join(" · ") || "Date and venue not set"}</p></div>
                <span className="eventStatus">{item.is_published ? "Published" : "Draft"}</span>
              </div>
              <div className="publishRow">
                {!item.archived_at && <button className="publishButton" disabled={workingId === item.id} onClick={() => togglePublish(item)}>
                  {item.is_published ? "Unpublish event" : "Publish guestbook"}
                </button>}
                {item.archived_at
                  ? <button className="publishButton" disabled={workingId === item.id} onClick={() => restoreEvent(item)}>Restore event</button>
                  : <button className="publishButton" disabled={workingId === item.id} onClick={() => archiveEvent(item)}>Archive event</button>}
                {item.is_published && <div className="guestLinkRow">
                  <a href={"/e/" + item.slug} target="_blank" rel="noreferrer">Open guestbook</a>
                  <button type="button" onClick={() => { navigator.clipboard.writeText(window.location.origin + "/e/" + item.slug); setMessage("Guestbook link copied."); }}>Copy guestbook link</button>
                </div>}
              </div>
              {!item.archived_at && <button className="reviewToggle" onClick={() => loadReview(item)}>
                {reviewingId === item.id ? "Close moderation" : "Review guest submissions"}
              </button>}
              {reviewingId === item.id && (
                <section className="moderationPanel">
                  {reviewBusy ? <p>Loading submissions...</p> : <>
                    <h4>Guest messages</h4>
                    {entries.length === 0 ? <p className="moderationEmpty">No messages submitted yet.</p> : entries.map(entry => (
                      <article className="moderationItem" key={entry.id}>
                        <div className="moderationItemTop"><strong>{entry.guest_name}</strong><span className={`moderationStatus ${entry.moderation_status}`}>{entry.moderation_status}</span></div>
                        <p>{entry.message}</p>
                        {entry.moderation_status === "pending" && <div className="moderationActions">
                          <button onClick={() => setEntryStatus(entry, "approved")}>Approve</button>
                          <button onClick={() => setEntryStatus(entry, "rejected")}>Reject</button>
                        </div>}
                        {entry.moderation_status === "approved" && <div className="moderationActions"><button onClick={() => setEntryStatus(entry, "rejected")}>Remove from guestbook</button></div>}
                      </article>
                    ))}
                    <h4>Guest photos, videos, audio & files</h4>
                    {photos.length === 0 ? <p className="moderationEmpty">No photos submitted yet.</p> : <div className="moderationPhotoGrid">{photos.map(photo => (
                      <article className="moderationItem" key={photo.id}>
                        {photo.previewUrl ? (photo.media_type === "video" ? <video className="moderationPhoto" src={photo.previewUrl} controls playsInline /> : photo.media_type === "audio" ? <audio className="moderationAudio" src={photo.previewUrl} controls /> : photo.media_type === "file" ? <a className="moderationFile" href={photo.previewUrl} target="_blank" rel="noreferrer" download={photo.file_name || true}>📄 {photo.file_name || photo.caption || "Open attached file"}</a> : <img className="moderationPhoto" src={photo.previewUrl} alt="Guest submission" />) : <p className="moderationEmpty">Preview unavailable</p>}
                        {photo.caption && <p>{photo.caption}</p>}
                        <span className={`moderationStatus ${photo.moderation_status}`}>{photo.moderation_status}</span>
                        {photo.moderation_status === "pending" && <div className="moderationActions">
                          <button onClick={() => setPhotoStatus(photo, "approved")}>Approve</button>
                          <button onClick={() => setPhotoStatus(photo, "rejected")}>Reject</button>
                        </div>}
                        {photo.moderation_status === "approved" && <div className="moderationActions"><button onClick={() => setPhotoStatus(photo, "rejected")}>Remove from guestbook</button></div>}
                      </article>
                    ))}</div>}
                  </>}
                </section>
              )}
              {!item.archived_at && <><label className="recipientLabel">Email address to receive the ZIP collection
                <input type="email" value={emails[item.id] ?? item.recipient_email ?? ""} onChange={e => setEmails(current => ({ ...current, [item.id]: e.target.value }))} placeholder="couple@example.com" />
              </label>
              <button className="button exportButton" disabled={workingId === item.id} onClick={() => sendCollection(item)}>
                {workingId === item.id ? "Preparing ZIP and sending..." : "Create ZIP & email collection"}
              </button>
              <p className="exportHint">Includes approved guest messages, photos, videos and audio recordings.</p></>}
            </article>
          ))}
        </section>
        {message && <p className="dashboardMessage" role="status">{message}</p>}
      </section>
    </main>
  );
}
