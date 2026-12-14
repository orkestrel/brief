# Wire

What admission verdict and fault code does `admitWire` produce for parsed small-model wires across truncation, abstention, verdicts, witnesses, contract checks, and numeric grounding?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the implementation.

## Axes

| column    | part      | from                                                                                                             |
| --------- | --------- | ---------------------------------------------------------------------------------------------------------------- |
| truncated | condition | `options.truncated` flag                                                                                         |
| decision  | condition | `wire.decision` (`met`, `unmet`, `abstain`, `missing`)                                                           |
| record    | condition | Parsed JSON line (`valid`, `abstain`, `invalid`, `ungrounded`, `empty`)                                          |
| witness   | condition | Whether all `Check:` and `Readings:` lines are grounded and consistent                                           |
| verdict   | outcome   | Returned `BriefWireAdmission.verdict` (`accepted`, `abstained`, `refused`)                                       |
| code      | outcome   | Primary fault code (`clear`, `TRUNCATED`, `WIRE_MALFORMED`, `WITNESS_INVALID`, `CONTRACT_REFUSED`, `UNGROUNDED`) |

### Wire admission

| id      | truncated | decision     | record                         | witness | verdict   | code             | why                                                                                        | state | today |
| ------- | --------- | ------------ | ------------------------------ | ------- | --------- | ---------------- | ------------------------------------------------------------------------------------------ | ----- | ----- |
| wire-1  | true      |              |                                |         | abstained | TRUNCATED        | Converts `truncated` completion to `abstained` with `TRUNCATED` gap fault.                 | holds |       |
| wire-2  | false     | abstain      | abstain                        |         | abstained | clear            | Accepts explicit `abstain` `decision` and `abstain` `record` cleanly.                      | holds |       |
| wire-3  | false     | abstain      | empty                          |         | abstained | clear            | Accepts standalone `abstain` `decision` even when `record` is `empty`.                     | holds |       |
| wire-4  | false     | abstain      | valid \| invalid \| ungrounded |         | refused   | WIRE_MALFORMED   | Refuses `abstain` `decision` contradicted by non-abstain `record`.                         | holds |       |
| wire-5  | false     | missing      |                                |         | refused   | WIRE_MALFORMED   | Refuses when `decision` is `missing`.                                                      | holds |       |
| wire-6  | false     | met \| unmet | empty \| abstain               |         | refused   | WIRE_MALFORMED   | Refuses `met` or `unmet` `decision` paired with `empty` or `abstain` `record`.             | holds |       |
| wire-7  | false     | met \| unmet | valid \| invalid \| ungrounded | false   | refused   | WITNESS_INVALID  | Refuses `met` or `unmet` `decision` across `record` candidates when `witness` is false.    | holds |       |
| wire-8  | false     | met \| unmet | invalid                        | true    | refused   | CONTRACT_REFUSED | Refuses `met` or `unmet` `decision` when `record` is `invalid` even if `witness`.          | holds |       |
| wire-9  | false     | met \| unmet | ungrounded                     | true    | refused   | UNGROUNDED       | Refuses `met` or `unmet` `decision` when `record` is `ungrounded` despite `witness`.       | holds |       |
| wire-10 | false     | met \| unmet | valid                          | true    | accepted  | clear            | Admits `met` or `unmet` `decision` only when not `truncated`, `valid` `record`, `witness`. | holds |       |
