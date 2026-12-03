import { stepNames, normalizeSteps } from "/home/claude/qserve-automation/dashboard/sim.js";
const L = { type: "login" }, O = { type: "logout" }, E = { type: "empty_cart" }, C = { type: "check_cart" }, S = { type: "sync" },
  P = { type: "portal_check" }, F = { type: "confirm" };
const book = (brand, options, sizes = 1, pcs = 1, sets = 1) => ({ type: "book", brand, options, sizes, pcs, sets });
const rm = (count, brand = "Any") => ({ type: "remove", count, brand });
const create = (rtype) => ({ type: "create_retailer", rtype, name: "", region: "North" });
const copy = (kind, multiply = 1, from = "") => ({ type: "copy_order", kind, from, to: "", brand: "All", category: "", multiply });
const rep = (format) => ({ type: "report", format, retailer: "", email: "" });
// a fresh, confirmed order on the QR retailer to copy from
const source = [L, E, book("Women", 2, 2), C, F];
const cases = [
  ["t_new_rating_copy_ratings", "New retailer · Rating: copy ratings + rating reports",
   "Creates a Rating retailer, copies ratings from 0009 (a retailer that has ratings) to it, then downloads its rating Excel and rating PDF - the PDF must exist once ratings are copied.",
   [create("Rating"), { type: "copy_order", kind: "Ratings", from: "0009", to: "", brand: "All", category: "", multiply: 1 }, rep("Excel"), rep("PDF")], 120],
  ["t_copy_multiply", "Copy order · ×2 to a new retailer, check in the app",
   "Confirms a fresh 4-piece order on the QR retailer, copies it ×2 to a new Booking retailer (must be exactly 8 pcs), then logs in as it: the app cart must show the copied pieces and match the portal.",
   [...source, create("Booking"), copy("Venue", 2), L, P, O], 126],
  ["t_copy_category", "Copy order · by category to a new retailer",
   "Confirms a fresh order on the QR retailer, copies it with all categories to a new Booking retailer, then logs in as it: the app cart must match the portal.",
   [...source, create("Booking"), copy("Venue with category"), L, P, O], 128],
  ["t_copy_after_edit", "Copy order · source changed its order after confirming",
   "Confirms an order on the QR retailer, logs in again and replaces it with other options (synced, not confirmed), then copies to a new Booking retailer: the copy must bring pieces across, not report success with nothing copied.",
   [...source, L, rm(0), book("Men", 3, 2), C, S, O, create("Booking"), copy("Venue"), L, P, O], 130],
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const rows = cases.map(([key, name, desc, steps, sort]) => {
  const st = normalizeSteps(steps); if (st.length !== steps.length) throw new Error("bad " + key);
  return `(${q(key)}, ${q(name)}, ${q(desc)}, ${q(JSON.stringify(st))}::jsonb, ${q(JSON.stringify(stepNames(st)))}::jsonb, false, 'simulator', true, ${sort})`;
});
console.log(`delete from test_cases where key = 't_new_mfstore';\ninsert into test_cases (key, name, description, steps, step_names, custom, platform, enabled, sort) values\n${rows.join(",\n")}\non conflict (key) do update set name = excluded.name, description = excluded.description, steps = excluded.steps, step_names = excluded.step_names, sort = excluded.sort, enabled = true\nreturning key;`);
