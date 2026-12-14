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
type Photo = { id: string; event_id: string; storage_path: string; caption: string | null; created_at: string; moderation_status: string; media_type: "image" | "video" | "audio" | "file"; content_type: string | null; file_size: number | null; file_name?: string | null; category: "love_story" | "wedding_day" | "guest_memories"; previewUrl?: string };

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
  const [reviewTab, setReviewTab] = useState<"all" | "messages" | "media">("all");
  const [moderationFilter, setModerationFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [officialEventId, setOfficialEventId] = useState("");
  const [officialPhotos, setOfficialPhotos] = useState<any[]>([]);
  const [photographerUrl, setPhotographerUrl] = useState("");
  const [photographerLinkId, setPhotographerLinkId] = useState("");
  const [officialMusic, setOfficialMusic] = useState<Record<string, { path: string; name: string }>>({});
  const [officialUploadProgress, setOfficialUploadProgress] = useState<{ fileName: string; percent: number; status: string; index: number; total: number } | null>(null);
  const [eventQrCodes, setEventQrCodes] = useState<Record<string, string>>({});
  const [qrWorkingId, setQrWorkingId] = useState("");

  async function generateEventQr(eventItem: EventItem) {
    setQrWorkingId(eventItem.id);
    setMessage("");
    try {
      const QRCode = await import("qrcode");
      const guestbookUrl = new URL("/e/" + encodeURIComponent(eventItem.slug), window.location.origin).toString();
      const dataUrl = await QRCode.toDataURL(guestbookUrl, {
        width: 720,
        margin: 2,
        errorCorrectionLevel: "H",
        color: { dark: "#49383a", light: "#ffffff" },
      });
      setEventQrCodes(current => ({ ...current, [eventItem.id]: dataUrl }));
      setMessage(eventItem.is_published
        ? "Guestbook QR code generated."
        : "QR code generated. It will work for guests after this event is published.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not generate this event QR code.");
    } finally {
      setQrWorkingId("");
    }
  }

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
    setReviewingId(eventItem.id); setReviewBusy(true); setReviewTab("all"); setModerationFilter("all"); setMessage("");
    const [{ data: entryData, error: entryError }, { data: photoData, error: photoError }] = await Promise.all([
      supabase.from("guestbook_entries").select("id,event_id,guest_name,message,created_at,moderation_status")
        .eq("event_id", eventItem.id).order("created_at", { ascending: false }),
      supabase.from("guest_photos").select("id,event_id,storage_path,caption,created_at,moderation_status,media_type,content_type,file_size,file_name,category")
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

  async function setGuestPhotoCategory(photo: Photo, category: Photo["category"]) {
    if (!supabase) return;
    const { error } = await supabase.from("guest_photos").update({ category }).eq("id", photo.id);
    if (error) { setMessage("Could not update this photo's slideshow category."); return; }
    setPhotos(current => current.map(item => item.id === photo.id ? { ...item, category } : item));
    setMessage("Guest photo category updated.");
  }

  
  async function deleteGuestEntry(entry: Entry) {
    if (!supabase || !window.confirm("Permanently delete this guest message? This cannot be undone.")) return;
    setMessage("");
    const { error } = await supabase.from("guestbook_entries").delete().eq("id", entry.id);
    if (error) setMessage("Could not delete this guest message. Please try again.");
    else {
      setEntries(current => current.filter(item => item.id !== entry.id));
      setMessage("Guest message permanently deleted.");
    }
  }

  async function deleteGuestPhoto(photo: Photo) {
    if (!supabase || !window.confirm("Permanently delete this guest upload? The file and its guestbook entry will be removed. This cannot be undone.")) return;
    setMessage("");
    const { error } = await supabase.from("guest_photos").delete().eq("id", photo.id);
    if (error) { setMessage("Could not delete this guest upload. Please try again."); return; }
    setPhotos(current => current.filter(item => item.id !== photo.id));
    const { error: storageError } = await supabase.storage.from("everlune-guest-photos").remove([photo.storage_path]);
    setMessage(storageError ? "Upload record deleted. The stored file could not be cleaned up automatically." : "Guest upload permanently deleted.");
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


  async function loadOfficial(eventItem: EventItem) {
    if (!supabase) return;
    if (officialEventId === eventItem.id) { setOfficialEventId(""); setOfficialPhotos([]); return; }
    setOfficialEventId(eventItem.id); setPhotographerUrl(""); setMessage("");
    const { data: linkData } = await supabase.from("official_gallery_links").select("id,expires_at")
      .eq("event_id", eventItem.id).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
    setPhotographerLinkId(linkData?.id || "");
    const { data: musicData } = await supabase.from("official_gallery_settings").select("music_storage_path,music_file_name").eq("event_id", eventItem.id).maybeSingle();
    setOfficialMusic(current => ({ ...current, [eventItem.id]: { path: musicData?.music_storage_path || "", name: musicData?.music_file_name || "" } }));
    const { data, error } = await supabase.from("official_gallery_photos")
      .select("id,event_id,storage_path,file_name,content_type,file_size,caption,sort_order,is_published,source")
      .eq("event_id", eventItem.id).order("sort_order").order("created_at");
    if (error) { setMessage("Could not load the official gallery."); return; }
    const rows = await Promise.all((data || []).map(async photo => {
      const { data: signed } = await supabase!.storage.from("everlune-official-gallery").createSignedUrl(photo.storage_path, 300);
      return { ...photo, previewUrl: signed?.signedUrl || "" };
    }));
    setOfficialPhotos(rows);
  }

  async function uploadStorageFileWithProgress(bucket: string, path: string, file: File, accessToken: string, onProgress: (percent: number) => void): Promise<void> {
    const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const apiKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!baseUrl || !apiKey) throw new Error("Storage is not configured.");
    const encodedPath = path.split("/").map(segment => encodeURIComponent(segment)).join("/");
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", baseUrl.replace(/\/+$/, "") + "/storage/v1/object/" + bucket + "/" + encodedPath);
      xhr.setRequestHeader("apikey", apiKey);
      xhr.setRequestHeader("Authorization", "Bearer " + accessToken);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      xhr.setRequestHeader("x-upsert", "false");
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else {
          let detail = "Storage upload failed (" + xhr.status + ").";
          try { detail = JSON.parse(xhr.responseText).message || JSON.parse(xhr.responseText).error || detail; } catch {}
          reject(new Error(detail));
        }
      };
      xhr.onerror = () => reject(new Error("Network error during upload. Please try again."));
      xhr.onabort = () => reject(new Error("Upload was cancelled."));
      xhr.send(file);
    });
  }

  async function uploadOfficial(eventItem: EventItem, files: FileList | null) {
    if (!supabase || !files?.length) return;
    const selected = Array.from(files);
    if (selected.some(file => file.size > 50 * 1024 * 1024)) { setMessage("Each official file must be 50 MB or smaller."); return; }
    setWorkingId(eventItem.id); setMessage(""); setOfficialUploadProgress({ fileName: selected[0]?.name || "", percent: 0, status: "Preparing upload", index: 0, total: selected.length });
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) throw new Error("Your session expired. Please sign in again.");
      for (let index = 0; index < selected.length; index++) {
        const file = selected[index];
        const extension = file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "bin";
        const path = eventItem.id + "/" + crypto.randomUUID() + "." + extension;
        setOfficialUploadProgress({ fileName: file.name, percent: 0, status: "Uploading", index: index + 1, total: selected.length });
        await uploadStorageFileWithProgress("everlune-official-gallery", path, file, accessToken, percent => {
          setOfficialUploadProgress({ fileName: file.name, percent, status: percent >= 100 ? "Saving details" : "Uploading", index: index + 1, total: selected.length });
        });
        const { error: rowError } = await supabase.from("official_gallery_photos").insert({
          event_id: eventItem.id, storage_path: path, file_name: file.name,
          content_type: file.type || "application/octet-stream", file_size: file.size,
          source: "owner", is_published: false,
        });
        if (rowError) { await supabase.storage.from("everlune-official-gallery").remove([path]); throw rowError; }
        setOfficialUploadProgress({ fileName: file.name, percent: 100, status: "Completed", index: index + 1, total: selected.length });
      }
      setMessage("Original files uploaded. Publish selected photos when ready.");
      const { data: refreshed } = await supabase.from("official_gallery_photos").select("id,event_id,storage_path,file_name,content_type,file_size,caption,sort_order,is_published,source").eq("event_id", eventItem.id).order("sort_order").order("created_at");
      const refreshedRows = await Promise.all((refreshed || []).map(async photo => { const { data: signed } = await supabase!.storage.from("everlune-official-gallery").createSignedUrl(photo.storage_path, 300); return { ...photo, previewUrl: signed?.signedUrl || "" }; }));
      setOfficialPhotos(refreshedRows);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Official upload failed.");
    } finally { setWorkingId(""); setOfficialUploadProgress(null); }
  }

  async function uploadOfficialMusic(eventItem: EventItem, file: File | null) {
    if (!supabase || !file) return;
    if (!file.type.startsWith("audio/") || file.size > 50 * 1024 * 1024) { setMessage("Choose an audio file no larger than 50 MB."); return; }
    setWorkingId(eventItem.id); setMessage("");
    const path = eventItem.id + "/music-" + crypto.randomUUID() + "." + (file.name.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "") || "audio");
    const { error: uploadError } = await supabase.storage.from("everlune-official-gallery").upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) { setMessage(uploadError.message); setWorkingId(""); return; }
    const previous = officialMusic[eventItem.id]?.path;
    const { error } = await supabase.from("official_gallery_settings").upsert({ event_id: eventItem.id, music_storage_path: path, music_file_name: file.name, updated_at: new Date().toISOString() });
    if (error) { await supabase.storage.from("everlune-official-gallery").remove([path]); setMessage("Could not save soundtrack settings."); }
    else {
      if (previous) await supabase.storage.from("everlune-official-gallery").remove([previous]);
      setOfficialMusic(current => ({ ...current, [eventItem.id]: { path, name: file.name } }));
      setMessage("Wedding soundtrack uploaded. Visitors can press play and control volume.");
    }
    setWorkingId("");
  }

  async function removeOfficialMusic(eventItem: EventItem) {
    if (!supabase || !officialMusic[eventItem.id]?.path || !window.confirm("Remove the official gallery soundtrack?")) return;
    const path = officialMusic[eventItem.id].path;
    const { error } = await supabase.from("official_gallery_settings").upsert({ event_id: eventItem.id, music_storage_path: null, music_file_name: null, updated_at: new Date().toISOString() });
    if (error) { setMessage("Could not remove soundtrack."); return; }
    await supabase.storage.from("everlune-official-gallery").remove([path]);
    setOfficialMusic(current => ({ ...current, [eventItem.id]: { path: "", name: "" } }));
    setMessage("Soundtrack removed.");
  }

  async function updateOfficial(photo: any, changes: Record<string, unknown>) {
    if (!supabase) return;
    const { error } = await supabase.from("official_gallery_photos").update(changes).eq("id", photo.id);
    if (error) { setMessage("Could not update this official photo."); return; }
    setOfficialPhotos(current => current.map(item => item.id === photo.id ? { ...item, ...changes } : item));
  }

  async function deleteOfficial(photo: any) {
    if (!supabase || !window.confirm("Remove this official file? This only removes the selected gallery file, not guest submissions.")) return;
    const { error } = await supabase.from("official_gallery_photos").delete().eq("id", photo.id);
    if (error) { setMessage("Could not remove this file."); return; }
    await supabase.storage.from("everlune-official-gallery").remove([photo.storage_path]);
    setOfficialPhotos(current => current.filter(item => item.id !== photo.id));
  }

  async function createPhotographerLink(eventItem: EventItem) {
    if (!supabase) return;
    const { data } = await supabase.auth.getSession();
    const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/everlune-official-gallery", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") },
      body: JSON.stringify({ action: "create-link", eventId: eventItem.id }),
    });
    const result = await response.json();
    if (!response.ok) { setMessage(result.error || "Could not create photographer link."); return; }
    setPhotographerUrl(result.url); setPhotographerLinkId(result.id);
    setMessage("Photographer link created. It expires in 7 days.");
  }

  async function revokePhotographerLink(eventItem: EventItem) {
    if (!supabase || !photographerLinkId) return;
    const { data } = await supabase.auth.getSession();
    const response = await fetch(process.env.NEXT_PUBLIC_SUPABASE_URL + "/functions/v1/everlune-official-gallery", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + (data.session?.access_token || "") },
      body: JSON.stringify({ action: "revoke-link", eventId: eventItem.id, linkId: photographerLinkId }),
    });
    const result = await response.json();
    if (!response.ok) { setMessage(result.error || "Could not revoke photographer link."); return; }
    setPhotographerUrl(""); setPhotographerLinkId(""); setMessage("Photographer link revoked.");
  }

  async function deleteWeddingEvent(eventItem: EventItem) {
    if (!supabase) return;
    const confirmed = window.confirm(
      `Permanently delete "${eventItem.title}"? This removes the event, guestbook messages, guest uploads, official gallery photos, gallery links and soundtrack. This cannot be undone.`
    );
    if (!confirmed) return;
    setWorkingId(eventItem.id); setMessage("");
    try {
      const [
        { data: guestFiles, error: guestError },
        { data: officialFiles, error: officialError },
        { data: gallerySettings, error: settingsError },
      ] = await Promise.all([
        supabase.from("guest_photos").select("storage_path").eq("event_id", eventItem.id),
        supabase.from("official_gallery_photos").select("storage_path").eq("event_id", eventItem.id),
        supabase.from("official_gallery_settings").select("music_storage_path").eq("event_id", eventItem.id).maybeSingle(),
      ]);
      if (guestError || officialError || settingsError) throw new Error("Could not prepare all event files for deletion. Nothing was deleted.");

      const guestPaths = (guestFiles || []).map(file => file.storage_path).filter(Boolean);
      const officialPaths = (officialFiles || []).map(file => file.storage_path).filter(Boolean);
      const musicPath = gallerySettings?.music_storage_path;
      const [guestRemoval, officialRemoval, musicRemoval] = await Promise.all([
        guestPaths.length ? supabase.storage.from("everlune-guest-photos").remove(guestPaths) : Promise.resolve({ error: null }),
        officialPaths.length ? supabase.storage.from("everlune-official-gallery").remove(officialPaths) : Promise.resolve({ error: null }),
        musicPath ? supabase.storage.from("everlune-official-gallery").remove([musicPath]) : Promise.resolve({ error: null }),
      ]);
      if (guestRemoval.error || officialRemoval.error || musicRemoval.error) {
        throw new Error("Some stored files could not be removed. The event was kept; please retry or contact support.");
      }

      const { error: deleteError } = await supabase.from("events").delete().eq("id", eventItem.id);
      if (deleteError) throw new Error("Files were removed, but the event record could not be deleted. Please retry or contact support.");
      setEvents(current => current.filter(item => item.id !== eventItem.id));
      if (reviewingId === eventItem.id) { setReviewingId(""); setEntries([]); setPhotos([]); }
      if (officialEventId === eventItem.id) { setOfficialEventId(""); setOfficialPhotos([]); }
      setMessage("Wedding event and its guestbook content permanently deleted.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not delete this wedding event.");
    } finally {
      setWorkingId("");
    }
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
        <section className="dashboardPanel createEventPanel">
          <div className="dashboardPanelHeading"><div><span className="eventCardEyebrow">GET STARTED</span><h2>Create an event</h2><p>Add the couple and wedding details to start a guestbook.</p></div></div>
          <form className="eventCreateForm" onSubmit={createEvent}>
            <label>Event or couple name<input required value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Aisha & Daniel" /></label>
            <div className="eventFormGrid">
              <label>Event date<input type="date" value={eventDate} onChange={e => setEventDate(e.target.value)} /></label>
              <label>Venue <span className="optionalLabel">Optional</span><input value={venue} onChange={e => setVenue(e.target.value)} placeholder="Add venue" /></label>
            </div>
            <button className="button" disabled={busy}>{busy ? "Creating event..." : "Create event"}</button>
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
                <div className="eventCardIdentity"><span className="eventCardEyebrow">WEDDING EVENT</span><h3>{item.title}</h3><p>{[item.event_date, item.venue].filter(Boolean).join(" · ") || "Date and venue not set"}</p></div>
              </div>
              <section className="publishPanel">
                <div className="dashboardSectionHeading">
                  <div><span className="dashboardSectionEyebrow">GUESTBOOK VISIBILITY</span><h4>Publish &amp; guestbook</h4><p>Control when guests can access this event.</p></div>
                  <span className={`eventStatus ${item.is_published ? "isPublished" : "isDraft"}`}>{item.is_published ? "Published" : "Draft"}</span>
                </div>
                <div className="publishActions">
                  {!item.archived_at && <button type="button" className={`publishButton ${item.is_published ? "publishButtonSecondary" : "publishButtonPrimary"}`} disabled={workingId === item.id} onClick={() => togglePublish(item)}>
                    {workingId === item.id ? "Updating..." : item.is_published ? "Unpublish event" : "Publish guestbook"}
                  </button>}
                  {item.archived_at
                    ? <button type="button" className="publishButton publishButtonSecondary" disabled={workingId === item.id} onClick={() => restoreEvent(item)}>Restore event</button>
                    : <button type="button" className="publishButton publishButtonQuiet" disabled={workingId === item.id} onClick={() => archiveEvent(item)}>Archive event</button>}
                  <button type="button" className="publishButton publishButtonDelete" disabled={workingId === item.id} onClick={() => deleteWeddingEvent(item)}>{workingId === item.id ? "Deleting..." : "Delete event"}</button>
                </div>
                <div className="eventQrPanel">
                  <div className="eventQrHeading"><div><strong>Guestbook QR code</strong><span>Unique QR code for this event.</span></div>
                    <button type="button" className="guestCopyButton" disabled={qrWorkingId === item.id} onClick={() => void generateEventQr(item)}>
                      {qrWorkingId === item.id ? "Generating..." : eventQrCodes[item.id] ? "Regenerate QR" : "Generate QR"}
                    </button>
                  </div>
                  {eventQrCodes[item.id] && <div className="eventQrResult">
                    <img src={eventQrCodes[item.id]} alt={`Guestbook QR code for ${item.title}`} />
                    <div><strong>{item.title}</strong><span>{window.location.origin + "/e/" + item.slug}</span>
                      <a className="eventQrDownload" href={eventQrCodes[item.id]} download={`${item.slug}-guestbook-qr.png`}>Download QR as PNG</a>
                    </div>
                  </div>}
                  {!item.is_published && <p className="eventQrNote">This event is still a draft. Publish it before sharing the QR code with guests.</p>}
                </div>

              </section>
              {!item.archived_at && <details className="dashboardDisclosure" open={reviewingId === item.id}>
                <summary onClick={e => { e.preventDefault(); void loadReview(item); }}>Review guest submissions <span>Manage guest messages and uploads</span></summary>
              {reviewingId === item.id && (
                <section className="moderationPanel proModerationPanel">
                  {reviewBusy ? <p className="moderationEmpty">Loading guestbook submissions...</p> : <>
                    <div className="moderationOverview">
                      <div><span className="dashboardSectionEyebrow">GUESTBOOK INBOX</span><h4>Guest submissions</h4><p>Review everything guests have shared in one place.</p></div>
                      <div className="moderationCounts">
                        <span><strong>{entries.length + photos.length}</strong><small>Total</small></span>
                        <span><strong>{entries.filter(x => x.moderation_status === "pending").length + photos.filter(x => x.moderation_status === "pending").length}</strong><small>Pending</small></span>
                        <span><strong>{entries.filter(x => x.moderation_status === "approved").length + photos.filter(x => x.moderation_status === "approved").length}</strong><small>Approved</small></span>
                      </div>
                    </div>
                    <div className="moderationTabs" role="tablist" aria-label="Submission type">
                      <button type="button" className={reviewTab === "all" ? "active" : ""} onClick={() => setReviewTab("all")}>All <span>{entries.length + photos.length}</span></button>
                      <button type="button" className={reviewTab === "messages" ? "active" : ""} onClick={() => setReviewTab("messages")}>Wishes <span>{entries.length}</span></button>
                      <button type="button" className={reviewTab === "media" ? "active" : ""} onClick={() => setReviewTab("media")}>Photos & media <span>{photos.length}</span></button>
                    </div>
                    <div className="moderationFilters" aria-label="Filter submissions">
                      {(["all","pending","approved","rejected"] as const).map(filter => <button type="button" key={filter} className={moderationFilter === filter ? "active" : ""} onClick={() => setModerationFilter(filter)}>{filter === "all" ? "Everything" : filter[0].toUpperCase() + filter.slice(1)}</button>)}
                    </div>
                    {(reviewTab === "all" || reviewTab === "messages") && <section className="moderationGroup">
                      <div className="moderationGroupHeading"><h4>Guest wishes</h4><span>{entries.length} {entries.length === 1 ? "message" : "messages"}</span></div>
                      {entries.filter(entry => moderationFilter === "all" || entry.moderation_status === moderationFilter).length === 0 ? <p className="moderationEmpty">No wishes in this filter.</p> : entries.filter(entry => moderationFilter === "all" || entry.moderation_status === moderationFilter).map(entry => (
                        <article className="moderationItem proModerationItem" key={entry.id}>
                          <div className="moderationItemTop"><strong>{entry.guest_name}</strong><span className={`moderationStatus ${entry.moderation_status}`}>{entry.moderation_status}</span></div>
                          <p>{entry.message}</p>
                          <small className="moderationDate">{new Date(entry.created_at).toLocaleString()}</small>
                          <div className="moderationActions">
                            {entry.moderation_status !== "approved" && <button type="button" onClick={() => setEntryStatus(entry, "approved")}>Approve</button>}
                            {entry.moderation_status !== "rejected" && <button type="button" className="moderationSecondaryAction" onClick={() => setEntryStatus(entry, "rejected")}>{entry.moderation_status === "approved" ? "Hide from guestbook" : "Reject"}</button>}
                            <button type="button" className="moderationDeleteAction" onClick={() => deleteGuestEntry(entry)}>Delete</button>
                          </div>
                        </article>
                      ))}
                    </section>}
                    {(reviewTab === "all" || reviewTab === "media") && <section className="moderationGroup">
                      <div className="moderationGroupHeading"><h4>Guest photos & media</h4><span>{photos.length} {photos.length === 1 ? "upload" : "uploads"}</span></div>
                      {photos.filter(photo => moderationFilter === "all" || photo.moderation_status === moderationFilter).length === 0 ? <p className="moderationEmpty">No media in this filter.</p> : <div className="moderationPhotoGrid">{photos.filter(photo => moderationFilter === "all" || photo.moderation_status === moderationFilter).map(photo => (
                        <article className="moderationItem proMediaItem" key={photo.id}>
                          {photo.previewUrl ? (photo.media_type === "video" ? <video className="moderationPhoto" src={photo.previewUrl} controls playsInline /> : photo.media_type === "audio" ? <audio className="moderationAudio" src={photo.previewUrl} controls /> : photo.media_type === "file" ? <a className="moderationFile" href={photo.previewUrl} target="_blank" rel="noreferrer" download={photo.file_name || true}>Open attached file · {photo.file_name || photo.caption || "Download"}</a> : <img className="moderationPhoto" src={photo.previewUrl} alt={photo.caption || "Guest submission"} />) : <p className="moderationEmpty">Preview unavailable</p>}
                          <div className="moderationItemTop"><strong>{photo.caption || photo.file_name || "Guest upload"}</strong><span className={`moderationStatus ${photo.moderation_status}`}>{photo.moderation_status}</span></div>
                          <small className="moderationDate">{new Date(photo.created_at).toLocaleString()}</small>
                          {photo.moderation_status === "approved" && photo.media_type === "image" && <label className="guestPhotoCategoryPicker">Slideshow category
                            <select value={photo.category || "guest_memories"} onChange={e => void setGuestPhotoCategory(photo, e.target.value as Photo["category"])}>
                              <option value="love_story">Our Love Story</option>
                              <option value="wedding_day">The Wedding Day</option>
                              <option value="guest_memories">Guest Memories</option>
                            </select>
                          </label>}
                          <div className="moderationActions">
                            {photo.moderation_status !== "approved" && <button type="button" onClick={() => setPhotoStatus(photo, "approved")}>Approve</button>}
                            {photo.moderation_status !== "rejected" && <button type="button" className="moderationSecondaryAction" onClick={() => setPhotoStatus(photo, "rejected")}>{photo.moderation_status === "approved" ? "Hide from guestbook" : "Reject"}</button>}
                            <button type="button" className="moderationDeleteAction" onClick={() => deleteGuestPhoto(photo)}>Delete</button>
                          </div>
                        </article>
                      ))}</div>}
                    </section>}
                  </>}
                </section>
              )}
              </details>}
              {!item.archived_at && <details className="dashboardDisclosure" open={officialEventId === item.id}>
                <summary onClick={e => { e.preventDefault(); void loadOfficial(item); }}>Official wedding gallery <span>Upload and arrange the couple’s selected photos</span></summary>
                {officialEventId === item.id && <>
                  <p className="officialManagerIntro">Separate from guest submissions. Original files are stored without compression; each file is limited to 50 MB.</p>
                  <label className="officialUploadLabel">Upload official photos in bulk
                    <input type="file" multiple accept="image/*,.raw,.cr2,.cr3,.nef,.arw,.dng,.tif,.tiff,.heic,.heif" disabled={workingId === item.id} onChange={e => { void uploadOfficial(item, e.target.files); e.currentTarget.value = ""; }} />
                  </label>
                  {officialUploadProgress && workingId === item.id && <div className="uploadProgressPanel" role="status" aria-live="polite">
                    <div className="uploadProgressTop"><strong>{officialUploadProgress.status}</strong><span>{officialUploadProgress.percent}%</span></div>
                    <div className="uploadProgressTrack"><div className="uploadProgressFill" style={{ width: officialUploadProgress.percent + "%" }} /></div>
                    <p>{officialUploadProgress.fileName}</p>
                    <small>File {officialUploadProgress.index} of {officialUploadProgress.total} · {officialUploadProgress.status === "Completed" ? "Upload finished" : "Please keep this page open while uploading."}</small>
                  </div>}
                  <label className="officialUploadLabel">Wedding background music (optional · MP3, WAV or other audio)
                    <input type="file" accept="audio/*" disabled={workingId === item.id} onChange={e => { void uploadOfficialMusic(item, e.target.files?.[0] || null); e.currentTarget.value = ""; }} />
                  </label>
                  {officialMusic[item.id]?.name && <div className="photographerShare"><span>{officialMusic[item.id].name}</span><button type="button" onClick={() => removeOfficialMusic(item)}>Remove soundtrack</button></div>}
                  <div className="officialManagerActions">
                    <button type="button" onClick={() => createPhotographerLink(item)}>Create photographer upload link (7 days)</button>
                    {photographerLinkId && <button type="button" onClick={() => revokePhotographerLink(item)}>Revoke link</button>}
                  </div>
                  {photographerUrl && <div className="photographerShare"><a href={photographerUrl} target="_blank" rel="noreferrer">{photographerUrl}</a><button type="button" onClick={() => { navigator.clipboard.writeText(photographerUrl); setMessage("Photographer link copied."); }}>Copy link</button></div>}
                  {officialPhotos.some(photo => photo.is_published) && <div className="officialGuestbookShortcut"><a href={"/dashboard/screen/" + item.slug} target="_blank" rel="noreferrer">Open Wedding Screen (Owner Only)</a></div>}
                  {officialPhotos.length === 0 ? <p className="moderationEmpty">No official photos uploaded yet.</p> : officialPhotos.map((photo, index) => <article className="officialPhotoRow" key={photo.id}>
                    {photo.previewUrl && photo.content_type?.startsWith("image/") && !/raw|tiff|heic/i.test(photo.content_type) ? <img src={photo.previewUrl} alt={photo.file_name} /> : <div className="officialFileIcon">📷</div>}
                    <div className="officialPhotoDetails"><strong>{photo.file_name}</strong><small>{(Number(photo.file_size || 0) / 1048576).toFixed(1)} MB · {photo.source} · {photo.is_published ? "Published" : "Pending"}</small>
                    <input aria-label="Photo caption" placeholder="Caption (optional)" defaultValue={photo.caption || ""} onBlur={e => { if (e.target.value !== (photo.caption || "")) void updateOfficial(photo, { caption: e.target.value }); }} />
                    </div>
                    <div className="officialPhotoButtons">
                      <button type="button" onClick={() => updateOfficial(photo, { is_published: !photo.is_published })}>{photo.is_published ? "Unpublish" : "Publish"}</button>
                      <button type="button" disabled={index === 0} onClick={() => { const previous = officialPhotos[index - 1]; void updateOfficial(photo, { sort_order: previous.sort_order - 1 }); }}>↑</button>
                      <button type="button" disabled={index === officialPhotos.length - 1} onClick={() => { const next = officialPhotos[index + 1]; void updateOfficial(photo, { sort_order: next.sort_order + 1 }); }}>↓</button>
                      <button type="button" onClick={() => deleteOfficial(photo)}>Remove</button>
                    </div>
                  </article>)}
                </>}
              </details>}
                {item.is_published && <div className="guestLinkPanel">
                  <div><strong>Guestbook is live</strong><span>Share this link with your guests.</span></div>
                  <div className="guestLinkActions">
                    <a className="guestOpenLink" href={"/e/" + item.slug} target="_blank" rel="noreferrer">Open guestbook ↗</a>
                    <button type="button" className="guestCopyButton" onClick={() => { navigator.clipboard.writeText(window.location.origin + "/e/" + item.slug); setMessage("Guestbook link copied."); }}>Copy link</button>
                  </div>
                </div>}
              {!item.archived_at && <details className="dashboardDisclosure zipDisclosure">
                <summary>Send photo ZIP <span>Prepare and email approved guest photos only</span></summary>
                <div className="zipPanel">
                  <label className="recipientLabel">Recipient email address
                    <input type="email" value={emails[item.id] ?? item.recipient_email ?? ""} onChange={e => setEmails(current => ({ ...current, [item.id]: e.target.value }))} placeholder="couple@example.com" />
                  </label>
                  <button type="button" className="button exportButton" disabled={workingId === item.id} onClick={() => sendCollection(item)}>
                    {workingId === item.id ? "Preparing photo ZIP..." : "Create photo ZIP & email"}
                  </button>
                  <p className="exportHint">ZIP contains approved guest photos only. It does not change the event’s publish status.</p>
                </div>
              </details>}
            </article>
          ))}
        </section>
        {message && <p className="dashboardMessage" role="status">{message}</p>}
      </section>
    </main>
  );
}
