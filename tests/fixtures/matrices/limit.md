# Limit

What limit status and brief state result from `spend`, threshold `clauses`, `trip`, and `lock` entries inside `computeBriefStatus`?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the implementation.

## Axes

| column    | part      | from                                                             |
| --------- | --------- | ---------------------------------------------------------------- |
| event     | condition | Incoming limit-related event (`spend`, `settle`, `trip`, `lock`) |
| exceeded  | condition | Whether cumulative `spend` exceeds `limit.cap`                   |
| matched   | condition | Whether `settle.metrics` satisfies every `limit.clauses` entry   |
| satisfied | condition | Whether `lock.satisfied` is true on a lock event                 |
| prior     | condition | Whether the limit was already tripped before this entry          |
| limit     | outcome   | Resulting `LimitStatus` verdict (`ok`, `tripped`)                |
| standing  | outcome   | Derived `BriefStatus.state` (`stopped`, `active`)                |

### Limit evaluation

| id       | event  | exceeded | matched | satisfied | prior | limit   | standing | why                                                                                                              | state | today |
| -------- | ------ | -------- | ------- | --------- | ----- | ------- | -------- | ---------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| limit-1  | spend  | false    |         |           | false | ok      | active   | Keeps `limit` `ok` on `spend` when not `exceeded` and not `prior`.                                               | holds |       |
| limit-2  | spend  | true     |         |           |       | tripped | stopped  | Trips limit and enters `stopped` on `spend` whenever cumulative cost is `exceeded`.                              | holds |       |
| limit-3  | settle |          | true    |           |       | tripped | stopped  | Trips limit and enters `stopped` on `settle` when `matched` holds across observed metrics.                       | holds |       |
| limit-4  | settle |          | false   |           | false | ok      | active   | Keeps `limit` `ok` and `standing` `active` with an unmet outcome on `settle` when not `matched` and not `prior`. | holds |       |
| limit-5  | trip   |          |         |           |       | tripped | stopped  | Trips limit permanently on explicit `trip` event regardless of scalar counters.                                  | holds |       |
| limit-6  | lock   |          |         | true      | false | ok      | active   | Keeps `limit` `ok` on `lock` when `satisfied` is true and not `prior`.                                           | holds |       |
| limit-7  | lock   |          |         | false     |       | tripped | stopped  | Trips limit and enters `stopped` on `lock` when `satisfied` is false.                                            | holds |       |
| limit-8  | lock   |          |         | true      | true  | tripped | stopped  | Preserves `tripped` state permanently even if a later `lock` has `satisfied` when `prior` already holds.         | holds |       |
| limit-9  | spend  | false    |         |           | true  | tripped | stopped  | Preserves `tripped` state permanently on `spend` even when not `exceeded` if `prior` already holds.              | holds |       |
| limit-10 | settle |          | false   |           | true  | tripped | stopped  | Preserves `tripped` state permanently on `settle` even when not `matched` if `prior` already holds.              | holds |       |
