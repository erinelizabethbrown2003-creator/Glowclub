# Glow Club

A pink, playful fitness and healthy-living app for our friend group. Friends log workouts, meals, water, sleep and mood. They follow each other, react and comment in a shared feed, and compete on a leaderboard with streaks, points, badges and group challenges.

It's a plain website with no build step: HTML, CSS and JavaScript. Behind it, [Supabase](https://supabase.com) handles sign-in, the database and photo storage, and the free plan is plenty for a friend group. You can host it anywhere that serves static files, on your own domain, and friends can add it to their phone home screens like an app.

## What's inside

| File | What it does |
| --- | --- |
| `index.html`, `app.css`, `app.js` | The app itself: Today, Feed, Squad (leaderboard, people, challenges, plans, recipes, playlists, recaps) and Me |
| `backend.js` | Talks to Supabase: email-code sign-in, live data, photo uploads, the calorie helper |
| `config.js` | Your Supabase address and public key (you fill this in) |
| `supabase/schema.sql` | Creates the database table, privacy rules and photo bucket |
| `supabase/functions/food-ai/` | Optional server function that asks Claude to guess calories from a food photo |
| `manifest.webmanifest`, `sw.js`, `icons/` | Make it installable on phone home screens |

## Setup (about 20 minutes)

### 1. Create the Supabase project
1. Sign up at [supabase.com](https://supabase.com) and create a new project. Pick the free plan and a region near you.
2. Open **SQL Editor**, click **New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Open **Project Settings, then API**. Copy the **Project URL** and the **anon public** key into `config.js`, then commit and push.

### 2. Set up email sign-in
Friends sign in with a link that Supabase emails them. No password needed.
1. After your site is online (step 3), open **Authentication, then URL Configuration**. Set **Site URL** to your site's address, for example `https://glowclub.fun`. Under **Redirect URLs**, add the same address and your Netlify address (for example `https://glowclub.netlify.app`).
2. Supabase's built-in email sender only sends a few emails per hour, which is fine for testing. For the whole group, connect a free email service under **Authentication, then SMTP Settings** ([Resend](https://resend.com) works well).
3. Optional, after setting up SMTP: in **Authentication, then Emails, then Magic Link**, add `Your code is {{ .Token }}` to the email. Then the "I have a code instead" button on the sign-in screen works too. That helps on iPhone, where a home screen app can't open email links.

**iPhone tip:** open the site in Safari, sign in with the link, and *then* tap Share, then Add to Home Screen.

### 3. Put it online with your domain
GitHub Pages only hosts private repos on paid plans, so the easiest free choice is **Netlify** or **Vercel**:
1. Sign in to [Netlify](https://app.netlify.com) (or [Vercel](https://vercel.com)) with GitHub and import this repo. You don't need a build command, and the publish folder is the repo root.
2. In the site's **Domain settings**, add your domain and follow the DNS steps it shows at your domain registrar. HTTPS is set up for you.
3. Every push to `main` updates the live site.

### 4. Turn on the calorie helper (optional)
1. Get a Claude API key from [platform.claude.com](https://platform.claude.com).
2. Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and run:
   ```
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   supabase functions deploy food-ai
   ```
3. Skipping this is fine. Set `foodAI: false` in `config.js` and people type calories by hand.

The helper uses Claude Opus 5.5 at low effort. Each guess costs a fraction of a cent.

### 5. Invite friends
Send them the link. They enter their email, type the code, and make a profile. Once everyone has joined, you can lock the door: set `allowSignups: false` in `config.js`, and in Supabase under **Authentication, then Sign In / Providers**, turn off **Allow new users to sign up**. After that, add new people from **Authentication, then Users, then Invite**.

## Privacy
- Only signed-in members can see anything.
- Logs marked **Just me** and private progress photos are stored so that only their owner can read them. The database enforces this, not just the app.
- Only you can edit your own profile, and only the person who posted something can delete it.
- Photos are stored in a public bucket under random names. Anyone who has a photo's exact link can open it, but nobody can list or guess the links.

## Good to know
- Reminders and "friend just posted" alerts show inside the app while it's open. Real push notifications would be a later addition.
- Dark mode follows each phone's setting.
