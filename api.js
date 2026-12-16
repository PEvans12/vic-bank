// Data layer: the browser talks to Supabase (Postgres) directly.
//  - sign-up / sign-in:  Supabase Auth (email + password)
//  - reads:              tables protected by row-level security
//  - money moves:        SQL functions (transfer / topup) that run atomically inside the database
// Exposes window.AliciaApi.api(path, { method, body }) with a small route table.
(function () {
  const CFG = window.ALICIA_CONFIG || {};

  class ApiError extends Error {
    constructor(status, message, data = {}) { super(message); this.status = status; this.data = data; }
  }

  const ready = !!(window.supabase && CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
  const sb = ready
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
    : null;
  if (!ready) console.warn("Alicia Pay: add your Supabase anon key to js/config.js");

  // ---- shape helpers (database rows -> what the UI expects)
  const txOut = (r) => ({ id: r.id, type: r.type, fromAcct: r.from_acct, fromName: r.from_name, toAcct: r.to_acct, toName: r.to_name, amount: Number(r.amount), note: r.note, ts: Number(r.ts) });
  const userOut = (p) => ({ name: p.name, email: p.email, acct: p.acct, balance: Number(p.balance), created: Number(p.created) });
  const validEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

  function dbError(e) {
    const msg = (e && e.message) || "Something went wrong.";
    if (e && (e.code === "28000" || /JWT|not authenticated/i.test(msg))) return new ApiError(401, "Session expired. Please sign in again.");
    if (e && e.code === "P0001") return new ApiError(400, msg);                  // our own RAISE EXCEPTION messages
    if (e && e.code === "42501") return new ApiError(403, "Not allowed.");
    if (/fetch|network|Failed to/i.test(msg)) return new ApiError(0, "Can’t reach the server. Check your connection.");
    return new ApiError(500, msg);
  }

  async function session() {
    const { data } = await sb.auth.getSession();
    if (!data.session) throw new ApiError(401, "Please sign in.");
    return data.session;
  }
  async function profile() {
    const s = await session();
    const { data, error } = await sb.from("profiles").select("*").eq("id", s.user.id).maybeSingle();
    if (error) throw dbError(error);
    if (!data) throw new ApiError(401, "Please sign in.");
    return userOut(data);
  }
  const checkInt = (v, label) => { if (!Number.isInteger(v)) throw new ApiError(400, label); return v; };

  const routes = {
    "POST /auth/register": async ({ name, email, password }) => {
      name = String(name || "").replace(/\s+/g, " ").trim(); email = String(email || "").trim().toLowerCase();
      if (name.length < 2 || name.length > 40) throw new ApiError(400, "Enter your full name.");
      if (!validEmail(email)) throw new ApiError(400, "Enter a valid email, like name@example.com.");
      if (typeof password !== "string" || password.length < 6) throw new ApiError(400, "Password must be at least 6 characters.");
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name } } });
      if (error) {
        if (error.status === 429) throw new ApiError(429, "Too many attempts. Please wait a minute and try again.");
        if (/already|registered/i.test(error.message)) throw new ApiError(409, "An account with that email already exists. Sign in instead.");
        throw new ApiError(400, error.message);
      }
      // Supabase hides duplicates when email confirmation is on: the fake user has no identities
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
        throw new ApiError(409, "An account with that email already exists. Sign in instead.");
      if (!data.session) return { needsConfirm: true };      // "Confirm email" is switched on in Supabase (optional)
      return { user: await profile() };
    },

    "POST /auth/login": async ({ email, password }) => {
      email = String(email || "").trim().toLowerCase();
      const { error } = await sb.auth.signInWithPassword({ email, password: String(password || "") });
      if (error) {
        if (error.status === 429) throw new ApiError(429, "Too many attempts. Please wait a minute and try again.");
        if (/confirm/i.test(error.message)) throw new ApiError(403, "Please confirm your email first. Check your inbox.");
        throw new ApiError(401, "Incorrect email or password.");
      }
      return { user: await profile() };
    },

    "POST /auth/logout": async () => { await sb.auth.signOut(); return { ok: true }; },

    "GET /me": async () => ({ user: await profile() }),

    "GET /transactions": async () => {
      await session();
      const { data, error } = await sb.from("tx").select("*").order("ts", { ascending: false }).limit(200);
      if (error) throw dbError(error);
      return { transactions: data.map(txOut) };
    },

    "GET /accounts/:acct": async (_, { acct }) => {
      await session();
      if (!/^\d{10}$/.test(acct)) throw new ApiError(400, "Account code must be 10 digits.");
      const { data, error } = await sb.rpc("lookup_account", { p_acct: acct });
      if (error) throw dbError(error);
      if (!data || !data.length) throw new ApiError(404, "No Alicia Pay account with that code");
      return { name: data[0].name, acct: data[0].acct };
    },

    "POST /topup": async ({ amount }) => {
      await session();
      const { data, error } = await sb.rpc("topup", { p_amount: checkInt(amount, "Enter a valid amount.") });
      if (error) throw dbError(error);
      return { tx: txOut(data.tx), balance: Number(data.balance) };
    },

    "POST /transfer": async ({ to, amount, note, password }) => {
      const s = await session();
      if (!password) throw new ApiError(400, "Enter your password to confirm.");
      // re-check the password before moving money
      const { error: pwErr } = await sb.auth.signInWithPassword({ email: s.user.email, password: String(password) });
      if (pwErr) throw pwErr.status === 429 ? new ApiError(429, "Too many attempts. Please wait a minute and try again.") : new ApiError(403, "Wrong password.");
      const { data, error } = await sb.rpc("transfer", { p_to: String(to || ""), p_amount: checkInt(amount, "Enter a valid amount."), p_note: String(note || "") });
      if (error) throw dbError(error);
      return { tx: txOut(data.tx), balance: Number(data.balance) };
    },
  };

  async function api(path, { method = "GET", body } = {}) {
    if (!sb) throw new ApiError(0, "Setup needed: add your Supabase anon key to js/config.js.");
    let hit = null; const params = {};
    for (const [key, fn] of Object.entries(routes)) {
      const [m, pattern] = key.split(" ");
      if (m !== method) continue;
      const names = [];
      const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, n) => (names.push(n), "([^/]+)")) + "$");
      const mt = path.match(re);
      if (mt) { hit = fn; names.forEach((n, i) => (params[n] = decodeURIComponent(mt[i + 1]))); break; }
    }
    if (!hit) throw new ApiError(404, "Not found.");
    try { return await hit(body || {}, params); }
    catch (e) { throw e instanceof ApiError ? e : dbError(e); }
  }

  window.AliciaApi = { api, ApiError, configured: !!sb };
})();
