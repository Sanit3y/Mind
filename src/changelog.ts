export const APP_VERSION = "4.0";

export interface Release {
  version: string;
  title: string;
  /** Shown as the heading. Defaults to "title: vversion". */
  headline?: string;
  date: string;
  notes: string[];
}

// Newest first. The first entry is what the "What's new" window opens on.
export const CHANGELOG: Release[] = [
  {
    version: "4.0",
    title: "New Model",
    headline: "New Model: Mind 4 Shockwave",
    date: "December 2026",
    notes: [
      "Mind 4 can now make images. Create to your heart\u2019s content! Tap Image by the message box, describe what you want, and send. (Images need a Gemini key, and Google may charge for them on some accounts.)",
      "Chat history: your chats are saved on this device. Open them from History, and delete any you don\u2019t want.",
      "New thinking animations: a spinning circle that turns into a cloud and back while Mind works, with a Thinking or Responding label so you always know what\u2019s going on.",
    ],
  },
  {
    version: "3.9",
    title: "Small Update",
    date: "December 2026",
    notes: [
      "Tinkz now lives above the message box on every chat, and he gets busy while Mind is replying.",
      "Install Mind on your iPad or phone: it opens like a real app and still loads when you're offline.",
      "Gemini and Claude replies stream in word by word, with a typing indicator while Mind gets going.",
      "New \u201cWhat\u2019s new\u201d window (this one!).",
    ],
  },
];
