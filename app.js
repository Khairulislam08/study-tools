import { auth, db, A, F } from "./firebase.js";
import { BRANDS, DEFAULT_BRAND } from "./config.js";
import { h, daysLeft, fmt, status, DURATIONS } from "./ui.js";

const $ = (s) => document.querySelector(s);
const app = $("#app"), nav = $("#nav");
// Which business is this customer visiting? (?brand=sharing or ?brand=study)
let brandKey = new URLSearchParams(location.search).get("brand");
try {
  if (BRANDS[brandKey]) localStorage.setItem("brand", brandKey);
  else brandKey = localStorage.getItem("brand");
} catch {}
if (!BRANDS[brandKey]) brandKey = DEFAULT_BRAND;
const BRAND = BRANDS[brandKey];
$("#brand").textContent = BRAND.name;
document.title = BRAND.name;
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
  pages = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0))
    .filter((p) => !p.brand || p.brand === "both" || p.brand === brandKey);

  const as = await F.getDocs(F.query(F.collection(db, "access"), F.where("uid", "==", user.uid)));
  access = {};
  as.forEach((d) => { const x = d.data(); access[x.pageId] = x.expiresAt.toDate(); });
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
    h("div", { class: "hero" }, h("h2", {}, BRAND.name), h("p", { class: "muted" }, "Create an account to see your pages. To buy or renew, message us on WhatsApp or Facebook.")),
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

  const aBtn = "display:inline-block;text-decoration:none;";
  const contact = h("div", { class: "card" }, h("h2", {}, "Want to buy or renew?"),
    h("p", { class: "muted" }, "Message us on WhatsApp or our Facebook page. Tell us which pages and how long you need, and the email you signed up with: ", h("b", {}, user.email)),
    h("div", { class: "row" },
      h("div", { class: "grow" }, h("b", {}, BRAND.name), h("div", { class: "muted" }, BRAND.whatsapp)),
      h("a", { class: "btn sm", style: aBtn, target: "_blank", rel: "noopener noreferrer",
        href: "https://wa.me/" + BRAND.whatsapp.replace(/\D/g, "").replace(/^0/, "880") }, "WhatsApp"),
      h("a", { class: "btn sec sm", style: aBtn, target: "_blank", rel: "noopener noreferrer", href: BRAND.facebook }, "Facebook page")));

  const others = pages.filter((p) => !access[p.id] || status(access[p.id]).k === "expired");
  const catalog = h("div", { class: "card" }, h("h2", {}, "Pages you can get"),
    others.length ? others.map((p) => h("div", { class: "row" },
      h("div", { class: "grow" }, h("b", {}, p.title), h("div", { class: "muted" }, p.summary || "")),
      h("span", { class: "badge none" }, access[p.id] ? "Expired" : "Not purchased")))
      : h("p", { class: "muted" }, pages.length ? "You have access to every page." : "No pages published yet."));

  app.replaceChildren(...[alerts, myList, contact, catalog].filter(Boolean));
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
