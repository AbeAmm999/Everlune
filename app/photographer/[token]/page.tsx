"use client";

import { useState } from "react";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const supabase = createClient(supabaseUrl, publicKey);
const functionUrl = supabaseUrl + "/functions/v1/everlune-official-gallery";

export default function PhotographerUploadPage({ params }: { params: { token: string } }) {
  const [files, setFiles] = useState<File[]>([]);
  const [status, setStatus] = useState("");
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);

  async function uploadAll() {
    if (!files.length || busy) return;
    setBusy(true); setStatus(""); setProgress("");
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setProgress(`Preparing ${i + 1} of ${files.length}: ${file.name}`);
        const response = await fetch(functionUrl, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "upload-url", token: params.token, fileName: file.name, contentType: file.type || "application/octet-stream", fileSize: file.size }),
        });
        const signed = await response.json();
        if (!response.ok) throw new Error(signed.error || "Could not prepare upload.");
        const { error: uploadError } = await supabase.storage.from("everlune-official-gallery")
          .uploadToSignedUrl(signed.path, signed.token, file, { contentType: signed.contentType, upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        const complete = await fetch(functionUrl, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "complete", token: params.token, path: signed.path, fileName: signed.fileName, contentType: signed.contentType, fileSize: signed.fileSize }),
        });
        const result = await complete.json();
        if (!complete.ok) throw new Error(result.error || "Could not register uploaded file.");
        setProgress(`Uploaded ${i + 1} of ${files.length}`);
      }
      setFiles([]);
      setStatus("All files were received. The event owner will review them before they appear in the gallery.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Upload failed. Please try again.");
    } finally { setBusy(false); }
  }

  return <main className="photographerPage">
    <section className="photographerCard">
      <div className="eyebrow">EVERLUNE · OFFICIAL GALLERY</div>
      <h1>Photographer upload</h1>
      <p>Send the original wedding photos to the event owner. Files are not compressed. Each file can be up to 250 MB.</p>
      <label className="photographerPicker">Choose photos and files
        <input type="file" multiple accept="image/*,.raw,.cr2,.cr3,.nef,.arw,.dng,.tif,.tiff,.heic,.heif" disabled={busy} onChange={e => setFiles(Array.from(e.target.files || []))} />
      </label>
      {files.length > 0 && <div className="photographerFileList">
        <strong>{files.length} file(s) selected</strong>
        {files.map((file, index) => <div key={index}>{file.name}<small>{(file.size / 1048576).toFixed(1)} MB</small></div>)}
      </div>}
      <button className="button photographerSubmit" disabled={!files.length || busy} onClick={uploadAll}>{busy ? "Uploading..." : "Upload original files"}</button>
      {progress && <p className="photographerStatus">{progress}</p>}
      {status && <p className="photographerStatus" role="status">{status}</p>}
      <small className="photographerExpiry">This secure link is time-limited. The event owner can revoke it at any time.</small>
    </section>
  </main>;
}