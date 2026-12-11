// Shown above each new chat. {name} is replaced with the user's name.
export const GREETINGS = [
  "Get back at it, {name}.",
  "Almost there, just a few more, {name}.",
  "What's on your mind, {name}?",
  "Ready when you are, {name}.",
  "Let's think it through, {name}.",
  "Good to see you, {name}.",
  "One more idea, {name}?",
  "Pick up where you left off, {name}.",
];

let last = -1;

export function pickGreeting(name: string): string {
  let i = Math.floor(Math.random() * GREETINGS.length);
  if (GREETINGS.length > 1 && i === last) i = (i + 1) % GREETINGS.length;
  last = i;
  return GREETINGS[i].replaceAll("{name}", name);
}
