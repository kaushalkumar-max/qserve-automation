// The steps of the tradeshow tests: names and choices for the editor (tradeshow.js runs them, on the Real app only).
import { SHOWS, showOf } from "./show-steps.js";
const int = (min, max, def, label) => ({ type: "int", min, max, default: def, label });
const choice = (options, def, label) => ({ type: "choice", options, default: def, label });
const txt = (label, hint = "") => ({ type: "text", default: "", label, hint });

export const isTs = (type) => /^ts_/.test(type || "");
export const NET = ["Off", "On", "Weak (on and off)", "Slow", "Wifi without internet"];
export const TROUBLE = ["Internet is off", "Internet goes off while saving", "The answer gets lost", "Wifi without internet", "App is closed while saving", "App is closed after the success page", "Submit pressed 5 times", "Internet goes off after the first retailer"];
export const TS_BLOCKS = {
  ts_login: { label: "Tradeshow: log in with trouble", params: {
    moment: choice(["Products are loading", "Logging in"], "Products are loading", "while"), what: choice(["Internet goes off", "App is closed"], "Internet goes off", "what happens") } },
  ts_net: { label: "Tradeshow: the phone's internet", params: { state: choice(NET, "Off", "internet") } },
  ts_reopen: { label: "Tradeshow: close the app and open it again", params: { net: choice(["As it is", "Off", "On"], "As it is", "internet when it opens") } },
  ts_live: { label: "Tradeshow: Live Orders without logging out", params: { expect: choice(["Reaches the cart", "Stays as it was"], "Reaches the cart", "Live Orders"), minutes: int(1, 20, 7, "minutes at most") } },
  ts_submit: { label: "Tradeshow: Submit with trouble, then finish", params: { what: choice(TROUBLE, "Internet goes off while saving", "what happens") } },
  ts_refresh: { label: "Tradeshow: app menu > Refresh", params: {} },
  ts_phone: { label: "Tradeshow: take phone 1 / phone 2", params: { phone: choice(["Phone 1", "Phone 2"], "Phone 2", "phone") } },
  ts_same: { label: "Tradeshow: the server's cart after a new login", params: { expect: choice(["Both phones together", "What was submitted last", "What the app saved by itself"], "Both phones together", "must hold") } },
  ts_next: { label: "Tradeshow: next retailer on the same phone", params: {} },
  ts_clock: { label: "Tradeshow: the phone's clock is wrong", params: { hours: int(-72, 72, -24, "hours off (0 = right)") } },
  ts_deactivate: { label: "Tradeshow: portal deactivates options of the cart", params: { options: int(1, 10, 1, "options") } },
  ts_deact_check: { label: "Tradeshow: Live Orders after the deactivation", params: {} },
  ts_activate: { label: "Tradeshow: portal activates them again", params: {} },
  ts_setting: { label: "Tradeshow: client setting for this test (this phone only)", params: { setting: choice(["Confirm order with OTP", "Pack based buying", "P20 (Book All)"], "Confirm order with OTP", "setting"), on: choice(["On", "Off"], "On", "switch") } },
  ts_otp: { label: "Tradeshow: submit with the OTP page", params: { how: choice(["Wrong number first, then the numeric password", "Internet off on the OTP page"], "Wrong number first, then the numeric password", "how") } },
  ts_pack: { label: "Tradeshow: pack buying - book packs, check the pieces", params: { codes: txt("options (empty = brand Pack Test)", "PACK12-001, PACK12-002"), packs: int(1, 9, 2, "packs per size"), months: int(1, 6, 1, "offer months"), press: int(1, 5, 1, "times Save is pressed while other sizes are empty") } },
  ts_p20: { label: "Tradeshow: P20 product - only its picture opens, Book All books it", params: { style: txt("style name (empty = the first with P20 = True)", "P20 BEDSHEET"), pcs: int(1, 9, 1, "pcs per size"), sets: int(1, 5, 1, "sets") } },
  ts_play: { label: "Tradeshow: a whole situation (it makes its own retailers)", params: { id: choice(SHOWS.map((x) => x.id), SHOWS[0].id, "situation") } },
  ts_bookall: { label: "Tradeshow: Book All (P20)", params: { brand: { type: "brand", default: "Men", label: "brand" }, products: int(1, 20, 2, "products"), pcs: int(1, 9, 1, "pcs per size"), sets: int(1, 5, 1, "sets") } },
};
export function tsNames(b) {
  switch (b.type) {
    case "ts_play": return showOf(b.id)?.steps || [`Situation ${b.id}`];
    case "ts_login": return [`Log in - ${b.what.toLowerCase().replace(/^app/, "the app")} while ${b.moment === "Logging in" ? "it logs in" : "products are loading"}, then open the app again`];
    case "ts_net": return [{ "Off": "Internet goes off", "On": "Internet is back", "Weak (on and off)": "Weak wifi: internet on and off every few seconds", "Slow": "Slow internet: every answer takes 6 seconds longer", "Wifi without internet": "Wifi stays connected, but there is no internet" }[b.state] || `Internet: ${b.state}`];
    case "ts_reopen": return [`Close the app and open it again${b.net === "As it is" ? "" : ` with internet ${b.net.toLowerCase()}`}: login, catalogue and cart are still there`];
    case "ts_live": return [b.expect === "Reaches the cart" ? `Live Orders reaches the cart without logging out (at most ${b.minutes} min)` : `Live Orders stays as it was for ${b.minutes} min`];
    case "ts_submit": return [`Submit - ${b.what.toLowerCase().replace(/^app/, "the app").replace(/^wifi/, "wifi").replace(/^internet/, "internet")}, then finish it`, "App logs out after confirming"];
    case "ts_refresh": return ["App: menu > Refresh"];
    case "ts_phone": return [`Take ${b.phone.toLowerCase()} (same retailer)`];
    case "ts_same": return [b.expect === "Both phones together" ? "Log in again: the cart holds what both phones booked" : /by itself/.test(b.expect) ? "Log in: the cart holds what the app had saved by itself" : "Log in again: the cart holds what was submitted last"];
    case "ts_next": return ["Next retailer on the same phone: nothing of the last one is left"];
    case "ts_clock": return [b.hours ? `The phone's clock is ${Math.abs(b.hours)} hours ${b.hours < 0 ? "behind" : "ahead"}` : "The phone's clock is right again"];
    case "ts_deactivate": return [`Portal: deactivate ${b.options} option${b.options === 1 ? "" : "s"} of the cart during the show`];
    case "ts_deact_check": return ["Live Orders after the deactivation: the app's pieces, and is the deactivated option counted?"];
    case "ts_activate": return ["Portal: activate them again"];
    case "ts_setting": return [`Client Config "${b.setting}" ${b.on.toLowerCase()} - on this phone only`];
    case "ts_p20": return [`P20 product${b.style ? ` ${b.style}` : ""}: an option opens only its picture, "Book All" books them all (${b.pcs} pc per size, ${b.sets} set)`];
    case "ts_otp": return [/^wrong/i.test(b.how) ? "SAVE > OTP page: a wrong number is refused, the numeric password saves the order" : "SAVE > OTP page without internet, then with internet", "App logs out after confirming"];
    case "ts_pack": return [`Pack buying: book ${b.codes || "2 options of Pack Test"} (2 sizes × ${b.packs} packs${b.months > 1 ? `, ${b.months} offer months` : ""}${b.press > 1 ? `, Save pressed ${b.press} times` : ""}) - packs and pieces are right`];
    case "ts_bookall": return [`P20: Book All on ${b.products} product${b.products === 1 ? "" : "s"} - ${b.brand} (${b.pcs} pc per size, ${b.sets} set)`];
    default: return [TS_BLOCKS[b.type]?.label || b.type];
  }
}
