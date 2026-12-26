// Whole situations at a tradeshow, each a test of its own: number, name, what it is about, and its steps. shows.js plays them on
// the Real app. Every test makes its own new retailers on the chosen portal, and what counts is what the portal has at the end.
const PORTAL = "Portal: the Excel and Live Orders of every retailer show what his cart showed", FOUR = "Log in with 4 new retailers on one phone", TWO = "Log in with 2 new retailers on one phone";
const ONE = "Log in as a new retailer", OUT = "Save, sign, Submit, Logout", RATIO = "S 1, M 2, L 3, XL 2", LEGS = "30: 2, 32: 3, 34: 1";
const W = (no, id, name, text, ...steps) => ({ no, id, name, text, steps });
export const SHOWS = [
  // ---------- several retailers on one phone ----------
  W(30, "sync_drop", "4 retailers: one drops, logout from another", "Four retailers book on one phone, the app has saved. One of them drops an option, then the order is submitted while another retailer is open. His dropped pieces must be gone on the portal.",
    FOUR, "Book 3 options, everyone his own pieces. The app saves by itself", "Retailer 3 drops one option, retailer 2 one size", `Open retailer 1. ${OUT}`, PORTAL),
  W(31, "sync_drop_last", "4 retailers: one drops, logout from the last", "The same, submitted while the retailer who logged in last is open.",
    FOUR, "Book 3 options, everyone his own pieces. The app saves by itself", "Retailer 3 drops one option, retailer 2 one size", `Open retailer 4, who logged in last. ${OUT}`, PORTAL),
  W(32, "sync_own", "Own quantity changed after the app has saved", "Two retailers on one phone, the app has saved. The first one changes his own pieces and submits himself. The portal must have his new pieces.",
    TWO, "Book 2 options for both. The app saves by itself", "Open retailer 1: he takes 5 instead of 1", OUT, PORTAL),
  W(33, "sync_between", "The app saves while another retailer is open", "The first retailer changes his pieces, the app saves by itself while he is open, then the order is submitted from the second one.",
    TWO, "Book 2 options for both. The app saves by itself", "Open retailer 1: he takes 5 instead of 1. The app saves by itself", `Open retailer 2. ${OUT}`, PORTAL),
  W(34, "sync_leaves", "One leaves with Save and Exit, the other goes on", "The second retailer is done and leaves with \"Save and Exit\" on his card. The first one goes on, changes his pieces and submits.",
    TWO, "Book 2 options for both. The app saves by itself", "Open retailer 1. Retailer 2 leaves: Save and Exit on his card", "Retailer 1 takes 5 instead of 1 and one option more", OUT, PORTAL),
  W(35, "sync_cart", "4 retailers: one deletes his whole cart", "One of four retailers deletes everything in his cart, the others keep theirs.",
    FOUR, "Book 3 options, everyone his own pieces. The app saves by itself", "Open retailer 2: he deletes everything in his cart", `Open retailer 4. ${OUT}`, PORTAL),
  W(36, "sync_own_phone", "One of them books on his own phone too", "Two retailers are on the tablet. The second one books an option on his own phone and submits it there. Then the same option is booked on the tablet for the first one only.",
    "Tablet: log in with 2 new retailers", "Retailer 2 books a shirt on his own phone, 5 pcs, and submits", "Tablet: the same shirt for retailer 1 only", `Tablet: open retailer 1. ${OUT}`, "Portal: retailer 2 still has his 5 pcs, retailer 1 has his own"),
  W(37, "sync_random", "4 retailers: 20 random changes", "Booking, dropping, deleting, changing the retailer and the app's own saves in a random order, for four retailers. The last retailer is open when the app saves and at Submit.",
    FOUR, "20 random changes", `Open retailer 4. ${OUT}`, PORTAL),
  W(48, "sync_first_phone", "One retailer on two phones: the first one submits last", "The retailer is logged in on two phones, for example the tablet of the stand and his own. He books a shirt on the second one and submits. Then he changes the same shirt on the first phone and submits there: what he did last must count.",
    "Phone 1 and phone 2: log in with the same new retailer", "Phone 2: book a shirt, 3 pcs, Submit, Logout", "Phone 1: the same shirt with 5 pcs and one shirt more, Submit, Logout", "Portal: the 5 pcs he submitted last, and the other shirt"),
  // ---------- Prefill Ratio ----------
  W(38, "prefill_search", "Shirts, trousers, shirts again", "Prefill Ratio fills in the last pieces of the same category. It must not mix up categories or brands, also when the next option has other sizes.",
    ONE, `Shirt 1: nothing is filled in. Book ${RATIO}`, `Trousers 1: nothing is filled in. Book ${LEGS}`, `Shirt 2 with other sizes: ${RATIO} are filled in. S becomes 5`, `Trousers 2: ${LEGS} are filled in`, "Shirt 3: S 5, M 2, L 3, XL 2 are filled in", "A top for women with the same size names: nothing is filled in", OUT, PORTAL),
  W(39, "prefill_scan", "Shirts, trousers, shirts by scan", "The same as test 38, every option opened with the scan button in the middle.",
    ONE, `Scan shirt 1: nothing is filled in. Book ${RATIO}`, `Scan trousers 1: nothing is filled in. Book ${LEGS}`, `Scan shirt 2 with other sizes: ${RATIO} are filled in. S becomes 5`, `Scan trousers 2: ${LEGS} are filled in`, "Scan shirt 3: S 5, M 2, L 3, XL 2 are filled in", "Scan a top for women with the same size names: nothing is filled in", OUT, PORTAL),
  W(40, "prefill_four", "4 retailers: everyone his own numbers", "With several retailers on the phone everyone must get his own last pieces, for shirts and for trousers.",
    FOUR, "Shirt 1 and trousers 1: everyone books his own sizes", "Shirt 2: everyone gets his own numbers", "Trousers 2: everyone gets his own numbers", `Open retailer 4. ${OUT}`, PORTAL),
  W(41, "prefill_switch", "Switched off and on, app closed and opened", "The switch \"Prefill Ratio\" in the menu, and what is left after the app was closed.",
    ONE, `Shirt 1: book ${RATIO}`, "Menu: Prefill Ratio off. Shirt 2: nothing is filled in", `Prefill Ratio on. Shirt 2: ${RATIO} are filled in`, `Close the app and open it again. Shirt 2: ${RATIO} are filled in`),
  W(42, "prefill_size_off", "One shirt has size M switched off", "A shirt in between has size M switched off. The next shirt has M again, and the retailer's M must be filled in there.",
    `${ONE}. In shirt 2 size M is switched off (this phone only)`, `Shirt 1: book ${RATIO}`, "Shirt 2: S 1, L 3, XL 2 are filled in, M stays empty. Add to cart", `Shirt 3 has M: ${RATIO} are filled in`),
  // ---------- scanning ----------
  W(43, "scan_cats", "Scan Multiple: shirts and trousers together", "Shirts and trousers are scanned one after the other and booked in one sheet. Every option must get only its own sizes.",
    ONE, "Scan Multiple: 2 shirts and trousers. In one sheet S 4, XL 1, 30: 2, 32: 5", "Cart: every option has only its own sizes", OUT, PORTAL),
  W(44, "scan_mix", "Scan Multiple, single scan and search in one order", "The three ways to book in one order, and an option that is scanned again.",
    ONE, "Scan Multiple: 3 shirts, S 2, M 1", "Scan trousers with the button in the middle: 30: 2, 32: 3", `Search another shirt: ${RATIO}`, "Scan a shirt of the first three again: S 2, M 1 are there. S becomes 6", OUT, PORTAL),
  W(45, "scan_four", "Single scan with 4 retailers, one drops", "With several retailers on the phone the scan button opens the sheet for all of them.",
    FOUR, "Scan a shirt and trousers: everyone his own pieces", "Scan the shirt again: retailer 2 drops it", `Open retailer 4. ${OUT}`, PORTAL),
  // ---------- submitted a second time ----------
  W(46, "again_more", "Next day 10 options more, submitted again", "The retailer submits today, comes back the next day, books 10 options more and submits again. The dump must have everything once.",
    `${ONE}, book 3 options`, `${OUT}. Portal: the 3 options`, "The next day he logs in again: his 3 options are in the cart", "Book 10 options more", OUT, "Portal: the Excel has all 13 options once, with their pieces", "Portal: Dump Downloads > Download Size Wise has them once too"),
  W(47, "again_changed", "Next day changed, deleted and added", "The next day he changes one option of his order, deletes another one, books 5 more and submits again.",
    `${ONE}, book 4 options`, `${OUT}. Portal: the 4 options`, "The next day he logs in again: his 4 options are in the cart", "Change one of them, delete one, book 5 options more", OUT, "Portal: the changed pieces, nothing of the deleted option, everything once"),
  // ---------- the app's own save, every 5 minutes ----------
  W(54, "save_sheet", "The app saves while a booked option is open", "The app saves by itself every 5 minutes. A shirt booked a moment ago is open again at that time, and then its pieces are changed. The new pieces must be in the cart and on the portal. Only a tablet or a phone shows this bug, the Real app in the browser does not have it.",
    ONE, "Book a shirt: S 2, M 2", "Open the shirt again and leave it open until the app has saved by itself (up to 5 minutes)", "S becomes 5, Add to cart", "Cart: the shirt has 7 pcs", OUT, PORTAL),
  W(55, "save_list", "The app saves while the list of the cart is open", "The app saves by itself every 5 minutes. The list of the cart is open at that time, and then an option that was booked a moment ago is deleted there. It must be gone from the cart and from the portal. Only a tablet or a phone shows this bug, the Real app in the browser does not have it.",
    ONE, `Book a shirt: S 2, M 2, and trousers: ${LEGS}`, "Cart: open the list of the shirts and leave it open until the app has saved by itself (up to 5 minutes)", "Delete the shirt with its bin", "Cart: only the trousers are left", OUT, PORTAL),
  W(57, "save_month", "The app saves while a booked option is open: another month", "The same, but this time the offer months are changed. The cart then shows the new pieces, so nobody notices when the portal keeps the old ones. Only a tablet or a phone shows this bug, the Real app in the browser does not have it.",
    ONE, "Book a shirt: S 2, M 2, first offer month", "Open the shirt again and leave it open until the app has saved by itself (up to 5 minutes)", "Second offer month: 2 sets more, Add to cart", "Cart: the shirt has 12 pcs", OUT, PORTAL),
  W(58, "save_two", "The app saves while an option is open for 2 retailers", "Two retailers on one tablet. The sheet for both is open while the app saves by itself, and then both numbers are changed. Only a tablet or a phone shows this bug, the Real app in the browser does not have it.",
    TWO, "Book a shirt for both: S 2, M 2 and S 3", "Open the shirt again and leave it open until the app has saved by itself (up to 5 minutes). Then type S 5 and S 6, Add to cart", "The cards show 7 and 6 pcs", OUT, PORTAL),
  // ---------- the catalogue with its photos ----------
  W(56, "browse_photos", "Looking through the catalogue with photos", "A retailer has booked a little, then he swipes quickly through a brand with photos and opens an option now and then. The app must stay open. The photos of the catalogue are very big, so this is a test for a tablet with little memory: in the browser it passes.",
    ONE, "Book 3 options", "Catalogue > Womens and Mens: swipe through each for up to 3 minutes, open an option now and then", "Cart: the 3 options are still there", OUT, PORTAL),
  W(59, "edit_left", "Edit Size, then Save and Exit: the other retailer's numbers", "Two retailers on one tablet. The first one changes a size with Edit Size in the size report and leaves with Save and Exit. The app keeps the sizes of an Edit Size for the option, not for the retailer: the other one must still see his own numbers.",
    TWO, "Book a shirt for both: S 2, M 2 and S 3", "Retailer 1: Size report > S > tick the shirt > Edit Size: 5", "Open retailer 2. Retailer 1 leaves with Save and Exit", "Retailer 2 opens the shirt: S 3, his own number", OUT, PORTAL),
];
// what a tablet can play as it is: nothing in them needs another internet, other settings, another clock or a second phone
const TABLET = new Set(["sync_drop", "sync_drop_last", "sync_own", "sync_between", "sync_leaves", "sync_cart", "sync_random", "prefill_search", "prefill_scan", "prefill_four", "prefill_switch", "scan_cats", "scan_mix", "scan_four", "save_sheet", "save_list", "browse_photos", "save_month", "save_two", "edit_left"]);
export const onTablet = (id) => TABLET.has(id);
export const showOf = (id) => SHOWS.find((x) => x.id === id) || null;
export const isPlay = (type) => type === "ts_play";
