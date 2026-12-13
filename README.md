# Mind

**An on-device AI from Thought.**

Mind is a simple, private chat app. The long-term goal is for it to run entirely on your device. For now it uses Claude or Gemini through your own API key.

## Getting started

```bash
npm install
npm run dev
```

Open the link Vite prints. You'll see **Welcome to Mind**, with Tinkz hopping above it. Create an account with your name, email and password, pick **Claude** or **Gemini**, and paste **your own** API key ("Give me an API key to start."). Get a Claude key at [platform.claude.com](https://platform.claude.com/settings/keys), or a Gemini key (Google has a free tier) at [aistudio.google.com/apikey](https://aistudio.google.com/apikey). Mind never includes a key; everyone brings their own.

Your API key is locked with your password, in your browser, before it's saved to your account. The server only stores the locked copy. Your password itself isn't sent: Supabase gets a value derived from it (`src/auth.ts`). Accounts made before this move over the next time they sign in. When you sign in on another device, your password unlocks it again. If you forget your password, you'll need to enter your key again.

## Accounts (Supabase)

Accounts use [Supabase](https://supabase.com), which has a free tier. Without it, Mind still works, but it only remembers you in that one browser.

1. Create a free project at supabase.com.
2. In the project, open **Project Settings → API** and copy the **Project URL** and the **anon public** key. The anon key is meant to be public, so it's safe in a website.
3. In **Authentication → URL Configuration**, set **Site URL** to where Mind runs, for example `https://sanit3y.github.io/Mind/`. Confirmation emails link back there.
4. For local development, create a `.env.local` file (it isn't committed):
   ```
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
5. For the website, put the same two values in `.env.production` (committed on purpose: the URL and publishable key are public by design). Never put a `service_role` or secret key anywhere in this repo.

## Features

- Accounts: sign up and sign in with email and password
- "Welcome to Mind, Luke." on your first chat, then a new greeting with your name every time
- **Tinkz**, a little 8-bit buddy above the message box. He hops on every new chat, wanders around, and gets busy while Mind is replying
- **Installable app (PWA):** add Mind to your iPad or phone home screen and it opens like a real app, even offline
- A **What's new** window for each release (edit `src/changelog.ts`)
- **Mind 4 Shockwave:** your choice of AI (Claude or Gemini), and with a Gemini key Mind can make **images**. Tap **Image** by the message box, describe what you want, and send. Mind asks Google which image model your key can use, so it keeps working as model names change. Image creation is often not in Google's free plan.
- **Model picker:** choose **Mind 4 Shockwave** or **Mind 3.9 Prithis** from the label at the top. Models are listed in `src/models.ts`; one marked `ready: false` shows the full-screen "disconnected" screen with a sad Tinkz when picked. Set `STATUS_URL` there to add a "Check status" button.
- **Chat history:** chats (and images) are saved on your device in the browser (IndexedDB), listed under **History**. They aren't synced between devices. Delete any chat, or all of them in Settings.
- A spinning ring that turns into a cloud while Mind works, with a **Thinking** / **Responding** label
- Streaming replies
- New chat and Settings buttons

To change the greetings, edit `src/greetings.ts`.

## Install on iPad or phone

Open the website in Safari (iPad/iPhone) or Chrome (Android), then:
- **iPad/iPhone:** tap **Share**, then **Add to Home Screen**.
- **Android/desktop Chrome:** tap the menu, then **Install app**.

To remake the app icons from Tinkz's pixels, run `node scripts/make-icons.cjs`.

## Build

```bash
npm run build
```

The static site goes to `dist/`.

## Website

Every push to `main` builds the site and publishes it to GitHub Pages (`.github/workflows/pages.yml`). To turn it on, go to the repository's **Settings → Pages** and set **Source** to **GitHub Actions**. On a free GitHub plan, Pages only works for public repositories.

## Principles

- **Private by default:** no server of our own. Chats are saved only in your browser, and your messages go to the AI you pick (Claude or Gemini). Accounts run on Supabase, which gets your name, email and a password-locked copy of your API key, never the unlocked key.
- **On-device first:** the goal is local inference. The API is a stand-in until then.
- **Fast and lightweight:** no framework, just TypeScript and Vite.

---

© Thought
