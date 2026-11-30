// Renders the SDD diagrams (docs/sdd/diagrams/*.mmd) and wireframes (docs/sdd/wireframes/*.svg)
// to PNG files next to them, for Overleaf / LaTeX.
//
//   node scripts/render-diagrams.js
//
// Uses the Chrome or Edge installed on this machine in headless mode. Mermaid is loaded from the
// jsDelivr CDN inside that browser; the diagram text never leaves the machine. Each page draws the
// SVG onto a canvas at 2x and prints the PNG as base64, which this script saves.
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..", "docs", "sdd");
const BROWSERS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const browser = BROWSERS.find((p) => fs.existsSync(p));
if (!browser) {
  console.error("No Chrome or Edge found. Set CHROME_PATH to the browser's executable.");
  process.exit(1);
}

// Turns the SVG in the page into a PNG data URL and prints it inside <pre id="out">.
const TO_PNG = `
async function toPng(svgEl) {
  const box = svgEl.getBBox ? svgEl.getBoundingClientRect() : { width: 800, height: 600 };
  const w = Math.ceil(box.width), h = Math.ceil(box.height), scale = 2;
  svgEl.setAttribute("width", w); svgEl.setAttribute("height", h);
  const xml = new XMLSerializer().serializeToString(svgEl);
  const img = new Image();
  img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(xml)));
  await img.decode();
  const c = document.createElement("canvas");
  c.width = w * scale; c.height = h * scale;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.scale(scale, scale); ctx.drawImage(img, 0, 0, w, h);
  const pre = document.createElement("pre"); pre.id = "out"; pre.textContent = c.toDataURL("image/png");
  document.body.appendChild(pre);
}`;

function mermaidPage(source) {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff">
<div id="d"></div>
<script src="https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"></script>
<script>${TO_PNG}
mermaid.initialize({ startOnLoad: false, theme: "neutral", htmlLabels: false, flowchart: { htmlLabels: false }, er: { useMaxWidth: false },
  sequence: { useMaxWidth: false }, securityLevel: "strict" });
mermaid.render("g", ${JSON.stringify(source)}).then(({ svg }) => {
  document.getElementById("d").innerHTML = svg;
  return toPng(document.querySelector("#d svg"));
}).catch((e) => { const p = document.createElement("pre"); p.id = "out"; p.textContent = "ERROR " + e; document.body.appendChild(p); });
</script></body></html>`;
}

function svgPage(svgText) {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#fff">
<div id="d">${svgText}</div>
<script>${TO_PNG}
toPng(document.querySelector("#d svg")).catch((e) => { const p = document.createElement("pre"); p.id = "out"; p.textContent = "ERROR " + e; document.body.appendChild(p); });
</script></body></html>`;
}

function render(html, outFile) {
  const tmp = path.join(os.tmpdir(), `trustlance-render-${process.pid}.html`);
  fs.writeFileSync(tmp, html);
  const dom = execFileSync(
    browser,
    ["--headless=new", "--disable-gpu", "--no-first-run", "--window-size=2400,2400", "--virtual-time-budget=20000", "--dump-dom", "file:///" + tmp.replace(/\\/g, "/")],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }
  );
  fs.unlinkSync(tmp);
  const m = dom.match(/<pre id="out">([^<]*)<\/pre>/);
  if (!m || m[1].startsWith("ERROR")) throw new Error(m ? m[1] : "nothing rendered (no network for the Mermaid CDN?)");
  fs.writeFileSync(outFile, Buffer.from(m[1].replace(/^data:image\/png;base64,/, ""), "base64"));
}

let ok = 0;
for (const [dir, ext, page] of [["diagrams", ".mmd", mermaidPage], ["wireframes", ".svg", svgPage]]) {
  const folder = path.join(ROOT, dir);
  if (!fs.existsSync(folder)) continue;
  for (const f of fs.readdirSync(folder).filter((n) => n.endsWith(ext)).sort()) {
    const out = path.join(folder, f.replace(ext, ".png"));
    try {
      render(page(fs.readFileSync(path.join(folder, f), "utf8")), out);
      console.log(`rendered ${dir}/${path.basename(out)} (${Math.round(fs.statSync(out).size / 1024)} KB)`);
      ok++;
    } catch (e) {
      console.error(`FAILED ${dir}/${f}: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
console.log(`${ok} images written`);
