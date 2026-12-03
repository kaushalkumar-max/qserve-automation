import { stepNames, normalizeSteps } from "/home/claude/qserve-automation/dashboard/sim.js";
const L = { type: "login" }, O = { type: "logout" }, E = { type: "empty_cart" }, C = { type: "check_cart" }, S = { type: "sync" },
  P = { type: "portal_check" }, F = { type: "confirm" };
const book = (brand, options, sizes = 1, pcs = 1, sets = 1) => ({ type: "book", brand, options, sizes, pcs, sets });
const rm = (count, brand = "Any") => ({ type: "remove", count, brand });
const create = (rtype) => ({ type: "create_retailer", rtype, name: "", region: "North" });
const copy = (kind, multiply = 1, category = "") => ({ type: "copy_order", kind, from: "", to: "", brand: "All", category, multiply });
const rep = (format) => ({ type: "report", format, retailer: "", email: "" });
const cases = [
  ["t_book_relogin_keeps_cart", "Booking · synced cart survives re-login",
   "Books Men and Women, syncs, logs out and in again: the server must give back exactly the same cart, and the portal must show the same pieces.",
   [L, E, book("Men", 5, 6, 2), book("Women", 3, 2), C, S, O, L, C, P, O]],
  ["t_book_delete_reaches_server", "Booking · deleted options stay deleted",
   "Books three brands, syncs, deletes all Women options, syncs, logs in again: the Women options must not come back and the portal must drop them.",
   [L, E, book("Men", 4, 2), book("Women", 4, 2), book("Collection", 2, 2), C, S, rm(0, "Women"), C, S, O, L, C, P, O]],
  ["t_book_clear_cart", "Booking · empty the whole cart",
   "Books Men and Collection, syncs, removes everything, logs in again: the cart must stay empty and the portal must show 0 pieces.",
   [L, E, book("Men", 3, 2), book("Collection", 3, 2), S, rm(0), C, O, L, C, P, O]],
  ["t_book_sets_maths", "Booking · sizes × pieces × sets maths",
   "Books with several sizes, several pieces per size and several offer-month sets: cart totals and the portal must both equal sizes × pieces × sets.",
   [L, E, book("Men", 2, 3, 4, 3), book("Women", 1, 6, 2, 2), C, S, P, O]],
  ["t_book_brand_delete", "Booking · delete one brand only",
   "Books Men and Women, deletes only the Men options, confirms: only the Women pieces may reach the order and the portal.",
   [L, E, book("Men", 5, 2), book("Women", 5, 2), rm(0, "Men"), C, F, P]],
  ["t_book_confirm_twice", "Booking · confirm, log in again, confirm again",
   "Confirms an order, logs in again, books more and confirms a second time: the second order must save and the portal must match it.",
   [L, E, book("Men", 3, 6), C, F, P, L, book("Women", 2, 6), C, F, P]],
  ["t_book_big_cart", "Booking · big cart (60 options) sync",
   "Books 60 options across all brands, syncs, logs in again: every line must come back from the server and the portal must match.",
   [L, E, book("Men", 30, 2), book("Women", 20, 2), book("Collection", 10, 2), C, S, O, L, C, P, O]],
  ["t_new_booking_first_order", "New retailer · Booking: first order + reports",
   "Creates a Booking retailer, logs in with its new code and password, books and confirms: it must appear in Live Orders with the same pieces, and its PDF and Excel must download.",
   [create("Booking"), L, book("Men", 5, 6), C, F, P, rep("PDF"), rep("Excel")]],
  ["t_new_rating_relogin", "New retailer · Rating: booking survives re-login",
   "Creates a Rating retailer, logs in, books, syncs, logs out and in: the server must keep the cart and the portal must match.",
   [create("Rating"), L, book("Women", 3, 6), C, S, O, L, C, P, O]],
  ["t_new_rating_copy_ratings", "New retailer · Rating: copy ratings + rating reports",
   "Creates a Rating retailer, copies ratings from 0002 to it, then downloads its rating Excel and rating PDF.",
   [create("Rating"), { type: "copy_order", kind: "Ratings", from: "0002", to: "", brand: "All", category: "", multiply: 1 }, rep("Excel"), rep("PDF")]],
  ["t_new_mfstore", "New retailer · MF Store: log in and book",
   "Creates an MF Store retailer, logs in, books, syncs, logs out and in: the cart must survive and the portal must match.",
   [create("MFStore"), L, book("Men", 3, 2), C, S, O, L, C, P, O]],
  ["t_new_rtb", "New retailer · RTB: log in and book",
   "Creates an RTB retailer, logs in, books, syncs, logs out and in: the cart must survive and the portal must match.",
   [create("RTB"), L, book("Men", 3, 2), C, S, O, L, C, P, O]],
  ["t_copy_multiply", "Copy order · ×2 to a new retailer, check in the app",
   "Creates a Booking retailer, copies the QR retailer's order to it multiplied by 2, then logs in as it: the app cart must show the copied pieces and match the portal.",
   [create("Booking"), copy("Venue", 2), L, P, O]],
  ["t_copy_category", "Copy order · by category to a new retailer",
   "Creates a Booking retailer, copies the QR retailer's order with all categories, then logs in as it: the app cart must match the portal.",
   [create("Booking"), copy("Venue with category"), L, P, O]],
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
let sort = 100;
const rows = cases.map(([key, name, desc, steps]) => {
  const st = normalizeSteps(steps);
  if (st.length !== steps.length) throw new Error("bad step in " + key);
  return `(${q(key)}, ${q(name)}, ${q(desc)}, ${q(JSON.stringify(st))}::jsonb, ${q(JSON.stringify(stepNames(st)))}::jsonb, false, 'simulator', true, ${sort += 2})`;
});
console.log(`insert into test_cases (key, name, description, steps, step_names, custom, platform, enabled, sort) values\n${rows.join(",\n")}\non conflict (key) do update set name = excluded.name, description = excluded.description, steps = excluded.steps, step_names = excluded.step_names, sort = excluded.sort, enabled = true;`);
