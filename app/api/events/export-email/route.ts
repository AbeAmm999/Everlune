import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import JSZip from "jszip";

export const runtime = "nodejs";
export const maxDuration = 60;

const BUCKET = "everlune-guest-photos";
const MAX_ZIP_BYTES = 20 * 1024 * 1024;

function safeName(value: string) {
  return value.normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 70) || "event";
}

export async function POST(request: NextRequest) {
  try {
    const authorization = request.headers.get("authorization") || "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Please log in again." }, { status: 401 });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    const resendKey = process.env.RESEND_API_KEY;
    const fromEmail = process.env.EVERLUNE_FROM_EMAIL;
    if (!supabaseUrl || !publishableKey) {
      return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
    }
    if (!resendKey || !fromEmail) {
      return NextResponse.json({ error: "Email delivery is not configured yet. The owner must configure the Everlune email service first." }, { status: 503 });
    }

    const body = await request.json();
    const eventId = typeof body.eventId === "string" ? body.eventId : "";
    const recipientEmail = typeof body.recipientEmail === "string" ? body.recipientEmail.trim().toLowerCase() : "";
    if (!eventId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      return NextResponse.json({ error: "Enter a valid recipient email address." }, { status: 400 });
    }

    const supabase = createClient(supabaseUrl, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) return NextResponse.json({ error: "Your login session is invalid. Please sign in again." }, { status: 401 });

    const { data: event, error: eventError } = await supabase
      .from("events")
      .select("id,title,event_date,venue,recipient_email")
      .eq("id", eventId)
      .eq("owner_id", authData.user.id)
      .single();
    if (eventError || !event) return NextResponse.json({ error: "Event not found or access denied." }, { status: 404 });

    const { error: saveError } = await supabase.from("events")
      .update({ recipient_email: recipientEmail })
      .eq("id", eventId)
      .eq("owner_id", authData.user.id);
    if (saveError) return NextResponse.json({ error: "Could not save the recipient email." }, { status: 400 });

    const [{ data: entries, error: entriesError }, { data: photos, error: photosError }] = await Promise.all([
      supabase.from("guestbook_entries").select("guest_name,message,created_at")
        .eq("event_id", eventId).eq("moderation_status", "approved").order("created_at", { ascending: true }),
      supabase.from("guest_photos").select("storage_path,caption,created_at,media_type,content_type,file_size,file_name")
        .eq("event_id", eventId).eq("moderation_status", "approved").order("created_at", { ascending: true }),
    ]);
    if (entriesError || photosError) return NextResponse.json({ error: "Could not collect the approved memories." }, { status: 400 });

    const zip = new JSZip();
    const eventName = event.title || "Everlune Event";
    const folder = zip.folder(safeName(eventName))!;
    const csvCell = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = [
      ["Guest name", "Message", "Date"].map(csvCell).join(","),
      ...(entries || []).map((entry: any) => [entry.guest_name, entry.message, entry.created_at].map(csvCell).join(",")),
    ].join("\r\n");
    folder.file("guestbook-messages.csv", "\uFEFF" + csv);
    folder.file("collection-info.txt", [
      `Event: ${eventName}`,
      `Date: ${event.event_date || "Not set"}`,
      `Venue: ${event.venue || "Not set"}`,
      `Approved guest messages: ${(entries || []).length}`,
      `Approved photos: ${(photos || []).filter((item: any) => (item.media_type || "image") === "image").length}`,
      `Approved videos: ${(photos || []).filter((item: any) => item.media_type === "video").length}`,
      `Approved audio recordings: ${(photos || []).filter((item: any) => item.media_type === "audio").length}`,
      `Approved files: ${(photos || []).filter((item: any) => item.media_type === "file").length}`,
      "Only published guestbook content is included in this collection.",
    ].join("\n"));

    const mediaFolders = {
      image: folder.folder("photos")!,
      video: folder.folder("videos")!,
      audio: folder.folder("audio")!,
      file: folder.folder("files")!,
    };
    let totalMediaBytes = 0;
    const mediaCounts = { image: 0, video: 0, audio: 0, file: 0 };
    for (const item of (photos || []) as any[]) {
      const { data: file, error } = await supabase.storage.from(BUCKET).download(item.storage_path);
      if (error || !file) continue;
      const bytes = await file.arrayBuffer();
      totalMediaBytes += bytes.byteLength;
      if (totalMediaBytes > MAX_ZIP_BYTES) {
        return NextResponse.json({ error: "This collection is too large to email as one ZIP. Please reduce the number or size of recordings and photos and try again." }, { status: 413 });
      }
      const mediaType: "image" | "video" | "audio" | "file" = item.media_type === "video" || item.media_type === "audio" || item.media_type === "file" ? item.media_type : "image";
      mediaCounts[mediaType] += 1;
      const extension = item.storage_path.split(".").pop()?.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "bin";
      const filenameBase = mediaType === "file" ? `${String(mediaCounts.file).padStart(3, "0")}-${safeName(item.file_name || "attachment")}` : `${mediaType}-${String(mediaCounts[mediaType]).padStart(3, "0")}`;
      mediaFolders[mediaType].file(`${filenameBase}.${extension}`, bytes);
      if (item.caption) mediaFolders[mediaType].file(`${filenameBase}-caption.txt`, item.caption);
    }

    const archive = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
    if (archive.byteLength > MAX_ZIP_BYTES) {
      return NextResponse.json({ error: "The ZIP is larger than the email attachment limit. Please reduce the photo collection." }, { status: 413 });
    }
    const filename = `${safeName(eventName)}-Everlune-Memories.zip`;
    const emailResponse = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: fromEmail,
        to: [recipientEmail],
        subject: `Your Everlune memories — ${eventName}`,
        html: `<div style="font-family:Arial,sans-serif;color:#754c50;line-height:1.7"><h2>Your memories are ready.</h2><p>Attached is the Everlune ZIP collection for <strong>${eventName.replace(/[<>&"]/g, "")}</strong>, including published guest messages, photos, videos and audio recordings.</p><p>Thank you for letting Everlune be part of your special day.</p></div>`,
        attachments: [{ filename, content: archive.toString("base64") }],
      }),
    });
    if (!emailResponse.ok) {
      const detail = await emailResponse.text();
      console.error("Everlune email provider error:", detail.slice(0, 500));
      return NextResponse.json({ error: "The ZIP was created, but email delivery failed. Check the configured sender email and email service." }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      message: `The ZIP collection has been emailed to ${recipientEmail}.`,
      recipientEmail,
      guestMessages: (entries || []).length,
      photos: mediaCounts.image,
      videos: mediaCounts.video,
      audio: mediaCounts.audio,
      files: mediaCounts.file,
      filename,
    });
  } catch (error) {
    console.error("Everlune export error:", error);
    return NextResponse.json({ error: "Something went wrong while preparing the ZIP collection." }, { status: 500 });
  }
}
