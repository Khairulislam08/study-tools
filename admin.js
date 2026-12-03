import { auth, db, A, F } from "./firebase.js";
import { BRANDS } from "./config.js";
import { h, DAY, daysLeft, fmt, status, DURATIONS } from "./ui.js";

const app = document.querySelector("#app");
let pages = [], accessList = [], requests = [], tab = "requests", showExpired = true, editing = null;

A.onAuthStateChanged(auth, async (u) => {
  if (!u) {
    app.replaceChildren(h("p", {}, "Please log in first. ", h("a", { href: "index.html" }, "Go to login")));
    return;
  }
  const a = await F.getDoc(F.doc(db, "admins", u.uid));
  if (!a.exists()) {
    app.replaceChildren(h("div", { class: "card" }, h("p", {}, "This account is not an admin."),
      h("p", { class: "muted" }, "Your user ID: " + u.uid)));
    return;
  }
  await loadAll(); render();
});

async function loadAll() {
  const ps = await F.getDocs(F.collection(db, "pages"));
  pages = ps.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));
  const as = await F.getDocs(F.collection(db, "access"));
  accessList = as.docs.map((d) => ({ id: d.id, ...d.data(), exp: d.data().expiresAt.toDate() }))
    .sort((a, b) => a.exp - b.exp);
  const rs = await F.getDocs(F.collection(db, "requests"));
  requests = rs.docs.map((d) => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
}

// Adds time to each page. If the customer still has time left on that page, the new days are added on top.
async function grant(uid, email, items) {
  for (const it of items) {
    const ref = F.doc(db, "access", uid + "_" + it.pageId);
    const s = await F.getDoc(ref);
    const cur = s.exists() ? s.data().expiresAt.toDate() : new Date(0);
    const base = cur > new Date() ? cur : new Date();
    const exp = new Date(base.getTime() + it.days * DAY);
    await F.setDoc(ref, {
      uid, email, pageId: it.pageId, title: it.title || "",
      expiresAt: F.Timestamp.fromDate(exp), updatedAt: F.serverTimestamp()
    });
  }
}

async function setExpiry(uid, email, pageId, title, date) {
  await F.setDoc(F.doc(db, "access", uid + "_" + pageId), {
    uid, email, pageId, title: title || "",
    expiresAt: F.Timestamp.fromDate(date), updatedAt: F.serverTimestamp()
  });
}
const endOfDay = (v) => new Date(v + "T23:59:59");
const toInput = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

async function refresh() { await loadAll(); render(); }

function render() {
  const tabs = [["requests", "Payment requests"], ["access", "Who has access"], ["grant", "Manual grant"], ["pages", "Pages / content"]];
  const pend = requests.filter((r) => r.status === "pending").length;
  const bar = h("div", { class: "tabs" }, tabs.map(([k, l]) =>
    h("button", { class: tab === k ? "on" : "", onclick: () => { tab = k; editing = null; render(); } },
      l + (k === "requests" && pend ? ` (${pend})` : ""))));
  const view = { requests: vRequests, access: vAccess, grant: vGrant, pages: vPages }[tab]();
  app.replaceChildren(bar, view);
}

/* ---- Requests ---- */
function vRequests() {
  const pending = requests.filter((r) => r.status === "pending");
  const done = requests.filter((r) => r.status !== "pending").slice(0, 15);
  const card = (r, actions) => h("div", { class: "row" },
    h("div", { class: "grow" }, h("b", {}, r.email),
      h("div", {}, r.items.map((i) => `${i.title} – ${i.days} day${i.days > 1 ? "s" : ""}`).join(" | ")),
      h("div", { class: "muted" }, `${r.method} · Trx: ${r.trxId}${r.createdAt ? " · " + fmt(r.createdAt.toDate()) : ""}`)),
    actions ? actions : h("span", { class: "badge " + r.status }, r.status));
  return h("div", {},
    h("div", { class: "card" }, h("h2", {}, "Pending (check your bKash/Nagad, then approve)"),
      pending.length ? pending.map((r) => { const dIn = h("input", { type: "date", style: "width:auto" }); return card(r, h("div", {},
        h("div", { class: "muted" }, "Optional: pick an exact end date instead of the chosen days"), dIn, h("div", { style: "height:8px" }),
        h("button", { class: "btn ok sm", onclick: async (e) => {
          e.target.disabled = true;
          if (dIn.value) { for (const it of r.items) await setExpiry(r.uid, r.email, it.pageId, it.title, endOfDay(dIn.value)); }
          else await grant(r.uid, r.email, r.items);
          await F.updateDoc(F.doc(db, "requests", r.id), { status: "approved", approvedAt: F.serverTimestamp() });
          refresh();
        } }, "Approve & give access"), " ",
        h("button", { class: "btn bad sm", onclick: async () => {
          if (!confirm("Reject this request?")) return;
          await F.updateDoc(F.doc(db, "requests", r.id), { status: "rejected" }); refresh();
        } }, "Reject"))); }) : h("p", { class: "muted" }, "No pending requests.")),
    h("div", { class: "card" }, h("h2", {}, "Recent history"), done.map((r) => card(r))));
}

/* ---- Access overview ---- */
function vAccess() {
  const soon = accessList.filter((a) => status(a.exp).k === "soon");
  const rows = accessList.filter((a) => showExpired || status(a.exp).k !== "expired");
  return h("div", {},
    soon.length ? h("div", { class: "alert" }, h("b", {}, `${soon.length} access(es) expire within 3 days: `),
      soon.map((a) => h("div", {}, `${a.email} – ${a.title} (${fmt(a.exp)})`))) : null,
    h("div", { class: "card" }, h("h2", {}, "All access (soonest expiry first)"),
      h("label", { class: "muted" }, h("input", { type: "checkbox", style: "width:auto", checked: showExpired,
        onchange: (e) => { showExpired = e.target.checked; render(); } }), " show expired"),
      h("table", {}, h("tr", {}, ["Customer", "Page", "Expires", "Status", ""].map((t) => h("th", {}, t))),
        rows.map((a) => { const s = status(a.exp); const dEdit = h("input", { type: "date", value: toInput(a.exp), style: "width:auto" }); return h("tr", {},
          h("td", {}, a.email), h("td", {}, a.title || a.pageId), h("td", {}, fmt(a.exp)),
          h("td", {}, h("span", { class: "badge " + s.k }, s.t)),
          h("td", {}, dEdit, " ", h("button", { class: "btn sec sm", onclick: async () => {
            if (!dEdit.value) return;
            await setExpiry(a.uid, a.email, a.pageId, a.title, endOfDay(dEdit.value)); refresh();
          } }, "Save date"), " ", h("button", { class: "btn bad sm", onclick: async () => {
            if (!confirm("Remove this access?")) return;
            await F.deleteDoc(F.doc(db, "access", a.id)); refresh();
          } }, "Remove"))); }))));
}

/* ---- Manual grant ---- */
function vGrant() {
  const email = h("input", { type: "email", placeholder: "Customer email (they must have signed up)", required: true });
  const pg = h("select", {}, pages.map((p) => h("option", { value: p.id }, p.title)));
  const days = h("select", {}, DURATIONS.map(([d, l]) => h("option", { value: d }, l)));
  const until = h("input", { type: "date" });
  const msg = h("p", { class: "muted" });
  return h("form", { class: "card form-grid", onsubmit: async (e) => {
    e.preventDefault(); msg.className = "err"; msg.textContent = "";
    const q = await F.getDocs(F.query(F.collection(db, "users"), F.where("email", "==", email.value.trim().toLowerCase())));
    if (q.empty) { msg.textContent = "No user with that email."; return; }
    const p = pages.find((x) => x.id === pg.value);
    if (until.value) await setExpiry(q.docs[0].id, q.docs[0].data().email, p.id, p.title, endOfDay(until.value));
    else await grant(q.docs[0].id, q.docs[0].data().email, [{ pageId: p.id, title: p.title, days: +days.value }]);
    await loadAll(); msg.className = "okmsg"; msg.textContent = "Access added."; 
  } }, h("h2", {}, "Give access manually"), email, pg, days,
    h("p", { class: "muted" }, "Or pick an exact end date from the calendar (this overrides the duration above):"), until,
    msg, h("button", { class: "btn" }, "Add access"));
}

/* ---- Pages & content ---- */
function vPages() {
  const f = {
    id: h("input", { placeholder: "short-id (letters/numbers/dashes), e.g. page-1", required: true, disabled: !!editing?.id }),
    title: h("input", { placeholder: "Title", required: true }),
    order: h("input", { type: "number", placeholder: "Order (1, 2, 3…)" }),
    summary: h("input", { placeholder: "Short description shown before purchase" }),
    brand: h("select", {}, h("option", { value: "both" }, "Show on: both websites"), Object.entries(BRANDS).map(([k, b]) => h("option", { value: k }, "Show only on: " + b.name))),
    body: h("textarea", { placeholder: "The full page content (plain text)" })
  };
  if (editing) { f.id.value = editing.id; f.title.value = editing.title || ""; f.order.value = editing.order ?? ""; f.summary.value = editing.summary || ""; f.body.value = editing.body || ""; f.brand.value = editing.brand || "both"; }
  const msg = h("p", { class: "muted" });
  const form = h("form", { class: "card form-grid", onsubmit: async (e) => {
    e.preventDefault();
    const id = f.id.value.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-");
    await F.setDoc(F.doc(db, "pages", id), { title: f.title.value.trim(), summary: f.summary.value.trim(), order: +f.order.value || 0, brand: f.brand.value });
    await F.setDoc(F.doc(db, "pageContent", id), { body: f.body.value });
    editing = null; refresh();
  } }, h("h2", {}, editing ? "Edit page" : "Add a page"), f.id, f.title, f.order, f.summary, f.brand, f.body, msg,
    h("button", { class: "btn" }, "Save page"),
    editing ? h("button", { type: "button", class: "btn sec", onclick: () => { editing = null; render(); } }, "Cancel") : null);
  const list = h("div", { class: "card" }, h("h2", {}, "Your pages"),
    pages.map((p) => h("div", { class: "row" }, h("div", { class: "grow" }, h("b", {}, p.title), h("div", { class: "muted" }, p.id + " · " + (p.brand && p.brand !== "both" ? (BRANDS[p.brand]?.name || p.brand) : "both websites"))),
      h("button", { class: "btn sec sm", onclick: async () => {
        const c = await F.getDoc(F.doc(db, "pageContent", p.id));
        editing = { ...p, body: c.exists() ? c.data().body : "" }; render(); window.scrollTo(0, 0);
      } }, "Edit"), " ",
      h("button", { class: "btn bad sm", onclick: async () => {
        if (!confirm("Delete this page and its content?")) return;
        await F.deleteDoc(F.doc(db, "pages", p.id)); await F.deleteDoc(F.doc(db, "pageContent", p.id)); refresh();
      } }, "Delete"))));
  return h("div", {}, form, list);
}
