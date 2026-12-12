import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "everlune-guest-photos";
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_AUDIO_BYTES = 50 * 1024 * 1024;
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Content-Type": "application/json",
};
function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}
function validImage(bytes: Uint8Array, type: string) {
  if (type === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === "image/png") return bytes.length > 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71;
  if (type === "image/webp") return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
  return false;
}
function validMedia(bytes: Uint8Array, type: string) {
  if (type.startsWith("image/")) return validImage(bytes, type);
  if (type === "video/mp4" || type === "audio/mp4") return bytes.length > 12 && new TextDecoder().decode(bytes.slice(4, 8)) === "ftyp";
  if (type === "video/webm" || type === "audio/webm") return bytes.length > 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  if (type === "audio/ogg") return new TextDecoder().decode(bytes.slice(0, 4)) === "OggS";
  if (type === "audio/wav") return new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WAVE";
  if (type === "audio/mpeg") return new TextDecoder().decode(bytes.slice(0, 3)) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
  if (type === "audio/aac") return bytes.length > 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0;
  return false;
}
function safeFileName(value: string) {
  return value.replace(/[\\/\0-\x1f\x7f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 180) || "attachment";
}
function extensionFor(type: string) {
  const extensions: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
    "video/mp4": "mp4", "video/webm": "webm",
    "audio/webm": "webm", "audio/mp4": "m4a", "audio/mpeg": "mp3",
    "audio/ogg": "ogg", "audio/wav": "wav", "audio/aac": "aac",
  };
  return extensions[type] || "bin";
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "GET" && req.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  try {
    const projectUrl = Deno.env.get("SUPABASE_URL");
    const secrets = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const secretKey = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!projectUrl || !secretKey) return respond({ error: "Guestbook service is not configured." }, 503);
    const admin = createClient(projectUrl, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const slug = new URL(req.url).searchParams.get("slug") || "";
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return respond({ error: "Guestbook not found." }, 404);
    const { data: event, error: eventError } = await admin.from("events")
      .select("id,title,slug,event_date,venue,welcome_message")
      .eq("slug", slug).eq("is_published", true).maybeSingle();
    if (eventError || !event) return respond({ error: "This guestbook is unavailable." }, 404);
    if (req.method === "GET") {
      const [entryResult, mediaResult] = await Promise.all([
        admin.from("guestbook_entries").select("id,guest_name,message,created_at")
          .eq("event_id", event.id).eq("moderation_status", "approved").order("created_at", { ascending: false }).limit(100),
        admin.from("guest_photos").select("id,storage_path,caption,created_at,media_type,content_type,file_size,file_name")
          .eq("event_id", event.id).eq("moderation_status", "approved").order("created_at", { ascending: false }).limit(100),
      ]);
      if (entryResult.error || mediaResult.error) return respond({ error: "Could not load this guestbook." }, 500);
      const media = await Promise.all((mediaResult.data || []).map(async item => {
        const { data } = await admin.storage.from(BUCKET).createSignedUrl(item.storage_path, 3600);
        return { id: item.id, caption: item.caption, created_at: item.created_at, media_type: item.media_type || "image", content_type: item.content_type, file_name: item.file_name || null, media_url: data?.signedUrl || null };
      }));
      return respond({ event, entries: entryResult.data || [], media: media.filter(item => item.media_url) });
    }
    const form = await req.formData();
    const guestName = String(form.get("guestName") || "").trim();
    const message = String(form.get("message") || "").trim();
    const caption = String(form.get("caption") || "").trim();
    const honeypot = String(form.get("website") || "").trim();
    const photoField = form.get("photo");
    const mediaField = form.get("media");
    const attachmentField = form.get("attachment");
    if (honeypot) return respond({ success: true, message: "Thank you for your submission." });
    if ([photoField, mediaField, attachmentField].filter(Boolean).length > 1) return respond({ error: "Please submit one photo, video, audio recording or file at a time." }, 400);
    const upload = attachmentField || mediaField || photoField;
    const isAttachment = attachmentField instanceof File && attachmentField.size > 0;
    if (guestName.length < 1 || guestName.length > 100 || message.length > 2000 || caption.length > 300 || (!message && !(upload instanceof File && upload.size > 0))) {
      return respond({ error: "Please enter your name and a message or attach a recording." }, 400);
    }
    if (upload && !(upload instanceof File)) return respond({ error: "Invalid media upload." }, 400);
    let mediaType: "image" | "video" | "audio" | "file" | null = null;
    let originalFileName: string | null = null;
    let contentType = "";
    let bytes: Uint8Array | null = null;
    if (upload instanceof File && upload.size > 0) {
      contentType = upload.type.split(";")[0].trim().toLowerCase();
      mediaType = isAttachment ? "file" : contentType.startsWith("image/") ? "image" : contentType.startsWith("video/") ? "video" : contentType.startsWith("audio/") ? "audio" : null;
      if (isAttachment) {
        originalFileName = safeFileName(upload.name || "attachment");
        contentType = "application/octet-stream";
      }
      const allowedTypes = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm", "audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/aac"];
      if (!mediaType || (!isAttachment && !allowedTypes.includes(contentType))) return respond({ error: "This photo, video or audio format is not supported on this device." }, 415);
      const limit = mediaType === "video" ? MAX_VIDEO_BYTES : mediaType === "audio" ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
      if (upload.size > limit) return respond({ error: mediaType === "video" ? "Please choose a video smaller than 50 MB." : mediaType === "image" ? "Please choose a photo smaller than 50 MB." : mediaType === "audio" ? "Please choose an audio file smaller than 50 MB." : "Please choose a file smaller than 50 MB." }, 413);
      bytes = new Uint8Array(await upload.arrayBuffer());
      if (!isAttachment && !validMedia(bytes, contentType)) return respond({ error: "The selected file could not be verified as valid media." }, 415);
    }
    let entryId: string | null = null;
    if (message) {
      const { data: entry, error: entryError } = await admin.from("guestbook_entries").insert({
        event_id: event.id, guest_name: guestName, message, moderation_status: "pending",
      }).select("id").single();
      if (entryError || !entry) return respond({ error: "Could not save your message. Please try again." }, 500);
      entryId = entry.id;
    }
    if (upload instanceof File && upload.size > 0 && mediaType && bytes) {
      const fileExtension = isAttachment ? (originalFileName?.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "").slice(0, 10) || "bin") : extensionFor(contentType);
      const path = event.id + "/" + crypto.randomUUID() + "." + fileExtension;
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: false, cacheControl: "3600" });
      if (uploadError) {
        if (entryId) await admin.from("guestbook_entries").delete().eq("id", entryId);
        return respond({ error: "Your media could not be uploaded. Please try again." }, 500);
      }
      const { error: mediaError } = await admin.from("guest_photos").insert({
        event_id: event.id, guestbook_entry_id: entryId, storage_path: path,
        caption: caption || null, media_type: mediaType, content_type: contentType,
        file_name: originalFileName, file_size: upload.size, moderation_status: "pending",
      });
      if (mediaError) {
        await admin.storage.from(BUCKET).remove([path]);
        if (entryId) await admin.from("guestbook_entries").delete().eq("id", entryId);
        return respond({ error: "Could not save the media. Please try again." }, 500);
      }
    }
    return respond({ success: true, message: "Thank you! Your submission has been sent to the event owner for approval before it appears in the guestbook." });
  } catch (error) {
    console.error("Everlune guestbook error:", error);
    return respond({ error: "Something went wrong. Please try again." }, 500);
  }
});