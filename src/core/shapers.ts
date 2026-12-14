import {
	arrayShape,
	booleanShape,
	literalShape,
	numberShape,
	objectShape,
	optionalShape,
	recordShape,
	stringShape,
	unionShape,
} from '@orkestrel/contract'
import {
	BRIEF_ACCESSES,
	BRIEF_COMPARISONS,
	BRIEF_LOCK_CONDITIONS,
	BRIEF_VERIFIERS,
	ID_PATTERN,
	SINGLE_LINE_PATTERN,
} from './constants.js'

/** Describes a single-line string of any length, mirroring `isText`. */
export const textShape = stringShape({ pattern: SINGLE_LINE_PATTERN })

/** Describes a non-empty single-line string, mirroring `isLine`. */
export const lineShape = stringShape({ min: 1, pattern: SINGLE_LINE_PATTERN })

/** Describes a single-token brief identifier, mirroring `isBriefId`. */
export const briefIdShape = stringShape({ min: 1, pattern: ID_PATTERN })

/** Describes a 16-character single-line digest string, mirroring `isBriefHash`. */
export const hashShape = stringShape({ min: 16, max: 16, pattern: SINGLE_LINE_PATTERN })

/** Describes one numeric threshold predicate, mirroring `isBriefClause`. */
export const clauseShape = objectShape({
	metric: lineShape,
	operator: literalShape(BRIEF_COMPARISONS),
	value: numberShape(),
})

/** Describes the closed immutable brief specification, mirroring `isBrief`. */
export const briefShape = objectShape({
	goal: lineShape,
	outcomes: arrayShape(
		objectShape({
			id: briefIdShape,
			text: lineShape,
			proof: optionalShape(
				objectShape({
					verifier: literalShape(BRIEF_VERIFIERS),
					text: lineShape,
					target: optionalShape(lineShape),
					clause: optionalShape(clauseShape),
					canary: optionalShape(briefIdShape),
				}),
			),
			optional: optionalShape(booleanShape()),
		}),
		{ min: 1 },
	),
	references: optionalShape(
		arrayShape(
			objectShape({
				target: lineShape,
				access: literalShape(BRIEF_ACCESSES),
				note: lineShape,
				name: optionalShape(lineShape),
				authoritative: optionalShape(booleanShape()),
			}),
		),
	),
	rules: optionalShape(arrayShape(lineShape)),
	givens: optionalShape(arrayShape(objectShape({ name: lineShape, value: lineShape }))),
	examples: optionalShape(
		arrayShape(
			objectShape({ input: stringShape(), output: stringShape(), note: optionalShape(lineShape) }),
		),
	),
	gaps: optionalShape(
		arrayShape(
			objectShape({
				id: briefIdShape,
				question: lineShape,
				candidates: optionalShape(arrayShape(lineShape)),
				assumption: optionalShape(lineShape),
			}),
		),
	),
	limits: optionalShape(
		arrayShape(
			objectShape({
				id: briefIdShape,
				text: lineShape,
				cap: optionalShape(numberShape({ min: 0 })),
				unit: optionalShape(lineShape),
				clauses: optionalShape(arrayShape(clauseShape)),
				lock: optionalShape(
					objectShape({ target: lineShape, condition: literalShape(BRIEF_LOCK_CONDITIONS) }),
				),
			}),
		),
	),
	context: optionalShape(stringShape()),
	output: optionalShape(stringShape()),
	parent: optionalShape(hashShape),
})

/** Describes any append-only progress entry, mirroring `isBriefEntry`. */
export const briefEntryShape = unionShape(
	objectShape({
		event: literalShape(['settle']),
		outcome: briefIdShape,
		met: booleanShape(),
		evidence: textShape,
		truncated: optionalShape(booleanShape()),
		artifact: optionalShape(lineShape),
		metrics: optionalShape(recordShape(numberShape())),
	}),
	objectShape({
		event: literalShape(['ask']),
		id: briefIdShape,
		question: lineShape,
		candidates: optionalShape(arrayShape(lineShape)),
	}),
	objectShape({ event: literalShape(['decide']), gap: briefIdShape, answer: lineShape }),
	objectShape({ event: literalShape(['note']), text: lineShape }),
	objectShape({
		event: literalShape(['spend']),
		limit: briefIdShape,
		amount: numberShape({ min: 0 }),
	}),
	objectShape({ event: literalShape(['trip']), limit: briefIdShape, evidence: lineShape }),
	objectShape({
		event: literalShape(['lock']),
		limit: briefIdShape,
		satisfied: booleanShape(),
		evidence: optionalShape(lineShape),
	}),
)

/** Describes a portable content-addressed brief record, mirroring `isBriefRecord`. */
export const briefRecordShape = objectShape({
	brief: briefShape,
	hash: hashShape,
	entries: arrayShape(briefEntryShape),
})
