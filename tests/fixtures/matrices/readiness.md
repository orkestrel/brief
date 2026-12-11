# Readiness

What readiness rule verdicts and emission outcome does the brief compilation gate produce from a draft brief's measures and borrowed reasoner verdict?

## Reading

Every row matches when all non-blank condition cells hold under the matrix evaluator. Blank condition cells accept any value. Outcomes use single positive scalars; `holds` means the rule matches the current implementation, `owed <unit>` marks planned behavior not yet implemented, and `out` marks retired rules.

## Axes

| column    | part      | from                                                      |
| --------- | --------- | --------------------------------------------------------- |
| blocking  | condition | `findBlockingGaps(brief).length`                          |
| outcomes  | condition | `brief.outcomes.length`                                   |
| required  | condition | `brief.outcomes.filter((entry) => entry.required).length` |
| proofs    | condition | `brief.proofs.length`                                     |
| overlaps  | condition | `findManifestOverlaps(brief).length`                      |
| ungranted | condition | `findUngrantedAuthority(brief).length`                    |
| sentences | condition | `countSentences(brief.directive.statement)`               |
| verdict   | condition | `BriefCompiler.gate(draft).conclusion` or `missing`       |
| emitted   | outcome   | `BriefCompiler.compile(input).brief !== undefined`        |
| specified | outcome   | `findUnmetRules(draft)` absence of `'specified'`          |
| aimed     | outcome   | `findUnmetRules(draft)` absence of `'aimed'`              |
| proven    | outcome   | `findUnmetRules(draft)` absence of `'proven'`             |
| disjoint  | outcome   | `findUnmetRules(draft)` absence of `'disjoint'`           |
| granted   | outcome   | `findUnmetRules(draft)` absence of `'granted'`            |
| single    | outcome   | `findUnmetRules(draft)` absence of `'single'`             |

### Emission

| id          | blocking | outcomes | required | proofs | overlaps | ungranted | sentences | verdict | emitted | why                                                                                                                                                              | state | today |
| ----------- | -------- | -------- | -------- | ------ | -------- | --------- | --------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ----- |
| readiness-1 | 0        | > 0      | > 0      | > 0    | 0        | 0         | 1         | met     | yes     | Emits a pinned brief only when zero blocking gaps, required outcomes, proofs, zero overlaps, zero ungranted authority, one sentence, and a met verdict all hold. | holds |       |
| readiness-2 | > 0      |          |          |        |          |           |           |         | blocked | Blocks emission whenever at least one blocking gap leaves an unresolved question.                                                                                | holds |       |
| readiness-3 |          | 0        |          |        |          |           |           |         | blocked | Blocks emission whenever no outcome defines what done means.                                                                                                     | holds |       |
| readiness-4 |          |          | 0        |        |          |           |           |         | blocked | Blocks emission whenever the required count is zero.                                                                                                             | holds |       |
| readiness-5 |          |          |          | 0      |          |           |           |         | blocked | Blocks emission whenever zero proofs name a verification command.                                                                                                | holds |       |
| readiness-6 |          |          |          |        | > 0      |           |           |         | blocked | Blocks emission whenever manifest partitions share an overlapping path.                                                                                          | holds |       |
| readiness-7 |          |          |          |        |          | > 0       |           |         | blocked | Blocks emission whenever an authority path lacks a manifest grant.                                                                                               | holds |       |
| readiness-8 |          |          |          |        |          |           | not 1     |         | blocked | Blocks emission whenever the directive statement holds zero or more than one sentence.                                                                           | holds |       |
| readiness-9 |          |          |          |        |          |           |           | not met | blocked | Blocks emission whenever the gate verdict is unmet, unread, or missing.                                                                                          | holds |       |

### Readiness Rules

| id           | blocking | outcomes | required | proofs | overlaps | ungranted | sentences | specified | aimed | proven | disjoint | granted | single | why                                                                            | state | today |
| ------------ | -------- | -------- | -------- | ------ | -------- | --------- | --------- | --------- | ----- | ------ | -------- | ------- | ------ | ------------------------------------------------------------------------------ | ----- | ----- |
| readiness-10 | 0        |          |          |        |          |           |           | met       |       |        |          |         |        | Satisfies `specified` when zero blocking gaps are present.                     | holds |       |
| readiness-11 | > 0      |          |          |        |          |           |           | unmet     |       |        |          |         |        | Fails `specified` when one or more blocking gaps remain.                       | holds |       |
| readiness-12 |          | > 0      | > 0      |        |          |           |           |           | met   |        |          |         |        | Satisfies `aimed` when at least one outcome is present and required.           | holds |       |
| readiness-13 |          | 0        |          |        |          |           |           |           | unmet |        |          |         |        | Fails `aimed` when zero outcomes are declared.                                 | holds |       |
| readiness-14 |          | > 0      | 0        |        |          |           |           |           | unmet |        |          |         |        | Fails `aimed` when outcomes exist but zero are marked required.                | holds |       |
| readiness-15 |          |          |          | > 0    |          |           |           |           |       | met    |          |         |        | Satisfies `proven` when at least one proof is declared.                        | holds |       |
| readiness-16 |          |          |          | 0      |          |           |           |           |       | unmet  |          |         |        | Fails `proven` when zero proofs are declared.                                  | holds |       |
| readiness-17 |          |          |          |        | 0        |           |           |           |       |        | met      |         |        | Satisfies `disjoint` when manifest partitions have zero overlaps.              | holds |       |
| readiness-18 |          |          |          |        | > 0      |           |           |           |       |        | unmet    |         |        | Fails `disjoint` when manifest partitions share one or more overlaps.          | holds |       |
| readiness-19 |          |          |          |        |          | 0         |           |           |       |        |          | met     |        | Satisfies `granted` when zero authority paths are ungranted.                   | holds |       |
| readiness-20 |          |          |          |        |          | > 0       |           |           |       |        |          | unmet   |        | Fails `granted` when one or more authority paths lack a manifest grant.        | holds |       |
| readiness-21 |          |          |          |        |          |           | 1         |           |       |        |          |         | met    | Satisfies `single` when the directive statement contains exactly one sentence. | holds |       |
| readiness-22 |          |          |          |        |          |           | not 1     |           |       |        |          |         | unmet  | Fails `single` when the directive statement is empty or multi-sentence.        | holds |       |
