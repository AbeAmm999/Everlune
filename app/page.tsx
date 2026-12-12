"use client";

import { useState } from "react";
import { Camera, Heart, Languages, Menu, MessageCircle, QrCode, Sparkles, ArrowRight, Check } from "lucide-react";

const weddingPhotos = {
  hero: "/everlune-wedding-hero.jpg",
  memoryOne: "https://images.unsplash.com/photo-1775126964674-012d95e7819f?auto=format&fit=crop&w=1200&q=85",
  memoryTwo: "https://images.unsplash.com/photo-1783579084822-14f4182ee2ba?auto=format&fit=crop&w=1200&q=85"
};

const copy = {
  en: {
    nav1: "How it works", nav2: "Memories", nav3: "Contact", login: "Owner login", book: "Book your event",
    eyebrow: "A DIGITAL WEDDING GUESTBOOK",
    title: "Every moment,\na beautiful memory.",
    intro: "Bring your wedding memories together. Let your guests share photos, leave heartfelt wishes and relive every lovely moment.",
    create: "Create your guestbook", explore: "Discover how it works",
    note: "Made for the moments that matter.",
    how: "A little moment becomes a forever memory",
    howSub: "One simple link. A lifetime of lovely memories.",
    step1: "Share your QR code", step1d: "Place your unique event QR code on tables, invitations or welcome signs.",
    step2: "Guests add their memories", step2d: "Guests upload photos, write a message and leave their names in seconds.",
    step3: "Relive it together", step3d: "Watch memories appear in your live gallery and on the reception screen.",
    gallery: "Your day, seen through every guest",
    gallerySub: "A shared collection of candid moments, warm wishes and happy faces.",
    feature1: "Photo moments", feature2: "Heartfelt wishes", feature3: "Live display",
    cta: "Ready to make memories last?",
    ctaSub: "Let’s create a beautiful digital guestbook for your celebration.",
    contact: "Book via WhatsApp", footer: "Every Moment, A Beautiful Memory."
  },
  ms: {
    nav1: "Cara penggunaan", nav2: "Kenangan", nav3: "Hubungi", login: "Log masuk pemilik", book: "Tempah majlis",
    eyebrow: "BUKU TETAMU PERKAHWINAN DIGITAL",
    title: "Setiap detik,\nsebuah kenangan indah.",
    intro: "Satukan kenangan hari istimewa anda. Biarkan tetamu berkongsi gambar, meninggalkan ucapan dan mengingati setiap detik indah.",
    create: "Cipta buku tetamu", explore: "Lihat cara penggunaan",
    note: "Dicipta untuk detik yang bermakna.",
    how: "Detik kecil menjadi kenangan selamanya",
    howSub: "Satu pautan mudah. Kenangan indah sepanjang hayat.",
    step1: "Kongsi kod QR", step1d: "Letakkan kod QR majlis pada meja, kad jemputan atau papan sambutan.",
    step2: "Tetamu berkongsi kenangan", step2d: "Tetamu memuat naik gambar, menulis ucapan dan memasukkan nama dalam beberapa saat.",
    step3: "Kenang bersama", step3d: "Lihat kenangan muncul di galeri langsung dan skrin majlis.",
    gallery: "Hari istimewa anda, dari pandangan tetamu",
    gallerySub: "Koleksi detik spontan, ucapan tulus dan wajah yang gembira.",
    feature1: "Detik bergambar", feature2: "Ucapan bermakna", feature3: "Paparan langsung",
    cta: "Bersedia mengabadikan kenangan?",
    ctaSub: "Mari cipta buku tetamu digital untuk hari istimewa anda.",
    contact: "Tempah melalui WhatsApp", footer: "Setiap Detik, Sebuah Kenangan Indah."
  }
};

export default function Home() {
  const [lang, setLang] = useState<"en" | "ms">("en");
  const [menuOpen, setMenuOpen] = useState(false);
  const t = copy[lang];
  const phone = "6738999443";
  const wa = `https://wa.me/${phone}?text=${encodeURIComponent("Hello Everlune, I would like to enquire about booking a digital wedding guestbook.")}`;

  return (
    <main>
      <header className="header">
        <a className="wordmark" href="#" aria-label="Everlune home">Everlune<span>.</span></a>
        <nav className={menuOpen ? "nav open" : "nav"}>
          <a href="#how">{t.nav1}</a><a href="#memories">{t.nav2}</a><a href="#contact">{t.nav3}</a><a href="/login">{t.login}</a>
        </nav>
        <div className="headerActions">
          <button className="language" onClick={() => setLang(lang === "en" ? "ms" : "en")} aria-label="Change language"><Languages size={16}/>{lang === "en" ? "EN" : "BM"}</button>
          <a className="button button-small" href={wa}>{t.book}<ArrowRight size={15}/></a>
          <button className="menuButton" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu"><Menu/></button>
        </div>
      </header>

      <section className="hero">
        <div className="heroText">
          <div className="eyebrow"><span className="eyebrowLine"/> {t.eyebrow}</div>
          <h1>{t.title.split("\n").map((line, i) => <span key={i}>{line}</span>)}</h1>
          <p className="lead">{t.intro}</p>
          <div className="heroButtons"><a className="button" href={wa}>{t.create}<ArrowRight size={17}/></a><a className="textLink" href="#how">{t.explore}</a></div>
          <div className="trust"><span className="tinyHeart"><Heart size={14} fill="currentColor"/></span>{t.note}</div>
        </div>
        <div className="heroVisual">
          <div className="photo photo-main" role="img" aria-label="Wedding couple beneath a floral arch" style={{ backgroundImage: `linear-gradient(180deg,#5a3c3c20,#5a3c3c45),url("${weddingPhotos.hero}")` }}><div className="photoLabel">THE BEGINNING OF FOREVER</div></div>
          <div className="photo photo-small" role="img" aria-label="Romantic wedding portrait" style={{ backgroundImage: `linear-gradient(180deg,#5a3c3c20,#5a3c3c55),url("${weddingPhotos.hero}")`, backgroundPosition: "center 38%" }} style={{ backgroundImage: `linear-gradient(180deg,#5a3c3c20,#5a3c3c50),url("${weddingPhotos.memoryOne}")` }}><span>♡</span><small>made of moments</small></div>
          <div className="floating-card"><QrCode size={20}/><div><b>One little scan</b><small>So many memories</small></div></div>
          <div className="sparkle sparkle-one">✳</div><div className="sparkle sparkle-two">✧</div>
        </div>
      </section>

      <section className="introStrip"><span>PHOTOS</span><i/> <span>WISHES</span><i/> <span>MEMORIES</span><i/> <span>TOGETHER</span></section>

      <section className="section how" id="how">
        <div className="sectionHeading"><div className="eyebrow centered">SIMPLE, THOUGHTFUL, BEAUTIFUL</div><h2>{t.how}</h2><p>{t.howSub}</p></div>
        <div className="steps">
          <article className="step"><div className="stepIcon"><QrCode/></div><div className="stepNo">01</div><h3>{t.step1}</h3><p>{t.step1d}</p></article>
          <article className="step"><div className="stepIcon"><Camera/></div><div className="stepNo">02</div><h3>{t.step2}</h3><p>{t.step2d}</p></article>
          <article className="step"><div className="stepIcon"><Sparkles/></div><div className="stepNo">03</div><h3>{t.step3}</h3><p>{t.step3d}</p></article>
        </div>
      </section>

      <section className="memorySection" id="memories">
        <div className="memoryText"><div className="eyebrow">A GALLERY FULL OF LOVE</div><h2>{t.gallery}</h2><p>{t.gallerySub}</p>
          <ul><li><Check size={16}/>{t.feature1}</li><li><Check size={16}/>{t.feature2}</li><li><Check size={16}/>{t.feature3}</li></ul>
        </div>
        <div className="memoryCollage">
          <div className="memoryTile tile1" role="img" aria-label="Wedding couple sharing a romantic moment" style={{ backgroundImage: `linear-gradient(180deg,#3d292920,#3d292950),url("${weddingPhotos.memoryOne}")` }}>A day to remember</div>
          <div className="memoryTile tile2" role="img" aria-label="Wedding celebration portrait" style={{ backgroundImage: `linear-gradient(180deg,#3d292910,#3d292940),url("${weddingPhotos.memoryTwo}")` }}>♡</div>
          <div className="memoryTile tile3" role="img" aria-label="Wedding couple portrait" style={{ backgroundImage: `linear-gradient(180deg,#3d292920,#3d292960),url("${weddingPhotos.hero}")` }}>Our favourite people</div>
        </div>
      </section>

      <section className="cta" id="contact"><div className="ctaOrnament">✧</div><div className="eyebrow centered">LET THE MEMORIES LIVE ON</div><h2>{t.cta}</h2><p>{t.ctaSub}</p><a className="button" href={wa}><MessageCircle size={17}/>{t.contact}<ArrowRight size={16}/></a><small>WhatsApp · +673 8999443</small></section>
      <footer><a className="wordmark" href="#">Everlune<span>.</span></a><p>{t.footer}</p><small>© {new Date().getFullYear()} Everlune. Made for your forever moments. · Hero image: AI-generated · Gallery photos: Unsplash contributors</small></footer>
    </main>
  );
}
