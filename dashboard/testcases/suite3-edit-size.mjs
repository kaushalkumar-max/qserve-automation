// "Edit Size" from the Size Wise report (DetailedSizeReportPage). Prints SQL.
import { normalizeSteps, blockSteps } from "../sim.js";
const E = (o) => ({ type: "app_edit_size", report: "Size at Category", size: "", options: 0, value: 1, ...o });
const cases = [
  { key: "t_reports_edit_size", sort: 146, name: "Reports · Edit Size reaches cart and server",
    description: "Books Men in all sizes, edits the first size to 3 for every option and to 12 (Double Digit) for one option from the Size Wise report, then checks the cart, the portal and a re-login.",
    steps: [{ type: "login" }, { type: "empty_cart" }, { type: "book", brand: "Men", options: 3, sizes: 6, pcs: 1, sets: 2 }, { type: "check_cart" },
      E({ value: 3 }), { type: "check_cart" }, { type: "sync" }, { type: "portal_check" },
      E({ options: 1, value: 12 }), { type: "check_cart" }, { type: "logout" }, { type: "login" }, { type: "check_cart" },
      { type: "app_report", name: "Size at Category" }, { type: "logout" }] },
  { key: "t_reports_edit_size_zero", sort: 148, name: "Reports · Edit Size to 0 drops the size",
    description: "Edits a size to 0 for all options: the size must leave the report, the cart and the server (portal and re-login).",
    steps: [{ type: "login" }, { type: "empty_cart" }, { type: "book", brand: "Women", options: 2, sizes: 3, pcs: 2, sets: 1 }, { type: "check_cart" },
      E({ value: 0 }), { type: "check_cart" }, { type: "app_report", name: "Size at Category" }, { type: "sync" }, { type: "portal_check" },
      { type: "logout" }, { type: "login" }, { type: "check_cart" }, { type: "logout" }] },
  { key: "t_reports_edit_size_fit", sort: 150, name: "Reports · Edit Size at Fit, some options",
    description: "From Size Wise Report At Fit, edits one size to 100 (Triple Digit) for 2 options only; the other options must keep their ratio.",
    steps: [{ type: "login" }, { type: "empty_cart" }, { type: "book", brand: "Men", options: 4, sizes: 4, pcs: 1, sets: 1 }, { type: "check_cart" },
      E({ report: "Size at Fit", options: 2, value: 100 }), { type: "check_cart" }, { type: "app_report", name: "Size at Fit" },
      { type: "app_report", name: "Brand" }, { type: "logout" }, { type: "login" }, { type: "check_cart" }, { type: "logout" }] },
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(steps.flatMap(blockSteps)))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
