import { auth, db, A, F } from "./firebase.js";
import { SITE_NAME, PAYMENT_INFO, PAYMENT_METHODS } from "./config.js";
import { h, daysLeft, fmt, status, DURATIONS } from "./ui.js";

const $ = (s) => document.querySelector(s);
const app = $("#app"), nav = $("#nav");
$("#brand").textContent = SITE_NAME;
document.title = SITE_NAME;
$("#closeReader").onclick = () => $("#reader").classList.add("hidden");

let user = null, pages = [], access = {}, requests = [];

A.onAuthStateChanged(auth, async (u) => {
  user = u;
  renderNav();
  if (u) { await load(); renderDash(); } else renderAuth("signup");
});

function renderNav() {
  nav.replaceChildren();
  if (!user) return;
  nav.append(
    h("span", { class: "muted" }, user.email),
    h("a", { href: "admin.html" }, "Admin"),
    h("button", { class: "btn sec sm", onclick: () => A.signOut(auth) }, "Log out")
  );
}

async function load() {
  const ps = await F.getDocs(F.collection(db, "pages"));
  pages = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));

  const as = await F.getDocs(F.query(F.collection(db, "access"), F.where("uid", "==", user.uid)));
  access = {};
  as.forEach((d) => { const x = d.data(); access[x.pageId] = x.expiresAt.toDate(); });

  const rs = await F.getDocs(F.query(F.collection(db, "requests"), F.where("uid", "==", user.uid)));
  requests = rs.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
}

/* ---------- Sign up / log in ---------- */
function renderAuth(mode) {
  const err = h("p", { class: "err" });
  const name = h("input", { placeholder: "Your name", required: true });
  const email = h("input", { type: "email", placeholder: "Email", required: true });
  const pass = h("input", { type: "password", placeholder: "Password (min 6 characters)", required: true, minlength: 6 });
  const form = h("form", {
    class: "card auth",
    onsubmit: async (e) => {
      e.preventDefault(); err.textContent = "";
      try {
        if (mode === "signup") {
          const c = await A.createUserWithEmailAndPassword(auth, email.value.trim(), pass.value);
          await F.setDoc(F.doc(db, "users", c.user.uid), {
            name: name.value.trim(), email: email.value.trim().toLowerCase(), createdAt: F.serverTimestamp()
          });
        } else {
          await A.signInWithEmailAndPassword(auth, email.value.trim(), pass.value);
        }
      } catch (x) { err.textContent = x.message.replace("Firebase: ", ""); }
    }
  },
    h("h2", {}, mode === "signup" ? "Create your account" : "Welcome back"),
    mode === "signup" ? name : null, email, pass, err,
    h("button", { class: "btn" }, mode === "signup" ? "Sign up" : "Log in"),
    h("p", { class: "muted" }, mode === "signup" ? "Already have an account? " : "New here? ",
      h("a", { href: "#", onclick: (e) => { e.preventDefault(); renderAuth(mode === "signup" ? "login" : "signup"); } },
        mode === "signup" ? "Log in" : "Sign up"))
  );
  app.replaceChildren(
    h("div", { class: "hero" }, h("h2", {}, SITE_NAME), h("p", { class: "muted" }, "Sign up, pick the pages you want, pay, and get access.")),
    form
  );
}

/* ---------- Dashboard ---------- */
function renderDash() {
  const mine = pages.filter((p) => access[p.id]);
  const soon = mine.filter((p) => ["soon", "expired"].includes(status(access[p.id]).k));

  const alerts = soon.length
    ? h("div", { class: "alert" }, h("b", {}, "Heads up: "),
        soon.map((p) => h("div", {}, `“${p.title}” – ${status(access[p.id]).t}. Renew below to keep access.`)))
    : null;

  const myList = h("div", { class: "card" }, h("h2", {}, "My pages"),
    mine.length ? mine.map((p) => {
      const s = status(access[p.id]);
      return h("div", { class: "row" },
        h("div", { class: "grow" }, h("b", {}, p.title),
          h("div", { class: "muted" }, `${s.k === "expired" ? "Expired on" : "Access until"} ${fmt(access[p.id])}`)),
        h("span", { class: "badge " + s.k }, s.t),
        h("button", { class: "btn sm", disabled: s.k === "expired", onclick: () => openPage(p) }, "Open"));
    }) : h("p", { class: "muted" }, "You don't have access to any page yet. Choose pages below."));

  // buy / renew form
  const sel = {};
  const rows = pages.map((p) => {
    sel[p.id] = h("select", { class: "pick" }, h("option", { value: 0 }, "— not selected —"),
      DURATIONS.map(([d, l]) => h("option", { value: d }, l)));
    const s = status(access[p.id]);
    return h("div", { class: "row" },
      h("div", { class: "grow" }, h("b", {}, p.title), h("div", { class: "muted" }, p.summary || "")),
      access[p.id] ? h("span", { class: "badge " + s.k }, s.t) : null, sel[p.id]);
  });
  const method = h("select", {}, PAYMENT_METHODS.map((m) => h("option", {}, m)));
  const trx = h("input", { placeholder: "Transaction ID / sender number", required: true });
  const msg = h("p", { class: "muted" });
  const buy = h("form", {
    class: "card",
    onsubmit: async (e) => {
      e.preventDefault(); msg.className = "err"; msg.textContent = "";
      const items = pages.map((p) => ({ pageId: p.id, title: p.title, days: +sel[p.id].value })).filter((i) => i.days > 0);
      if (!items.length) { msg.textContent = "Choose at least one page and a duration."; return; }
      try {
        await F.addDoc(F.collection(db, "requests"), {
          uid: user.uid, email: user.email, items, method: method.value, trxId: trx.value.trim(),
          status: "pending", createdAt: F.serverTimestamp()
        });
        await load(); renderDash();
        window.scrollTo(0, document.body.scrollHeight);
      } catch (x) { msg.textContent = x.message; }
    }
  },
    h("h2", {}, "Get access / renew"),
    h("p", { class: "muted" }, "Pick a duration for each page you want. Renewing a page you already have adds time on top of what's left."),
    rows.length ? rows : h("p", { class: "muted" }, "No pages published yet."),
    h("div", { class: "card", style: "background:#f9fafb;margin:14px 0" }, PAYMENT_INFO.map((t) => h("div", {}, t))),
    h("div", { class: "form-grid" }, method, trx, msg, h("button", { class: "btn" }, "I've paid – submit request")));

  const hist = h("div", { class: "card" }, h("h2", {}, "My requests"),
    requests.length ? requests.map((r) => h("div", { class: "row" },
      h("div", { class: "grow" }, r.items.map((i) => `${i.title} (${i.days}d)`).join(", "),
        h("div", { class: "muted" }, `${r.method} · ${r.trxId}${r.createdAt ? " · " + fmt(r.createdAt.toDate()) : ""}`)),
      h("span", { class: "badge " + r.status }, r.status))) : h("p", { class: "muted" }, "Nothing yet."));

  app.replaceChildren(...[alerts, myList, buy, hist].filter(Boolean));
}

async function openPage(p) {
  try {
    const s = await F.getDoc(F.doc(db, "pageContent", p.id));
    $("#rTitle").textContent = p.title;
    $("#rBody").replaceChildren(linkify(s.data().body));
    $("#reader").classList.remove("hidden");
  } catch {
    alert("Your access to this page has expired or isn't active.");
    await load(); renderDash();
  }
}

// Makes content interactive:
//  [[text]]            -> text with a Copy button
//  [label](https://..) -> clickable link
//  https://...         -> clickable link
function copyText(text, btn) {
  const done = () => { btn.textContent = "Copied ✓"; setTimeout(() => (btn.textContent = "Copy"), 1500); };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const t = document.createElement("textarea");
  t.value = text; document.body.append(t); t.select();
  try { document.execCommand("copy"); done(); } catch {}
  t.remove();
}
function linkify(text) {
  const frag = document.createDocumentFragment();
  const re = /\[\[([^\]]+)\]\]|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<]+)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    if (m[1]) {
      const val = m[1].trim();
      const btn = h("button", {
        type: "button",
        style: "margin-left:8px;padding:3px 10px;font-size:13px;border:0;border-radius:6px;background:#eef0ff;color:#4f46e5;cursor:pointer",
        onclick: () => copyText(val, btn)
      }, "Copy");
      frag.append(h("span", { style: "display:inline-block;background:#f3f4f6;border-radius:8px;padding:2px 4px 2px 10px;margin:2px 0" }, val, btn));
    } else if (m[2]) {
      frag.append(h("a", { href: m[3], target: "_blank", rel: "noopener noreferrer" }, m[2]));
    } else {
      let url = m[4];
      const t = url.match(/[.,;:!?)]+$/);
      if (t) { url = url.slice(0, -t[0].length); re.lastIndex -= t[0].length; }
      frag.append(h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url));
    }
    last = re.lastIndex;
  }
  frag.append(text.slice(last));
  return frag;
}
