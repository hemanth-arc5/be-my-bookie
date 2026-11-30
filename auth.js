/* auth.js — Supabase Auth: sign-up, sign-in, session handling, route guard.
   Depends on: supabase-js (CDN), config.js. Uses app.js helpers openDrawer/closeDrawer/toast. */
(function () {
  const cfg = window.BOOKIE_CONFIG || {};
  const configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !/YOUR-/i.test(cfg.SUPABASE_URL + cfg.SUPABASE_ANON_KEY) && window.supabase);
  // supabase-js stores the session in localStorage and refreshes the access token automatically
  const sb = configured ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s) => document.querySelector(s);

  let session = null;      // current Supabase session (null = signed out)
  let pendingNext = null;  // what to resume after login (e.g. checkout)
  let lastReason = "";
  let ready = !sb;         // hide the Sign-in button until the stored session has been read (no flicker)

  const auth = {
    sb, configured, esc,
    get session() { return session; },
    get user() { return session ? session.user : null; },
    displayName() {
      const u = this.user;
      return u ? (u.user_metadata?.full_name || (u.email || "").split("@")[0]) : "";
    },
    // Route guard: run `next` if signed in, otherwise show login and resume `next` afterwards
    requireAuth(next, reason) { if (session) return next(); openAuth({ next, reason }); },
    openAuth, signOut,
    accountHTML() {
      if (!configured) return `<div class="booking-item"><b>Backend not connected</b><small>Add your Supabase URL and anon key in config.js to enable accounts and payments.</small></div>`;
      if (!session) return `<div class="booking-item"><b>Sign in to book</b><small>Your tickets and payments are saved to your account.</small><button class="primary-btn" style="margin-top:12px" data-act="signin">Sign in / Create account</button></div>`;
      return `<div class="booking-item"><b>${esc(auth.displayName())}</b><small>${esc(session.user.email)}</small><button class="text-btn" style="margin-top:8px;padding-left:0" data-act="signout">Sign out ⎋</button></div>`;
    }
  };
  window.bookieAuth = auth;

  function renderChrome() {
    const signIn = $("#authBtn"), label = document.querySelector("#profileBtn span");
    if (signIn) signIn.classList.toggle("hidden", !!session || !configured || !ready);
    if (label) label.textContent = session ? auth.displayName().split(" ")[0] : "My plans";
  }

  function authFormHTML(mode, reason, email) {
    const up = mode === "signup";
    return `${reason ? `<p class="auth-note">${esc(reason)}</p>` : ""}
      <div class="choice-row auth-tabs">
        <button type="button" class="choice ${up ? "" : "selected"}" data-auth-tab="signin">Sign in</button>
        <button type="button" class="choice ${up ? "selected" : ""}" data-auth-tab="signup">Create account</button>
      </div>
      <form id="authForm" class="auth-form" novalidate>
        ${up ? `<label class="form-label" for="authName">Full name</label><input class="field" id="authName" autocomplete="name" maxlength="60">` : ""}
        <label class="form-label" for="authEmail">Email</label>
        <input class="field" id="authEmail" type="email" autocomplete="email" value="${esc(email || "")}">
        <label class="form-label" for="authPass">Password ${up ? '<span class="muted">(min 6 characters)</span>' : ""}</label>
        <input class="field" id="authPass" type="password" autocomplete="${up ? "new-password" : "current-password"}">
        <div class="form-msg" id="authMsg" role="alert" aria-live="polite"></div>
        <button class="primary-btn wide" id="authSubmit" type="submit">${up ? "Create account" : "Sign in"} ↗</button>
      </form>`;
  }

  function openAuth(opts = {}) {
    if (!configured) {
      openDrawer("Almost there", "SETUP NEEDED", `<p>Supabase isn't connected yet. Add your project URL and anon key in <b>config.js</b>, then reload.</p>`);
      return;
    }
    const mode = opts.mode || "signin";
    pendingNext = opts.next !== undefined ? opts.next : null;
    lastReason = opts.reason || "";
    openDrawer(mode === "signup" ? "Create your account" : "Welcome back", "ACCOUNT", authFormHTML(mode, lastReason, opts.email));
    const form = $("#authForm");
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(mode); });
    (mode === "signup" ? $("#authName") : $("#authEmail")).focus();
  }

  function msg(text, type) { const m = $("#authMsg"); if (m) { m.textContent = text || ""; m.className = "form-msg " + (type || ""); } }
  function busy(on, label) {
    const b = $("#authSubmit"); if (!b) return;
    b.disabled = on;
    b.innerHTML = on ? `<span class="spinner"></span>${esc(label)}` : (b.dataset.label || b.innerHTML);
  }

  function friendly(err) {
    const m = (err && err.message) || "";
    if (/invalid login credentials/i.test(m)) return "Email or password is incorrect.";
    if (/email not confirmed/i.test(m)) return "Please confirm your email first — check your inbox.";
    if (/rate limit|too many/i.test(m)) return "Too many attempts. Please wait a minute and try again.";
    if (/password/i.test(m) && /characters|weak/i.test(m)) return "Please choose a stronger password (6+ characters).";
    if (/failed to fetch|network/i.test(m)) return "Network problem. Check your connection and try again.";
    return m || "Something went wrong. Please try again.";
  }

  async function submit(mode) {
    const up = mode === "signup";
    const name = up ? $("#authName").value.trim() : "";
    const email = $("#authEmail").value.trim();
    const password = $("#authPass").value;
    if (up && !name) return msg("Please enter your name.");
    if (!/^\S+@\S+\.\S+$/.test(email)) return msg("Please enter a valid email address.");
    if (password.length < 6) return msg("Password must be at least 6 characters.");

    const btn = $("#authSubmit"); btn.dataset.label = btn.innerHTML;
    msg(""); busy(true, up ? "Creating account…" : "Signing in…");
    try {
      let data, error;
      if (up) ({ data, error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name } } }));
      else ({ data, error } = await sb.auth.signInWithPassword({ email, password }));
      if (error) throw error;

      if (!data.session) { // email confirmation is switched on in Supabase
        busy(false);
        return msg("Almost done — check your inbox and confirm your email, then sign in.", "ok");
      }
      session = data.session; renderChrome();
      const next = pendingNext; pendingNext = null;
      toast("Signed in as " + auth.displayName());
      if (next) next(); else closeDrawer();
    } catch (err) {
      busy(false); msg(friendly(err));
    }
  }

  async function signOut() {
    if (!sb) return;
    await sb.auth.signOut();
    session = null; renderChrome(); closeDrawer(); toast("Signed out");
  }

  document.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "authBtn" || t.dataset.act === "signin") openAuth({});
    if (t.dataset.act === "signout") signOut();
    if (t.dataset.authTab) {
      const emailEl = $("#authEmail");
      openAuth({ mode: t.dataset.authTab, next: pendingNext, reason: lastReason, email: emailEl ? emailEl.value : "" });
    }
  });

  if (sb) {
    sb.auth.getSession().then(({ data }) => { session = data.session; ready = true; renderChrome(); });
    // keep UI in sync with sign-in/out in other tabs and with silent token refreshes
    sb.auth.onAuthStateChange((_event, s) => { session = s; renderChrome(); });
  }
  renderChrome();
})();
