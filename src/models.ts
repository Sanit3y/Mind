export interface MindModel {
  id: string;
  name: string;
  blurb: string;
  /** false = not set up yet: picking it shows the "disconnected" screen. */
  ready: boolean;
  /** If set, picking it first shows this pop-up and asks before switching. */
  /** Total time this model can be used on a device, in milliseconds. */
  limitMs?: number;
  notice?: { title: string; body: string[] };
}

export const MODELS: MindModel[] = [
  { id: "shockwave", name: "Mind 4 Shockwave", blurb: "The newest. Chats and makes images.", ready: true },
  {
    id: "preview401",
    name: "Mind 4.0.1 Preview",
    blurb: "Faster, with limited usage.",
    ready: true,
    limitMs: 2 * 60 * 60 * 1000,
    notice: {
      title: "Limited Usage with 4.0.1 Preview",
      body: [
        "Mind 4.0.1 Preview is faster than Mind 4 Shockwave, but it's a preview, so usage is limited.",
        "You get about 2 hours of use with it, counted only while you have Mind open and it\u2019s selected. When the time\u2019s up, Mind switches you back to Mind 4 Shockwave.",
      ],
    },
  },
  { id: "prithis", name: "Mind 3.9 Prithis", blurb: "The classic.", ready: false },
];

export const DEFAULT_MODEL = MODELS[0];

/** If you have a public status page, put its address here and a "Check status" button appears. */
export const STATUS_URL = "";
