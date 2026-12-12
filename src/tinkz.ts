// Tinkz: Mind's little 8-bit buddy. He shows up on every new chat,
// hops a few times, then wanders around until you start talking.

const BODY = [
  ".....YY.....",
  ".....YY.....",
  "......A.....",
  "...DDDDDD...",
  "..DPPPPPPD..",
  ".DPPPPPPPPD.",
  ".DPWKPPWKPD.",
  ".DPWKPPWKPD.",
  ".DPPPPPPPPD.",
  ".DLPPRRPPLD.",
  "..DPPPPPPD..",
];
const FEET = ["...DD..DD...", "..DD....DD.."]; // two walking frames

const COLORS: Record<string, string> = {
  Y: "#ffd84d", // light-bulb antenna
  A: "#9aa0ad",
  D: "#3b2f7a", // outline
  P: "#8b7cf6", // body
  L: "#ff9ec7", // cheeks
  W: "#ffffff",
  K: "#14121f",
  R: "#2a1f55", // smile
  S: "#b9bfd0", // laptop lid edge
  s: "#8d94aa", // laptop lid
  B: "#d9dce8", // laptop base
  g: "#6b7080", // light bulb that's switched off
  T: "#8fdcff", // tear
};

const PX = 7; // screen pixels per sprite pixel
const W = BODY[0].length;
const H = BODY.length + 1;

function svgFromRows(rows: string[]): string {
  let rects = "";
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (COLORS[c]) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${COLORS[c]}"/>`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * PX}" height="${H * PX}" shape-rendering="crispEdges">${rects}</svg>`;
}

const FRAMES = FEET.map((f) => svgFromRows([...BODY, f]));

// A sad Tinkz: dim bulb, downcast eyes, a frown and a tear that drips.
const sadCache = new Map<boolean, string>();
function sadFrame(drop: boolean): string {
  const hit = sadCache.get(drop);
  if (hit) return hit;
  const rows = [...BODY];
  rows[0] = "......gg....";
  rows[1] = ".....gg.....";
  rows[6] = ".DPWWPPWWPD.";
  rows[7] = ".DPKKPPKKPD.";
  rows[8] = drop ? ".DPPPPPPPPD." : ".DPTPPPPTPD.";
  rows[9] = drop ? ".DLTPRRPTLD." : ".DLPPRRPPLD.";
  rows[10] = "..DPRPPRPD..";
  const svg = svgFromRows([...rows, FEET[0]]);
  sadCache.set(drop, svg);
  return svg;
}

// Tinkz sitting behind a laptop. We see the back of the lid (with a little bulb
// logo) and his head peeking over it. lidH: 0 = closed ... 3 = fully open.
// arm: 0 = resting, 1 / 2 = typing (alternating hands).
const sitCache = new Map<string, string>();
function sitFrame(lidH: number, arm: 0 | 1 | 2): string {
  const key = `${lidH}-${arm}`;
  const hit = sitCache.get(key);
  if (hit) return hit;
  const grid = Array.from({ length: H }, () => Array<string>(W).fill("."));
  for (let y = 0; y <= 10 - lidH; y++) for (let x = 0; x < W; x++) grid[y][x] = BODY[y][x];
  for (let i = 0; i < lidH; i++) {
    const y = 11 - lidH + i;
    const line = i === 0 ? "S".repeat(10) : i === 1 && lidH === 3 ? "ssssYYssss" : "s".repeat(10);
    for (let x = 0; x < 10; x++) grid[y][x + 1] = line[x];
  }
  grid[11].fill("B");
  const left = arm === 1 ? 9 : arm === 2 ? 10 : 10;
  const right = arm === 1 ? 10 : arm === 2 ? 9 : 10;
  grid[left][0] = "P";
  grid[right][W - 1] = "P";
  const svg = svgFromRows(grid.map((r) => r.join("")));
  sitCache.set(key, svg);
  return svg;
}
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export class Tinkz {
  readonly stage: HTMLDivElement;
  private el: HTMLDivElement;
  private sprite: HTMLDivElement;
  private x = 0;
  private facing = 1;
  private raf = 0;
  private timers: number[] = [];
  private running = false;
  private gen = 0; // changes whenever an animation is cancelled
  private introActive = false;

  constructor() {
    this.stage = document.createElement("div");
    this.stage.className = "tinkz-stage";
    this.el = document.createElement("div");
    this.el.className = "tinkz";
    this.el.setAttribute("role", "img");
    this.el.setAttribute("aria-label", "Tinkz, Mind's little helper");
    this.sprite = document.createElement("div");
    this.sprite.className = "tinkz-sprite";
    this.sprite.innerHTML = FRAMES[0];
    this.el.append(this.sprite);
    this.stage.append(this.el);
  }

  /** Call each time a new chat opens (after the stage is in the page). */
  start(withLaptop = false) {
    this.stop();
    this.running = true;
    const max = this.maxX();
    this.x = max / 2;
    this.facing = 1;
    this.place();
    this.sprite.innerHTML = FRAMES[0];
    if (reduceMotion) return;
    if (withLaptop) {
      void this.laptopIntro();
      return;
    }
    // Hop up and down three times, then start wandering.
    this.el.classList.add("jumping");
    this.later(() => {
      this.el.classList.remove("jumping");
      this.wander();
    }, 1800);
  }

  /** Keep going after a pause (e.g. coming back from Settings). */
  resume() {
    if (this.running || reduceMotion) return;
    this.running = true;
    this.x = Math.min(this.x, this.maxX());
    this.wander();
  }

  /** Grab a laptop, type for a bit, close it, stand up, then wander off. */
  private async laptopIntro() {
    const g = this.gen;
    const wait = (ms: number) =>
      new Promise<boolean>((resolve) => this.timers.push(window.setTimeout(() => resolve(this.gen === g), ms)));
    const show = (svg: string) => { this.sprite.innerHTML = svg; };

    this.introActive = true;
    this.el.classList.add("hop"); // "oh, an idea!"
    if (!(await wait(500))) return;
    this.el.classList.remove("hop");

    show(sitFrame(0, 0)); // sits down with the laptop on his lap
    if (!(await wait(550))) return;
    for (const lid of [1, 2, 3]) { // opens the lid
      show(sitFrame(lid, 0));
      if (!(await wait(170))) return;
    }
    for (let i = 0; i < 16; i++) { // typing
      show(sitFrame(3, i % 2 ? 1 : 2));
      if (!(await wait(150))) return;
    }
    show(sitFrame(3, 0));
    if (!(await wait(300))) return;
    for (const lid of [2, 1, 0]) { // closes it
      show(sitFrame(lid, 0));
      if (!(await wait(170))) return;
    }
    if (!(await wait(450))) return;

    show(FRAMES[0]); // stands up with a little hop
    this.introActive = false;
    this.el.classList.add("hop");
    if (!(await wait(650))) return;
    this.el.classList.remove("hop");
    this.wander();
  }

  /** Stand in the middle looking sad, with a tear that drips (for the "disconnected" screen). */
  sad() {
    this.stop();
    const g = this.gen;
    this.facing = 1;
    this.x = this.maxX() / 2;
    this.place();
    this.el.classList.add("sad");
    let drop = false;
    const frame = () => {
      if (this.gen !== g) return;
      this.sprite.innerHTML = sadFrame(drop);
      drop = !drop;
      if (!reduceMotion) this.timers.push(window.setTimeout(frame, 650));
    };
    frame();
  }

  /** Busy look (used while a reply is streaming in). */
  setWorking(on: boolean) {
    if (on && this.introActive) {
      // A message was sent mid-animation: stand up and get to work.
      this.gen++;
      this.introActive = false;
      this.el.classList.remove("hop");
      this.sprite.innerHTML = FRAMES[0];
      this.running = true;
      this.wander();
    }
    this.el.classList.toggle("working", on);
  }

  stop() {
    this.running = false;
    this.introActive = false;
    this.gen++;
    cancelAnimationFrame(this.raf);
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.el.classList.remove("jumping", "walking", "working", "hop", "sad");
  }

  private later(fn: () => void, ms: number) {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private maxX() {
    return Math.max(0, this.stage.clientWidth - W * PX);
  }

  private place() {
    this.el.style.transform = `translateX(${this.x}px)`;
    this.sprite.style.transform = `scaleX(${this.facing})`;
  }

  private wander() {
    const max = this.maxX();
    let target = Math.random() * max;
    if (Math.abs(target - this.x) < 40) target = this.x < max / 2 ? max * 0.85 : max * 0.15;
    this.facing = target > this.x ? 1 : -1;
    this.el.classList.add("walking");

    const speed = 60; // px per second
    let last = performance.now();
    let step = 0;
    let frame = 0;

    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      this.x += this.facing * speed * dt;
      step += dt;
      if (step > 0.18) {
        step = 0;
        frame ^= 1;
        this.sprite.innerHTML = FRAMES[frame];
      }
      const arrived = this.facing > 0 ? this.x >= target : this.x <= target;
      if (arrived) {
        this.x = target;
        this.place();
        this.sprite.innerHTML = FRAMES[0];
        this.el.classList.remove("walking");
        // Rest a moment, sometimes do a happy hop, then keep exploring.
        if (Math.random() < 0.35) {
          this.el.classList.add("hop");
          this.later(() => this.el.classList.remove("hop"), 600);
        }
        this.later(() => this.wander(), 900 + Math.random() * 1800);
        return;
      }
      this.place();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
}
