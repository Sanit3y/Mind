export const APP_VERSION = "3.9";

export interface Release { version: string; title: string; date: string; notes: string[] }

// Newest first. The first entry is what the "What's New" window opens on.
export const CHANGELOG: Release[] = [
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
