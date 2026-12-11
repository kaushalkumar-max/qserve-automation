// Multi-retailer booking (Add Retailers + multi_booking_size_modal.dart). Prints SQL.
import { normalizeSteps, blockSteps } from "../sim.js";
const cases = [
  { key: "t_multi_6_retailers", sort: 160, name: "Multi-retailer · 6 new retailers, 100 options together, logout",
    description: "Creates 6 new Booking retailers in the portal, logs in the first and adds the other 5 from Add Retailers, books 100 Men options for all 6 at once in the shared booking sheet (2 sizes × 1 pc, 1 set each), checks every retailer's total, submits (the app syncs and confirms all 6), taps Logout and times it, then checks Live Orders for all 6.",
    steps: [{ type: "create_retailer", rtype: "Booking" }, { type: "login" },
      ...Array(5).fill({ type: "add_retailer" }),
      { type: "multi_book", brand: "Men", options: 100, sizes: 2, pcs: 1, sets: 1 },
      { type: "multi_check" }, { type: "multi_confirm" }, { type: "multi_portal_check" }] },
];
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(steps.flatMap(blockSteps)))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
