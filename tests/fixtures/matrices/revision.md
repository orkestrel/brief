# Revision

What lineage link and entry carry-forward behavior does `reviseBrief` enforce across brief edits?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the implementation.

## Axes

| column      | part      | from                                                                                |
| ----------- | --------- | ----------------------------------------------------------------------------------- |
| hash        | condition | Whether `record.hash` matches 16-hex `HASH_PATTERN`                                 |
| edited      | condition | Whether the outcome, gap, or limit referenced by the entry was modified             |
| event       | condition | Prior entry event (`settle`, `decide`, `spend`, `trip`, `lock`, `note`, `ask`)      |
| linked      | outcome   | Whether revision succeeds linking `next.parent` to `record.hash` (`yes`, `refused`) |
| disposition | outcome   | Fate of the candidate entry in the revised record (`carried`, `dropped`, `refused`) |

### Revision lineage

| id         | hash  | edited | event                                     | linked  | disposition | why                                                                                                          | state | today |
| ---------- | ----- | ------ | ----------------------------------------- | ------- | ----------- | ------------------------------------------------------------------------------------------------------------ | ----- | ----- |
| revision-1 | false |        |                                           | refused | refused     | Throws `INVALID` and refuses revision when `hash` is false.                                                  | holds |       |
| revision-2 | true  | false  | settle \| decide \| spend \| trip \| lock | yes     | carried     | Preserves matching `settle`, `decide`, `spend`, `trip`, or `lock` `event` when `hash` and `edited` is false. | holds |       |
| revision-3 | true  | true   | settle \| decide \| spend \| trip \| lock | yes     | dropped     | Drops `settle`, `decide`, `spend`, `trip`, or `lock` `event` when `hash` and `edited` is true.               | holds |       |
| revision-4 | true  |        | note \| ask                               | yes     | dropped     | Drops transient `note` or `ask` `event` on revision even when `hash` holds.                                  | holds |       |
