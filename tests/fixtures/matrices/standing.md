# Standing

What derived `BriefState` does `computeBriefStatus` fold from limit trips, structural faults, open gaps, required outcomes, canaries, entries, and truncation flags?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the implementation.

## Axes

| column    | part      | from                                                                          |
| --------- | --------- | ----------------------------------------------------------------------------- |
| tripped   | condition | Whether any `LimitStatus.tripped` is `true`                                   |
| faults    | condition | `scanBrief(brief).length`                                                     |
| gaps      | condition | Count of `GapStatus` entries with `state` `'open'`                            |
| met       | condition | Whether every non-optional outcome recorded a non-truncated met               |
| canary    | condition | Whether every required outcome canary recorded `'met'`                        |
| entries   | condition | Whether at least one `BriefEntry` was appended                                |
| truncated | condition | Whether the settlement entry carries `truncated: true`                        |
| standing  | outcome   | Derived `BriefStatus.state` (`stopped`, `blocked`, `done`, `active`, `ready`) |

### State precedence

| id         | tripped | faults | gaps | met   | canary | entries | truncated | standing | why                                                                                                             | state | today |
| ---------- | ------- | ------ | ---- | ----- | ------ | ------- | --------- | -------- | --------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| standing-1 | true    |        |      |       |        |         |           | stopped  | Enters `stopped` whenever any limit is `tripped`, taking precedence over lower rules.                           | holds |       |
| standing-2 | false   | > 0    |      |       |        |         |           | blocked  | Enters `blocked` when not `tripped` and structural `faults` exceed zero.                                        | holds |       |
| standing-3 | false   | 0      | > 0  |       |        |         |           | blocked  | Enters `blocked` when not `tripped`, zero `faults`, and open `gaps` exceed zero.                                | holds |       |
| standing-4 | false   | 0      | 0    | true  | true   |         | false     | done     | Reaches `done` when not `tripped`, zero `faults`, zero `gaps`, `met`, `canary`, not `truncated`.                | holds |       |
| standing-5 | false   | 0      | 0    |       |        | true    | true      | active   | Stays `active` when not `tripped`, zero `faults`, zero `gaps`, `entries`, and settlement is `truncated`.        | holds |       |
| standing-6 | false   | 0      | 0    | true  | false  | true    | false     | active   | Stays `active` when not `tripped`, zero `faults`, zero `gaps`, `met`, not `canary`, not `truncated`, `entries`. | holds |       |
| standing-7 | false   | 0      | 0    | false |        | true    | false     | active   | Stays `active` when not `tripped`, zero `faults`, zero `gaps`, not `met`, not `truncated`, `entries`.           | holds |       |
| standing-8 | false   | 0      | 0    | false |        | false   | false     | ready    | Remains `ready` when not `tripped`, zero `faults`, zero `gaps`, not `met`, not `truncated`, and zero `entries`. | holds |       |
