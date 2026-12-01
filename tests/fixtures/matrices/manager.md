# Manager

What target state and operation result does `BriefManager` reach for every `(from, event, last)` combination across its registry lifecycle?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the transition matches the current implementation, `owed <unit>` marks planned behavior not yet implemented, and `out` marks retired transitions.

## Axes

| column | part      | from                                                                                                        |
| ------ | --------- | ----------------------------------------------------------------------------------------------------------- |
| from   | condition | `BriefManager` lifecycle state (`empty`, `populated`, `destroyed`)                                          |
| event  | condition | `BriefManager` operation (`addValid`, `addInvalid`, `removeMatch`, `removeAll`, `read`, `destroy`)          |
| last   | condition | Whether `removeMatch` targets the sole stored record                                                        |
| to     | outcome   | `BriefManager` lifecycle state after the operation                                                          |
| result | outcome   | Observable operation outcome (`stored`, `refused`, `removed`, `unchanged`, `answered`, `destroyed`, `noop`) |

### Registry Lifecycle

| id         | from      | event                                                      | last  | to        | result    | why                                                                                                | state | today |
| ---------- | --------- | ---------------------------------------------------------- | ----- | --------- | --------- | -------------------------------------------------------------------------------------------------- | ----- | ----- |
| manager-1  | empty     | addValid                                                   |       | populated | stored    | Accepting a valid brief from `empty` stores the first record and moves to `populated`.             | holds |       |
| manager-2  | empty     | addInvalid                                                 |       | empty     | refused   | Refusing an invalid or forged brief from `empty` throws `INVALID` and stays `empty`.               | holds |       |
| manager-3  | empty     | removeMatch                                                |       | empty     | unchanged | Removing by id from `empty` finds no record, returns false, and stays `empty`.                     | holds |       |
| manager-4  | empty     | removeAll                                                  |       | empty     | unchanged | Clearing from `empty` leaves zero records and stays `empty`.                                       | holds |       |
| manager-5  | empty     | read                                                       |       | empty     | answered  | Reading `has`, `brief`, or `briefs` from `empty` answers empty results and stays `empty`.          | holds |       |
| manager-6  | empty     | destroy                                                    |       | destroyed | destroyed | Destroying from `empty` marks `BriefManager` terminal and emits `destroy` once.                    | holds |       |
| manager-7  | populated | addValid                                                   |       | populated | stored    | Accepting a valid brief from `populated` stores or versions it and stays `populated`.              | holds |       |
| manager-8  | populated | addInvalid                                                 |       | populated | refused   | Refusing a colliding or invalid brief from `populated` throws `INVALID` and keeps records.         | holds |       |
| manager-9  | populated | removeMatch                                                | true  | empty     | removed   | Removing the `last` stored record from `populated` returns true and returns to `empty`.            | holds |       |
| manager-10 | populated | removeMatch                                                | false | populated | removed   | Removing one record while others remain (`last` is false) returns true and stays `populated`.      | holds |       |
| manager-11 | populated | removeAll                                                  |       | empty     | removed   | Clearing all records from `populated` deletes every entry and returns to `empty`.                  | holds |       |
| manager-12 | populated | read                                                       |       | populated | answered  | Reading `has`, `brief`, or `briefs` from `populated` answers frozen records and stays `populated`. | holds |       |
| manager-13 | populated | destroy                                                    |       | destroyed | destroyed | Destroying from `populated` clears every record and moves to terminal `destroyed`.                 | holds |       |
| manager-14 | destroyed | addValid \| addInvalid \| removeMatch \| removeAll \| read |       | destroyed | refused   | Calling any non-destroy operation once `destroyed` throws `DESTROYED` and stays terminal.          | holds |       |
| manager-15 | destroyed | destroy                                                    |       | destroyed | noop      | Calling `destroy` again once `destroyed` is an idempotent no-op and stays `destroyed`.             | holds |       |
