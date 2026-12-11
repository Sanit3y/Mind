// Draws Tinkz (using the pixel data in src/tinkz.ts) into the app icons.
// Run: node scripts/make-icons.cjs
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const src = fs.readFileSync(path.join(__dirname, "../src/tinkz.ts"), "utf8");
const grab = (name) => new Function(`return (${src.match(new RegExp(`const ${name}[^=]*= ([\\s\\S]*?);[^\\n]*\\n`))[1]})`)();
const BODY = grab("BODY"), FEET = grab("FEET"), COLORS = grab("COLORS");
const rows = [...BODY, FEET[0]];
const W = rows[0].length, H = rows.length;

function svg(size, scale) {
  const px = (size * scale) / W;
  const ox = (size - W * px) / 2, oy = (size - H * px) / 2;
  let r = `<rect width="${size}" height="${size}" fill="#0f1115"/>`;
  rows.forEach((row, y) => [...row].forEach((c, x) => {
    if (COLORS[c]) r += `<rect x="${ox + x * px}" y="${oy + y * px}" width="${px + 0.5}" height="${px + 0.5}" fill="${COLORS[c]}"/>`;
  }));
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges">${r}</svg>`;
}

(async () => {
  const out = path.join(__dirname, "../public/icons");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "icon.svg"), svg(512, 0.7));
  const b = await chromium.launch();
  const jobs = [["icon-192.png", 192, 0.7], ["icon-512.png", 512, 0.7], ["icon-maskable-512.png", 512, 0.55], ["apple-touch-icon.png", 180, 0.7]];
  for (const [file, size, scale] of jobs) {
    const page = await b.newPage({ viewport: { width: size, height: size } });
    await page.setContent(`<body style="margin:0">${svg(size, scale)}</body>`);
    await page.screenshot({ path: path.join(out, file) });
    await page.close();
  }
  await b.close();
  console.log("icons written to", out);
})();
