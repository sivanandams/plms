// tmsbot on Netlify — drop standalone HTML files as admin; published as /1.html, /2.html, ...
// Storage: Netlify Blobs. Set ADMIN_PASSWORD (and optionally ADMIN_USER, SITE_NAME) in
// Netlify → Site configuration → Environment variables.

import { getStore } from "@netlify/blobs";

const env = (k, d) => (globalThis.Netlify?.env?.get(k) ?? process.env[k] ?? d);
// Note: Netlify sets its own SITE_NAME (the random subdomain), so we use BRAND_NAME.
const SITE_NAME = () => env("BRAND_NAME", "Personal Learning Management Platform");
const MAX_BYTES = 5.5 * 1024 * 1024; // Netlify function request limit is ~6 MB

const store = () => getStore({ name: "tmsbot", consistency: "strong" });

async function loadMeta() {
  return (await store().get("meta", { type: "json" })) || { next: 1, pages: [] };
}
const saveMeta = (meta) => store().setJSON("meta", meta);

// ---------- helpers ----------
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const html = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8", ...extra } });
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

function extractTitle(src, fallback) {
  const m = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const t = m && m[1].replace(/\s+/g, " ").trim();
  return t || fallback;
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- sessions (signed cookie) ----------
const COOKIE = "tmsbot_session";
const SESSION_DAYS = 7;

async function sign(value) {
  // Key is derived from the credentials, so changing the password logs everyone out.
  const secret = env("SESSION_SECRET", "") + "|" + env("ADMIN_USER", "admin") + "|" + env("ADMIN_PASSWORD", "");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]));
}
async function makeSessionCookie() {
  const exp = Date.now() + SESSION_DAYS * 864e5;
  const token = `${exp}.${await sign(String(exp))}`;
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

async function isAdmin(req) {
  if (!env("ADMIN_PASSWORD")) return false;
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return false;
  const [exp, sig] = m[1].split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  return safeEqual(sig, await sign(exp));
}
function checkCredentials(user, pass) {
  const realPass = env("ADMIN_PASSWORD");
  if (!realPass) return false;
  return safeEqual(user || "", env("ADMIN_USER", "admin")) & safeEqual(pass || "", realPass);
}
const unauthorized = () => json({ error: "Not logged in" }, 401);
const redirect = (to, extra = {}) => new Response(null, { status: 303, headers: { Location: to, ...extra } });

// ---------- views ----------
const FONT = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">`;

// "Mint & Lagoon" palette
const baseCss = `
  :root{
    --bg:#f2fbf8;--surface:#ffffff;--ink:#0e2f2b;--mut:#5d7c76;--line:#d6ece5;
    --mint:#2dd4a7;--teal:#0f9b8e;--lagoon:#38bdf8;--lime:#d9f99d;--coral:#f0604f;
    --grad:linear-gradient(135deg,#2dd4a7 0%,#38bdf8 100%);
    --shadow:0 1px 2px rgba(14,47,43,.06),0 8px 24px -8px rgba(14,47,43,.12);
    --radius:16px;
  }
  *{box-sizing:border-box}
  html,body{margin:0;min-height:100%}
  body{font:16px/1.55 "Plus Jakarta Sans",system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
  a{color:var(--teal)}
  button{font:inherit;cursor:pointer}
  .mono{font-family:"JetBrains Mono",ui-monospace,Menlo,monospace}

  /* soft background blobs */
  .blobs{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
  .blobs i{position:absolute;border-radius:50%;filter:blur(70px);opacity:.55;animation:float 18s ease-in-out infinite}
  .blobs i:nth-child(1){width:520px;height:520px;background:#a7f3d0;top:-160px;left:-120px}
  .blobs i:nth-child(2){width:460px;height:460px;background:#bae6fd;top:-120px;right:-140px;animation-delay:-6s}
  .blobs i:nth-child(3){width:380px;height:380px;background:var(--lime);bottom:-160px;left:35%;opacity:.4;animation-delay:-12s}
  @keyframes float{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(30px,24px) scale(1.06)}}
  @media (prefers-reduced-motion:reduce){.blobs i{animation:none}}

  /* top bar */
  .nav{max-width:1040px;margin:0 auto;padding:22px 24px;display:flex;align-items:center;gap:12px}
  .logo{display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--ink);font-weight:800;font-size:18px;letter-spacing:-.01em}
  .mark{flex:none;width:34px;height:34px;letter-spacing:-.02em;border-radius:10px;background:var(--grad);display:grid;place-items:center;color:#fff;font-weight:800;font-size:14px;box-shadow:0 6px 16px -6px rgba(15,155,142,.6)}
  .nav .spacer{flex:1}
  .pill{display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:999px;background:rgba(255,255,255,.75);border:1px solid var(--line);color:var(--ink);text-decoration:none;font-size:14px;font-weight:600;backdrop-filter:blur(8px);transition:.15s}
  .pill:hover{border-color:var(--mint);color:var(--teal)}
  .pill.primary{background:var(--grad);border-color:transparent;color:#fff;box-shadow:0 8px 20px -10px rgba(15,155,142,.8)}
  .pill.primary:hover{color:#fff;filter:saturate(1.1);transform:translateY(-1px)}
  .nav{flex-wrap:wrap}

  main{max-width:1040px;margin:0 auto;padding:24px 24px 80px}
  h1{font-size:clamp(30px,5vw,44px);line-height:1.1;letter-spacing:-.03em;margin:0 0 8px;font-weight:800}
  .grad-text{background:var(--grad);-webkit-background-clip:text;background-clip:text;color:transparent}
  .sub{color:var(--mut);margin:0 0 32px;font-size:17px}
  .count{display:inline-flex;align-items:center;gap:8px;padding:6px 12px;border-radius:999px;background:var(--surface);border:1px solid var(--line);font-size:13px;font-weight:600;color:var(--teal);margin-bottom:18px}
  .count::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--mint);box-shadow:0 0 0 4px rgba(45,212,167,.2)}

  /* page list (home + admin) */
  .list{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
  .list li{display:flex;align-items:center;gap:16px;padding:16px 18px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);transition:transform .15s,border-color .15s,box-shadow .15s;position:relative}
  .list li:hover{transform:translateY(-2px);border-color:#a7e9d6;box-shadow:0 2px 4px rgba(14,47,43,.06),0 16px 32px -12px rgba(15,155,142,.25)}
  .n{flex:none;width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-weight:800;font-size:15px;color:var(--teal);background:linear-gradient(135deg,#e6fbf4,#e0f4fe);font-variant-numeric:tabular-nums}
  .list li a{color:var(--ink);text-decoration:none;font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .list li a::after{content:"";position:absolute;inset:0;border-radius:inherit}
  .url,.date{color:var(--mut);font-size:12.5px;font-family:"JetBrains Mono",ui-monospace,Menlo,monospace;flex:none}
  .arrow{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;background:var(--bg);color:var(--teal);transition:.15s}
  .list li:hover .arrow{background:var(--grad);color:#fff}
  .empty{text-align:center;padding:64px 20px;background:rgba(255,255,255,.7);border:1.5px dashed var(--line);border-radius:var(--radius);color:var(--mut)}
  .empty b{display:block;color:var(--ink);font-size:18px;margin-bottom:4px}
  footer{text-align:center;color:var(--mut);font-size:13px;padding:0 24px 40px}
  @media (max-width:600px){.url,.date{display:none}.list li{gap:12px;padding:14px}.logo{font-size:15px}.nav{padding:18px}main{padding:16px 18px 60px}}
`;

const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
const INTERVIEW_PROMPT = "I have an interview for [ROLE] at [COMPANY / INDUSTRY, if known] on [DATE].\nAttached: the job description and my resume.\n\nCreate a single self-contained HTML file (no external libraries or CDNs) with\n[N HOURS] of interview preparation material, tailored to this JD and my resume.\n\nCONTENT\n1. Start with a plan-overview table: each study block, its time in minutes and\n   why it matters. Block times must add up exactly to [N HOURS].\n2. Block 1: decode the JD. Map each accountability to evidence from my resume,\n   list my honest gaps with a \"bridge statement\" for each, and write a\n   90-second opening pitch.\n3. One block per key topic in the JD, with the most time on my biggest gaps.\n   Each block should include:\n   - Clear explanations, tables and examples relevant to the role's domain\n   - \"Say it like this\" boxes with model answers in the first person, linked\n     to my real projects\n   - A checklist of 2–5 items at the end\n4. A STAR stories block with 6 story outlines built from my real projects,\n   each with a notes box for my own details. Don't invent numbers as facts;\n   mark placeholders clearly.\n5. A mock interview block with [25–30] likely questions. Each question\n   expands to reveal a model answer, and I can mark it \"Confident\" or\n   \"Review\". Add filters: All / Not marked / Review / Confident.\n6. A final block: questions to ask the interviewer, a 30-60-90 day plan, key\n   vocabulary, and a logistics checklist.\n7. Search the web to check anything that changes over time (tool versions,\n   standards, regulations) so nothing is out of date.\n\nPROGRESS TRACKING\n- Sticky header with an overall progress bar, weighted by each block's minutes,\n  showing \"% · Xh Ym of [N]h\"\n- Left sidebar listing every block with its own % and a tick when complete\n- Per-block progress bar, a \"Start N-min timer\" button (one countdown timer in\n  the header with Pause/Stop) and a \"Mark block complete\" button\n- Ticks, notes and mock-question marks save to localStorage (wrapped in\n  try/catch), with Export/Import progress as a JSON file and a two-click Reset\n\nFLUORESCENT HIGHLIGHTER\n- Select any text and a small pop-up palette appears with 5 neon colours\n  (yellow, green, pink, orange, blue); pressing H also highlights the selection\n- \"Pen\" mode button: anything I select is highlighted straight away, with a\n  highlighter-shaped cursor. Clicking a highlight erases it. Esc exits.\n- With pen mode off, clicking a highlight lets me change its colour or delete it\n- Highlights look like a real marker (soft gradient edges), work across\n  multiple paragraphs, merge when they overlap, and save across reloads. Store\n  each one as block index + text offsets so it can be reapplied.\n- \"★ My highlights\" side panel: all highlights grouped by block; click one to\n  scroll to it and make it glow, delete individually, \"Copy all\", \"Clear all\"\n- \"Focus\" mode: fade all text except my highlights for quick revision\n- Selecting text inside an expandable question or checklist label must not\n  toggle it\n- Highlights are included in Export/Import and show when printed\n\nDESIGN\nClean, readable, professional (calm colours, good spacing), responsive on\nmobile, print-friendly (answers expanded, controls hidden), UK/US English to\nmatch the role. Test it in a headless browser before sending, and deliver it\nas an .html file.";

const blobs = `<div class="blobs" aria-hidden="true"><i></i><i></i><i></i></div>`;
const plusSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
const homeSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/></svg>`;
const promptSvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l6-6-6-6"/><path d="M12 19h8"/></svg>`;
const copySvg = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>`;
const arrowSvg = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
const head = (title, css = "") =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#2dd4a7"><title>${esc(title)}</title>${FONT}<style>${baseCss}${css}</style></head>`;
const nav = (right) => {
  const name = SITE_NAME();
  return `<header class="nav"><a class="logo" href="/"><span class="mark">${esc(initials(name))}</span>${esc(name)}</a><span class="spacer"></span>${right}</header>`;
};

function indexPage(meta) {
  const name = SITE_NAME();
  const pages = meta.pages.slice().sort((a, b) => a.n - b.n);
  const items = pages
    .map((p) => `<li><span class="n">${p.n}</span><a href="/${p.n}.html">${esc(p.title)}</a><span class="url">/${p.n}.html</span><span class="arrow">${arrowSvg}</span></li>`)
    .join("");
  return `${head(name)}<body>${blobs}
${nav(`<a class="pill" href="/prompt">${promptSvg}Prompt</a><a class="pill primary" href="/admin">${plusSvg}Admin</a><a class="pill" href="/logout">Log out</a>`)}
<main>
  <span class="count">${pages.length} page${pages.length === 1 ? "" : "s"} published</span>
  <h1><span class="grad-text">${esc(name)}</span></h1>
  <p class="sub">All learning pages, in the order they were published.</p>
  ${items ? `<ol class="list">${items}</ol>` : `<div class="empty"><b>Nothing here yet</b>Use the <a href="/admin">Admin</a> button to publish your first page.</div>`}
</main>
<footer>© ${new Date().getFullYear()} ${esc(name)}</footer>
</body></html>`;
}

function loginPage(error = "") {
  const name = SITE_NAME();
  const notSet = !env("ADMIN_PASSWORD");
  return `${head(`Log in · ${name}`, `
  body{display:grid;place-items:center;min-height:100vh;padding:24px}
  .card{width:100%;max-width:400px;background:rgba(255,255,255,.82);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.9);border-radius:24px;padding:40px 36px 32px;box-shadow:0 1px 2px rgba(14,47,43,.05),0 30px 60px -20px rgba(15,155,142,.28);animation:rise .5s cubic-bezier(.2,.8,.2,1)}
  @keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
  .card .mark{width:48px;height:48px;border-radius:14px;font-size:18px;margin-bottom:22px}
  .card h1{font-size:28px;margin-bottom:6px}
  .card .sub{font-size:15px;margin-bottom:28px}
  label{display:block;font-size:13px;font-weight:600;margin:0 0 7px;color:var(--ink)}
  .field{position:relative;margin-bottom:18px}
  .field svg{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:#8fb1aa;pointer-events:none;transition:.15s}
  input{width:100%;font:inherit;font-size:15px;padding:13px 14px 13px 44px;border:1.5px solid var(--line);border-radius:12px;background:#fbfefd;color:var(--ink);transition:.15s}
  input::placeholder{color:#9fbab4}
  input:focus{outline:none;border-color:var(--mint);background:#fff;box-shadow:0 0 0 4px rgba(45,212,167,.18)}
  .field:focus-within svg{color:var(--teal)}
  .toggle{position:absolute;right:8px;top:50%;transform:translateY(-50%);border:0;background:none;color:var(--mut);font-size:12.5px;font-weight:600;padding:6px 8px;border-radius:8px}
  .toggle:hover{color:var(--teal);background:#effbf7}
  .btn{width:100%;margin-top:6px;padding:14px;border:0;border-radius:12px;background:var(--grad);color:#fff;font-weight:700;font-size:15.5px;letter-spacing:.01em;box-shadow:0 10px 24px -10px rgba(15,155,142,.7);transition:transform .12s,box-shadow .12s,filter .12s}
  .btn:hover{transform:translateY(-1px);filter:saturate(1.1);box-shadow:0 14px 28px -10px rgba(15,155,142,.75)}
  .btn:active{transform:none}
  .err{display:flex;gap:10px;align-items:flex-start;background:#fff1ef;color:#b4382a;border:1px solid #fdd5cf;border-radius:12px;padding:11px 14px;font-size:14px;margin-bottom:20px;animation:shake .35s}
  @keyframes shake{25%{transform:translateX(-5px)}75%{transform:translateX(5px)}}
  .back{display:block;text-align:center;margin-top:22px;font-size:14px;color:var(--mut);text-decoration:none}
  .back:hover{color:var(--teal)}
`)}<body>${blobs}
<form class="card" method="post" action="/login">
  <span class="mark">${esc(initials(name))}</span>
  <h1>Welcome back</h1>
  <p class="sub">Log in to continue to <b>${esc(name)}</b></p>
  ${notSet ? `<div class="err">ADMIN_PASSWORD isn't set in Netlify environment variables yet.</div>` : ""}
  ${error ? `<div class="err">${esc(error)}</div>` : ""}
  <label for="u">Username</label>
  <div class="field">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
    <input id="u" name="username" placeholder="admin" autocomplete="username" required autofocus>
  </div>
  <label for="p">Password</label>
  <div class="field">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
    <input id="p" name="password" type="password" placeholder="••••••••" autocomplete="current-password" required style="padding-right:64px">
    <button class="toggle" type="button" onclick="const i=document.getElementById('p');const s=i.type==='password';i.type=s?'text':'password';this.textContent=s?'Hide':'Show'">Show</button>
  </div>
  <button class="btn" type="submit">Log in</button>
</form></body></html>`;
}

function promptPage() {
  const name = SITE_NAME();
  return `${head(`Prompt · ${name}`, `
  .wrap{display:grid;grid-template-columns:340px minmax(0,1fr);gap:22px;align-items:start}
  .box{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow)}
  .form{padding:22px;position:sticky;top:18px}
  .form h2{font-size:16px;margin:0 0 4px}.form .hint{color:var(--mut);font-size:13px;margin:0 0 18px}
  .f{margin-bottom:16px}
  .f label{display:flex;justify-content:space-between;font-size:13px;font-weight:600;margin-bottom:6px}
  .f label em{font-style:normal;font-weight:500;color:var(--mut)}
  .f input{width:100%;font:inherit;font-size:15px;padding:11px 13px;border:1.5px solid var(--line);border-radius:11px;background:#fbfefd;color:var(--ink);transition:.15s}
  .f input:focus{outline:none;border-color:var(--mint);background:#fff;box-shadow:0 0 0 4px rgba(45,212,167,.18)}
  .f input.missing{border-color:#fcd34d;background:#fffbeb}
  .row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .chip{border:1px solid var(--line);background:#fff;border-radius:999px;padding:4px 11px;font-size:12.5px;font-weight:600;color:var(--mut)}
  .chip:hover,.chip.on{border-color:var(--mint);color:var(--teal);background:#effbf7}
  .status{font-size:13px;margin:4px 0 14px;color:var(--mut);display:flex;align-items:center;gap:8px}
  .status .dot{width:8px;height:8px;border-radius:50%;background:#fbbf24;flex:none}
  .status.ok .dot{background:var(--mint)}
  .copy{width:100%;display:inline-flex;justify-content:center;align-items:center;gap:8px;border:0;border-radius:12px;padding:13px 18px;background:var(--grad);color:#fff;font-weight:700;font-size:15px;box-shadow:0 10px 22px -10px rgba(15,155,142,.8);transition:.15s}
  .copy:hover{transform:translateY(-1px);filter:saturate(1.1)}
  .copy.done{background:var(--teal)}
  .reset{display:block;margin:12px auto 0;border:0;background:none;color:var(--mut);font-size:13px;text-decoration:underline;text-underline-offset:3px}
  .reset:hover{color:var(--coral)}
  .bar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;border-bottom:1px solid var(--line);background:linear-gradient(135deg,#f0fdf8,#eff9ff);border-radius:var(--radius) var(--radius) 0 0}
  .bar .t{font-weight:700;font-size:14px;display:flex;align-items:center;gap:8px;color:var(--teal)}
  .bar .mini{border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 14px;font-size:13px;font-weight:600;color:var(--teal);display:inline-flex;gap:6px;align-items:center}
  .bar .mini:hover{border-color:var(--mint)}
  pre{margin:0;padding:22px 24px;white-space:pre-wrap;word-wrap:break-word;font:13.5px/1.7 "JetBrains Mono",ui-monospace,Menlo,Consolas,monospace;color:var(--ink)}
  .ph{background:#fef3c7;color:#92400e;border-radius:4px;padding:1px 3px}
  .fill{background:#d1fae5;color:#065f46;border-radius:4px;padding:1px 3px;font-weight:600}
  @media (max-width:860px){.wrap{grid-template-columns:minmax(0,1fr)}.form{position:static}}
  @media (max-width:600px){pre{padding:16px;font-size:12.5px}}
`)}<body>${blobs}
${nav(`<a class="pill" href="/">${homeSvg}Home</a><a class="pill primary" href="/admin">${plusSvg}Admin</a><a class="pill" href="/logout">Log out</a>`)}
<main>
  <h1>Interview prep <span class="grad-text">prompt</span></h1>
  <p class="sub">Fill in the details, check the preview, then copy. Attach the JD and your resume when you paste it.</p>
  <div class="wrap">
    <form class="box form" id="form" autocomplete="off" onsubmit="return false">
      <h2>Your interview</h2><p class="hint">The preview updates as you type.</p>
      <div class="f"><label for="role">Role</label><input id="role" placeholder="e.g. Performance Test Lead" required></div>
      <div class="f"><label for="company">Company / industry <em>optional</em></label><input id="company" placeholder="e.g. Barclays · Banking"></div>
      <div class="f"><label for="date">Interview date</label><input id="date" type="date" required></div>
      <div class="row">
        <div class="f"><label for="hours">Prep hours</label><input id="hours" type="number" min="0.5" max="40" step="0.5" value="6" required></div>
        <div class="f"><label for="qs">Mock questions</label><input id="qs" value="25–30" required></div>
      </div>
      <div class="chips" id="hourChips" style="margin:-8px 0 18px">
        ${[1, 2, 3, 6, 8].map((h) => `<button type="button" class="chip" data-h="${h}">${h}h</button>`).join("")}
      </div>
      <div class="status" id="status"><span class="dot"></span><span></span></div>
      <button class="copy" id="copy" type="button">${copySvg}<span>Copy prompt</span></button>
      <button class="reset" id="reset" type="button">Clear form</button>
    </form>
    <div class="box">
      <div class="bar"><span class="t">${promptSvg}Preview</span><button class="mini" id="copy2" type="button">${copySvg}<span>Copy</span></button></div>
      <pre id="preview"></pre>
    </div>
  </div>
</main>
<script>
const TEMPLATE=${JSON.stringify(INTERVIEW_PROMPT).replace(/</g, "\\u003c")};
const $=id=>document.getElementById(id);
const F={role:$('role'),company:$('company'),date:$('date'),hours:$('hours'),qs:$('qs')};
const KEY='tmsbot.promptForm';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved)for(const k in F)if(saved[k]!=null)F[k].value=saved[k]}catch{}

function fmtDate(v){if(!v)return'';const d=new Date(v+'T00:00:00');return isNaN(d)?v:d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
function fmtHours(v){const n=parseFloat(v);if(!(n>0))return null;const t=String(+n.toFixed(2));return{n:t,long:t+(n===1?' hour':' hours')}}

// Build segments: plain text, filled values, or still-missing placeholders
function build(){
  const v={role:F.role.value.trim(),company:F.company.value.trim(),date:fmtDate(F.date.value),hours:fmtHours(F.hours.value),qs:F.qs.value.trim()};
  let t=TEMPLATE;
  if(!v.company)t=t.replace(' at [COMPANY / INDUSTRY, if known]','');
  const map={'[ROLE]':v.role,'[COMPANY / INDUSTRY, if known]':v.company,'[DATE]':v.date,'[N HOURS]':v.hours&&v.hours.long,'[N]':v.hours&&v.hours.n,'[25–30]':v.qs};
  const segs=[];let last=0;
  t.replace(/\\[[^\\]\\n]+\\]/g,(m,i)=>{segs.push({text:t.slice(last,i)});const val=map[m];segs.push(val?{text:val,fill:1}:{text:m,ph:1});last=i+m.length;return m});
  segs.push({text:t.slice(last)});
  return{segs,v};
}
function render(){
  const {segs,v}=build();
  $('preview').innerHTML=segs.map(s=>s.fill?'<span class="fill">'+esc(s.text)+'</span>':s.ph?'<span class="ph">'+esc(s.text)+'</span>':esc(s.text)).join('');
  const missing=[!v.role&&'role',!v.date&&'date',!v.hours&&'hours',!v.qs&&'questions'].filter(Boolean);
  F.role.classList.toggle('missing',!v.role);F.date.classList.toggle('missing',!v.date);F.hours.classList.toggle('missing',!v.hours);F.qs.classList.toggle('missing',!v.qs);
  const st=$('status');st.classList.toggle('ok',!missing.length);
  st.lastElementChild.textContent=missing.length?'Still to fill: '+missing.join(', '):'All set, ready to copy';
  document.querySelectorAll('#hourChips .chip').forEach(c=>c.classList.toggle('on',parseFloat(F.hours.value)===+c.dataset.h));
  try{const o={};for(const k in F)o[k]=F[k].value;localStorage.setItem(KEY,JSON.stringify(o))}catch{}
}
const plain=()=>build().segs.map(s=>s.text).join('');

async function copy(btn){
  const label=btn.querySelector('span'),orig=label.textContent,text=plain();
  if(/\\[[^\\]\\n]+\\]/.test(text)&&!confirm('Some placeholders are still empty. Copy anyway?'))return;
  let ok=false;
  try{await navigator.clipboard.writeText(text);ok=true}catch{
    try{const t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();ok=document.execCommand('copy');t.remove()}catch{}
  }
  label.textContent=ok?'Copied!':'Press Ctrl+C';btn.classList.toggle('done',ok);
  if(!ok){const r=document.createRange();r.selectNodeContents($('preview'));const s=getSelection();s.removeAllRanges();s.addRange(r)}
  setTimeout(()=>{label.textContent=orig;btn.classList.remove('done')},2000);
}
for(const k in F)F[k].addEventListener('input',render);
$('hourChips').addEventListener('click',e=>{const c=e.target.closest('.chip');if(c){F.hours.value=c.dataset.h;render()}});
$('copy').addEventListener('click',()=>copy($('copy')));
$('copy2').addEventListener('click',()=>copy($('copy2')));
$('reset').addEventListener('click',()=>{F.role.value=F.company.value=F.date.value='';F.hours.value='6';F.qs.value='25–30';render();F.role.focus()});
render();
</script>
</body></html>`;
}

function adminPage() {
  const name = SITE_NAME();
  return `${head(`Admin · ${name}`, `
  #drop{border:2px dashed #a7e9d6;border-radius:20px;padding:52px 20px;text-align:center;color:var(--mut);background:rgba(255,255,255,.75);backdrop-filter:blur(8px);transition:.18s;margin-bottom:12px}
  #drop.over{border-color:var(--mint);background:#ecfdf7;transform:scale(1.01)}
  #drop .ico{width:56px;height:56px;border-radius:16px;background:var(--grad);display:grid;place-items:center;margin:0 auto 14px;color:#fff;box-shadow:0 10px 24px -10px rgba(15,155,142,.7)}
  #drop strong{display:block;color:var(--ink);font-size:17px;margin-bottom:2px}
  #drop label{color:var(--teal);font-weight:600;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
  #msg{min-height:24px;margin:0 0 24px;font-size:14px;font-weight:500}
  #msg.ok{color:var(--teal)}#msg.err{color:var(--coral)}
  .del{position:relative;z-index:1;border:1px solid #fdd5cf;background:#fff;border-radius:999px;padding:5px 14px;color:var(--coral);font-size:13px;font-weight:600;flex:none}
  .del:hover{background:#fff1ef}
`)}<body>${blobs}
${nav(`<a class="pill" href="/">${homeSvg}Home</a><a class="pill" href="/prompt">${promptSvg}Prompt</a><a class="pill" href="/logout">Log out</a>`)}
<main>
<h1>Publish a <span class="grad-text">page</span></h1><p class="sub">Drop standalone .html files (max ~5 MB each). Each one gets the next number.</p>
<div id="drop"><div class="ico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M6 10l6-6 6 6"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg></div><strong>Drop .html files here</strong>or <label>browse your computer<input id="pick" type="file" accept=".html,.htm,text/html" multiple hidden></label></div>
<p id="msg"></p>
<ol id="list" class="list"></ol>
<script>
const drop=document.getElementById('drop'),pick=document.getElementById('pick'),msg=document.getElementById('msg'),list=document.getElementById('list');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function say(t,cls){msg.textContent=t;msg.className=cls||''}
async function refresh(){
  const r=await fetch('/api/pages');const pages=await r.json();
  list.innerHTML=pages.length?pages.map(p=>'<li><span class="n">'+p.n+'</span><a href="/'+p.n+'.html" target="_blank">'+esc(p.title)+'</a><span class="date">'+new Date(p.uploadedAt).toLocaleString()+'</span><button class="del" data-n="'+p.n+'">Delete</button></li>').join(''):'<div class="empty"><b>No pages yet</b>Drop your first .html file above. It will become /1.html.</div>';
}
async function upload(files){
  files=[...files].filter(f=>/\\.html?$/i.test(f.name)||f.type==='text/html');
  if(!files.length)return say('Only .html files are accepted.','err');
  const done=[];
  for(const f of files){
    say('Uploading '+f.name+'…');
    const r=await fetch('/api/pages',{method:'POST',headers:{'Content-Type':'text/html','X-Filename':encodeURIComponent(f.name)},body:await f.text()});
    const d=await r.json().catch(()=>({}));
    if(r.status===401){location.href='/login';return}
    if(!r.ok){say('Failed on '+f.name+': '+(d.error||r.status),'err');await refresh();return}
    done.push(d.url);
  }
  say('Published: '+done.join(', '),'ok');refresh();
}
['dragenter','dragover'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(e=>drop.addEventListener(e,ev=>{ev.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',ev=>upload(ev.dataTransfer.files));
pick.addEventListener('change',()=>{upload(pick.files);pick.value=''});
list.addEventListener('click',async ev=>{
  const b=ev.target.closest('.del');if(!b)return;
  if(!confirm('Delete '+b.dataset.n+'.html? Its number will not be reused.'))return;
  const r=await fetch('/api/pages/'+b.dataset.n,{method:'DELETE'});
  say(r.ok?'Deleted '+b.dataset.n+'.html':'Delete failed',r.ok?'ok':'err');refresh();
});
refresh();
</script></main></body></html>`;
}

// ---------- router ----------
export default async (req) => {
  const p = new URL(req.url).pathname.replace(/\/+$/, "") || "/";
  try {
    if (req.method === "GET" && (p === "/" || p === "/index.html")) {
      if (!(await isAdmin(req))) return redirect("/login");
      return html(indexPage(await loadMeta()), 200, { "Cache-Control": "no-store" });
    }

    const page = p.match(/^\/(\d+)\.html$/);
    if (req.method === "GET" && page) {
      const body = await store().get(`page/${Number(page[1])}`);
      if (body == null) return new Response("Not found", { status: 404 });
      return html(body, 200, { "Cache-Control": "no-store" });
    }

    if (p === "/login" && req.method === "GET") {
      if (await isAdmin(req)) return redirect("/");
      return html(loginPage(), 200, { "Cache-Control": "no-store" });
    }

    if (p === "/login" && req.method === "POST") {
      const form = await req.formData();
      if (checkCredentials(form.get("username"), form.get("password"))) {
        return redirect("/", { "Set-Cookie": await makeSessionCookie() });
      }
      await new Promise((r) => setTimeout(r, 600)); // slow down password guessing
      return html(loginPage("Wrong username or password."), 401, { "Cache-Control": "no-store" });
    }

    if (p === "/logout") return redirect("/login", { "Set-Cookie": clearCookie });

    if (p === "/prompt" && req.method === "GET") {
      if (!(await isAdmin(req))) return redirect("/login");
      return html(promptPage(), 200, { "Cache-Control": "no-store" });
    }

    if (p === "/admin") {
      if (!(await isAdmin(req))) return redirect("/login");
      return html(adminPage(), 200, { "Cache-Control": "no-store" });
    }

    if (p === "/api/pages" && req.method === "GET") {
      if (!(await isAdmin(req))) return unauthorized();
      const meta = await loadMeta();
      return json(meta.pages.slice().sort((a, b) => a.n - b.n));
    }

    if (p === "/api/pages" && req.method === "POST") {
      if (!(await isAdmin(req))) return unauthorized();
      const body = await req.text();
      if (!body.trim()) return json({ error: "Empty file" }, 400);
      if (new TextEncoder().encode(body).length > MAX_BYTES) return json({ error: "File too large (max ~5 MB on Netlify)" }, 413);
      const original = decodeURIComponent(req.headers.get("x-filename") || "untitled.html");
      const meta = await loadMeta();
      const n = meta.next;
      await store().set(`page/${n}`, body);
      meta.pages.push({ n, title: extractTitle(body, original.replace(/\.html?$/i, "")), originalName: original, uploadedAt: new Date().toISOString() });
      meta.next = n + 1;
      await saveMeta(meta);
      return json({ n, url: `/${n}.html` }, 201);
    }

    const del = p.match(/^\/api\/pages\/(\d+)$/);
    if (del && req.method === "DELETE") {
      if (!(await isAdmin(req))) return unauthorized();
      const n = Number(del[1]);
      const meta = await loadMeta();
      const before = meta.pages.length;
      meta.pages = meta.pages.filter((x) => x.n !== n);
      if (meta.pages.length === before) return json({ error: "Not found" }, 404);
      await store().delete(`page/${n}`);
      await saveMeta(meta);
      return json({ deleted: n });
    }

    return new Response("Not found", { status: 404 });
  } catch (e) {
    return json({ error: e.message }, 500);
  }
};

export const config = {
  path: ["/", "/index.html", "/admin", "/prompt", "/login", "/logout", "/api/pages", "/api/pages/*", "/*.html"],
};
