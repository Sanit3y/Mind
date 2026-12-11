// The "Mind is working" indicator: a spinning ring that melts into a cloud and
// back again, with a label that says what Mind is doing ("Thinking", "Responding").
// Both shapes have the same number of points so the browser can morph between them.

const CIRCLE = "M12.00 4.00C13.33 4.00 14.85 4.41 16.00 5.07C17.15 5.74 18.26 6.85 18.93 8.00C19.59 9.15 20.00 10.67 20.00 12.00C20.00 13.33 19.59 14.85 18.93 16.00C18.26 17.15 17.15 18.26 16.00 18.93C14.85 19.59 13.33 20.00 12.00 20.00C10.67 20.00 9.15 19.59 8.00 18.93C6.85 18.26 5.74 17.15 5.07 16.00C4.41 14.85 4.00 13.33 4.00 12.00C4.00 10.67 4.41 9.15 5.07 8.00C5.74 6.85 6.85 5.74 8.00 5.07C9.15 4.41 10.67 4.00 12.00 4.00Z";
const CLOUD = "M12.50 4.40C13.75 4.40 15.30 5.60 16.20 6.40C17.10 7.20 17.15 8.55 17.90 9.20C18.65 9.85 19.97 9.50 20.70 10.30C21.43 11.10 22.45 12.75 22.30 14.00C22.15 15.25 21.52 17.03 19.80 17.80C18.08 18.57 14.60 18.60 12.00 18.60C9.40 18.60 5.92 18.57 4.20 17.80C2.48 17.03 1.85 15.25 1.70 14.00C1.55 12.75 2.57 11.10 3.30 10.30C4.03 9.50 5.20 9.85 6.10 9.20C7.00 8.55 7.63 7.20 8.70 6.40C9.77 5.60 11.25 4.40 12.50 4.40Z";
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

const SVG = `
<svg viewBox="0 0 24 24" class="morph" aria-hidden="true">
  <g>
    <animateTransform attributeName="transform" type="rotate" calcMode="spline"
      values="0 12 12;720 12 12;720 12 12;720 12 12" keyTimes="0;0.4;0.7;1"
      keySplines=".4 0 .2 1;0 0 1 1;0 0 1 1" dur="3.2s" repeatCount="indefinite"/>
    <path d="${CIRCLE}" pathLength="100" stroke-dasharray="72 28"
          fill="rgba(139,124,246,.16)" stroke="#8b7cf6" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <animate attributeName="d" dur="3.2s" repeatCount="indefinite" calcMode="spline"
        values="${CIRCLE};${CIRCLE};${CLOUD};${CLOUD};${CIRCLE}" keyTimes="0;0.36;0.52;0.82;1"
        keySplines="0 0 1 1;.4 0 .2 1;0 0 1 1;.4 0 .2 1"/>
      <animate attributeName="stroke-dasharray" dur="3.2s" repeatCount="indefinite" calcMode="spline"
        values="72 28;72 28;100 0;100 0;72 28" keyTimes="0;0.36;0.52;0.82;1"
        keySplines="0 0 1 1;.4 0 .2 1;0 0 1 1;.4 0 .2 1"/>
    </path>
  </g>
</svg>`;

export function createLoader(label: string) {
  const el = document.createElement("div");
  el.className = "status";
  el.setAttribute("role", "status");
  el.innerHTML = SVG;
  const text = document.createElement("span");
  text.className = "label";
  text.textContent = label;
  el.append(text);
  if (reduceMotion) (el.querySelector("svg") as SVGSVGElement).pauseAnimations();
  return { el, setLabel: (l: string) => { text.textContent = l; } };
}
