Each item is a chunk that reaches green before the next. An item keeps its number for life: a closed
item leaves this file and its number is never reused, so a commit message citing an item by number
stays true.

- **1.** After the shared standing-proof observation mechanism lands in `@orkestrel/test`, adopt it in `tests/setup.ts` and `tests/src/core/shapers.test.ts`. Keep owned snapshot restoration, ready-state, gap, and parser behavior local.
- **2.** Converge `@orkestrel/scaffold`'s dispatch `brief.ts` template grammar onto `@orkestrel/brief`'s redesigned Markdown grammar when `@orkestrel/scaffold` opens its next dispatch-template wave (`DF-6` in `.orkestrel/brief/plan.md`).
