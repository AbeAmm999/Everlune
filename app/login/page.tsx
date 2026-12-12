"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://everlune-abeamm999.vercel.app";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"success" | "error" | "info">("info");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    const showConfirmationResult = async () => {
      const params = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
      const errorCode = params.get("error_code") || hash.get("error_code");
      const errorDescription = params.get("error_description") || hash.get("error_description");

      if (errorCode || errorDescription) {
        if (!active) return;
        setMode("login");
        setMessageType("error");
        setMessage(decodeURIComponent((errorDescription || errorCode || "Email confirmation failed").replace(/\+/g, " ")));
        return;
      }

      const { data } = await supabase!.auth.getSession();
      if (!active || !data.session?.user) return;

      const confirmedAt = data.session.user.email_confirmed_at;
      const confirmationMarker = params.get("confirmed") === "1" || params.get("type") === "signup" || hash.get("type") === "signup";
      if (confirmationMarker) {
        setMode("login");
        setMessageType("success");
        setMessage("Email confirmed successfully. Your Everlune account is ready. Please log in.");
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    };

    void showConfirmationResult();
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session?.user) return;
      if ((event === "SIGNED_IN" || event === "USER_UPDATED") && (new URLSearchParams(window.location.search).get("confirmed") === "1" || new URLSearchParams(window.location.hash.replace(/^#/, "")).get("type") === "signup")) {
        setMode("login");
        setMessageType("success");
        setMessage("Email confirmed successfully. Your Everlune account is ready. Please log in.");
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!supabase) {
      setMessageType("error");
      setMessage("Supabase is not configured yet. Please try again later.");
      return;
    }
    setBusy(true);
    const result = mode === "login"
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${SITE_URL}/login?confirmed=1` },
        });
    setBusy(false);
    if (result.error) {
      setMessageType("error");
      setMessage(result.error.message);
      return;
    }
    if (mode === "login") { router.push("/dashboard"); return; }
    setMessageType("success");
    setMessage("Account created. Check your email and tap the confirmation link. You will return here with a confirmation message.");
  }

  return (
    <main className="authPage">
      <section className="authCard">
        <Link className="wordmark authBrand" href="/">Everlune<span>.</span></Link>
        <div className="eyebrow centered">YOUR EVERLUNE SPACE</div>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="authIntro">Sign in to manage your wedding guestbook and event memories.</p>
        <div className="authTabs">
          <button type="button" className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setMessage(""); }}>Log in</button>
          <button type="button" className={mode === "signup" ? "active" : ""} onClick={() => { setMode("signup"); setMessage(""); }}>Create account</button>
        </div>
        <form onSubmit={submit}>
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com" />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={6} required value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" />
          <button className="button authSubmit" type="submit" disabled={busy}>{busy ? "Please wait..." : mode === "login" ? "Log in" : "Create account"}</button>
        </form>
        {message && <p className="authMessage" role="status" style={{ color: messageType === "error" ? "#a33b3b" : messageType === "success" ? "#287a50" : undefined }}>{message}</p>}
        <Link className="authBack" href="/">← Back to Everlune</Link>
      </section>
    </main>
  );
}
