// Reports tab test cases (the app's Reports rebuilt in the simulator). Prints SQL.
import { normalizeSteps, blockSteps } from "../sim.js";
const R = (name) => ({ type: "app_report", name });
const ALL = ["Core Products", "Brand", "Target vs Booking", "SubCategory", "Collection", "Offer Month", "Gender", "Fit", "Color",
  "MRP", "WSP", "Size at Category", "Size at Fit", "Mood", "Must Buys", "Fabric", "AdShoot", "Recommended", "QPS"];
const cases = [
  { key: "t_reports_all", sort: 140, name: "Reports · every report matches the cart",
    description: "Books Men and Women, then opens every report in the app's Reports tab and checks each one adds up to the cart (pieces and options).",
    steps: [{ type: "login" }, { type: "empty_cart" },
      { type: "book", brand: "Men", options: 3, sizes: 6, pcs: 2, sets: 2 }, { type: "book", brand: "Women", options: 2, sizes: 3, pcs: 1, sets: 1 },
      { type: "check_cart" }, ...ALL.map(R), { type: "logout" }] },
  { key: "t_reports_after_delete", sort: 142, name: "Reports · update after deleting options",
    description: "Books, checks the Brand and Size reports, deletes the Men options, and checks the reports drop them straight away.",
    steps: [{ type: "login" }, { type: "empty_cart" },
      { type: "book", brand: "Men", options: 2, sizes: 6, pcs: 1, sets: 1 }, { type: "book", brand: "Women", options: 2, sizes: 2, pcs: 2, sets: 1 },
      { type: "check_cart" }, R("Brand"), R("Size at Category"), { type: "remove", count: 0, brand: "Men" }, { type: "check_cart" },
      R("Brand"), R("Size at Category"), R("Gender"), { type: "logout" }] },
  { key: "t_reports_relogin", sort: 144, name: "Reports · same after re-login",
    description: "Books, logs out, logs back in and checks the reports are built from what the server gave back.",
    steps: [{ type: "login" }, { type: "empty_cart" }, { type: "book", brand: "Collection", options: 2, sizes: 4, pcs: 1, sets: 2 },
      { type: "check_cart" }, R("Brand"), { type: "logout" }, { type: "login" }, { type: "check_cart" }, R("Brand"), R("Offer Month"),
      R("Size at Fit"), { type: "logout" }] },
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  const names = steps.flatMap(blockSteps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(names))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
