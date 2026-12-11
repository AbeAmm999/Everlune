import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "everlune-guest-photos";
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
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
      const [entryResult, photoResult] = await Promise.all([
        admin.from("guestbook_entries").select("id,guest_name,message,created_at")
          .eq("event_id", event.id).eq("moderation_status", "approved").order("created_at", { ascending: false }).limit(100),
        admin.from("guest_photos").select("id,storage_path,caption,created_at")
          .eq("event_id", event.id).eq("moderation_status", "approved").order("created_at", { ascending: false }).limit(100),
      ]);
      if (entryResult.error || photoResult.error) return respond({ error: "Could not load this guestbook." }, 500);
      const photos = await Promise.all((photoResult.data || []).map(async photo => {
        const { data } = await admin.storage.from(BUCKET).createSignedUrl(photo.storage_path, 3600);
        return { id: photo.id, caption: photo.caption, created_at: photo.created_at, image_url: data?.signedUrl || null };
      }));
      return respond({ event, entries: entryResult.data || [], photos: photos.filter(photo => photo.image_url) });
    }

    const form = await req.formData();
    const guestName = String(form.get("guestName") || "").trim();
    const message = String(form.get("message") || "").trim();
    const caption = String(form.get("caption") || "").trim();
    const honeypot = String(form.get("website") || "").trim();
    const photo = form.get("photo");
    if (honeypot) return respond({ success: true, message: "Thank you for your submission." });
    if (guestName.length < 1 || guestName.length > 100 || message.length < 1 || message.length > 2000 || caption.length > 300) {
      return respond({ error: "Please check your name, message and photo caption." }, 400);
    }
    if (photo && !(photo instanceof File)) return respond({ error: "Invalid photo upload." }, 400);
    if (photo instanceof File && photo.size > MAX_PHOTO_BYTES) return respond({ error: "Please choose a photo smaller than 8 MB." }, 413);
    if (photo instanceof File && photo.size > 0 && !["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
      return respond({ error: "Please upload a JPG, PNG or WebP image." }, 415);
    }

    const { data: entry, error: entryError } = await admin.from("guestbook_entries").insert({
      event_id: event.id, guest_name: guestName, message, moderation_status: "pending",
    }).select("id").single();
    if (entryError || !entry) return respond({ error: "Could not save your message. Please try again." }, 500);

    if (photo instanceof File && photo.size > 0) {
      const bytes = new Uint8Array(await photo.arrayBuffer());
      if (!validImage(bytes, photo.type)) {
        await admin.from("guestbook_entries").delete().eq("id", entry.id);
        return respond({ error: "The selected file is not a valid image." }, 415);
      }
      const extension = photo.type === "image/jpeg" ? "jpg" : photo.type === "image/png" ? "png" : "webp";
      const path = event.id + "/" + crypto.randomUUID() + "." + extension;
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, bytes, {
        contentType: photo.type, upsert: false, cacheControl: "3600",
      });
      if (uploadError) {
        await admin.from("guestbook_entries").delete().eq("id", entry.id);
        return respond({ error: "Your message could not include that photo. Please try again without it." }, 500);
      }
      const { error: photoError } = await admin.from("guest_photos").insert({
        event_id: event.id, guestbook_entry_id: entry.id, storage_path: path,
        caption: caption || null, moderation_status: "pending",
      });
      if (photoError) {
        await admin.storage.from(BUCKET).remove([path]);
        await admin.from("guestbook_entries").delete().eq("id", entry.id);
        return respond({ error: "Could not save the photo. Please try again." }, 500);
      }
    }

    return respond({ success: true, message: "Thank you! Your memory has been sent to the event owner for review." });
  } catch (error) {
    console.error("Everlune guestbook error:", error);
    return respond({ error: "Something went wrong. Please try again." }, 500);
  }
});
