// Turns a plain-language request ("book 3 Women options and confirm") into a test case made of the
// dashboard's building blocks, using Gemini. Needs GEMINI_API_KEY in Vercel. Open to everyone (no passcode).
const API = "https://generativelanguage.googleapis.com/v1beta";
let cachedModel = process.env.GEMINI_MODEL || null;

const BLOCKS = `
login                      - log in with the login retailer. Can be used again later in the test
                             (e.g. after confirm or logout) - the cart then shows what the server kept.
empty_cart                 - remove everything already in the cart (use right after login before booking)
book {brand, category, options, sizes, pcs, sets}
                           - open a brand and book options one by one. brand: Men | Women | Collection.
                             options 1-9999 (how many different products), sizes 1-6 (how many sizes to fill on each;
                             use 6 for "all sizes" - only the sizes a product really has get filled),
                             pcs 1-20 (pieces per size), sets 1-20 (offer-month sets). Defaults 1.
                             Brand sizes (both portals): Men about 950, Women about 900, Collection about 1300 options.
check_cart                 - check the cart's total pieces and number of options match everything booked/removed so far.
                             Right after a re-login it checks the cart the server gave back.
remove {count, brand}      - remove (delete) options from the cart. count 1-9999, or 0 = all of them.
                             brand: Men | Women | Collection | Any (Any = whichever are on top of the cart).
                             "delete the men options" -> brand Men; "delete everything" -> count 0, brand Any.
sync                       - never use it: the app saves only with SAVE > sign > Submit (confirm / logout), nothing in the background.
cart_edit {options, add}   - in the cart: open options from the cart's list, add this many pieces to a size, save. For "edit sizes in the
                             cart", "change the quantity in the cart". Put check_cart after it.
confirm                    - like a real user: cart SAVE > sign > Submit, wait however long the app takes, then the
                             "submitted" screen's Logout. Any error pop-up while saving or logging out fails the test.
logout                     - the app's only Logout is after Submit, so this is the same as confirm when the cart has
                             something; with an empty cart the app is just closed. Never add sync before it.
search {brand}             - search the brand's products by option code and check only matches show, then clear
filter {brand}             - check the brand filter shows only that brand's products
wait {seconds}             - wait (1-600 seconds)

Portal steps (done in the QArt admin portal on debug, no app login needed for these):
create_retailer {rtype, name, region}
                           - Manage Retailers > Add New Retailer. rtype: Booking | Rating | RTB.
                             (MF, MF Store and MF EBO retailers are not tested - say so if asked.)
                             name: only if the user gives one ("" = automatic). region: North | South | East | West.
                             The portal makes the retailer code and password; every later login uses this new retailer.
use_retailer {code}        - switch to an existing retailer by its code (later logins use it). code "" = back to the login retailer.
copy_order {kind, from, to, brand, category, multiply}
                           - Dashboard > Copy Order. kind: Venue | Venue with category | Ratings.
                             from: retailer code to copy from ("" = the login retailer). to: retailer code ("" = the current
                             retailer, e.g. the one just created). brand: All | Men | Women | Collection.
                             category: only for "Venue with category" ("" = all categories). multiply: 1-4 (default 1).
                             Copy Order (Venue / Venue with category) only goes to Booking retailers;
                             Copy Ratings goes from a Rating retailer to a Rating retailer.
report {format, retailer, email}
                           - the Reports icons on Manage Retailers. format: Excel | PDF | Email Excel | Email PDF.
                             retailer "" = the current retailer. email: only for Email formats ("" = the retailer's email).
live_orders {retailer}     - read "Live Orders in Application" in the portal and show that retailer's quantity
                             (retailer "" = the current retailer). The run also shows Live Orders before/after by itself.
portal_check               - check the portal's Live Orders quantity equals the app cart for the current retailer. Put it after
                             confirm / logout (before that the cart is not saved yet).
app_report {name}          - open a report in the app's Reports tab and check its numbers match the cart (needs login).
                             name: Brand | Core Products | Target vs Booking | Booking vs Capping | SubCategory |
                             Collection | Offer Month | Gender | Fit | Color | MRP | WSP | Size at Category | Size at Fit |
                             Mood | Must Buys | Fabric | AdShoot | Recommended | QPS.
app_edit_size {report, size, options, value}
                           - in the app: Reports > Size Wise report > tap a size > tick options > Edit Size > type the new
                             ratio > Save Changes; then checks the cart and the report. report: Size at Category | Size at Fit.
                             size: e.g. "M", "32" ("" = the first size shown). options: how many to tick (0 = all).
                             value: new ratio 0-999 (2 digits uses Double Digit, 3 digits Triple Digit; 0 removes the size).
QPS / Growth % / WSP reports (debug, brand Collection = Mufti: MRP T-Shirt 799, Shirt 1499, Bottoms 1999, Jacket 2999;
WSP slots C1-C5 = 40/42/45/48/50% of MRP; QPS schemes are NOT fixed - people change them in the portal (Config > Manage
QPS), so never put scheme numbers or expected levels in a test: product QPS codes today are QPS1 Sweat Shirt, QPS4 T-Shirt, QPS3 Jacket,
QPS5 Shirt, QPS2 Bottoms. Ready retailers: 1101 = C1, 1102 = C2, 1103 = C3, 1105 = C5, all with last year
T-Shirt 10, Jacket 20, Shirt 20, Bottoms 8). book's "category" books only that category of the brand (e.g. T-Shirt).
set_last_year {brand, category, ly_qty, ly_value, target_qty}
                           - Portal target file: this retailer's last year's sales for one category (value defaults to
                             qty × MRP, target to 1.5 × last year). Put BEFORE login (the app reads targets at login).
                             A new retailer has none, so QPS growth and Growth % need these first.
set_wsp_slot {slot}        - Portal retailer master: this retailer's Country = C1..C10 (its WSP column) or Default (WSP 0).
                             Takes a few minutes (waits for InsertionComplete). Put BEFORE login.
A new retailer (create_retailer) is named after the test automatically, e.g. "Claude QPS Report Test" - leave name empty
unless the user gives one. "For retailer X" = use_retailer X first; "new retailer" = create_retailer, then set_last_year /
set_wsp_slot as the report needs, then login.
qps_check {scheme, levels}  - open the QPS report and check the card(s) against the live schemes: levels reached, level
                             count, current quantity/value. scheme "" = every scheme; levels -1 = work it out (use -1).
qps_reach {scheme}         - read the scheme(s) live and book its products level by level until EVERY level is unlocked,
                             checking the report after each level. scheme "" = every scheme.
growth_check {brand, category, expect}
                           - Target vs Booking report: Growth % for that brand/category = (booked qty × MRP − last year's
                             value) ÷ last year's value × 100; expect = a fixed % to check too, or "work it out".
wsp_check {pct}            - WSP report: every row's WSP is this retailer's price (its Country's C column), qty matches the
                             cart; pct = WSP as % of MRP to check too (0 = don't).
Multi-retailer (several Booking retailers logged in together in one app session, max 6):
add_retailer {name}        - create a new Booking retailer in the portal and add it in the app (menu > Add Retailers >
                             + Add Retailer). Needs login first. One add_retailer per extra retailer (6 in total = login + 5).
multi_book {brand, options, sizes, pcs, sets}
                           - book options once for ALL logged-in retailers in the shared booking sheet (one column and
                             one sets box per retailer), Add to cart saves every retailer. Same fields as book.
multi_mix {brand, options} - like multi_book, but every retailer gets its OWN sizes, pieces and offer months on every option (Real app only).
multi_check                - each retailer's Total Quantity on the Add Retailers page equals what was booked for it.
multi_confirm              - cart SAVE > sign > Submit: the app syncs and confirms every retailer one after another,
                             then taps Logout on "Booking has been submitted successfully" and times the logout.
multi_portal_check         - Live Orders in the portal equals the booked quantity for every retailer.

Open Portal (post-venue booking: after the order is submitted at the venue, the ASM opens it again):
open_portal                - Portal: Manage Retailers > ASM e-mail > Retailer Status > OPEN PORTAL > Agree. The retailer's
                             venue order (status 1) becomes "Open for Post Venue Booking" (status 2). Needs a submitted venue
                             order and the app logged out (so: login, book, logout, then open_portal).
                             The next login is refused "order locked" and the app switches to the Open Portal calls by itself
                             - use the normal login / book / check_cart / remove / logout blocks after it. The order booked at
                             the venue is in the cart again after that login (it counts in check_cart).
op_check {expect}          - Portal: the order status. expect "Open" = Open for Post Venue Booking (and, if logged in, the app
                             is in an Open Portal session); "Submitted" = the server's order has every piece the app submitted
                             (put it after the logout that submits). The order stays open after a submit: the same retailer
                             can log in, book and submit again.
order_module {format, change, qty, add, zero, sizes}
                           - Portal, QA ONLY: Retailer Status > Order Module. Downloads the retailer's order as Excel, types quantities
                             into it, uploads it again and checks that Retailer Status and the server's order hold the new quantity
                             (takes 1-3 minutes, also with 500 or 600 options; row wise only the rows needed are uploaded). format: Row wise | Column wise. change: how many options of the order get the new
                             quantity (default 3, 9999 = every one; for a Rating retailer = rated options that get a quantity against their rating),
                             qty: pieces per size to type (0-999, default 5), add: options that are not in the order yet to
                             give a quantity (default 2), zero: options of the order to set to 0 (default 0), sizes: sizes to fill on
                             new or rated options (default 1). Needs an Open Portal order and the app logged out:
                             ... logout > open_portal > order_module. Then login > op_check Open to see the new quantity in the app.
An Open Portal test starts with create_retailer > login > book (2 options are enough) > logout > open_portal > login, unless
the user names a retailer that is Open Portal already (then use_retailer > login).

Rating and RTB retailers (they do not book like a Booking retailer):
rate {brand, category, options}
                           - only for a Rating retailer: opens the brand and gives options a grade (A, B, C ... in turn). A Rating
                             retailer books no pieces: never use book, check_cart, portal_check or confirm for it; end with logout.
rating_portal              - after that logout: the portal's rating Excel has every rated option.
rtb_config {brand, categories}
                           - only for an RTB retailer, before rtb_book: menu > Rating to Qty Conversion, fill the table for this
                             many categories (default brand Collection, 4 categories) and Save.
rtb_book {options, sets, months}
                           - only for an RTB retailer: book options by grade (the grade fills the sizes) + sets. months: "First month"
                             or "Different months" (each option in its own offer months, Real app only). Never use book for
                             it. check_cart, remove and logout work as usual after it.
rtb_portal                 - after that logout: the server has every option booked by grade, with its grade and sizes.

Export cart (menu > the download icon beside the version; runs on the Real app only, WOP orders):
book_mix {brand, category, options}
                           - book options that all differ: each its own sizes, pieces and offer months. Use it instead of book when the
                             user says different / random / mixed sizes, quantities or offer months.
export_cart                - menu > Export cart: reads the Excel the app makes, leaves out the rows with Deleted = TRUE and checks it
                             against the cart and what was typed. With several retailers it exports from any one of them and checks that the
                             file has a sheet for every retailer.
export_check               - after the logout: downloads the same order's Excel from the dashboard and gives the verdict, option by option,
                             size by size, month by month. Put it after export_cart > logout.

Tradeshow situations (Real app only; everything happens on the app's screen, the result is read there and on Live Orders):
ts_login {moment, what}    - log in while something goes wrong, then open the app again. It logs in by itself: never put login before it.
                             moment: "Products are loading" | "Logging in". what: "Internet goes off" | "App is closed".
ts_net {state}             - the phone's internet from now on: "Off" | "On" | "Weak (on and off)" | "Slow" | "Wifi without internet".
                             Put state "On" before logout, unless the test is about submitting without internet.
ts_reopen {net}            - close the app and open it again: login, catalogue and cart must still be there. net = the internet when it
                             opens: "As it is" | "Off" | "On".
ts_live {expect, minutes}  - watch Live Orders WITHOUT logging out. expect "Reaches the cart" (the app saves by itself every 5 minutes; use
                             minutes 7) or "Stays as it was" (e.g. while the internet is off; use minutes 1).
ts_submit {what}           - SAVE > sign > Submit with trouble, then finish it. It submits and logs out, so no logout or confirm after it.
                             what: "Internet is off" | "Internet goes off while saving" | "The answer gets lost" | "Wifi without internet" |
                             "App is closed while saving" | "App is closed after the success page" | "Submit pressed 5 times" |
                             "Internet goes off after the first retailer" (only after multi_book; then multi_portal_check).
ts_refresh                 - app menu > Refresh.
ts_phone {phone}           - go on with the other phone, same retailer: "Phone 1" | "Phone 2". Phone 2 needs its own login the first time.
ts_same {expect}           - log in again and compare the cart, option by option. expect: "Both phones together" (different options were
                             submitted on both phones) | "What was submitted last" (same options) | "What the app saved by itself" (after ts_live,
                             on phone 2). Needs the app logged out; it logs in itself.
ts_next                    - after a logout: a new retailer logs in on the same phone; nothing of the last one may be left.
ts_clock {hours}           - the phone's clock is this many hours off (-72 to 72, 0 = right again).
ts_deactivate {options}    - the portal deactivates options that are in the cart (debug or QA; takes a few minutes). ts_activate puts them back. After the
                             logout use ts_deact_check (not portal_check), then ts_activate.
ts_setting {setting, on}   - a client setting for this test, before login. It is on for this phone only, the portal's Client Config is not
                             changed. setting: "Confirm order with OTP" | "Pack based buying" | "P20 (Book All)". on: "On" | "Off".
ts_otp {how}               - submit with the OTP page (needs ts_setting OTP before login). It logs out by itself.
                             how: "Wrong number first, then the numeric password" | "Internet off on the OTP page".
ts_pack {codes, packs, months, press}
                           - pack buying (needs ts_setting "Pack based buying" before login): a size takes packs, the product master (S4)
                             says how many pieces a pack has. codes: options with a pack size; the test brand "Pack Test" has PACK12-001
                             (packs of 12), PACK12-002 (12 and 6), PACK12-003 (6), PACK12-004 (24 and 18). packs 1-9 per size, months 1-6
                             offer months, press 1-5 = how often Save is pressed while other sizes are still empty (use 1).
ts_bookall {brand, products, pcs, sets}
                           - "Book All" on a product's page (needs ts_setting "P20 (Book All)" before login).
ts_p20 {style, pcs, sets}  - a style with P20 = True is sold only as a whole: its options open only their picture, Book All books them all
                             (needs ts_setting "P20 (Book All)" before login). style: "P20 BEDSHEET" (10 colours, brand Pack Test).`;

const GLOSSARY = `
How QServe testers talk (map their words to blocks):
- "options", "products", "styles", "articles", "designs", "items", "SKUs" = options (book.options / remove.count).
- "all sizes", "every size", "full size set" = sizes 6. "2 sizes" = sizes 2. No size mentioned = sizes 1.
- "pieces", "pcs", "qty", "quantity" (per size) = pcs. "sets", "months", "offer month" = sets.
- Brands: "men", "mens", "men's", "gents", "male" = Men. "women", "womens", "ladies", "female" = Women.
  "collection", "collections" = Collection. "kids", "boys", "girls", "accessories" do not exist in the simulator:
  never swap them for another brand. If no brand is given for booking, use Men and say so in the reply.
- "sync", "let it sync", "push to server", "save cart", "upload cart": the app saves only when the order is submitted. If a
  confirm or logout follows anyway, add nothing for these words; otherwise add confirm.
- "save order", "save the order", "save", "submit", "place the order", "confirm", "sign and confirm", "finalise" = confirm.
  (In QServe, saving an order means saving, signing and confirming it - the app then logs out by itself.)
- "login", "log in", "sign in" = login. "relogin", "re-login", "login again", "log back in" = login again.
  The app must be logged out before a second login: if the step before is not confirm or logout, add logout first.
- "logout", "log out", "sign out", "exit" = logout. Never put logout right after confirm.
- "delete", "remove", "drop", "cancel" options = remove. "clear the cart", "empty the cart", "fresh cart" = empty_cart.
- "check", "verify", "validate", "make sure the cart/total/quantity is right" = check_cart.
- "search" = search {brand}. "filter" = filter {brand}. "wait 2 minutes" = wait {seconds: 120}.
- "create/make/add a (new) retailer", "rating type retailer", "booking retailer", "RTB retailer" = create_retailer with that rtype.
- "order module", "download the order excel / row wise / column wise file, change quantity and upload it", "enter quantity in excel" =
  order_module (say in the reply that it runs on the QA portal). Booking: create_retailer > login > book > logout > open_portal > order_module >
  login > op_check Open > logout. Rating: create_retailer Rating > login > rate > logout > open_portal > order_module > rating_portal.
- "rate 50 options", "give ratings", "rating retailer" = create_retailer Rating > login > rate > logout > rating_portal.
- "RTB retailer book 25 options", "book by grade", "rating to qty conversion" = create_retailer RTB > login > rtb_config >
  rtb_book > check_cart > logout > rtb_portal.
- "login with it", "use that retailer", "with the new id and password" = just login (it uses the created retailer).
- "use retailer 0002", "for retailer X", "switch to X" = use_retailer {code}.
- "copy order", "copy the booking", "venue", "copy to" = copy_order kind Venue; "venue with category" / "category wise" =
  kind "Venue with category"; "copy ratings" = kind Ratings. "multiply by 2", "x2", "double" = multiply 2.
- "download excel/xls/sheet" = report Excel; "download pdf" = report PDF; "mail/email the excel/pdf/booking data" = Email ….
- "live order in application", "show the quantity in the portal" = live_orders.
- "check/verify the portal matches", "make sure the server/portal has the same quantity", "cross-check" = portal_check.
- "report"/"reports" means the APP's Reports tab (app_report) when they say app, reports tab, brand/size/fit/gender/
  colour/MRP/WSP/target/QPS/must buys report or "check the report". It means the PORTAL report (report block) only when
  they say download, excel, pdf, email or portal. "size wise report" = Size at Category; "size wise at fit" = Size at Fit;
  "target report" / "target vs achievement" = Target vs Booking; "capping" = Booking vs Capping; "offer month report" =
  Offer Month; "colour" = Color; "all reports" = one app_report per name, in the order listed.
- "edit size", "change the size ratio", "update size M to 3", "bulk edit sizes from the report", "make size L 0" =
  app_edit_size. After app_edit_size add check_cart (the cart total changes); to prove the server took it add logout,
  then portal_check, or logout + login + check_cart.
- "export cart", "cart backup", "download the cart excel from the app", "exported order" = export_cart, then logout, then export_check
  (book with book_mix before it; say in the reply that it runs on the Real app).
- "open portal", "post venue", "make it open portal", "ASM opens the order" = open_portal (then op_check Open).
  "submit post venue", "after open portal submit" = book + logout after the login that follows open_portal, then op_check Submitted.
- "internet off/cut/disconnected", "no network", "wifi gone" = ts_net Off, or ts_submit / ts_login when it happens while submitting /
  logging in. "app killed / closed / crashed, open again" = ts_reopen (or ts_submit / ts_login). "two phones", "two devices", "same login on
  another phone" = ts_phone. "when does it sync", "live orders without logout" = ts_live. "option deactivated during the show" = ts_deactivate.
  "OTP" on submit = ts_setting + ts_otp; "pack buying", "packs", "carton" = ts_setting + ts_pack; "book all" = ts_setting + ts_bookall;
  "P20", "sold as a set / whole style" = ts_setting + ts_p20.
- Numbers can be words ("ten", "a dozen" = 12, "a couple" = 2, "a few" = 3).
`;

const SYSTEM = `You help QA testers of the QServe retail ordering app build automated test cases.
Turn the user's request into steps using ONLY these building blocks:
${BLOCKS}
${GLOSSARY}
Rules:
- Follow the user's order of actions exactly. Do not add actions they did not ask for (never add confirm on your own),
  except the safety steps below.
- "multi retailer", "add N retailers", "book for all retailers together": login, then add_retailer (N-1 times), then
  multi_book (not book), multi_check, multi_confirm (this ends with logout - no separate logout), multi_portal_check.
  "make new ones"/"new retailers": start with create_retailer (Booking) before the login.
- App steps (empty_cart, book, check_cart, remove, sync, confirm, logout, search, filter, app_report, app_edit_size, ts_reopen, ts_live, ts_submit, ts_refresh, ts_deactivate, ts_otp, ts_pack, ts_bookall, ts_p20) need the app logged in:
  put login before the first of them. A test made only of portal steps needs no login or logout.
- Put empty_cart right after the FIRST login whenever the test books anything (not after a later re-login - the point of
  a re-login is to see what the server kept). After create_retailer the cart is already empty, so skip empty_cart then.
- Portal steps can go anywhere, in the order the user says (e.g. create_retailer, then login, book, logout, then report).
- Never invent retailer codes. If the user refers to "the new retailer", leave to/retailer as "" (the current retailer).
- After booking or removing, add check_cart before the next sync/confirm/logout.
- confirm already logs out, so never add logout after it. If the app is still logged in at the end, end with logout.
- If the user asks for something these blocks cannot do (for example editing products,
  OTP login, packing slips, stock checks, specific option codes, prices/discounts, deleting retailers), leave it out
  and say so in "reply".
- If what the user mainly wants can't be done (e.g. only an unsupported brand), ask ONE short question
  instead of guessing a different test.
- If the request is too unclear to build, ask ONE short question in "reply" and return the current draft steps unchanged.
- If the user is changing an existing draft, start from the draft and change only what they asked.
- name: short, plain (max 60 chars). description: one plain sentence a non-technical person understands.
- reply: one or two friendly sentences saying what the test WILL do when it is run ("This test creates a new retailer, logs in
  and books ..."; never "I have created ..." - nothing has been run yet), how you read any unclear word
  (e.g. "I took 'save order' as confirming the order"), and anything left out.
- Bulk booking is the most common request ("book 200 options men with a new retailer", "use 50937 and book 100 options"):
  use the number the user gives, one book step per brand, and check_cart after the last book step.
Answer with JSON only: {"reply": string, "name": string, "description": string,
 "steps": [{"type": string, ...params}]}`;

async function listModels(key) {
  let r;
  try { r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(6000) }); }
  catch { return ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-2.0-flash"]; }
  if (!r.ok) return [];
  const j = await r.json();
  const names = (j.models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => !/image|tts|audio|live|embed|vision|aqa|learnlm|robotics|computer|veo|imagen|lyria|nano/i.test(n));
  // quick models first: lite, then flash; big "pro"/thinking models last (they can take 30s+)
  const score = (n) => (/lite/i.test(n) ? 0 : /flash/i.test(n) ? 1 : /gemma/i.test(n) ? 3 : 2)
    + (/pro|ultra|think|deep/i.test(n) ? 2 : 0) + (/preview|exp/i.test(n) ? 0.5 : 0);
  return names.sort((a, b) => score(a) - score(b));
}

async function generate(key, model, contents, ms) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(`${API}/models/${model}:generateContent`, {
      method: "POST", signal: ac.signal,
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents,
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
      }),
    });
    const text = await r.text();
    return { ok: r.ok, status: r.status, text };
  } catch (e) {
    return { ok: false, status: e?.name === "AbortError" ? "timeout" : "network error", text: "" };
  } finally { clearTimeout(timer); }
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: "Test builder chat is not set up" });
  let body = {};
  try { body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; } catch { /* empty */ }
  if (body.check) return res.status(200).json({ ok: true });

  const message = String(body.message || "").slice(0, 2000).trim();
  if (!message) return res.status(400).json({ error: "Type what the test should do" });
  const history = (Array.isArray(body.history) ? body.history : []).slice(-8)
    .filter((m) => m && typeof m.text === "string")
    .map((m) => ({ role: m.role === "model" ? "model" : "user", parts: [{ text: m.text.slice(0, 2000) }] }));
  const draft = body.draft && Array.isArray(body.draft.steps) && body.draft.steps.length
    ? `\n\nCurrent draft (change it as asked):\n${JSON.stringify({ name: body.draft.name, steps: body.draft.steps }).slice(0, 6000)}` : "";
  const contents = [...history, { role: "user", parts: [{ text: message + draft }] }];

  try {
    const started = Date.now();
    const listed = await listModels(key);
    const candidates = [...new Set([cachedModel, ...listed].filter(Boolean))].slice(0, 12);
    if (!candidates.length) return res.status(502).json({ error: "No Gemini model is available for this API key" });
    const tried = [];
    const BUDGET = 52000;   // Vercel stops the function at 60s
    for (const model of candidates) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const left = BUDGET - (Date.now() - started);
        if (left < 5000) break;
        const r = await generate(key, model, contents, Math.min(20000, left));
        if (r.ok) {
          let j = {}; try { j = JSON.parse(r.text); } catch { /* handled below */ }
          const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
          let out;
          try { out = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { tried.push(`${model}: answer was not JSON`); break; }
          cachedModel = model;
          console.log("test-builder ok", JSON.stringify({ model, ms: Date.now() - started, tried }));
          return res.status(200).json({
            reply: String(out.reply || "").slice(0, 600),
            name: String(out.name || "").slice(0, 80),
            description: String(out.description || "").slice(0, 300),
            steps: Array.isArray(out.steps) ? out.steps.slice(0, 60) : [],
            model,
          });
        }
        tried.push(`${model}: ${r.status}`);
        if (model === cachedModel) cachedModel = null;
        // busy/overloaded: wait a moment and try the same model once more; anything else: next model
        if ((r.status === 503 || r.status === 500) && attempt === 0) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        break;
      }
      if (BUDGET - (Date.now() - started) < 5000) break;
    }
    console.log("test-builder failed", JSON.stringify({ ms: Date.now() - started, tried }));
    const busy = tried.some((t) => /: (503|500|429|timeout)$/.test(t));
    return res.status(502).json({
      error: (busy ? "Gemini is busy right now - please try again in a minute" : "Gemini did not answer")
        + (tried.length ? ` (tried ${tried.slice(0, 4).join(", ")}${tried.length > 4 ? ", …" : ""})` : ""),
      tried: tried.slice(0, 12),
    });
  } catch (e) {
    return res.status(502).json({ error: "Couldn't reach Gemini: " + (e?.message || e) });
  }
};
