// Open Portal (post-venue booking) on debug, from a brand-new retailer. Prints SQL.
// Venue: book + Submit (status 1). ASM page: OPEN PORTAL + Agree (status 2). Next login is refused "order locked" ->
// the app logs in with Login_2, saves with UpdateWithRemarks and submits with ConfirmConfirmation (status 3).
import { normalizeSteps, blockSteps } from "../sim.js";
const NEW = { type: "create_retailer", rtype: "Booking" };            // named after the test, e.g. "Claude Open Portal Test"
const cases = [
  { key: "t_op_post_venue", sort: 180, name: "Open Portal · book after the venue and submit",
    description: "From scratch: creates a new Booking retailer, books 3 Men options at the venue, SAVE > sign > Submit > Logout (order confirmed at the venue). On the portal the ASM opens the order (Retailer Status > OPEN PORTAL > Agree) and the test checks it is Open for Post Venue Booking. The next login is refused \"order locked\", so the app logs in the Open Portal way (Login_2). It books 2 Women options post venue, SAVE > sign > Submit (UpdateWithRemarks, then ConfirmConfirmation) > Logout. Checks the order is Confirmed by Retailer Post Venue and every option booked post venue was submitted with the same pieces.",
    steps: [NEW, { type: "login" }, { type: "book", brand: "Men", options: 3, sizes: 2, pcs: 1, sets: 1 }, { type: "logout" },
      { type: "open_portal" }, { type: "op_check", expect: "Open" },
      { type: "login" }, { type: "op_check", expect: "Open" },
      { type: "book", brand: "Women", options: 2, sizes: 2, pcs: 1, sets: 1 }, { type: "check_cart" }, { type: "logout" },
      { type: "op_check", expect: "Submitted" }] },
];

const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
for (const c of cases) {
  const steps = normalizeSteps(c.steps);
  console.log(`insert into test_cases (key,name,description,platform,sort,custom,enabled,steps,step_names) values (${q(c.key)},${q(c.name)},${q(c.description)},'simulator',${c.sort},false,true,${q(JSON.stringify(steps))}::jsonb,${q(JSON.stringify(steps.flatMap(blockSteps)))}::jsonb) on conflict (key) do update set name=excluded.name,description=excluded.description,steps=excluded.steps,step_names=excluded.step_names,sort=excluded.sort,enabled=true;`);
}
