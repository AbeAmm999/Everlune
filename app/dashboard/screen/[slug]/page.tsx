"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import OfficialGallery from "../../../components/OfficialGallery";
import { supabase } from "../../../../lib/supabase";

export default function OwnerWeddingScreenPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [eventId, setEventId] = useState("");

  useEffect(() => {
    let active = true;
    async function verifyOwner() {
      if (!supabase) { router.replace("/login"); return; }
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) { router.replace("/login"); return; }
      const { data: event, error } = await supabase.from("events")
        .select("id,title,owner_id,slug")
        .eq("slug", params.slug)
        .eq("owner_id", userData.user.id)
        .maybeSingle();
      if (!active) return;
      if (error || !event) {
        setAllowed(false);
        setChecking(false);
        return;
      }
      setEventTitle(event.title);
      setEventId(event.id);
      setAllowed(true);
      setChecking(false);
    }
    void verifyOwner();
    return () => { active = false; };
  }, [params.slug, router]);

  if (checking) return <main className="photographerPage"><section className="photographerCard"><p>Checking owner access...</p></section></main>;
  if (!allowed) return <main className="photographerPage"><section className="photographerCard"><h1>Owner access only</h1><p>This wedding screen is private. Sign in with the event owner account to continue.</p><Link href="/login">Go to login</Link></section></main>;

  return <main className="ownerScreenPage">
    <header className="ownerScreenHeader"><span>EVERLUNE · OWNER DISPLAY</span><Link href="/dashboard">Back to dashboard</Link></header>
    <div className="ownerScreenTitle"><h1>{eventTitle}</h1><p>Private wedding slideshow screen</p></div>
    <OfficialGallery slug={params.slug} eventId={eventId} />
  </main>;
}
