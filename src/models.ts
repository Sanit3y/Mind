export interface MindModel {
  id: string;
  name: string;
  blurb: string;
  /** false = not set up yet: picking it shows the "disconnected" screen. */
  ready: boolean;
}

export const MODELS: MindModel[] = [
  { id: "shockwave", name: "Mind 4 Shockwave", blurb: "The newest. Chats and makes images.", ready: true },
  { id: "prithis", name: "Mind 3.9 Prithis", blurb: "The classic.", ready: false },
];

export const DEFAULT_MODEL = MODELS[0];

/** If you have a public status page, put its address here and a "Check status" button appears. */
export const STATUS_URL = "";
