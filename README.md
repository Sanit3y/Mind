# Mind

**An on-device AI from Thought.**

Mind is a simple, private chat app. The long-term goal is for it to run entirely on your device. For now it uses Claude through your own Anthropic API key.

## Getting started

```bash
npm install
npm run dev
```

Open the link Vite prints. The first time, Mind asks for:

1. **Your name**, so it can greet you ("Get back at it, Luke.").
2. **An API key**: "Give me an API key to start." Get one at [platform.claude.com](https://platform.claude.com/settings/keys).

Both are saved only in your browser's local storage. The key is sent only to Anthropic's API. You can change either one under **Settings**.

## Features

- A new greeting with your name above every new chat
- **Tinkz**, a little 8-bit buddy who hops up and down on every new chat, then wanders around
- Streaming replies
- New chat and Settings buttons

To change the greetings, edit `src/greetings.ts`.

## Build

```bash
npm run build
```

The static site goes to `dist/`.

## Website

Every push to `main` builds the site and publishes it to GitHub Pages (`.github/workflows/pages.yml`). To turn it on, go to the repository's **Settings → Pages** and set **Source** to **GitHub Actions**. On a free GitHub plan, Pages only works for public repositories.

## Principles

- **Private by default:** no account and no server of our own. Your key and chats stay in your browser.
- **On-device first:** the goal is local inference. The API is a stand-in until then.
- **Fast and lightweight:** no framework, just TypeScript and Vite.

---

© Thought
