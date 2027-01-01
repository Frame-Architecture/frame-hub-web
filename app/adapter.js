/* Connects the Hub page to Supabase. The page asks window.claude.use("db" | "user" | "downloads");
   this file answers with Microsoft 365 sign-in and the shared database.
   Access is enforced by the database (supabase/01_hub_schema.sql), not here.
   "sample" (AI) and "mcp" (Outlook, SharePoint) return null until they are rebuilt. */
(function () {
  const cfg = window.HUB_CONFIG;
  const sb = window.supabase.createClient(cfg.url, cfg.key, { db: { schema: "hub" }, auth: { flowType: "pkce" } });
  const PAGE = 1000;
  const clone = o => JSON.parse(JSON.stringify(o));

  /* the page expects these error codes */
  function fail(e, writing) {
    const c = e && e.code;
    const code = c === "42501" ? (writing ? "invalid_argument" : "permission_denied") : c === "PGRST301" ? "unauthenticated" : "unavailable";
    return Object.assign(new Error((e && e.message) || "Database error"), { code });
  }

  /* ---------- reads ---------- */
  const docSnap = (id, row) => ({ exists: !!row, id, data: () => (row ? clone(row.data) : undefined), metadata: { fromCache: false } });
  async function readCol(col, limit) {
    let rows = [], total = Infinity;
    while (rows.length < Math.min(total, limit)) {
      const want = Math.min(PAGE, limit - rows.length);
      const { data, error, count } = await sb.from("docs").select("id,data", { count: "exact" }).eq("col", col).order("id").range(rows.length, rows.length + want - 1);
      if (error) throw fail(error);
      if (count != null) total = count;
      if (!data.length) break;
      rows = rows.concat(data);
    }
    return { docs: rows.map(r => docSnap(r.id, r)), metadata: { fromCache: false } };
  }
  async function readDoc(col, id) {
    const { data, error } = await sb.from("docs").select("id,data").eq("col", col).eq("id", id).maybeSingle();
    if (error) throw fail(error);
    return docSnap(id, data);
  }

  /* ---------- live updates ---------- */
  const subs = new Set();
  function listen(col, read, cb, bad) {
    const s = { col, seq: 0, timer: 0, async run() {
      const n = ++s.seq;
      try { const snap = await read(); if (subs.has(s) && n === s.seq) cb(snap); }
      catch (e) { if (subs.has(s) && n === s.seq && bad) bad(e); }
    } };
    subs.add(s); s.run();
    return () => subs.delete(s);
  }
  const fire = col => subs.forEach(s => { if (!col || s.col === col) { clearTimeout(s.timer); s.timer = setTimeout(s.run, 150); } });
  function goLive() {
    let first = true;
    sb.channel("hub-docs").on("postgres_changes", { event: "*", schema: "hub", table: "docs" }, p => {
      const r = p.new && p.new.col ? p.new : p.old; fire(r && r.col);
    }).subscribe(st => { if (st === "SUBSCRIBED") { if (!first) fire(); first = false; } });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) fire(); });
  }

  /* ---------- the page's database ---------- */
  const db = {
    collection(col) {
      let max = 100000;
      const q = { limit(n) { max = n; return q; }, get: () => readCol(col, max), onSnapshot: (cb, bad) => listen(col, () => readCol(col, max), cb, bad) };
      return q;
    },
    doc(path) {
      const i = path.indexOf("/"), col = path.slice(0, i), id = path.slice(i + 1);
      const d = {
        get: () => readDoc(col, id),
        onSnapshot: (cb, bad) => listen(col, () => readDoc(col, id), cb, bad),
        async set(data) {
          const { error } = await sb.from("docs").upsert({ col, id, data: clone(data) }, { onConflict: "col,id" });
          if (error) throw fail(error, true);
          fire(col);
        },
        async update(part) {
          const s = await readDoc(col, id);
          if (!s.exists) throw Object.assign(new Error("Not found"), { code: "not_found" });
          return d.set(Object.assign(s.data(), part));
        },
        async delete() {
          const { data, error } = await sb.from("docs").delete().eq("col", col).eq("id", id).select("id");
          if (error) throw fail(error, true);
          if (!data.length && (await readDoc(col, id)).exists) throw fail({ code: "42501", message: "Not allowed" }, true);
          fire(col);
        }
      };
      return d;
    }
  };

  let me = null, ready;
  const signedIn = new Promise(r => { ready = r; });
  const user = {
    id: async () => me.uid, canEdit: async () => me.rank >= 2, isOwner: async () => me.rank >= 3,
    can: async () => me.rank >= 1, me: async () => ({ name: me.name, email: me.email })
  };
  const downloads = {
    async save({ filename, data }) {
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data])); a.download = filename; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      return { status: "saved" };
    }
  };
  window.claude = { use: async name => { await signedIn; return { db, user, downloads }[name] || null; } };

  /* ---------- sign-in ---------- */
  const signOut = async () => { await sb.auth.signOut({ scope: "local" }); location.reload(); };
  function screen(text, label, action) {
    let s = document.getElementById("signin"); if (s) s.remove();
    s = document.createElement("div"); s.id = "signin";
    s.style.cssText = "position:fixed;inset:0;z-index:999;background:#F4F2EF;color:#1D1F22;display:grid;place-content:center;justify-items:center;gap:16px;padding:24px;text-align:center;font:17px Lato,Arial,sans-serif";
    const h = document.createElement("h1"); h.textContent = "Frame Hub"; h.style.cssText = "margin:0;font:52px 'Bebas Neue',Lato,Arial,sans-serif";
    const p = document.createElement("p"); p.textContent = text; p.style.cssText = "margin:0;max-width:420px"; p.setAttribute("role", "status");
    const b = document.createElement("button"); b.textContent = label; b.onclick = action;
    b.style.cssText = "background:#1D1F22;color:#fff;border:0;border-radius:8px;padding:14px 22px;font:inherit;cursor:pointer";
    s.append(h, p, b); document.body.appendChild(s);
  }
  async function signIn() {
    const { error } = await sb.auth.signInWithOAuth({ provider: "azure", options: { scopes: "email", redirectTo: location.origin + "/" } });
    if (error) screen("Microsoft sign-in did not start. Try again.", "Try again", signIn);
  }
  async function start() {
    if (cfg.open) { /* TEMPORARY: sign-in is off (HUB_OPEN=1). Everyone is treated as an owner. */
      me = { uid: "open", email: "", name: "Open access", rank: 3 };
      goLive(); ready(); return;
    }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { screen("Use your Frame Microsoft 365 account.", "Sign in with Microsoft", signIn); return; }
    const { data, error } = await sb.rpc("me");
    if (error) { screen("The Hub could not reach its database. Try again in a minute.", "Try again", () => location.reload()); return; }
    if (!data) { screen("This account is not on the Hub list. Ask Becky to add you.", "Use a different account", signOut); return; }
    me = data;
    const b = document.createElement("button"); b.textContent = "Sign out"; b.onclick = signOut;
    b.style.cssText = "display:block;margin:32px auto;background:none;border:0;color:inherit;text-decoration:underline;font:14px Lato,Arial,sans-serif;cursor:pointer";
    document.body.appendChild(b);
    goLive(); ready();
  }
  start().catch(() => screen("Sign-in did not finish. Try again.", "Try again", () => location.reload()));
})();
