// QPS, Growth % and WSP reports on debug (Mufti = "Collection"; set up 2026-12-11: Manage QPS levels, product master
// QPS Code + C1-C5, target file last-year sales for 1101/1102/1103/1105/100001). Prints SQL.
import { normalizeSteps, blockSteps } from "../sim.js";
const B = (category, options) => ({ type: "book", brand: "Collection", category, options, sizes: 2, pcs: 1, sets: 1 });
const cases = [
  { key: "t_report_qps", sort: 170, name: "QPS report · prize levels unlock as Mufti is booked (1101)",
    description: "As retailer 1101: QPS4 (T-Shirt, 10 / 40 units, +10% on last year's 10) shows 0 levels, then 1 after 12 units, then completed after 42. QPS3 (Jacket, 20 / 60, +15% on 20) reaches 1 level with 24. QPS2 (Bottoms, value ₹20,000, +10% on ₹15,992) completes with ₹23,988. QPS5 (Shirt, 30 units, +20% on 20) stays locked with 20. Every check also recomputes the level from the server's scheme, the target file and the cart. Ends with SAVE > sign > Submit > Logout.",
    steps: [{ type: "use_retailer", code: "1101" }, { type: "login" }, { type: "empty_cart" },
      { type: "qps_check", scheme: "QPS4", levels: 0 }, B("T-Shirt", 6), { type: "qps_check", scheme: "QPS4", levels: 1 },
      B("T-Shirt", 15), { type: "qps_check", scheme: "QPS4", levels: 2 },
      B("Jacket", 12), { type: "qps_check", scheme: "QPS3", levels: 1 },
      B("Bottoms", 6), { type: "qps_check", scheme: "QPS2", levels: 1 },
      B("Shirt", 10), { type: "qps_check", scheme: "QPS5", levels: 0 }, { type: "logout" }] },
  { key: "t_report_growth", sort: 172, name: "Growth % report · Mufti vs last year's sales (1101)",
    description: "As retailer 1101, Target vs Booking report: 12 T-Shirts (₹9,588 at MRP) vs last year ₹7,990 = +20.00%; 10 Jackets (₹29,990) vs ₹59,980 = -50.00%; 8 more T-Shirts (20 = ₹15,980) = +100.00%. Each check also verifies qty, amount and last-year value in the row. Ends with SAVE > sign > Submit > Logout.",
    steps: [{ type: "use_retailer", code: "1101" }, { type: "login" }, { type: "empty_cart" },
      B("T-Shirt", 6), { type: "growth_check", brand: "Collection", category: "T-Shirt", expect: "20.00" },
      B("Jacket", 5), { type: "growth_check", brand: "Collection", category: "Jacket", expect: "-50.00" },
      B("T-Shirt", 4), { type: "growth_check", brand: "Collection", category: "T-Shirt", expect: "100.00" }, { type: "logout" }] },
  { key: "t_report_wsp", sort: 174, name: "WSP report · each retailer gets its own price (1101 C1, 1105 C5)",
    description: "Books the same Mufti categories as 1101 (Country C1 = WSP 40% of MRP) and then 1105 (Country C5 = 50%). The WSP Wise report must show each retailer's own WSP for every row, qty matching the cart, and the right % of MRP. Each retailer ends with SAVE > sign > Submit > Logout.",
    steps: [{ type: "use_retailer", code: "1101" }, { type: "login" }, { type: "empty_cart" }, B("T-Shirt", 5), B("Shirt", 5),
      { type: "wsp_check", pct: 40 }, { type: "logout" },
      { type: "use_retailer", code: "1105" }, { type: "login" }, { type: "empty_cart" }, B("T-Shirt", 5), B("Shirt", 5),
      { type: "wsp_check", pct: 50 }, { type: "logout" }] },
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(steps.flatMap(blockSteps)))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
