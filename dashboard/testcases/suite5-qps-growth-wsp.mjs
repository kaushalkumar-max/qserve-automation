// QPS, Growth % and WSP reports on debug, each from a brand-new retailer (Mufti = "Collection"; set up 2026-12-11: Manage QPS levels, product master
// QPS Code + C1-C5, target file last-year sales for 1101/1102/1103/1105/100001). Prints SQL.
import { normalizeSteps, blockSteps } from "../sim.js";
const B = (category, options) => ({ type: "book", brand: "Collection", category, options, sizes: 2, pcs: 1, sets: 1 });
const NEW = { type: "create_retailer", rtype: "Booking" };            // named after the test, e.g. "Claude QPS Report Test"
const LY = (category, ly_qty) => ({ type: "set_last_year", brand: "Collection", category, ly_qty });   // value = qty × MRP, target = 1.5 ×
const cases = [
  { key: "t_report_qps", sort: 170, name: "QPS report · prize levels unlock as Mufti is booked",
    description: "From scratch: creates a new Booking retailer, uploads its last year's Mufti sales (T-Shirt 10, Jacket 20, Bottoms 8, Shirt 20) in the target file, logs in and books. QPS4 (T-Shirt, 10 / 40 units, +10%) shows 0 levels, 1 after 12 units, completed after 42. QPS3 (Jacket, 20 / 60, +15%) reaches 1 level with 24. QPS2 (Bottoms, ₹20,000, +10% on ₹15,992) completes with ₹23,988. QPS5 (Shirt, 30 units, +20% on 20) stays locked with 20. Each check also recomputes the level from the server's scheme, the target file and the cart. Ends with SAVE > sign > Submit > Logout.",
    steps: [NEW, LY("T-Shirt", 10), LY("Jacket", 20), LY("Bottoms", 8), LY("Shirt", 20), { type: "login" },
      { type: "qps_check", scheme: "QPS4", levels: 0 }, B("T-Shirt", 6), { type: "qps_check", scheme: "QPS4", levels: 1 },
      B("T-Shirt", 15), { type: "qps_check", scheme: "QPS4", levels: 2 },
      B("Jacket", 12), { type: "qps_check", scheme: "QPS3", levels: 1 },
      B("Bottoms", 6), { type: "qps_check", scheme: "QPS2", levels: 1 },
      B("Shirt", 10), { type: "qps_check", scheme: "QPS5", levels: 0 }, { type: "logout" }] },
  { key: "t_report_growth", sort: 172, name: "Growth % report · Mufti vs last year's sales",
    description: "From scratch: creates a new Booking retailer, uploads last year's Mufti sales (T-Shirt 10 pcs = ₹7,990, Jacket 20 pcs = ₹59,980) in the target file, logs in. Target vs Booking report: 12 T-Shirts (₹9,588) = +20.00%; 10 Jackets (₹29,990) = -50.00%; 20 T-Shirts (₹15,980) = +100.00%. Each check also verifies qty, amount and last-year value in the row. Ends with SAVE > sign > Submit > Logout.",
    steps: [NEW, LY("T-Shirt", 10), LY("Jacket", 20), { type: "login" },
      B("T-Shirt", 6), { type: "growth_check", brand: "Collection", category: "T-Shirt", expect: "20.00" },
      B("Jacket", 5), { type: "growth_check", brand: "Collection", category: "Jacket", expect: "-50.00" },
      B("T-Shirt", 4), { type: "growth_check", brand: "Collection", category: "T-Shirt", expect: "100.00" }, { type: "logout" }] },
  { key: "t_report_wsp", sort: 174, name: "WSP report · the retailer's price slot sets its WSP",
    description: "From scratch: creates a new Booking retailer (no slot = WSP 0), sets its Country to C1 in the retailer master (WSP 40% of MRP), books Mufti T-Shirts and Shirts, checks the WSP Wise report, submits and logs out. Then moves it to C5 (50% of MRP), logs in again, books again and checks the WSP changed. Each check: every row's WSP = this retailer's price, qty = cart, right % of MRP.",
    steps: [NEW, { type: "set_wsp_slot", slot: "C1" }, { type: "login" }, B("T-Shirt", 5), B("Shirt", 5),
      { type: "wsp_check", pct: 40 }, { type: "logout" },
      { type: "set_wsp_slot", slot: "C5" }, { type: "login" }, B("T-Shirt", 5), B("Shirt", 5),
      { type: "wsp_check", pct: 50 }, { type: "logout" }] },
];

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(steps.flatMap(blockSteps)))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
