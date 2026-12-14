import type { EmitterHooks } from '@orkestrel/emitter'
import type {
	Brief,
	BriefAccess,
	BriefClause,
	BriefComparison,
	BriefEntry,
	BriefErrorCode,
	BriefLockCondition,
	BriefRecord,
	BriefTrackerEventMap,
	BriefTrackerOptions,
	BriefVerifier,
	BriefWire,
	BriefWireDecision,
} from './types.js'
import {
	arrayOf,
	boundsOf,
	holds,
	INTRINSICS,
	isBoolean,
	isFiniteNumber,
	isFunction,
	isRecord,
	isString,
	literalOf,
	recordOf,
	stringOf,
	unionOf,
	whereOf,
} from '@orkestrel/contract'
import {
	BRIEF_ACCESSES,
	BRIEF_COMPARISONS,
	BRIEF_ERROR_CODES,
	BRIEF_LOCK_CONDITIONS,
	BRIEF_VERIFIERS,
	BRIEF_WIRE_DECISIONS,
	ID_PATTERN,
	SINGLE_LINE_PATTERN,
} from './constants.js'

/** Checks whether a value is a single-line string containing zero line breaks. */
export const isText: (value: unknown) => value is string = stringOf({
	pattern: SINGLE_LINE_PATTERN,
})

/** Checks whether a value is a non-empty single-line string containing zero line breaks. */
export const isLine: (value: unknown) => value is string = stringOf({
	min: 1,
	pattern: SINGLE_LINE_PATTERN,
})

/** Checks whether a value is a valid single-token brief identifier string. */
export const isBriefId: (value: unknown) => value is string = stringOf({
	min: 1,
	pattern: ID_PATTERN,
})

/** Checks whether a value is a 16-character single-line digest string. */
export const isBriefHash: (value: unknown) => value is string = stringOf({
	min: 16,
	max: 16,
	pattern: SINGLE_LINE_PATTERN,
})

/** Checks whether a value is a valid {@link BriefAccess} literal. */
export const isBriefAccess: (value: unknown) => value is BriefAccess = literalOf(BRIEF_ACCESSES)

/** Checks whether a value is a valid {@link BriefVerifier} literal. */
export const isBriefVerifier: (value: unknown) => value is BriefVerifier =
	literalOf(BRIEF_VERIFIERS)

/** Checks whether a value is a valid {@link BriefComparison} literal. */
export const isBriefComparison: (value: unknown) => value is BriefComparison =
	literalOf(BRIEF_COMPARISONS)

/** Checks whether a value is a valid {@link BriefLockCondition} literal. */
export const isBriefLockCondition: (value: unknown) => value is BriefLockCondition =
	literalOf(BRIEF_LOCK_CONDITIONS)

/** Checks whether a value is a valid {@link BriefErrorCode} literal. */
export const isBriefErrorCode: (value: unknown) => value is BriefErrorCode =
	literalOf(BRIEF_ERROR_CODES)

/** Checks whether a value is a valid {@link BriefWireDecision} literal. */
export const isBriefWireDecision: (value: unknown) => value is BriefWireDecision =
	literalOf(BRIEF_WIRE_DECISIONS)

/** Checks whether a value conforms to {@link BriefClause}. */
export const isBriefClause: (value: unknown) => value is BriefClause = recordOf({
	metric: isLine,
	operator: isBriefComparison,
	value: isFiniteNumber,
})

/** Checks whether a value conforms to the closed {@link Brief} specification contract. */
export const isBrief: (value: unknown) => value is Brief = recordOf(
	{
		goal: isLine,
		outcomes: whereOf(
			arrayOf(
				recordOf(
					{
						id: isBriefId,
						text: isLine,
						proof: recordOf(
							{
								verifier: isBriefVerifier,
								text: isLine,
								target: isLine,
								clause: isBriefClause,
								canary: isBriefId,
							},
							['target', 'clause', 'canary'],
						),
						optional: isBoolean,
					},
					['proof', 'optional'],
				),
			),
			(outcomes) => outcomes.length >= 1,
		),
		references: arrayOf(
			recordOf(
				{
					target: isLine,
					access: isBriefAccess,
					note: isLine,
					name: isLine,
					authoritative: isBoolean,
				},
				['name', 'authoritative'],
			),
		),
		rules: arrayOf(isLine),
		givens: arrayOf(recordOf({ name: isLine, value: isLine })),
		examples: arrayOf(recordOf({ input: isString, output: isString, note: isLine }, ['note'])),
		gaps: arrayOf(
			recordOf(
				{ id: isBriefId, question: isLine, candidates: arrayOf(isLine), assumption: isLine },
				['candidates', 'assumption'],
			),
		),
		limits: arrayOf(
			recordOf(
				{
					id: isBriefId,
					text: isLine,
					cap: boundsOf(0),
					unit: isLine,
					clauses: arrayOf(isBriefClause),
					lock: recordOf({ target: isLine, condition: isBriefLockCondition }),
				},
				['cap', 'unit', 'clauses', 'lock'],
			),
		),
		context: isString,
		output: isString,
		parent: isBriefHash,
	},
	['references', 'rules', 'givens', 'examples', 'gaps', 'limits', 'context', 'output', 'parent'],
)

/** Checks whether a value conforms to any {@link BriefEntry} union member. */
export const isBriefEntry: (value: unknown) => value is BriefEntry = unionOf(
	recordOf(
		{
			event: literalOf(['settle']),
			outcome: isBriefId,
			met: isBoolean,
			evidence: isText,
			truncated: isBoolean,
			artifact: isLine,
			metrics: (value: unknown): value is Readonly<Record<string, number>> =>
				holds(
					() =>
						isRecord(value) &&
						INTRINSICS.keys(value).every((key) =>
							isFiniteNumber(INTRINSICS.reflect.read(value, key)),
						),
				),
		},
		['truncated', 'artifact', 'metrics'],
	),
	recordOf(
		{ event: literalOf(['ask']), id: isBriefId, question: isLine, candidates: arrayOf(isLine) },
		['candidates'],
	),
	recordOf({ event: literalOf(['decide']), gap: isBriefId, answer: isLine }),
	recordOf({ event: literalOf(['note']), text: isLine }),
	recordOf({ event: literalOf(['spend']), limit: isBriefId, amount: boundsOf(0) }),
	recordOf({ event: literalOf(['trip']), limit: isBriefId, evidence: isLine }),
	recordOf(
		{ event: literalOf(['lock']), limit: isBriefId, satisfied: isBoolean, evidence: isLine },
		['evidence'],
	),
)

/** Checks whether a value conforms to {@link BriefRecord}. */
export const isBriefRecord: (value: unknown) => value is BriefRecord = recordOf({
	brief: isBrief,
	hash: isBriefHash,
	entries: arrayOf(isBriefEntry),
})

/** Checks whether a value conforms to {@link BriefWire}. */
export const isBriefWire: (value: unknown) => value is BriefWire = recordOf(
	{
		witnesses: arrayOf(
			unionOf(
				recordOf({
					witness: literalOf(['check']),
					field: isBriefId,
					left: isLine,
					right: isLine,
					relation: literalOf(['same', 'differ']),
				}),
				recordOf({ witness: literalOf(['readings']), field: isBriefId, values: arrayOf(isLine) }),
			),
		),
		record: isRecord,
		decision: isBriefWireDecision,
	},
	['record', 'decision'],
)

/** Checks whether a value conforms to {@link BriefTrackerOptions}. */
export const isBriefTrackerOptions: (value: unknown) => value is BriefTrackerOptions = recordOf(
	{
		entries: arrayOf(isBriefEntry),
		on: (value: unknown): value is EmitterHooks<BriefTrackerEventMap> => isRecord(value),
		error: isFunction,
	},
	true,
)
