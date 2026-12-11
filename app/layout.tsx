import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Everlune — Every Moment, A Beautiful Memory",
  description: "A beautiful digital wedding guestbook for photos, wishes and memories.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
