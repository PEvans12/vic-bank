// Alicia Pay – UI. Simulated money only. Data comes from js/api.js (Supabase).
(function () {
const { icon, hydrate } = window.AliciaIcons;
const { api } = window.AliciaApi;
hydrate();

const $ = (id) => document.getElementById(id);

// ---------------- helpers ----------------
const usd = (cents) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const fmtDate = (ts) => new Date(ts).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const fmtShort = (ts) => new Date(ts).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "A";
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function notify(title, msg, ms = 3500) {
  $("toastTitle").textContent = title; $("toastMsg").textContent = msg;
  $("toast").classList.add("show");
  clearTimeout(notify.t); notify.t = setTimeout(() => $("toast").classList.remove("show"), ms);
}
const parseAmount = (v) => { const n = Number(String(v).replace(/,/g, "").trim()); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const busy = (btn, on, label) => { btn.disabled = on; if (label) btn.textContent = on ? label.busy : label.idle; };

// =====================================================================
//  AUTH  (email + password via Supabase Auth)
// =====================================================================
const forms = ["signinForm", "signupForm"].map($);
const showStep = (el) => { forms.forEach((s) => s.classList.remove("active")); el.classList.add("active"); };
function setTab(mode) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.dataset.tab === mode));
  $("siNote").textContent = "";
  showStep($(mode === "signup" ? "signupForm" : "signinForm"));
}
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));

$("signinForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = $("siEmail").value.trim().toLowerCase(), password = $("siPass").value, err = $("siError");
  if (!validEmail(email)) { err.textContent = "Enter a valid email, like name@example.com."; return; }
  if (!password) { err.textContent = "Enter your password."; return; }
  err.textContent = ""; const btn = $("siBtn"); busy(btn, true, { busy: "Signing in…", idle: "Sign in" });
  try { const d = await api("/auth/login", { method: "POST", body: { email, password } }); $("siPass").value = ""; me = d.user; await enterApp(); }
  catch (ex) { err.textContent = ex.message; }
  busy(btn, false, { busy: "Signing in…", idle: "Sign in" });
});

$("signupForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("suName").value.trim().replace(/\s+/g, " "), email = $("suEmail").value.trim().toLowerCase();
  const p1 = $("suPass").value, p2 = $("suPass2").value, err = $("suError");
  if (name.length < 2) { err.textContent = "Enter your full name."; return; }
  if (!validEmail(email)) { err.textContent = "Enter a valid email, like name@example.com."; return; }
  if (p1.length < 6) { err.textContent = "Password must be at least 6 characters."; return; }
  if (p1 !== p2) { err.textContent = "Passwords don’t match."; return; }
  err.textContent = ""; const btn = $("suBtn"); busy(btn, true, { busy: "Creating account…", idle: "Create account" });
  try {
    const d = await api("/auth/register", { method: "POST", body: { name, email, password: p1 } });
    $("suName").value = $("suPass").value = $("suPass2").value = "";
    if (d.needsConfirm) {            // only when "Confirm email" is on in Supabase
      setTab("signin"); $("siEmail").value = email;
      $("siNote").textContent = "Account created! Check your email to confirm it, then sign in.";
    } else { me = d.user; await enterApp(); }
  } catch (ex) { err.textContent = ex.message; }
  busy(btn, false, { busy: "Creating account…", idle: "Create account" });
});

// =====================================================================
//  APP
// =====================================================================
let me = null, txs = [], hideBal = false;

async function refresh() {
  const [m, t] = await Promise.all([api("/me"), api("/transactions")]);
  me = m.user; txs = t.transactions; render();
}
async function enterApp() {
  $("landing").classList.add("hidden"); $("auth").classList.add("hidden"); $("app").classList.remove("hidden");
  txs = []; render(); go("home");
  try { await refresh(); } catch (ex) { if (ex.status === 401) return logout(true); notify("Offline", ex.message); }
}
async function logout(expired) {
  try { if (!expired) await api("/auth/logout", { method: "POST", body: {} }); } catch {}
  me = null; txs = [];
  $("app").classList.add("hidden"); $("siEmail").value = $("siPass").value = ""; setTab("signin");
  showLanding();
  if (expired) notify("Signed out", "Your session expired. Please sign in again.");
}
function showLanding() {
  $("auth").classList.add("hidden"); $("landing").classList.remove("hidden"); window.scrollTo(0, 0);
}
function showAuth(mode) {
  $("landing").classList.add("hidden"); $("auth").classList.remove("hidden"); window.scrollTo(0, 0);
  setTab(mode === "signup" ? "signup" : "signin");
  $(mode === "signup" ? "suName" : "siEmail").focus();
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-auth]"); if (b) showAuth(b.dataset.auth); });
$("toLanding").addEventListener("click", showLanding);

function go(view) {
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "v-" + view));
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.go === view));
  window.scrollTo(0, 0);
  if (view === "send") { $("toAcct").focus({ preventScroll: true }); }
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-go]"); if (!t) return;
  go(t.dataset.go); if (me) refresh().catch(() => {});
});

function txView(t) {
  const incoming = t.toAcct === me.acct;
  const other = incoming ? t.fromName : t.toName;
  let title;
  if (t.type === "bonus") title = "Welcome bonus";
  else if (t.type === "topup") title = "Simulated top-up";
  else title = incoming ? "From " + other : "To " + other;
  return { incoming, title };
}
function txRow(t) {
  const { incoming, title } = txView(t);
  return `<button class="tx" data-id="${esc(t.id)}"><span class="ico ${incoming ? "in" : "out"}">${icon(incoming ? "arrow-down-left" : "arrow-up-right")}</span>
    <span class="mid"><b>${esc(title)}</b><small>${fmtShort(t.ts)}</small></span>
    <span class="amt ${incoming ? "in" : ""}">${incoming ? "+" : "−"}${usd(t.amount)}</span></button>`;
}
function render() {
  if (!me) return;
  $("hiName").textContent = me.name; $("avatar").textContent = initials(me.name);
  $("balAmt").textContent = hideBal ? "$ ••••••" : usd(me.balance);
  $("acctShow").textContent = me.acct;
  $("meName").textContent = me.name; $("meEmail").textContent = me.email; $("meAcct").textContent = me.acct;
  $("meSince").textContent = new Date(me.created).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
  $("recentList").innerHTML = txs.length ? txs.slice(0, 5).map(txRow).join("") : '<div class="empty">No transactions yet.</div>';
  $("histList").innerHTML = txs.length ? txs.map(txRow).join("") : '<div class="empty">No transactions yet.</div>';
}
$("eyeBtn").addEventListener("click", () => { hideBal = !hideBal; $("eyeBtn").innerHTML = icon(hideBal ? "eye-off" : "eye"); render(); });
const copyText = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); notify("Copied", msg); } catch { notify("Copy failed", "Select and copy the code manually."); } };
$("copyAcct").addEventListener("click", () => copyText(me.acct, "Account code copied."));
$("meCopy").addEventListener("click", () => copyText(me.acct, "Account code copied."));
$("logoutBtn").addEventListener("click", () => logout());

// ---------------- sheets ----------------
const open = (id) => $(id).classList.add("open"), close = (id) => $(id).classList.remove("open");
document.querySelectorAll(".scrim").forEach((s) => s.addEventListener("click", (e) => { if (e.target === s && s.id !== "rcptScrim") s.classList.remove("open"); }));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".scrim.open").forEach((s) => s.id !== "rcptScrim" && s.classList.remove("open")); });

// receive
$("recvBtn").addEventListener("click", () => { $("recvAcct").textContent = me.acct; $("recvName").textContent = me.name; open("recvScrim"); });
$("recvClose").addEventListener("click", () => close("recvScrim"));
$("recvCopy").addEventListener("click", () => copyText(me.acct, "Account code copied."));

// add money
$("addBtn").addEventListener("click", () => { $("addAmt").value = ""; $("addError").textContent = ""; open("addScrim"); $("addAmt").focus(); });
$("addCancel").addEventListener("click", () => close("addScrim"));
$("addChips").addEventListener("click", (e) => { const v = e.target.dataset.v; if (v) $("addAmt").value = v; });
$("addGo").addEventListener("click", async () => {
  const amt = parseAmount($("addAmt").value), err = $("addError");
  if (!(amt >= 100)) { err.textContent = "Enter at least $1.00."; return; }
  if (amt > 1000000) { err.textContent = "Maximum top-up is $10,000.00."; return; }
  const btn = $("addGo"); btn.disabled = true;
  try {
    const d = await api("/topup", { method: "POST", body: { amount: amt } });
    close("addScrim"); await refresh().catch(() => {}); showReceipt(d.tx, false);
  } catch (ex) { err.textContent = ex.message; if (ex.status === 401) logout(true); }
  btn.disabled = false;
});

// ---------------- transfer ----------------
let pending = null, found = null;      // found = { acct, name } for the code currently typed
const lookup = $("lookup");
function setLookup(cls, txt, ic) { lookup.className = "lookup " + cls; lookup.innerHTML = (ic ? icon(ic) : "") + "<span>" + esc(txt) + "</span>"; }
async function lookupAcct(acct) {
  if (acct === me.acct) throw new Error("You can’t send to yourself");
  if (found && found.acct === acct) return found;
  return (found = await api("/accounts/" + acct));
}
$("toAcct").addEventListener("input", async () => {
  const el = $("toAcct"); el.value = el.value.replace(/\D/g, "").slice(0, 10);
  const acct = el.value; found = null;
  if (acct.length < 10) return setLookup("idle", "Enter a 10-digit account code");
  setLookup("idle", "Looking up…");
  try { const u = await lookupAcct(acct); if (el.value === acct) setLookup("ok", u.name.toUpperCase(), "check"); }
  catch (ex) { if (el.value === acct) { found = null; setLookup("bad", ex.message, "x"); if (ex.status === 401) logout(true); } }
});
$("amount").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/[^\d.,]/g, ""); });
$("chips").addEventListener("click", (e) => { const v = Number(e.target.dataset.v); if (v) { const cur = parseAmount($("amount").value) || 0; $("amount").value = (cur / 100 + v).toFixed(2).replace(/\.00$/, ""); } });

$("sendForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("sendError"), acct = $("toAcct").value, amt = parseAmount($("amount").value);
  if (!/^\d{10}$/.test(acct)) { err.textContent = "Account code must be 10 digits."; return; }
  if (!(amt >= 100)) { err.textContent = "Enter an amount of at least $1.00."; return; }
  if (amt > me.balance) { err.textContent = "Insufficient balance. Available: " + usd(me.balance); return; }
  let to; try { to = await lookupAcct(acct); } catch (ex) { err.textContent = ex.message; return; }
  err.textContent = "";
  pending = { acct, amt, note: $("note").value.trim() };
  $("confirmSum").innerHTML = [["Amount", usd(amt)], ["To", to.name], ["Account code", to.acct], ["Note", pending.note || "—"], ["Fee", "$0.00"]]
    .map(([k, v]) => `<div class="me-row"><span>${k}</span><b>${esc(v)}</b></div>`).join("");
  $("confirmPass").value = ""; $("pinError").textContent = "";
  open("confirmScrim"); $("confirmPass").focus();
});

$("confirmPass").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("confirmGo").click(); } });
$("confirmCancel").addEventListener("click", () => close("confirmScrim"));

$("confirmGo").addEventListener("click", async () => {
  const password = $("confirmPass").value, err = $("pinError");
  if (!password) { err.textContent = "Enter your password to confirm."; return; }
  const btn = $("confirmGo"); btn.disabled = true;
  try {
    const d = await api("/transfer", { method: "POST", body: { to: pending.acct, amount: pending.amt, note: pending.note, password } });
    close("confirmScrim");
    $("sendForm").reset(); found = null; setLookup("idle", "Enter a 10-digit account code");
    me.balance = d.balance; go("home"); render(); refresh().catch(() => {}); showReceipt(d.tx, true);
  } catch (ex) {
    err.textContent = ex.message;
    $("confirmPass").value = ""; $("confirmPass").focus();
    if (ex.status === 401) { close("confirmScrim"); logout(true); }
    else if (ex.data && ex.data.locked || ex.status === 400 || ex.status === 404) setTimeout(() => close("confirmScrim"), 1800);
  }
  btn.disabled = false;
});

// =====================================================================
//  RECEIPT  (canvas, always watermarked SIMULATED)
// =====================================================================
const BLUE = "#1f4fff", INK = "#0b1650";
function drawReceipt(t) {
  const W = 760, M = 48;
  const typeLabel = { transfer: "Transfer", topup: "Simulated top-up", bonus: "Welcome bonus" }[t.type];
  const rows = [
    ["Transaction type", typeLabel],
    ["Sender", t.fromName + (t.fromAcct !== "SYSTEM" ? "  ·  " + t.fromAcct : "")],
    ["Recipient", t.toName + "  ·  " + t.toAcct],
    ["Note", t.note || "—"],
    ["Date & time", fmtDate(t.ts)],
    ["Reference", t.id],
    ["Status", "Successful (simulated)"],
  ];
  const H = 330 + rows.length * 78 + 190;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const SANS = "Manrope, 'Segoe UI', Arial, sans-serif", HEAD = "Sora, Manrope, Arial, sans-serif";

  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  // header
  const grad = g.createLinearGradient(0, 0, W, 240); grad.addColorStop(0, "#2f63ff"); grad.addColorStop(1, "#0b1650");
  g.fillStyle = grad; g.fillRect(0, 0, W, 170);
  g.fillStyle = "#fff"; g.beginPath(); g.roundRect(M, 48, 56, 56, 16); g.fill();
  g.fillStyle = BLUE; g.font = `700 32px ${HEAD}`; g.textAlign = "center"; g.fillText("A", M + 28, 87);
  g.textAlign = "left"; g.fillStyle = "#fff"; g.font = `700 34px ${HEAD}`; g.fillText("Alicia Pay", M + 74, 88);
  g.font = `700 20px ${SANS}`; g.textAlign = "right"; g.fillText("TRANSACTION RECEIPT", W - M, 82);
  g.textAlign = "left";
  // sim banner
  g.fillStyle = "#fff3cd"; g.fillRect(0, 170, W, 54);
  g.fillStyle = "#7a5b00"; g.font = `800 19px ${SANS}`; g.textAlign = "center";
  g.fillText("SIMULATED · NOT REAL MONEY · NOT PROOF OF PAYMENT", W / 2, 204); g.textAlign = "left";
  // amount
  g.fillStyle = INK; g.textAlign = "center"; g.font = `700 54px ${HEAD}`; g.fillText(usd(t.amount), W / 2, 305);
  g.fillStyle = "#12a150"; g.font = `800 20px ${SANS}`;
  const sTxt = "SUCCESSFUL (SIMULATED)", sW = g.measureText(sTxt).width, sX = W / 2 + 14;
  g.fillText(sTxt, sX, 345);
  g.strokeStyle = "#12a150"; g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round";
  const cx = sX - sW / 2 - 18; g.beginPath(); g.moveTo(cx - 8, 338); g.lineTo(cx - 2, 345); g.lineTo(cx + 9, 330); g.stroke();
  g.textAlign = "left";
  // rows
  let y = 400;
  g.strokeStyle = "#e1e5f2"; g.lineWidth = 2; g.beginPath(); g.moveTo(M, y - 30); g.lineTo(W - M, y - 30); g.stroke();
  rows.forEach(([k, v]) => {
    g.fillStyle = "#6a6f8c"; g.font = `500 21px ${SANS}`; g.textAlign = "left"; g.fillText(k, M, y);
    g.fillStyle = INK; g.font = `700 21px ${SANS}`; g.textAlign = "right";
    let s = String(v); while (g.measureText(s).width > W - 2 * M - 190 && s.length > 4) s = s.slice(0, -2);
    if (s !== String(v)) s = s.trimEnd() + "…";
    g.fillText(s, W - M, y);
    g.strokeStyle = "#eef0f8"; g.beginPath(); g.moveTo(M, y + 26); g.lineTo(W - M, y + 26); g.stroke();
    y += 78;
  });
  g.textAlign = "left";
  // footer
  y += 6;
  g.fillStyle = "#f3f5fb"; g.fillRect(0, y, W, H - y);
  g.fillStyle = "#6a6f8c"; g.font = `500 17px ${SANS}`; g.textAlign = "center";
  g.fillText("This receipt was generated by Alicia Pay, a school-project simulation.", W / 2, y + 52);
  g.fillText("No real funds were moved. It must never be presented as genuine proof of payment.", W / 2, y + 80);
  g.fillStyle = "#d3304f"; g.font = `800 18px ${SANS}`; g.fillText("SIMULATED DOCUMENT", W / 2, y + 122);
  g.textAlign = "left";

  // diagonal watermark tiles over everything
  g.save();
  g.globalAlpha = 0.16; g.fillStyle = "#d3304f"; g.font = `800 78px ${HEAD}`; g.textAlign = "center";
  g.translate(W / 2, H / 2); g.rotate(-Math.PI / 6);
  const diag = Math.hypot(W, H);
  for (let yy = -diag / 2; yy < diag / 2; yy += 190) {
    for (let xx = -diag / 2, k = 0; xx < diag / 2; xx += 520, k++) g.fillText("SIMULATED", xx + ((yy / 190) % 2 ? 260 : 0), yy);
  }
  g.restore();
  return c;
}
let currentReceipt = null;
function showReceipt(t, success) {
  currentReceipt = t;
  const draw = () => { $("rcptImg").src = drawReceipt(t).toDataURL("image/png"); };
  draw();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw);   // redraw once web fonts load
  $("rcptSuccess").classList.toggle("hidden", !success);
  open("rcptScrim");
}
$("rcptClose").addEventListener("click", () => close("rcptScrim"));
$("rcptDl").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = drawReceipt(currentReceipt).toDataURL("image/png");
  a.download = `alicia-pay-SIMULATED-receipt-${currentReceipt.id}.png`;
  a.click();
});
document.addEventListener("click", (e) => {
  const row = e.target.closest(".tx[data-id]"); if (!row) return;
  const t = txs.find((x) => x.id === row.dataset.id); if (t) showReceipt(t, false);
});

// ---------------- boot ----------------
(async () => {
  try { const d = await api("/me"); me = d.user; await enterApp(); }
  catch { showLanding(); }
})();
// pick up incoming transfers without a manual refresh
setInterval(() => { if (me && !document.hidden) refresh().catch(() => {}); }, 20000);
})();
