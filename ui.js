// Tiny helpers shared by the customer and admin pages
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    e.append(k.nodeType ? k : document.createTextNode(k));
  }
  return e;
}

export const DAY = 864e5;
export const daysLeft = (d) => Math.ceil((d - Date.now()) / DAY);
export const fmt = (d) =>
  d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) +
  ", " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function status(d) {
  if (!d) return { k: "none", t: "No access" };
  const n = daysLeft(d);
  if (n <= 0) return { k: "expired", t: "Expired" };
  if (n <= 3) return { k: "soon", t: `Expiring soon: ${n} day${n > 1 ? "s" : ""} left` };
  return { k: "active", t: `${n} days left` };
}

export const DURATIONS = [
  [1, "1 day"], [3, "3 days"], [7, "7 days"], [15, "15 days"],
  [30, "30 days"], [60, "60 days"], [90, "90 days"], [180, "6 months"]
];
