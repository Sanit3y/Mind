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
};

const PX = 7; // screen pixels per sprite pixel
const W = BODY[0].length;
const H = BODY.length + 1;

function frameSvg(feet: string): string {
  const rows = [...BODY, feet];
  let rects = "";
  rows.forEach((row, y) =>
    [...row].forEach((c, x) => {
      if (COLORS[c]) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${COLORS[c]}"/>`;
    }),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * PX}" height="${H * PX}" shape-rendering="crispEdges">${rects}</svg>`;
}

const FRAMES = FEET.map(frameSvg);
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
  start() {
    this.stop();
    this.running = true;
    const max = this.maxX();
    this.x = max / 2;
    this.place();
    if (reduceMotion) return;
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

  /** Busy look (used while a reply is streaming in). */
  setWorking(on: boolean) {
    this.el.classList.toggle("working", on);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.el.classList.remove("jumping", "walking", "working");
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
