// What Mind says it's doing while a reply is on its way. Edit the lists freely.

/** Before any words arrive (plain chat). One is picked at random and they rotate. */
export const WAITING = [
  "Tinkering", "Noodling", "Percolating", "Pondering", "Cogitating", "Simmering", "Mulling", "Brewing",
  "Ruminating", "Whirring", "Conjuring", "Musing", "Daydreaming", "Puzzling", "Fiddling", "Spelunking",
  "Flibbertigibbeting", "Schlepping", "Marinating", "Gallivanting",
];

/** While the words are streaming in. */
export const WRITING = [
  "Scribbling", "Jotting", "Penning", "Typing away", "Spinning words", "Weaving", "Doodling words", "Composing",
];

/** What Mind is doing when it reaches for a tool. */
export type Activity = "web" | "app";
export const ACTIVITY: Record<Activity, string[]> = {
  web: ["Surfing the Web", "Using Web"],
  app: ["Using an App", "Apping"],
};

/** Shown under a reply, with a star, when it drew on extra context. */
export const SMART_CONTEXT_NOTE = "Used Smart Context";
export const WEB_NOTE = "Searched the web";

export const pick = (pool: string[], not = "") => {
  const options = pool.filter((w) => w !== not);
  return options[Math.floor(Math.random() * options.length)] ?? pool[0];
};
