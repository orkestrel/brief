# Tracker

What target lifecycle state and operation result does `BriefTracker` reach for every `(from, event)` transition?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the implementation.

## Axes

| column | part      | from                                                                                                          |
| ------ | --------- | ------------------------------------------------------------------------------------------------------------- |
| from   | condition | `BriefTracker` lifecycle state (`ready`, `active`, `done`, `stopped`, `destroyed`)                            |
| event  | condition | `BriefTracker` operation (`append`, `reject`, `settle`, `trip`, `read`, `snapshot`, `destroy`)                |
| to     | outcome   | `BriefTracker` lifecycle state after the operation                                                            |
| result | outcome   | Observable operation outcome (`accepted`, `refused`, `completed`, `stopped`, `answered`, `destroyed`, `noop`) |

### Tracker lifecycle

| id         | from      | event                                                  | to        | result    | why                                                                                     | state | today |
| ---------- | --------- | ------------------------------------------------------ | --------- | --------- | --------------------------------------------------------------------------------------- | ----- | ----- |
| tracker-1  | ready     | append                                                 | active    | accepted  | Moves `ready` tracker to `active` when `append` records first non-completing entry.     | holds |       |
| tracker-2  | ready     | reject                                                 | ready     | refused   | Refuses `reject` invalid entry on `ready` tracker and remains `ready`.                  | holds |       |
| tracker-3  | ready     | settle                                                 | done      | completed | Emits `complete` and transitions `ready` tracker directly to `done` on `settle`.        | holds |       |
| tracker-4  | ready     | trip                                                   | stopped   | stopped   | Emits `trip` and enters `stopped` when `trip` breaches a limit from `ready`.            | holds |       |
| tracker-5  | ready     | read \| snapshot                                       | ready     | answered  | Reads frozen entries, status, or `snapshot` from `ready` without changing state.        | holds |       |
| tracker-6  | ready     | destroy                                                | destroyed | destroyed | Clears entries, emits `destroy`, and moves `ready` tracker into terminal `destroyed`.   | holds |       |
| tracker-7  | active    | append                                                 | active    | accepted  | Admits a non-completing valid entry on `append` from `active` and stays `active`.       | holds |       |
| tracker-8  | active    | reject                                                 | active    | refused   | Throws `REFUSED` or `INVALID` on `reject` from `active` without mutating entries.       | holds |       |
| tracker-9  | active    | settle                                                 | done      | completed | Emits `complete` and enters `done` when `settle` completes all required outcomes.       | holds |       |
| tracker-10 | active    | trip                                                   | stopped   | stopped   | Emits `trip` and enters `stopped` when `trip` breaches a tracked limit from `active`.   | holds |       |
| tracker-11 | active    | read \| snapshot                                       | active    | answered  | Returns frozen `entries`, `status`, or `snapshot` from `active` without changing state. | holds |       |
| tracker-12 | active    | destroy                                                | destroyed | destroyed | Clears entries, emits `destroy`, and enters terminal `destroyed` from `active`.         | holds |       |
| tracker-13 | done      | append                                                 | done      | accepted  | Appends additional valid note or optional entries on `append` from `done`.              | holds |       |
| tracker-14 | done      | reject                                                 | done      | refused   | Refuses invalid entries on `reject` from `done` and stays `done`.                       | holds |       |
| tracker-15 | done      | settle                                                 | done      | completed | Re-emits completion on `settle` from `done` and stays `done`.                           | holds |       |
| tracker-16 | done      | trip                                                   | stopped   | stopped   | Enters `stopped` if `trip` breaches a limit from `done`.                                | holds |       |
| tracker-17 | done      | read \| snapshot                                       | done      | answered  | Reads status or `snapshot` safely from `done`.                                          | holds |       |
| tracker-18 | done      | destroy                                                | destroyed | destroyed | Tears down cleanly on `destroy` from `done` into `destroyed`.                           | holds |       |
| tracker-19 | stopped   | append                                                 | stopped   | accepted  | Accepts `note` entries (`append`) while `stopped` and stays `stopped`.                  | holds |       |
| tracker-20 | stopped   | reject \| settle \| trip                               | stopped   | refused   | Refuses `reject`, `settle`, and `trip` (`BRIEF_STOPPED`) from `stopped`.                | holds |       |
| tracker-21 | stopped   | read \| snapshot                                       | stopped   | answered  | Reads frozen entries, stopped status, or `snapshot` from `stopped`.                     | holds |       |
| tracker-22 | stopped   | destroy                                                | destroyed | destroyed | Tears down cleanly on `destroy` from `stopped` into `destroyed`.                        | holds |       |
| tracker-23 | destroyed | append \| reject \| settle \| trip \| read \| snapshot | destroyed | refused   | Throws `DESTROYED` on every non-destroy operation from terminal `destroyed`.            | holds |       |
| tracker-24 | destroyed | destroy                                                | destroyed | noop      | Treats repeat `destroy` from `destroyed` as an idempotent no-op.                        | holds |       |
