# Everlune

Digital Wedding Guestbook — Next.js starter.

## Run locally
1. Install Node.js 20 or later.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open http://localhost:3000.

## Deploy
Push this repository to GitHub, then import it into Vercel.

## Current scope
This is the branded public landing page prototype. WhatsApp booking CTA is connected to +6738999443. Guest uploads, event creation, admin authentication, database, QR generation and live TV gallery are not implemented yet; they require Supabase configuration and the next development phase.

## Event collections and ZIP email delivery
- Owners can create events from `/dashboard` after signing in.
- Each event has a recipient email field for the couple or booking customer.
- The export endpoint creates a ZIP containing approved guestbook messages (CSV), collection details, and available approved photos, then emails it to the entered recipient.
- Email delivery requires the Vercel environment variables `RESEND_API_KEY` and `EVERLUNE_FROM_EMAIL`. The sender address must be verified with Resend.
- The export endpoint is owner-authenticated and only includes approved content. Email ZIP attachments are limited to 20 MB.
