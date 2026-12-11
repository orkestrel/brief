import {
	briefShape,
	createBriefCompiler,
	createBriefContract,
	directiveShape,
	exampleShape,
	givenShape,
	isBrief,
	isDirective,
	isExample,
	isGiven,
	isReference,
	parseBrief,
	referenceShape,
	snapshotBrief,
} from '@src/core'
import { createContract, seededRandom } from '@orkestrel/contract'
import { describe, expect, it } from 'vitest'
import {
	BRIEF_SECTION_CASES,
	buildReadyBrief,
	BRIEF_CONTRACT_CASES,
	buildReadyInput,
} from '../../setup.js'

describe('brief boundary', () => {
	it('validates definitions without coercion and preserves gap faults through JSON', () => {
		const contract = createBriefContract()
		const brief = buildReadyBrief({
			gaps: [
				{
					field: 'amount',
					question: 'What amount?',
					blocking: true,
					fault: { reason: 'missing', path: ['amount'], expected: 'number' },
				},
			],
		})
		expect(contract.is(brief)).toBe(true)
		expect(contract.is({ ...brief, gaps: [{ ...brief.gaps[0], blocking: 'false' }] })).toBe(false)
		expect(parseBrief(JSON.stringify(brief))).toEqual(brief)
		expect(
			contract.is({ ...brief, gaps: [{ ...brief.gaps[0], fault: { reason: 'missing' } }] }),
		).toBe(false)
	})
})

// Each row pairs the two independent mechanisms over one vocabulary — the hand-composed
// guard and the compiled shape — with values chosen so a divergence in either shows up.
const PAIRS = BRIEF_SECTION_CASES

// The single-line contract is the property `LINE_BREAK_PATTERN` and `SINGLE_LINE_PATTERN` exist to hold in
// lockstep, and no earlier row carries a line terminator — so the two derivations of that one
// character class were proven by nothing. One value per terminator, on both mechanisms.
const TERMINATORS: readonly string[] = ['\n', '\r', '\u2028', '\u2029']

// Only `Example.input`/`output` may span lines, and `Given.value` may be empty but not span
// them. Everything else in `PAIRS` is a single-line field, and every one is driven — testing
// two of them let a field silently drop from `isLine` to `isNonEmptyString`.
const MULTILINE: Readonly<Record<string, readonly string[]>> = { example: ['input', 'output'] }

// Every single-line field the following sweep must reach, in `PAIRS` order. `manifest` contributes
// none: its four members are arrays of references, and the reference row drives those fields.
//
// COVERAGE, stated because a conclusion inherits its instrument's scope and an unstated one
// reads as complete: the sweep walks the TOP-LEVEL string members of each row's `accepted`
// value. It therefore does not reach an optional member absent from `accepted`
// (`example.note`), a string inside a nested array (`gap.candidates`, `output.sections`),
// or a brief-level string list (`rules`, `invariants`, `assumptions`). Weakening only
// `gapShape.candidates` to a multiline string leaves this sweep green. Those fields are
// proved by their own row's guard tests, not here.
const SINGLE_LINE_FIELDS: readonly string[] = [
	'directive.operation',
	'directive.domain',
	'directive.statement',
	'reference.path',
	'reference.note',
	'outcome.text',
	'given.category',
	'given.name',
	'given.value',
	'citation.name',
	'citation.url',
	'citation.note',
	'gap.field',
	'gap.question',
	'risk.severity',
	'risk.text',
	'risk.mitigation',
	'output.format',
	'proof.text',
	'proof.command',
]

const TERMINATOR_CASES = TERMINATORS.map((terminator) => ({
	terminator,
	label: `U+${terminator.codePointAt(0)?.toString(16).padStart(4, '0')}`,
}))

describe('line terminators across both mechanisms', () => {
	it.for(TERMINATOR_CASES)(
		'refuses `$label` in every single-line field, on both mechanisms',
		({ terminator }) => {
			const driven: string[] = []
			for (const pair of PAIRS) {
				const compiled = createContract(pair.shape)
				const exempt = MULTILINE[pair.name] ?? []
				const entries = Object.entries(pair.accepted).filter(
					(entry): entry is [string, string] =>
						typeof entry[1] === 'string' && !exempt.includes(entry[0]),
				)
				for (const [key, value] of entries) {
					const forged = { ...pair.accepted, [key]: `${value}${terminator}forged` }
					driven.push(`${pair.name}.${key}`)
					expect({ field: `${pair.name}.${key}`, guard: pair.guard(forged) }).toStrictEqual({
						field: `${pair.name}.${key}`,
						guard: false,
					})
					expect({ field: `${pair.name}.${key}`, shape: compiled.is(forged) }).toStrictEqual({
						field: `${pair.name}.${key}`,
						shape: false,
					})
				}
			}
			// Membership, not a total. A count passes for any population that reaches it, so a
			// field dropping out of the sweep — a section losing a member, a row losing its
			// accepted value — would go unreported while the number still cleared its floor.
			expect(driven).toStrictEqual(SINGLE_LINE_FIELDS)
		},
	)

	it.for(TERMINATOR_CASES)(
		'accepts `$label` in an exemplar two code sides, on both mechanisms',
		({ terminator }) => {
			const spanning = { input: `a${terminator}b`, output: `c${terminator}d` }
			expect(isExample(spanning)).toBe(true)
			expect(createContract(exampleShape).is(spanning)).toBe(true)
		},
	)

	it('accepts the same values on both sides after the terminator is gone', () => {
		// The control: the earlier refusals must come from the terminator, not from the shape.
		const clean = { path: 'a b', note: 'the file under repair' }
		expect(isReference(clean)).toBe(true)
		expect(createContract(referenceShape).is(clean)).toBe(true)
	})

	it('agrees on an empty Given value, which is a line but not a non-empty one', () => {
		const empty = { category: 'extracted', name: 'count', value: '' }
		expect(isGiven(empty)).toBe(true)
		expect(createContract(givenShape).is(empty)).toBe(true)
		const broken = { category: 'extracted', name: 'count', value: '\n' }
		expect(isGiven(broken)).toBe(false)
		expect(createContract(givenShape).is(broken)).toBe(false)
	})
})

describe('shape and guard lockstep', () => {
	it('pairs every section shape with its guard', () => {
		expect(PAIRS.map((pair) => pair.name)).toStrictEqual([
			'directive',
			'reference',
			'manifest',
			'outcome',
			'given',
			'example',
			'citation',
			'gap',
			'risk',
			'output',
			'proof',
		])
	})

	it.for(PAIRS)('agrees between `$name` shape and its guard on the same values', (pair) => {
		const compiled = createContract(pair.shape)
		expect(compiled.is(pair.accepted)).toBe(pair.guard(pair.accepted))
		expect(compiled.is(pair.accepted)).toBe(true)
		expect(compiled.is(pair.refused)).toBe(pair.guard(pair.refused))
		expect(compiled.is(pair.refused)).toBe(false)
	})

	it.for(PAIRS)('compiles `$name` shape as an exact record', (pair) => {
		expect(createContract(pair.shape).is({ ...pair.accepted, surplus: 1 })).toBe(false)
	})

	// The control: a value the shape family accepts and the guard family must not, proving
	// the earlier comparison can report a disagreement rather than only ever agreeing.
	it('reports a disagreement when the two mechanisms are given different vocabularies', () => {
		const drifted = createContract(directiveShape)
		expect(drifted.is({ operation: 'refactor', domain: 'code', statement: 'x' })).toBe(true)
		expect(isDirective({ operation: 'refactor', domain: 'data', statement: 'x' })).toBe(true)
		expect(drifted.is({ operation: 'refactor', domain: 'ux', statement: 'x' })).toBe(false)
		expect(isDirective({ operation: 'refactor', domain: 'ux', statement: 'x' })).toBe(false)
	})
})

describe('briefShape', () => {
	it('agrees with isBrief on a real brief', () => {
		const contract = createBriefContract()
		const source = buildReadyBrief()
		expect(contract.is(source)).toBe(true)
		expect(isBrief(source)).toBe(true)
		expect(contract.is({ ...source, surplus: 1 })).toBe(isBrief({ ...source, surplus: 1 }))
	})

	it('emits a JSON Schema carrying the closed vocabularies', () => {
		const { schema } = createBriefContract()
		expect(schema.type).toBe('object')
		expect(Object.keys(schema.properties ?? {}).sort()).toStrictEqual([
			'assumptions',
			'authority',
			'citations',
			'directive',
			'examples',
			'gaps',
			'givens',
			'hash',
			'invariants',
			'manifest',
			'outcomes',
			'output',
			'proofs',
			'risks',
			'rules',
			'trace',
		])
		expect(schema.required).toContain('proofs')
		expect(schema.required).not.toContain('trace')
	})

	it('generates a reproducible brief both mechanisms accept', () => {
		const contract = createBriefContract()
		const first = contract.generate(seededRandom(42))
		const second = contract.generate(seededRandom(42))
		expect(first).toStrictEqual(second)
		expect(contract.is(first)).toBe(true)
		expect(isBrief(first)).toBe(true)
	})

	it('parses what it generated back to the same value', () => {
		const contract = createBriefContract()
		const generated = contract.generate(seededRandom(7))
		// The parser rebuilds an owned record, so the comparison is structural rather than
		// identical: `toStrictEqual` would fail on the prototype alone.
		expect(contract.parse(generated)).toEqual(generated)
		expect(contract.parse('not a brief')).toBeUndefined()
	})

	it('exposes briefShape as a composed object shape', () => {
		expect(briefShape.category).toBe('object')
		expect(Object.keys(briefShape.properties)).toContain('manifest')
	})
})

describe('standing guard contract table', () => {
	it.each(BRIEF_CONTRACT_CASES)(
		'`$name` accepts its canonical positive and refuses its negative control',
		(row) => {
			expect(row.wire.is(row.accepted)).toBe(true)
			expect(row.guard(row.accepted)).toBe(true)
			expect(row.wire.is(row.refused)).toBe(false)
			expect(row.guard(row.refused)).toBe(false)
		},
	)

	it.each(BRIEF_CONTRACT_CASES)(
		'`$name` generates admissions that imply the guard without discards',
		(row) => {
			const admissions = Array.from({ length: 100 }, (_, seed) => {
				const value = row.wire.generate(seededRandom(seed))
				return { seed, admitted: row.wire.is(value), guarded: row.guard(value) }
			})
			expect(admissions.filter((entry) => !entry.admitted)).toEqual([])
			expect(admissions.filter((entry) => !entry.guarded)).toEqual([])
		},
	)

	it('passes the contract and survives restoration when owned as a snapshot', () => {
		const snapshot = snapshotBrief(buildReadyBrief())
		expect(createBriefContract().is(snapshot)).toBe(true)
		expect(parseBrief(JSON.stringify(snapshot))).toEqual(snapshot)
	})

	it('retains gap fault discriminant hints from the contract', () => {
		const brief = buildReadyBrief({
			gaps: [
				{
					field: 'choice',
					question: 'Which choice?',
					blocking: true,
					fault: {
						reason: 'variant',
						path: ['choice'],
						variants: 2,
						key: 'category',
						expected: ['a', 'b'],
					},
				},
			],
		})
		expect(createBriefContract().is(brief)).toBe(true)
		expect(parseBrief(JSON.stringify(brief))).toEqual(brief)
	})

	it('keeps compilations independent across the reused default interpreter', () => {
		const compiler = createBriefCompiler()
		const interpreter = compiler.interpret
		try {
			const first = compiler.compile({ ...buildReadyInput(), text: 'Refactor three stores.' })
			const second = compiler.compile({ ...buildReadyInput(), text: 'Audit the barrel.' })
			expect(compiler.interpret).toBe(interpreter)
			expect(first.interpretation?.text).toBe('Refactor three stores.')
			expect(second.interpretation?.text).toBe('Audit the barrel.')
			expect(first.interpretation?.entities).toEqual([])
			expect(second.interpretation?.entities).toEqual([])
		} finally {
			compiler.destroy()
		}
	})
})
