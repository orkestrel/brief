import type { StringShape } from '@orkestrel/contract'
import {
	arrayShape,
	auditFaultShape,
	booleanShape,
	integerShape,
	literalShape,
	objectShape,
	optionalShape,
	stringShape,
} from '@orkestrel/contract'
import {
	DIRECTIVE_DOMAINS,
	DIRECTIVE_OPERATIONS,
	OUTPUT_FORMATS,
	RISK_SEVERITIES,
	SINGLE_LINE_PATTERN,
} from './constants.js'

/** Describes a single-line string of any length, including empty — the shape mirror of `isText`. */
export const textShape: StringShape = stringShape({ pattern: SINGLE_LINE_PATTERN })

/** Describes a non-empty single-line string — the shape mirror of `isLine`. */
export const lineShape: StringShape = stringShape({ min: 1, pattern: SINGLE_LINE_PATTERN })

/**
 * Describes the `Directive` shape — closed operation and domain vocabularies plus a non-empty
 * statement.
 *
 * @remarks
 * `literalShape(DIRECTIVE_OPERATIONS)` and `literalShape(DIRECTIVE_DOMAINS)` compile the same tuples the
 * guards read, and `statement` carries `min: 1`.
 */
export const directiveShape = objectShape(
	{
		operation: literalShape(DIRECTIVE_OPERATIONS),
		domain: literalShape(DIRECTIVE_DOMAINS),
		statement: lineShape,
	},
	{ description: 'What the brief directs, in one imperative sentence.' },
)

/** Describes the `Reference` shape — a path and the note that justifies listing it. */
export const referenceShape = objectShape(
	{
		path: lineShape,
		note: lineShape,
	},
	{ description: 'One referenced path and why it is listed.' },
)

/**
 * Describes the `Manifest` shape — disjoint reference partitions.
 *
 * @remarks
 * Each partition is an `arrayShape(referenceShape)`; disjointness is `validateBrief`'s pass
 * rather than the shape's.
 */
export const manifestShape = objectShape(
	{
		read: arrayShape(referenceShape),
		edit: arrayShape(referenceShape),
		locked: arrayShape(referenceShape),
		forbidden: arrayShape(referenceShape),
	},
	{ description: 'The disjoint file partitions of a brief.' },
)

/**
 * Describes the `Outcome` shape — a one-based rank, the result text, and whether it gates done.
 *
 * @remarks
 * `rank` is an `integerShape({ min: 1 })`, so a zero or fractional rank is off-contract.
 */
export const outcomeShape = objectShape(
	{
		rank: integerShape({ min: 1 }),
		text: lineShape,
		required: booleanShape(),
	},
	{ description: 'One ranked outcome — a result, never a step.' },
)

/** Describes the `Given` shape — one categorized context fact. */
export const givenShape = objectShape(
	{
		category: lineShape,
		name: lineShape,
		value: textShape,
	},
	{ description: 'One context fact handed to the executor.' },
)

/** Describes the `Example` shape — one input to output exemplar. */
export const exampleShape = objectShape(
	{
		input: stringShape({ min: 1 }),
		output: stringShape({ min: 1 }),
		note: optionalShape(lineShape),
	},
	{ description: 'One input to output exemplar.' },
)

/** Describes the `Citation` shape — a name, a locator, and why the source is cited. */
export const citationShape = objectShape(
	{
		name: lineShape,
		url: lineShape,
		note: lineShape,
	},
	{ description: 'One external source; list order is the trust order.' },
)

/** Describes the `Gap` shape — an unknown, whether it blocks, and the candidates that would close it. */
export const gapShape = objectShape(
	{
		field: lineShape,
		question: lineShape,
		blocking: booleanShape(),
		candidates: optionalShape(arrayShape(lineShape)),
		fault: optionalShape(auditFaultShape()),
	},
	{ description: 'One unresolved decision; blocking means the gate fails closed.' },
)

/** Describes the `Risk` shape — a closed severity, the risk, and its mitigation. */
export const riskShape = objectShape(
	{
		severity: literalShape(RISK_SEVERITIES),
		text: lineShape,
		mitigation: lineShape,
	},
	{ description: 'One pre-empted risk and the mitigation that answers it.' },
)

/** Describes the `Output` shape — a closed format plus its optional refinements. */
export const outputShape = objectShape(
	{
		format: literalShape(OUTPUT_FORMATS),
		sections: optionalShape(arrayShape(lineShape)),
		include: optionalShape(arrayShape(lineShape)),
		exclude: optionalShape(arrayShape(lineShape)),
	},
	{ description: 'The closed shape of the deliverable.' },
)

/** Describes the `Proof` shape — the claim and the command that settles it. */
export const proofShape = objectShape(
	{
		text: lineShape,
		command: lineShape,
	},
	{ description: 'One mechanical, transcript-provable check.' },
)

/**
 * Describes the whole `Brief` shape, section shapes composed.
 *
 * @remarks
 * `trace` and `hash` are optional because `pinBrief` fills them; an unpinned draft is
 * on-contract without them.
 */
export const briefShape = objectShape(
	{
		directive: directiveShape,
		authority: arrayShape(referenceShape),
		manifest: manifestShape,
		outcomes: arrayShape(outcomeShape),
		rules: arrayShape(lineShape),
		invariants: arrayShape(lineShape),
		givens: arrayShape(givenShape),
		examples: arrayShape(exampleShape),
		assumptions: arrayShape(lineShape),
		citations: arrayShape(citationShape),
		gaps: arrayShape(gapShape),
		risks: arrayShape(riskShape),
		output: outputShape,
		proofs: arrayShape(proofShape),
		trace: optionalShape(lineShape),
		hash: optionalShape(lineShape),
	},
	{ description: 'The closed execution contract one agent can run with no interpretation left.' },
)
