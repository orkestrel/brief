import type { ContractInterface } from '@orkestrel/contract'
import type { LogicalDefinition, ReasonInterface } from '@orkestrel/reason'
import type { MatrixCase, MatrixSubject, RecorderInterface, StateScenario } from '@orkestrel/test'
import type {
	Brief,
	BriefEntry,
	BriefErrorCode,
	BriefState,
	BriefTrackerInterface,
	BriefWire,
	Outcome,
	Ticket,
} from '@src/core'
import { createContract, literalShape, numberShape, objectShape } from '@orkestrel/contract'
import {
	createAtom,
	createLogicalDefinition,
	createLogicalReasoner,
	createReason,
	createRule,
	scanConclusionValues,
} from '@orkestrel/reason'
import { captureError } from '@orkestrel/test'
import {
	admitWire,
	briefToHash,
	buildTicket,
	computeBriefStatus,
	createBriefTracker,
	isBriefError,
	parseWire,
	reviseBrief,
	scanBrief,
	scanEntry,
} from '@src/core'

/** Tracks live lifecycle state and mutable handle during `BriefTracker` matrix scenarios. */
export interface TrackerScenarioContext {
	readonly tracker: BriefTrackerInterface
}

/** Builds a clean minimal {@link Brief} with one verified required outcome. */
export function buildMinimalBrief(overrides?: Partial<Brief>): Brief {
	return {
		goal: 'Verify minimal specification',
		outcomes: [
			{
				id: 'o1',
				text: 'Check command exits zero',
				proof: { verifier: 'command', text: 'Run npm test', target: 'npm test' },
			},
		],
		...overrides,
	}
}

/** Builds a richly populated {@link Brief} exercising outcomes, references, rules, givens, examples, gaps, limits, context, and output. */
export function buildFullBrief(overrides?: Partial<Brief>): Brief {
	return {
		goal: 'Deliver deterministic brief package',
		outcomes: [
			{
				id: 'o1',
				text: 'Pass unit suite',
				proof: { verifier: 'command', text: 'Run tests', target: 'npm test', canary: 'c1' },
			},
			{
				id: 'c1',
				text: 'Confirm red control canary fails before fix',
				proof: {
					verifier: 'metric',
					text: 'Check error count',
					clause: { metric: 'errors', operator: 'equals', value: 0 },
				},
			},
			{ id: 'opt1', text: 'Summarize optional telemetry', optional: true },
		],
		references: [
			{ target: 'src/core/**', access: 'write', note: 'Primary source files', authoritative: true },
			{ target: 'package.json', access: 'read', note: 'Manifest bounds', name: 'manifest' },
			{ target: 'dist/**', access: 'deny', note: 'Generated output remains locked out' },
		],
		rules: ['Keep zero runtime dependencies outside contract and emitter.'],
		givens: [{ name: 'runtime', value: 'node-22' }],
		examples: [{ input: 'goal: A\n```nested```', output: 'ready', note: 'backtick safe' }],
		gaps: [
			{
				id: 'g1',
				question: 'Confirm release mode',
				candidates: ['rc', 'final'],
				assumption: 'final',
			},
		],
		limits: [
			{ id: 'turns', text: 'Cap worker turns', cap: 16, unit: 'turns' },
			{
				id: 'errCap',
				text: 'Abort when error count rises',
				clauses: [{ metric: 'errors', operator: 'above', value: 0 }],
			},
			{
				id: 'srcLock',
				text: 'Keep dist untouched',
				lock: { target: 'dist/**', condition: 'clean' },
			},
		],
		context: 'Deterministic benchmark runbook.',
		output: 'Markdown summary report',
		...overrides,
	}
}

/** Generates a deterministic seeded {@link Brief} covering Markdown escaping, fences, and optional sections. */
export function buildSeededBrief(seed: number): Brief {
	const mode = seed % 5
	const hasBackticks = seed % 3 === 0
	const baseOutcomes: Outcome[] = [
		{
			id: `out-${String(seed)}`,
			text: `Outcome ${String(seed)} verified cleanly`,
			proof: {
				verifier: mode === 0 ? 'command' : mode === 1 ? 'contract' : 'metric',
				text: `Proof ${String(seed)}`,
				...(mode === 2
					? { clause: { metric: 'loss', operator: 'atMost', value: (seed % 10) + 1 } }
					: {}),
				...(mode === 1 ? { target: `src/m${String(seed)}.ts` } : {}),
			},
		},
		...(seed % 2 === 0
			? [
					{
						id: `opt-${String(seed)}`,
						text: `Optional deliverable ${String(seed)}`,
						optional: true,
					},
				]
			: []),
	]
	return {
		goal: `Seeded brief objective ${String(seed)}`,
		outcomes: baseOutcomes,
		...(seed % 2 === 1
			? {
					references: [
						{
							target: `src/s${String(seed)}.ts`,
							access: 'write',
							note: `Edit target ${String(seed)}`,
							authoritative: true,
						},
						{
							target: `docs/d${String(seed)}.md`,
							access: 'read',
							note: `Read reference ${String(seed)}`,
						},
					],
				}
			: {}),
		...(seed % 3 === 1 ? { rules: [`Rule ${String(seed)} preserves purity`] } : {}),
		...(seed % 4 === 0
			? { givens: [{ name: `seed_${String(seed)}`, value: String(seed * 7) }] }
			: {}),
		...(seed % 4 === 1
			? {
					gaps: [
						{
							id: `gap_${String(seed)}`,
							question: `Resolve gap ${String(seed)}?`,
							assumption: 'default',
						},
					],
				}
			: {}),
		...(seed % 3 === 2
			? {
					limits: [
						{
							id: `limit_${String(seed)}`,
							text: `Cap ${String(seed)}`,
							cap: (seed % 8) + 2,
							unit: 'turns',
						},
					],
				}
			: {}),
		...(hasBackticks
			? {
					examples: [
						{ input: '```js\nconst x = 1\n```', output: `ok-${String(seed)}`, note: 'fence' },
					],
				}
			: {}),
		...(seed % 5 === 0 ? { context: `Context line 1 for ${String(seed)}\n\`\`\`trace\`\`\`` } : {}),
		...(seed % 5 === 1 || seed % 10 === 0 ? { output: `Line 1 ${String(seed)}\n\nLine 3` } : {}),
	}
}

/** Builds `count` deterministic valid `note` progress entries. */
export function buildLargeEntries(count: number): readonly BriefEntry[] {
	return Array.from({ length: count }, (_, i): BriefEntry => ({
		event: 'note',
		text: `Observation ${String(i)}`,
	}))
}

/** Captures a thrown failure cleanly and extracts its branded {@link BriefErrorCode} when present. */
export function captureBriefError(thunk: () => unknown): {
	readonly error: unknown
	readonly code: BriefErrorCode | undefined
} {
	const error = captureError(thunk)
	return { error, code: isBriefError(error) ? error.code : undefined }
}

/** Builds a minimal brief whose own `goal` accessor calls `recorder.handler()` if ever invoked. */
export function buildAccessorBrief(recorder: RecorderInterface<[]>): unknown {
	const source = { ...buildMinimalBrief() }
	Object.defineProperty(source, 'goal', {
		enumerable: true,
		configurable: true,
		get() {
			recorder.handler()
			return 'Verify minimal specification'
		},
	})
	return source
}

/** Builds a data-descriptor proxy around a minimal brief that throws if `goal` descriptor is read more than once. */
export function buildSingleReadBriefProxy(recorder: RecorderInterface<[]>): unknown {
	const source = buildMinimalBrief()
	return new Proxy(source, {
		getOwnPropertyDescriptor(target, prop) {
			if (prop === 'goal') {
				recorder.handler()
				if (recorder.count > 1) throw new Error('Multiple descriptor reads on foreign brief')
			}
			return Reflect.getOwnPropertyDescriptor(target, prop)
		},
	})
}

/** Builds a data-descriptor proxy around a note entry that throws if `text` descriptor is read more than once. */
export function buildSingleReadEntryProxy(recorder: RecorderInterface<[]>): unknown {
	return new Proxy(
		{ event: 'note', text: 'ok' },
		{
			getOwnPropertyDescriptor(target, prop) {
				if (prop === 'text') {
					recorder.handler()
					if (recorder.count > 1) throw new Error('Multiple descriptor reads on foreign entry')
				}
				return Reflect.getOwnPropertyDescriptor(target, prop)
			},
		},
	)
}

/** Builds a strict contract over wire test records `{ revenue: number; status: 'met' | 'unmet' }`. */
export function buildWireContract(): ContractInterface<{
	readonly revenue: number
	readonly status: 'met' | 'unmet'
}> {
	return createContract(
		objectShape({
			revenue: numberShape(),
			status: literalShape(['met', 'unmet']),
		}),
	)
}

/** Builds a strict ticket with sources matching both witness and numeric grounding cases. */
export function buildWireTicket(
	overrides?: Partial<{
		readonly schema: string
		readonly outcome: string
		readonly sources: readonly string[]
		readonly ceiling: number
	}>,
): Ticket {
	return buildTicket({
		schema: overrides?.schema ?? 'RevenueMatch',
		outcome: overrides?.outcome ?? 'o1',
		fields: ['revenue', 'status'],
		sources: overrides?.sources ?? [
			'Q3 revenue reported as 1200 dollars.',
			'Audited figure stands at 1200 dollars.',
		],
		ceiling: overrides?.ceiling ?? 768,
	})
}

/** Describes one source text with every number it holds, in order, each run of more than one reading as one entry of readings, and the values it refuses. */
export interface GroundingText {
	readonly text: string
	readonly held: ReadonlyArray<number | string | ReadonlyArray<ReadonlyArray<number | string>>>
	readonly refused: readonly unknown[]
}

/** Describes one value read against its sources with the expected fault messages. */
export interface GroundingValue {
	readonly name: string
	readonly sources: readonly string[]
	readonly value: unknown
	readonly messages: readonly string[]
}

/** Lists every written number form a grounding source can hold, frozen. */
export const GROUNDING_TEXTS: readonly GroundingText[] = Object.freeze([
	// Units
	{ text: 'depth: 701.6m', held: [701.6], refused: [6, 701, -701.6] },
	{ text: '42mm', held: [42], refused: [4] },
	{ text: '3kg', held: [3], refused: [-3] },
	{ text: '16GB', held: [16], refused: [1] },
	{ text: '5%', held: [5], refused: [0.05] },
	{ text: '10x', held: [10], refused: [1] },
	{ text: '3rd', held: [3], refused: [0.3] },
	{ text: '3e\u0300me', held: [3], refused: [-3] },
	{ text: '1,200e\u0300', held: [[[1200], [1, 200], [1.2]]], refused: [12] },
	{ text: '5000元', held: [5000], refused: [5] },
	{ text: '5кг', held: [5], refused: [-5] },
	{ text: '1,200m', held: [[[1200], [1, 200], [1.2]]], refused: [12] },
	{ text: '1920×1080', held: [1920, 1080], refused: [19201080] },
	{ text: '合计5000元', held: [5000], refused: [6000, 5] },
	{ text: '2026年12月24日', held: [2026, 12, 24], refused: [202612] },
	{ text: 'メニュー6000', held: [6000], refused: [6] },
	{ text: '人々5', held: [5], refused: [-5] },
	{ text: '\u0E17\u0E35\u0E485000', held: [5000], refused: [5] },
	{ text: '\u092E\u0947\u09025', held: [5], refused: [-5] },
	// Stated limit: a magnitude letter is a unit.
	{ text: '5k', held: [5], refused: [5000] },
	{ text: '$2.5M', held: [2.5], refused: [2500000, 5] },
	// Opaque runs
	{ text: '40m2', held: [], refused: [40, 2] },
	{ text: '1\u03012', held: [], refused: [1, 2, 12] },
	{ text: 'cafe\u03012', held: [], refused: [2] },
	{ text: 'a\u02B05', held: [], refused: [5] },
	{ text: '1h30m', held: [], refused: [1, 30] },
	{ text: '1920x1080', held: [], refused: [1920, 1080] },
	{ text: '2x4', held: [], refused: [2, 4] },
	{ text: 'A12', held: [], refused: [12] },
	{ text: 'x86', held: [], refused: [86] },
	{ text: 'v2', held: [], refused: [2] },
	{ text: 'H2O', held: [], refused: [2] },
	{ text: 'sha256', held: [], refused: [256] },
	{ text: 'mif_8497', held: [], refused: [8497] },
	{ text: '100_000', held: [], refused: [100000, 100, 0] },
	{ text: '0x1F', held: [], refused: [0, 1, 31] },
	{ text: 'area 1,200m2', held: [], refused: [1, 200, 1200] },
	{ text: '1,920x1,080', held: [], refused: [1, 80, 1920] },
	{ text: '-1,000m2', held: [], refused: [-1, 1, 0] },
	{ text: '1.234.567,89', held: [1234567.89], refused: [89, 1.234, 567] },
	{ text: '2e-5x9', held: [], refused: [2, -5, 9, 0.00002] },
	{ text: '2e-5.1', held: [], refused: [2, 1, 5.1] },
	{ text: '1,200e3', held: [[[1, 200000], [1200]]], refused: [1200000] },
	{
		text: '5,120,3,200e3',
		held: [
			[
				[5120, 3, 200000],
				[5, 120, 3, 200000],
			],
		],
		refused: [3200000],
	},
	{ text: 'true,1,200.5e-3m,clean', held: [1, 0.2005], refused: [1.2005, 1200.5] },
	{ text: '1.234e5', held: [123400], refused: [123400000] },
	{ text: '1.2.3', held: [], refused: [1, 1.2, 3, 2.3] },
	{ text: '192.168.0.1', held: [], refused: [192.168, 1] },
	{ text: '23.12.2026', held: [], refused: [23.12, 2026] },
	// Stated limit: a member such as `A12` directly before a comma and a digit hides its whole run.
	{ text: 'A12,500,9.5', held: [], refused: [12, 500, 9.5] },
	{ text: '12.5,A12', held: [12.5], refused: [12] },
	{ text: '\u578B\u53F7A12\uFF0C500\u53F0', held: [500], refused: [12] },
	// Currency codes
	{ text: 'USD5,200', held: [[[5200], [5, 200], [5.2]]], refused: [52] },
	{ text: 'Total USD5,200', held: [[[5200], [5, 200], [5.2]]], refused: [52] },
	{ text: 'USD-5,200', held: [[[5200], [5, 200], [5.2]]], refused: [-5200] },
	{ text: 'USD5000', held: [5000], refused: [500] },
	{ text: 'EUR89.50', held: [89.5], refused: [50] },
	{ text: 'EUR12,500', held: [[[12500], [12, 500], [12.5]]], refused: [125] },
	{ text: 'USD1 250 000', held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: 'usd5,200', held: [], refused: [5, 200, 5200] },
	{ text: 'ABC5,200', held: [], refused: [5, 200, 5200] },
	{ text: 'ABC1 000', held: [0], refused: [1, 1000] },
	{ text: 'AUSD5,200', held: [], refused: [5, 200, 5200] },
	{ text: 'ABC123', held: [], refused: [123] },
	{ text: 'INV1042', held: [], refused: [1042] },
	{ text: 'AED5,200', held: [[[5200], [5, 200], [5.2]]], refused: [52] },
	{ text: 'GPT4 128 000', held: [[[128], [128000]], 0], refused: [4, 4128000] },
	{ text: 'INV3 500 000', held: [[[500], [500000]], 0], refused: [3, 3500000] },
	{ text: '(INV 5.5)', held: [5.5], refused: [-5.5] },
	{ text: '(USD 5.5)', held: [[[5.5], [-5.5]]], refused: [55] },
	{ text: '(USD 500)', held: [[[500], [-500]]], refused: [50] },
	{ text: '(INV 500)', held: [500], refused: [-500] },
	{ text: '(usd 500)', held: [500], refused: [-500] },
	{ text: '-INV 5', held: [5], refused: [-5] },
	{ text: '-INV .5', held: [0.5], refused: [-0.5] },
	{ text: '3,USD1 250 000', held: [3, [[1], [1250000]], 250, 0], refused: [250000] },
	{ text: '.USD1 000', held: [[[1], [1000]], 0], refused: [0.1] },
	{ text: '5.USD1 000', held: [5, [[1], [1000]], 0], refused: [0.1] },
	{
		text: '-USD5,200',
		held: [[[-5200], [-5, 200], [-5.2], [5200], [5, 200], [5.2]]],
		refused: [52],
	},
	{ text: '(USD500)', held: [[[500], [-500]]], refused: [50] },
	// Stated limit: a word that is a currency code reads as the code.
	{ text: 'TOP10', held: [10], refused: [1] },
	{ text: 'COP26', held: [26], refused: [2] },
	{ text: 'ALL5', held: [5], refused: [-5] },
	// Opaque keys
	{ text: '2½', held: ['2½'], refused: [2, 2.5] },
	{ text: '½2', held: ['½2'], refused: [2, '½'] },
	{ text: '²5', held: ['²5'], refused: [5, 2] },
	{ text: '\u0663\u0664', held: ['\u0663\u0664'], refused: [34] },
	{ text: '40m²', held: ['40m²'], refused: [40, 2] },
	{ text: '2½kg', held: ['2½kg'], refused: ['2½', 2] },
	{ text: '10⁵', held: ['10⁵'], refused: [10, 5] },
	{ text: '10⁻⁵', held: ['10⁻⁵'], refused: [10, '10⁵'] },
	{ text: '10⁺⁵', held: ['10⁺⁵'], refused: [10, '10⁵'] },
	{ text: '500¹', held: ['500¹'], refused: [500] },
	{ text: '1e5½', held: ['1e5½'], refused: [1, 5, 100000] },
	{ text: 'Ca2⁺', held: ['Ca2⁺'], refused: [2] },
	// Stated limit: the sign of an opaque key is unverified.
	{ text: '-2½', held: ['2½'], refused: [2, -2] },
	// Exponents
	{ text: '1e3', held: [1000], refused: [1, 3] },
	{ text: '2.5E-3', held: [0.0025], refused: [2.5, -3] },
	{ text: '2e\u22125', held: [0.00002], refused: [2, 5] },
	{ text: '1e+21', held: [1e21], refused: [1, 21] },
	{ text: '1e', held: [1], refused: [0] },
	{ text: '1e-a', held: [1], refused: [-1] },
	{ text: '1e\u20115', held: [0.00001], refused: [1, 5, -5] },
	{ text: '1e--5', held: [1, [[-5], [5]]], refused: [0.00001] },
	{ text: 'ae-5', held: [5], refused: [-5] },
	{ text: 'size-5', held: [5], refused: [-5] },
	{ text: '1e-400', held: ['1e-400'], refused: [0, 1] },
	{ text: '1e400', held: ['1e400'], refused: [1, 5] },
	// Groups and lists
	{ text: '1,000', held: [[[1000], [1]]], refused: [0] },
	{ text: '12,345,678', held: [[[12345678], [12, 345, 678]]], refused: [12345, 345678] },
	{ text: '1,200.50', held: [[[1200.5], [1, 200.5]]], refused: [1.2] },
	{ text: '1,000, then', held: [[[1000], [1]]], refused: [0] },
	{
		text: '$1,000,$2,000',
		held: [
			[[1000], [1]],
			[[2000], [2]],
		],
		refused: [0],
	},
	{
		text: '$1,000,-$2,000',
		held: [
			[[1000], [1]],
			[[-2000], [-2]],
		],
		refused: [2000, 2],
	},
	{
		text: '$1,000,$-2,000',
		held: [
			[[1000], [1]],
			[[-2000], [-2]],
		],
		refused: [2000, 2],
	},
	{
		text: '1,000€,2,000€',
		held: [
			[[1000], [1]],
			[[2000], [2]],
		],
		refused: [0],
	},
	{
		text: '1,000,-2,000',
		held: [
			[[1000], [1]],
			[[-2000], [-2]],
		],
		refused: [0, 2000],
	},
	{ text: '5,120,-3,clean', held: [[[5120], [5, 120], [5.12]], -3], refused: [3] },
	{ text: '5,120,$3,clean', held: [[[5120], [5, 120], [5.12]], 3], refused: [512] },
	{ text: '5,120,.5,clean', held: [[[5120], [5, 120], [5.12]], 0.5], refused: [512] },
	{ text: '5,120,".5"', held: [[[5120], [5, 120], [5.12]], 0.5], refused: [[0.5, 0.5]] },
	{ text: '5,120,,x', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: '5,120,"-3"', held: [[[5120], [5, 120], [5.12]], -3], refused: [3] },
	{ text: '5,120,"",x', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: '"1,000,"; then', held: [[[1000], [1]]], refused: [0] },
	{ text: '“"1,000,"”', held: [[[1000], [1]]], refused: [0] },
	{ text: '5,120,"x"', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: '1,000,"x"', held: [[[1000], [1]]], refused: [0] },
	{ text: "1,000,'x'", held: [[[1000], [1]]], refused: [0] },
	{ text: '“1,000,” he said', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000," he said', held: [[[1000], [1]]], refused: [0] },
	{ text: '*"1,000,"* he said', held: [[[1000], [1]]], refused: [100] },
	{ text: "'1,000,'", held: [[[1000], [1]]], refused: [0] },
	{ text: '"\'1,000,\'"', held: [[[1000], [1]]], refused: [100] },
	{ text: '("1,000,")', held: [[[1000], [1]]], refused: [0] },
	{ text: '(1,000,)', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000,",x', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000,".', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000,": x', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000,"!', held: [[[1000], [1]]], refused: [0] },
	{ text: '"1,000,"?', held: [[[1000], [1]]], refused: [0] },
	{ text: '1,000,¹', held: [[[1000], [1]], '¹'], refused: [100] },
	{ text: '1,000,[3]', held: [[[1000], [1]], 3], refused: [0] },
	{ text: '5,120,"7"', held: [[[5120], [5, 120], [5.12]], 7], refused: [512] },
	{ text: '“1,000,”\u2014he', held: [[[1000], [1]]], refused: [0] },
	{ text: '(1,000,)x', held: [[[1000], [1]]], refused: [0] },
	{ text: '5,120,$,x', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: '5,120,', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: 'in 2025,5,000 units', held: [2025, 5000], refused: [5, 0] },
	{ text: 'in 2025,500,000 units', held: [2025, 500000], refused: [500, 0] },
	{ text: 'true,701.6,3.41,clean', held: [701.6, 3.41], refused: [6, 41] },
	{ text: '1,2,3', held: [1, 2, 3], refused: [123] },
	{
		text: '701.6,341,500',
		held: [
			[
				[701.6, 341500],
				[701.6, 341, 500],
			],
		],
		refused: [701],
	},
	{ text: '1,000,2', held: [1000, 2], refused: [1, 0] },
	{ text: '[1,000,2,000]', held: [1000, 2000], refused: [1, 0] },
	{ text: '1,000,200,000', held: [[[1000200000], [1000, 200000]]], refused: [200] },
	{ text: '[5,120,300]', held: [[[5120300], [5, 120, 300]]], refused: [5.12, 120300] },
	{ text: '1,00,000', held: [1, 0, 0], refused: [100000] },
	{ text: '1234,567', held: [[[1234, 567], [1234.567]]], refused: [1234567] },
	{ text: '1,2345', held: [[[1, 2345], [1.2345]]], refused: [12345] },
	{ text: '0,500', held: [[[0, 500], [0.5]]], refused: [5] },
	{ text: '0,123', held: [[[0, 123], [0.123]]], refused: [0.0123] },
	{ text: '1,5', held: [[[1, 5], [1.5]]], refused: [15] },
	{
		text: '1,5;2,5',
		held: [
			[[1, 5], [1.5]],
			[[2, 5], [2.5]],
		],
		refused: [[1.5, 1.5], 15],
	},
	{ text: '1,0', held: [[[1, 0], [1]]], refused: [[1, 1]] },
	{ text: '1.234,56', held: [[[1.234, 56], [1234.56]]], refused: [123456] },
	{ text: '1.234', held: [[[1.234], [1234]]], refused: [[1234, 1234]] },
	{ text: '1.234.567', held: [1234567], refused: [1.234] },
	{
		text: 'ready,depth,score,stage\ntrue,5,120,clean',
		held: [[[5120], [5, 120], [5.12]]],
		refused: [512],
	},
	{ text: 'true,5,120,clean', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: '5,120,clean', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: 'true,5,120', held: [[[5120], [5, 120], [5.12]]], refused: [512] },
	{ text: 'id,12,500,250', held: [[[12500250], [12, 500, 250]]], refused: [12500] },
	{ text: 'true,-5,120', held: [[[-5120], [-5, 120], [-5.12]]], refused: [5] },
	{ text: '5,-100,200', held: [5, [[-100200], [-100, 200], [-100.2]]], refused: [100] },
	{ text: '5,\u2212100,200', held: [5, [[-100200], [-100, 200], [-100.2]]], refused: [100] },
	{ text: '5,+100,200', held: [5, [[100200], [100, 200], [100.2]]], refused: [-100] },
	{ text: '5,120', held: [[[5120], [5, 120], [5.12]]], refused: [512, [5120, 5120]] },
	{ text: '$5,000', held: [[[5000], [5]]], refused: [0] },
	{ text: '12,050', held: [[[12050], [12.05]]], refused: [50] },
	// Signs
	{ text: 'depth: -5', held: [-5], refused: [5] },
	{ text: 'depth: \u22125', held: [-5], refused: [5] },
	{ text: '-$5,000', held: [[[-5000], [-5]]], refused: [5000] },
	{ text: '$-5', held: [-5], refused: [5] },
	{ text: '(-5)', held: [-5], refused: [5] },
	{ text: '"-5"', held: [-5], refused: [5] },
	{ text: 'x=-5;-6|-7', held: [-5, -6, -7], refused: [5, 6, 7] },
	{ text: '1,-5', held: [1, -5], refused: [5] },
	{ text: '+5', held: [5], refused: [-5] },
	{ text: '±5', held: [5], refused: [-5] },
	{ text: 'depth:-5', held: [-5], refused: [5] },
	{ text: 'depth: **-5**', held: [-5], refused: [5] },
	{ text: '<td>-5</td>', held: [-5], refused: [5] },
	{ text: '`-5`', held: [-5], refused: [5] },
	{ text: '~-5', held: [-5], refused: [5] },
	{ text: '2*-1', held: [2, [[-1], [1]]], refused: [-2] },
	{ text: '%-1', held: [-1], refused: [1] },
	{ text: '‰-2', held: [-2], refused: [2] },
	{ text: '°-3', held: [-3], refused: [3] },
	{ text: '′-4', held: [-4], refused: [4] },
	{ text: '″-5', held: [-5], refused: [5] },
	{ text: '..-6', held: [-6], refused: [6] },
	{ text: '5  $-6', held: [5, -6], refused: [6] },
	{ text: 'total $-5', held: [-5], refused: [5] },
	{ text: '--3', held: [[[-3], [3]]], refused: [30] },
	{ text: '\u2212-3', held: [[[-3], [3]]], refused: [30] },
	{ text: '\u2013-3', held: [[[-3], [3]]], refused: [30] },
	{ text: '\u221210\u2013\u22125', held: [-10, [[-5], [5]]], refused: [10] },
	{ text: '(a)-5', held: [5], refused: [-5] },
	{ text: '(5)%-10%', held: [5, 10], refused: [-10] },
	{ text: '1.-5. Mai', held: [1, 5], refused: [-5] },
	{ text: 'total--5000', held: [[[-5000], [5000]]], refused: [500] },
	{ text: '- 5', held: [5], refused: [-5] },
	{ text: '(500)', held: [500], refused: [-500] },
	{ text: 'INV-1042', held: [1042], refused: [-1042] },
	{ text: 'model-5', held: [5], refused: [-5] },
	{ text: '5-10', held: [5, 10], refused: [-10] },
	{ text: '5 -10', held: [5, -10], refused: [10] },
	{ text: '5%-10%', held: [5, 10], refused: [-10] },
	{ text: '5‰-10‰', held: [5, 10], refused: [-10] },
	{ text: '5°-10°', held: [5, 10], refused: [-10] },
	{ text: '5′-10′', held: [5, 10], refused: [-10] },
	{ text: '5″-10″', held: [5, 10], refused: [-10] },
	{ text: '5"-10"', held: [5, 10], refused: [-10] },
	{ text: '5\'-6"', held: [5, 6], refused: [-6] },
	{ text: '5€-10€', held: [5, 10], refused: [-10] },
	{ text: '5k€-10k€', held: [5, 10], refused: [-10] },
	{ text: '100€-US$110', held: [100, 110], refused: [-110] },
	{ text: "5'10''-6'2''", held: [5, 10, 6, 2], refused: [-6] },
	{ text: '5 €-10 €', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '5 %-10 %', held: [5, 10], refused: [-10] },
	{ text: '5\u00A0%-10\u00A0%', held: [5, 10], refused: [-10] },
	{ text: '5\u202F%-10\u202F%', held: [5, 10], refused: [-10] },
	{ text: '5 ‰-10 ‰', held: [5, 10], refused: [-10] },
	{ text: '5 % -10', held: [5, -10], refused: [10] },
	{ text: '5が-10', held: [5, 10], refused: [-10] },
	{ text: '5か\u3099-10', held: [5, 10], refused: [-10] },
	{ text: '5カ\u309B-10', held: [5, 10], refused: [-10] },
	{ text: '5人々-10', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '5元-10元', held: [5, 10], refused: [-10] },
	{ text: '3月-5月', held: [3, 5], refused: [-5] },
	{ text: '温度-5', held: [[[-5], [5]]], refused: [50] },
	{ text: '\u05D1-2025', held: [[[-2025], [2025]]], refused: [[2025, 2025]] },
	{ text: '코로나-19', held: [[[-19], [19]]], refused: [9] },
	{ text: '5℃-10℃', held: [5, 10], refused: [-10] },
	{ text: '50㎡-100㎡', held: [50, 100], refused: [-100] },
	{ text: '\uFF15\uFF05\uFF0D\uFF11\uFF10\uFF05', held: [5, 10], refused: [-10] },
	{ text: '5 元-10 元', held: [5, 10], refused: [-10] },
	{ text: '3 月-5 月', held: [3, 5], refused: [-5] },
	{ text: '5 °-10 °', held: [5, 10], refused: [-10] },
	{ text: 'depth: \u20115', held: [-5], refused: [5] },
	{ text: 'depth: \u20105', held: [-5], refused: [5] },
	{ text: 'depth: \uFE635', held: [-5], refused: [5] },
	{ text: '5\u201110', held: [5, 10], refused: [-10] },
	{ text: '2½-3', held: ['2½', 3], refused: [-3] },
	{ text: 'cafe\u0301-5', held: [5], refused: [-5] },
	{ text: 'a\u02B0-5', held: [5], refused: [-5] },
	{ text: 'a_-5', held: [5], refused: [-5] },
	{ text: '10⁻-5', held: ['10⁻', 5], refused: [-5] },
	{ text: '10⁺-5', held: ['10⁺', 5], refused: [-5] },
	{ text: '5公里-10公里', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '5\u110B\u116F\u11AB-10', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '5км-10км', held: [5, 10], refused: [-10] },
	{ text: '**5**-10', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '**5%**-10%', held: [5, [[-10], [10]]], refused: [-5] },
	{ text: '~~5~~-10', held: [5, [[-10], [10]]], refused: [-5] },
	// Stated limit: a minus after a closing tag reads as a sign alone.
	{ text: '<b>5</b>-10', held: [5, -10], refused: [10] },
	{ text: 'Q3 $-5,000', held: [[[-5000], [-5], [5000], [5]]], refused: [500] },
	{ text: 'US$-5,000', held: [[[-5000], [-5], [5000], [5]]], refused: [500] },
	{ text: 'Rs.-500', held: [[[-500], [500]]], refused: [50] },
	{ text: '-US$5,000', held: [[[-5000], [-5], [5000], [5]]], refused: [500] },
	{ text: '-USD 5,000', held: [[[-5000], [-5], [5000], [5]]], refused: [500] },
	{
		text: '-$ 1,200',
		held: [[[-1200], [-1, 200], [-1.2], [1200], [1, 200], [1.2]]],
		refused: [12],
	},
	{ text: 'depth: \u20135', held: [[[5], [-5]]], refused: [50] },
	// Stated limit: an em dash leaves the number unsigned.
	{ text: 'depth: \u20145', held: [5], refused: [-5] },
	{ text: '5 \u201310', held: [5, [[10], [-10]]], refused: [-5] },
	{ text: '5€\u201310€', held: [5, 10], refused: [-10] },
	{ text: '5 %\u201310 %', held: [5, 10], refused: [-10] },
	{ text: '3\u20135', held: [3, 5], refused: [-5] },
	{ text: 'the total\u20145000\u2014was paid', held: [5000], refused: [-5000] },
	// Parentheses
	{ text: '(5,000)', held: [[[5000], [5], [-5000], [-5]]], refused: [[5000, 5000]] },
	{ text: '(5,120)', held: [[[5120], [5, 120], [5.12], [-5120], [-5.12]]], refused: [-5] },
	{ text: '($500)', held: [[[500], [-500]]], refused: [50] },
	{ text: '(12.5%)', held: [[[12.5], [-12.5]]], refused: [125] },
	{ text: '(2026)', held: [2026], refused: [-2026] },
	{ text: '(1)', held: [1], refused: [-1] },
	{ text: '(12%)', held: [12], refused: [-12] },
	{ text: 'f(5)', held: [5], refused: [-5] },
	{ text: 'f(5,000)', held: [[[5000], [5]]], refused: [-5000] },
	// Dates and times
	{ text: '23-Dec-2026', held: [23, 2026], refused: [-2026] },
	{ text: '2026-12-23', held: [2026, 12, 23], refused: [-12] },
	{
		text: 'created 2026-12-23T11:40:00Z',
		held: [2026, 12, 23, 11, 40, 0],
		refused: [-23, -12],
	},
	{ text: '2026-12-23T11', held: [2026, 12], refused: [23, 11] },
	{ text: '2026-12-23t11:40:00', held: [2026, 12, 40, 0], refused: [23, 11] },
	{ text: '2026-12-23T114000Z', held: [2026, 12], refused: [23, 114000] },
	{ text: '40T12', held: [], refused: [40, 12] },
	{ text: '23T11:40', held: [40], refused: [23, 11] },
	{ text: '12-123T11:40', held: [12, 40], refused: [123, 11] },
	{ text: '11:40', held: [11, 40], refused: [11.4] },
	// Dots
	{ text: 'score: .5', held: [0.5], refused: [5] },
	{ text: '$.50', held: [0.5], refused: [50, 5] },
	{ text: '-.5', held: [-0.5], refused: [0.5, 5] },
	{ text: '-$.50', held: [-0.5], refused: [0.5, 50] },
	{ text: '.5,120', held: [0.5, 120], refused: [5, 0.512] },
	{ text: '.5.6', held: [], refused: [5.6, 0.5, 5] },
	{ text: '1..5', held: [1, 5], refused: [0.5] },
	{ text: '(.5)', held: [0.5], refused: [5] },
	{ text: 'score:.5', held: [0.5], refused: [5] },
	{ text: 'x=.5', held: [0.5], refused: [5] },
	{ text: 'true,.5,clean', held: [0.5], refused: [5] },
	{ text: 'x;.5', held: [0.5], refused: [5] },
	{ text: 'x|.5', held: [0.5], refused: [5] },
	{ text: '".5"', held: [0.5], refused: [5] },
	{ text: 'p<.05', held: [0.05], refused: [5] },
	{ text: '+.5', held: [0.5], refused: [5] },
	{ text: '~.5', held: [0.5], refused: [5] },
	{ text: '0-.5', held: [0, 0.5], refused: [5, -0.5] },
	{ text: 'a.5', held: [5], refused: [0.5] },
	{ text: 'f(x).5', held: [5], refused: [0.5] },
	{ text: 'No.5', held: [5], refused: [0.5] },
	{ text: 'Rs.500', held: [500], refused: [0.5] },
	{ text: '\u0E1E.\u0E28.2568', held: [[[2568], [0.2568]]], refused: [256] },
	{ text: '図.5', held: [[[5], [0.5]]], refused: [-5] },
	{ text: '2½.5', held: ['2½', 5], refused: [0.5] },
	{ text: 'cafe\u0301.5', held: [5], refused: [0.5] },
	{ text: 'a\u02B0.5', held: [5], refused: [0.5] },
	{ text: 'a_.5', held: [5], refused: [0.5] },
	{ text: '10⁻.5', held: ['10⁻', 5], refused: [0.5] },
	{ text: '10⁺.5', held: ['10⁺', 5], refused: [0.5] },
	{ text: 'It is 5.', held: [5], refused: [0.5] },
	{ text: '1/2', held: [1, 2], refused: [0.5] },
	// Exact digits
	{ text: '007', held: [7], refused: [0] },
	{ text: '$5,000 in all', held: [[[5000], [5]]], refused: [0] },
	{ text: '$89.50, paid', held: [89.5], refused: [[89.5, 89.5], 50] },
	{
		text: 'order: 12345678901234567890',
		held: ['12345678901234567890'],
		refused: ['12345678901234567891', 1.2345678901234567e19],
	},
	{ text: '9007199254740993', held: ['9007199254740993'], refused: [9007199254740992] },
	// Full-width forms
	{ text: '数量 １２０', held: [120], refused: [12] },
	{ text: '１2', held: [12], refused: [2] },
	{ text: '１，０００', held: [[[1000], [1]]], refused: [0] },
	{ text: '１，０００，然后', held: [[[1000], [1]]], refused: [0] },
	{ text: '共1,000，然后', held: [[[1000], [1]]], refused: [0] },
	{ text: '1\uFF0C０００', held: [1, 0], refused: [1000] },
	{ text: '5\uFF0C120', held: [5, 120], refused: [5120] },
	{ text: '5\uFF0C120,000', held: [5, [[120000], [120]]], refused: [5120] },
	{ text: '３．５', held: [3.5], refused: [5] },
	{ text: 'depth: \uFF0D\uFF15', held: [-5], refused: [5] },
	// Format characters
	{ text: '12\u200B34', held: [1234], refused: [12, 34] },
	{ text: '5\u00AD000', held: [5000], refused: [5, 0] },
	{ text: '\u2B06\uFE0F12%', held: [12], refused: [2] },
	{ text: '\u2B06\uFE0F-5', held: [-5], refused: [5] },
	{ text: '5\uFE0F\u20E3', held: [], refused: [5] },
	// Spaced blocks
	{ text: '1 250 000', held: [[[1], [1250000]], 250, 0], refused: [1250, [1250000, 1250000]] },
	{ text: '1\u00A0250\u00A0000', held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: '1\u2009250\u2009000', held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: '1\u202F250\u202F000', held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: "1'250'000", held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: '1\u2019250\u2019000', held: [[[1], [1250000]], 250, 0], refused: [1250] },
	{ text: '1 000', held: [[[1], [1000]], 0], refused: [10] },
	{ text: '1\u00A0000', held: [[[1], [1000]], 0], refused: [10] },
	{ text: '12\u2009345', held: [[[12], [12345]], 345], refused: [45] },
	{ text: '12\u202F345', held: [[[12], [12345]], 345], refused: [45] },
	{ text: '-1 000', held: [[[-1], [-1000]], 0], refused: [1000] },
	{ text: 'Q3 500 000', held: [[[500], [500000]], 0], refused: [3500000] },
	{
		text: 'Room 5 120,000 people',
		held: [
			[[5], [5120]],
			[[120000], [120]],
		],
		refused: [5120000],
	},
	{
		text: '2 500,50',
		held: [
			[[2], [2500.5]],
			[[500, 50], [500.5]],
		],
		refused: [250050],
	},
	{ text: "1 250'000", held: [1, 250, 0], refused: [1250000] },
	{ text: '007 120', held: [7, 120], refused: [7120] },
	{ text: '5 1200', held: [5, 1200], refused: [51200] },
	{ text: '5\u3000120', held: [5, 120], refused: [5120] },
	{ text: '1 000m2', held: [1], refused: [1000] },
	{ text: '5 120e3', held: [5, 120000], refused: [5120000] },
	// Stated limit: no space joins a fraction.
	{ text: '2 ½', held: [2, '½'], refused: ['2½', 2.5] },
	// Stated limit: a number broken across a line break reads as its parts.
	{ text: '1,000,\n000 units', held: [[[1000], [1]], 0], refused: [1000000] },
	{ text: '701.\n6', held: [701, 6], refused: [701.6] },
])

/** Lists the value forms the grounding check reads and the faults each one reports, frozen. */
export const GROUNDING_VALUES: readonly GroundingValue[] = Object.freeze([
	{ name: 'a unit', sources: ['40mm'], value: { size: '42mm' }, messages: ['42'] },
	{ name: 'a line break', sources: ['none'], value: { note: 'a\n5' }, messages: ['5'] },
	{ name: 'a quoted colon', sources: ['none'], value: { note: 'say "x": 5' }, messages: ['5'] },
	{ name: 'a vulgar fraction', sources: ['none'], value: { quantity: '2½' }, messages: ['2½'] },
	{ name: 'a fraction the source holds', sources: ['2½'], value: { quantity: '2½' }, messages: [] },
	{ name: 'a fraction cut short', sources: ['2'], value: { quantity: '2½' }, messages: ['2½'] },
	{ name: 'a fraction first', sources: ['none'], value: { quantity: '½2' }, messages: ['½2'] },
	{ name: 'a negative power', sources: ['none'], value: { mass: '10⁻⁵' }, messages: ['10⁻⁵'] },
	{ name: 'a positive power', sources: ['none'], value: { mass: '10⁺⁵' }, messages: ['10⁺⁵'] },
	{
		name: 'digits outside ASCII',
		sources: ['34'],
		value: { quantity: '\u0663\u0664' },
		messages: ['\u0663\u0664'],
	},
	{
		name: 'a number between letters without case',
		sources: ['合计5000元'],
		value: { note: '合计6000元' },
		messages: ['6000'],
	},
	{ name: 'a hyphen after a word', sources: ['none'], value: { code: 'size-6' }, messages: ['6'] },
	{
		name: 'full-width digits',
		sources: ['none'],
		value: { quantity: '１２０' },
		messages: ['120'],
	},
	{ name: 'a last backslash', sources: ['5'], value: ['a\\', 6], messages: ['6'] },
	{
		name: 'a class instance with a bigint field',
		sources: ['none'],
		value: new (class {
			readonly total = 5n
		})(),
		messages: ['Unencodable record'],
	},
	{
		name: 'a class instance that refers to itself',
		sources: ['none'],
		value: new (class {
			readonly self = this
		})(),
		messages: ['Unencodable record'],
	},
	{ name: 'array members', sources: ['value 1200'], value: [1, 200], messages: ['1', '200'] },
	{ name: 'a bare string', sources: ['none'], value: 'total \u22125', messages: ['\u22125'] },
	{
		name: 'two spellings of one number',
		sources: ['none'],
		value: { first: '1,200.50', second: 1200.5 },
		messages: ['1,200.50'],
	},
	{
		name: 'keys written against the canonical order',
		sources: ['none'],
		value: { second: '1,200', first: 1200 },
		messages: ['1200'],
	},
	{
		name: 'a repeated number',
		sources: ['value 12'],
		value: { first: 12, second: '12.0', third: 13 },
		messages: ['12', '13'],
	},
	{ name: 'a negative zero', sources: ['reads 0'], value: { depth: '-0' }, messages: [] },
	{ name: 'one number per source', sources: ['12', '12'], value: [12, 12], messages: [] },
	{
		name: 'a date before a time',
		sources: ['created 2026-12-23T11:40:00Z'],
		value: { date: '2026-12-23' },
		messages: [],
	},
	{ name: 'a currency code', sources: ['none'], value: { total: 'USD5,200' }, messages: ['5,200'] },
	{ name: 'a code of the source', sources: ['USD5,200'], value: [5200], messages: [] },
	{ name: 'a joined identifier', sources: ['INV1042'], value: [1042], messages: ['1042'] },
	{ name: 'letters of no currency', sources: ['ABC5,200'], value: [5200], messages: ['5200'] },
	{ name: 'a group', sources: ['5 and 120'], value: '5,120', messages: ['5,120'] },
	{ name: 'a copied group', sources: ['true,5,120,clean'], value: '5,120', messages: [] },
	{ name: 'a group of zeros', sources: ['total 1'], value: '1,000', messages: ['1,000'] },
	{
		name: 'spaced blocks',
		sources: ['3 lamps of 100 watt'],
		value: '3 100 watt lamps',
		messages: [],
	},
	{ name: 'a hyphen after 度', sources: ['温度5'], value: '温度-5', messages: ['-5'] },
	{
		name: 'a minus after a currency symbol',
		sources: ['US$5,000'],
		value: 'US$-5,000',
		messages: ['-5,000'],
	},
	{ name: 'dot groups', sources: ['none'], value: '1.234.567', messages: ['1,234,567'] },
	{ name: 'a repeated group', sources: ['5,120'], value: ['5,120', 5120], messages: ['5,120'] },
	{ name: 'a fraction of 3 digits', sources: ['1234'], value: 1.234, messages: ['1.234'] },
	{ name: 'every reading', sources: ['5,120'], value: [5120, 5, 120, 5.12], messages: [] },
	{ name: 'two decimal commas', sources: ['1,5;2,5'], value: [1.5, 2.5], messages: [] },
	{ name: 'a list and a dot', sources: ['5,120,".5"'], value: [5, 120, 0.5], messages: [] },
	{ name: 'a list and a price', sources: ['5,120,$3,clean'], value: [5, 120, 3], messages: [] },
	{ name: 'a list after a plus', sources: ['5,+100,200'], value: [5, 100, 200], messages: [] },
	{ name: 'a range in 公里', sources: ['5公里-10公里'], value: [5, 10], messages: [] },
	// Stated limit: a run that is no number is unverified.
	{ name: 'an identifier', sources: ['code A12'], value: { code: 'A13' }, messages: [] },
	{ name: 'a version', sources: ['1.2.3'], value: { version: '1.2.4' }, messages: [] },
	// Stated limit: a number written in words is unverified.
	{ name: 'a number in words', sources: ['none'], value: { count: 'five' }, messages: [] },
	// Stated limit: a number that is not finite claims nothing.
	{ name: 'an infinite number', sources: ['none'], value: { depth: Infinity }, messages: [] },
	// Stated limit: numbers in object keys are unverified.
	{ name: 'a field name', sources: ['reads 40'], value: { 'line 7': 40 }, messages: [] },
])

/** Builds every string of up to `length` characters from single-character `alphabet` members. */
export function buildTexts(alphabet: readonly string[], length: number): readonly string[] {
	if (length === 0) return ['']
	const shorter = buildTexts(alphabet, length - 1)
	const longest = shorter.filter((text) => text.length === length - 1)
	return [...shorter, ...longest.flatMap((text) => alphabet.map((member) => text + member))]
}

/** Measures how many times longer the fastest of 5 runs of `task` takes on `large` than on `small`. */
export function measureGrowth(
	task: (text: string) => unknown,
	small: string,
	large: string,
): number {
	const [base = 0, grown = 0] = [small, large].map((text) =>
		Math.min(
			...Array.from({ length: 5 }, () => {
				const start = performance.now()
				task(text)
				return performance.now() - start
			}),
		),
	)
	return grown / base
}

/** Maps prose terms in `standing.md` to condition columns. */
export const BRIEF_STANDING_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\btripped\\b', 'iu'), Object.freeze(['tripped'])],
	[new RegExp('\\bfaults\\b', 'iu'), Object.freeze(['faults'])],
	[new RegExp('\\bgaps\\b', 'iu'), Object.freeze(['gaps'])],
	[new RegExp('\\bmet\\b', 'iu'), Object.freeze(['met'])],
	[new RegExp('\\bcanary\\b', 'iu'), Object.freeze(['canary'])],
	[new RegExp('\\bentries\\b', 'iu'), Object.freeze(['entries'])],
	[new RegExp('\\btruncated\\b', 'iu'), Object.freeze(['truncated'])],
])

/** Maps prose terms in `limit.md` to condition columns. */
export const BRIEF_LIMIT_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\bspend\\b|\\bsettle\\b|\\btrip\\b|\\block\\b', 'iu'), Object.freeze(['event'])],
	[new RegExp('\\bexceeded\\b', 'iu'), Object.freeze(['exceeded'])],
	[new RegExp('\\bmatched\\b', 'iu'), Object.freeze(['matched'])],
	[new RegExp('\\bsatisfied\\b', 'iu'), Object.freeze(['satisfied'])],
	[new RegExp('\\bprior\\b', 'iu'), Object.freeze(['prior'])],
])

/** Maps prose terms in `admission.md` to condition columns. */
export const BRIEF_ADMISSION_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\bbrief\\b|\\bentry\\b', 'iu'), Object.freeze(['door'])],
	[new RegExp('\\bstopped\\b', 'iu'), Object.freeze(['stopped'])],
	[new RegExp('\\bevent\\b', 'iu'), Object.freeze(['event'])],
	[new RegExp('\\bdefect\\b', 'iu'), Object.freeze(['defect'])],
])

/** Maps prose terms in `revision.md` to condition columns. */
export const BRIEF_REVISION_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\bhash\\b', 'iu'), Object.freeze(['hash'])],
	[new RegExp('\\bedited\\b', 'iu'), Object.freeze(['edited'])],
	[new RegExp('\\bevent\\b', 'iu'), Object.freeze(['event'])],
])

/** Maps prose terms in `tracker.md` to condition columns. */
export const BRIEF_TRACKER_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[
		new RegExp('\\bready\\b|\\bactive\\b|\\bdone\\b|\\bstopped\\b|\\bdestroyed\\b', 'iu'),
		Object.freeze(['from']),
	],
	[
		new RegExp(
			'\\bappend\\b|\\breject\\b|\\bsettle\\b|\\btrip\\b|\\bread\\b|\\bsnapshot\\b|\\bdestroy\\b',
			'iu',
		),
		Object.freeze(['event']),
	],
])

/** Maps prose terms in `wire.md` to condition columns. */
export const BRIEF_WIRE_SPOKEN: ReadonlyArray<
	readonly [pattern: RegExp, fields: readonly string[]]
> = Object.freeze([
	[new RegExp('\\btruncated\\b', 'iu'), Object.freeze(['truncated'])],
	[new RegExp('\\bdecision\\b', 'iu'), Object.freeze(['decision'])],
	[new RegExp('\\brecord\\b', 'iu'), Object.freeze(['record'])],
	[new RegExp('\\bwitness\\b', 'iu'), Object.freeze(['witness'])],
])

/** Lists declared `BriefTracker` lifecycle states for transition matrix completeness checks. */
export const BRIEF_TRACKER_STATES: readonly string[] = Object.freeze([
	'ready',
	'active',
	'done',
	'stopped',
	'destroyed',
])

/** Lists declared `BriefTracker` operations for transition matrix completeness checks. */
export const BRIEF_TRACKER_EVENTS: readonly string[] = Object.freeze([
	'append',
	'reject',
	'settle',
	'trip',
	'read',
	'snapshot',
	'destroy',
])

/** Lists initial `BriefTracker` states. */
export const BRIEF_TRACKER_INITIAL: readonly string[] = Object.freeze(['ready'])

/** Lists terminal `BriefTracker` states. */
export const BRIEF_TRACKER_TERMINAL: readonly string[] = Object.freeze(['destroyed'])

/** Constructs real `computeBriefStatus` cases covering every row of `standing.md`. */
export function buildStandingCases(): readonly MatrixCase[] {
	const subjects: readonly MatrixSubject[] = [
		{ tripped: true, faults: 0, gaps: 0, met: true, canary: true, entries: true, truncated: false },
		{
			tripped: false,
			faults: 1,
			gaps: 0,
			met: false,
			canary: true,
			entries: false,
			truncated: false,
		},
		{
			tripped: false,
			faults: 0,
			gaps: 1,
			met: false,
			canary: true,
			entries: true,
			truncated: false,
		},
		{
			tripped: false,
			faults: 0,
			gaps: 0,
			met: true,
			canary: true,
			entries: true,
			truncated: false,
		},
		{ tripped: false, faults: 0, gaps: 0, met: true, canary: true, entries: true, truncated: true },
		{
			tripped: false,
			faults: 0,
			gaps: 0,
			met: true,
			canary: false,
			entries: true,
			truncated: false,
		},
		{
			tripped: false,
			faults: 0,
			gaps: 0,
			met: false,
			canary: true,
			entries: true,
			truncated: false,
		},
		{
			tripped: false,
			faults: 0,
			gaps: 0,
			met: false,
			canary: true,
			entries: false,
			truncated: false,
		},
	]
	return subjects.map((subject) => {
		const brief = buildFullBrief(
			subject.faults === 1
				? {
						outcomes: [{ id: 'o1', text: 'Missing proof outcome' }],
					}
				: undefined,
		)
		const entries: BriefEntry[] = []
		if (subject.gaps === 1) entries.push({ event: 'ask', id: 'ask-1', question: 'Needs answer' })
		if (subject.tripped === true)
			entries.push({ event: 'trip', limit: 'turns', evidence: 'limit tripped' })
		if (subject.met === true || subject.truncated === true) {
			entries.push({
				event: 'settle',
				outcome: 'o1',
				met: true,
				evidence: 'ok',
				...(subject.truncated === true ? { truncated: true } : {}),
			})
			if (subject.canary === true)
				entries.push({ event: 'settle', outcome: 'c1', met: true, evidence: 'canary ok' })
		} else if (subject.entries === true && subject.gaps === 0) {
			entries.push({ event: 'note', text: 'progress' })
		}
		const computed = computeBriefStatus(brief, entries)
		return { subject, observed: { standing: computed.state } }
	})
}

/** Constructs real limit evaluation cases covering every row of `limit.md`. */
export function buildLimitCases(): readonly MatrixCase[] {
	const subjects: readonly MatrixSubject[] = [
		{ event: 'spend', exceeded: false, prior: false },
		{ event: 'spend', exceeded: false, prior: true },
		{ event: 'spend', exceeded: true, prior: false },
		{ event: 'settle', matched: true, prior: false },
		{ event: 'settle', matched: false, prior: false },
		{ event: 'settle', matched: false, prior: true },
		{ event: 'trip', prior: false },
		{ event: 'lock', satisfied: true, prior: false },
		{ event: 'lock', satisfied: false, prior: false },
		{ event: 'lock', satisfied: true, prior: true },
	]
	return subjects.map((subject) => {
		const brief = buildFullBrief()
		const priorTarget =
			subject.event === 'lock' ? 'srcLock' : subject.event === 'settle' ? 'errCap' : 'turns'
		const entries: BriefEntry[] =
			subject.prior === true ? [{ event: 'trip', limit: priorTarget, evidence: 'prior' }] : []
		const incoming: BriefEntry =
			subject.event === 'spend'
				? { event: 'spend', limit: 'turns', amount: subject.exceeded === true ? 20 : 4 }
				: subject.event === 'settle'
					? {
							event: 'settle',
							outcome: 'o1',
							met: true,
							evidence: 'settled',
							metrics: { errors: subject.matched === true ? 2 : 0 },
						}
					: subject.event === 'trip'
						? { event: 'trip', limit: 'turns', evidence: 'manual trip' }
						: { event: 'lock', limit: 'srcLock', satisfied: subject.satisfied === true }
		const status = computeBriefStatus(brief, [...entries, incoming])
		const targetId =
			subject.event === 'spend' || subject.event === 'trip'
				? 'turns'
				: subject.event === 'settle'
					? 'errCap'
					: 'srcLock'
		const limitStatus = status.limits.find((l) => l.id === targetId)
		return {
			subject,
			observed: { limit: limitStatus?.tripped ? 'tripped' : 'ok', standing: status.state },
		}
	})
}

/** Constructs real `scanBrief` and `scanEntry` admission cases covering every row of `admission.md`. */
export function buildAdmissionCases(): readonly MatrixCase[] {
	const subjects: readonly MatrixSubject[] = [
		{ door: 'brief', defect: 'clear' },
		{ door: 'brief', defect: 'emptyGoal' },
		{ door: 'brief', defect: 'missingOutcome' },
		{ door: 'brief', defect: 'malformedBrief' },
		{ door: 'brief', defect: 'duplicateId' },
		{ door: 'brief', defect: 'missingProof' },
		{ door: 'brief', defect: 'unknownCanary' },
		{ door: 'brief', defect: 'duplicateTarget' },
		{ door: 'brief', defect: 'denyAuthority' },
		{ door: 'brief', defect: 'overlap' },
		{ door: 'brief', defect: 'invalidCap' },
		{ door: 'brief', defect: 'emptyClause' },
		{ door: 'brief', defect: 'emptyLock' },
		{ door: 'entry', stopped: true, event: 'note', defect: 'clear' },
		{ door: 'entry', stopped: true, event: 'settle', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'settle', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'ask', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'decide', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'note', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'spend', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'trip', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'lock', defect: 'clear' },
		{ door: 'entry', stopped: false, event: 'settle', defect: 'unknownOutcome' },
		{ door: 'entry', stopped: false, event: 'decide', defect: 'unknownGap' },
		{ door: 'entry', stopped: false, event: 'ask', defect: 'duplicateGap' },
		{ door: 'entry', stopped: false, event: 'spend', defect: 'unknownLimit' },
		{ door: 'entry', stopped: false, event: 'trip', defect: 'unknownLimit' },
		{ door: 'entry', stopped: false, event: 'lock', defect: 'unknownLimit' },
		{ door: 'entry', stopped: false, event: 'spend', defect: 'uncapped' },
		{ door: 'entry', stopped: false, event: 'lock', defect: 'missingLock' },
	]
	return subjects.map((subject) => {
		const briefOverrides: Partial<Brief> | undefined =
			subject.defect === 'emptyGoal'
				? { goal: '   ' }
				: subject.defect === 'missingOutcome'
					? { outcomes: [] }
					: subject.defect === 'malformedBrief'
						? { parent: 'bad' }
						: subject.defect === 'duplicateId'
							? {
									outcomes: [
										{ id: 'o1', text: 'One', proof: { verifier: 'manual', text: 'p1' } },
										{ id: 'o1', text: 'Two', proof: { verifier: 'manual', text: 'p2' } },
									],
								}
							: subject.defect === 'missingProof'
								? { outcomes: [{ id: 'o1', text: 'Missing' }] }
								: subject.defect === 'unknownCanary'
									? {
											outcomes: [
												{
													id: 'o1',
													text: 'Canary',
													proof: { verifier: 'manual', text: 'p', canary: 'ghost' },
												},
											],
										}
									: subject.defect === 'duplicateTarget'
										? {
												references: [
													{ target: 'src/a.ts', access: 'read', note: 'r1' },
													{ target: 'src/a.ts', access: 'write', note: 'r2' },
												],
											}
										: subject.defect === 'denyAuthority'
											? {
													references: [
														{
															target: 'dist/**',
															access: 'deny',
															note: 'Denied',
															authoritative: true,
														},
													],
												}
											: subject.defect === 'overlap'
												? {
														references: [
															{ target: 'src/**', access: 'write', note: 'Grant' },
															{ target: 'src/secret/**', access: 'deny', note: 'Deny' },
														],
													}
												: subject.defect === 'invalidCap'
													? { limits: [{ id: 'l1', text: 'Cap', cap: -1 }] }
													: subject.defect === 'emptyClause'
														? { limits: [{ id: 'l1', text: 'Clause', clauses: [] }] }
														: subject.defect === 'emptyLock'
															? {
																	limits: [
																		{
																			id: 'l1',
																			text: 'Lock',
																			lock: { condition: 'present', target: '   ' },
																		},
																	],
																}
															: undefined
		const brief = buildFullBrief(briefOverrides)
		if (subject.door === 'brief') {
			const faults = scanBrief(brief)
			return {
				subject,
				observed: {
					verdict: faults.length ? 'refused' : 'allowed',
					code: faults[0]?.code ?? 'clear',
				},
			}
		}
		const prior: BriefEntry[] =
			subject.stopped === true ? [{ event: 'trip', limit: 'turns', evidence: 'tripped' }] : []
		const unknownLimit = subject.defect === 'unknownLimit'
		const entry: BriefEntry =
			subject.event === 'note'
				? { event: 'note', text: 'ok' }
				: subject.event === 'settle'
					? {
							event: 'settle',
							outcome: subject.defect === 'unknownOutcome' ? 'missing' : 'o1',
							met: true,
							evidence: 'ok',
						}
					: subject.event === 'decide'
						? {
								event: 'decide',
								gap: subject.defect === 'unknownGap' ? 'missingGap' : 'g1',
								answer: 'ok',
							}
						: subject.event === 'ask'
							? {
									event: 'ask',
									id: subject.defect === 'duplicateGap' ? 'g1' : 'g2',
									question: 'Q?',
								}
							: subject.event === 'spend'
								? {
										event: 'spend',
										limit: unknownLimit
											? 'missingLimit'
											: subject.defect === 'uncapped'
												? 'errCap'
												: 'turns',
										amount: 1,
									}
								: subject.event === 'trip'
									? {
											event: 'trip',
											limit: unknownLimit ? 'missingLimit' : 'turns',
											evidence: 'ok',
										}
									: {
											event: 'lock',
											limit: unknownLimit
												? 'missingLimit'
												: subject.defect === 'missingLock'
													? 'turns'
													: 'srcLock',
											satisfied: true,
										}
		const faults = scanEntry(brief, prior, entry)
		return {
			subject,
			observed: {
				verdict: faults.length ? 'refused' : 'allowed',
				code: faults[0]?.code ?? 'clear',
			},
		}
	})
}

/** Constructs real `reviseBrief` lineage cases covering every row of `revision.md`. */
export function buildRevisionCases(): readonly MatrixCase[] {
	const base = buildFullBrief()
	const hash = briefToHash(base)
	const subjects: readonly MatrixSubject[] = [
		{ hash: false, edited: false, event: 'settle' },
		{ hash: true, edited: false, event: 'settle' },
		{ hash: true, edited: false, event: 'decide' },
		{ hash: true, edited: false, event: 'spend' },
		{ hash: true, edited: false, event: 'trip' },
		{ hash: true, edited: false, event: 'lock' },
		{ hash: true, edited: true, event: 'settle' },
		{ hash: true, edited: true, event: 'decide' },
		{ hash: true, edited: true, event: 'spend' },
		{ hash: true, edited: true, event: 'trip' },
		{ hash: true, edited: true, event: 'lock' },
		{ hash: true, edited: false, event: 'note' },
		{ hash: true, edited: false, event: 'ask' },
	]
	return subjects.map((subject) => {
		const entry: BriefEntry =
			subject.event === 'settle'
				? { event: 'settle', outcome: 'o1', met: true, evidence: 'done' }
				: subject.event === 'decide'
					? { event: 'decide', gap: 'g1', answer: 'final' }
					: subject.event === 'spend'
						? { event: 'spend', limit: 'turns', amount: 2 }
						: subject.event === 'trip'
							? { event: 'trip', limit: 'turns', evidence: 'tripped' }
							: subject.event === 'lock'
								? { event: 'lock', limit: 'srcLock', satisfied: true }
								: subject.event === 'ask'
									? { event: 'ask', id: 'q-temp', question: 'Temporary question?' }
									: { event: 'note', text: 'transient' }
		const record = {
			brief: base,
			hash: subject.hash === true ? hash : 'bad-hash',
			entries: [entry],
		}
		const edits: Partial<Brief> =
			subject.edited === true
				? subject.event === 'settle'
					? {
							outcomes: [
								{ id: 'o1', text: 'Changed text', proof: { verifier: 'command', text: 'Run' } },
								base.outcomes[1] ?? {
									id: 'c1',
									text: 'c1',
									proof: { verifier: 'manual', text: 'm' },
								},
							],
						}
					: subject.event === 'decide'
						? { gaps: [{ id: 'g1', question: 'Changed gap?' }] }
						: subject.event === 'lock'
							? {
									limits: [
										{
											id: 'srcLock',
											text: 'Changed lock',
											lock: { condition: 'clean', target: 'dist/**' },
										},
									],
								}
							: { limits: [{ id: 'turns', text: 'Changed cap', cap: 32, unit: 'turns' }] }
				: { context: 'Next context' }
		try {
			const revised = reviseBrief(record, edits)
			return {
				subject,
				observed: {
					linked: revised.brief.parent === hash ? 'yes' : 'refused',
					disposition: revised.entries.length > 0 ? 'carried' : 'dropped',
				},
			}
		} catch {
			return { subject, observed: { linked: 'refused', disposition: 'refused' } }
		}
	})
}

/** Executes one transition event against a live `BriefTrackerInterface` and returns observed `{ to, result }`. */
export function observeTrackerEvent(
	tracker: BriefTrackerInterface,
	event: string,
	priorState: BriefState | 'destroyed',
): { readonly to: string; readonly result: string } {
	if (event === 'destroy') {
		tracker.destroy()
		return { to: 'destroyed', result: priorState === 'destroyed' ? 'noop' : 'destroyed' }
	}
	if (event === 'read') {
		const caught = captureBriefError(() => tracker.status)
		if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
		if (caught.error !== undefined) throw caught.error
		return { to: tracker.status.state, result: 'answered' }
	}
	if (event === 'snapshot') {
		const caught = captureBriefError(() => tracker.snapshot())
		if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
		if (caught.error !== undefined) throw caught.error
		return { to: tracker.status.state, result: 'answered' }
	}
	if (event === 'reject') {
		const caught = captureBriefError(() =>
			tracker.add({ event: 'settle', outcome: 'missing', met: true, evidence: 'bad' }),
		)
		if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
		return {
			to: tracker.status.state,
			result: caught.error !== undefined ? 'refused' : 'accepted',
		}
	}
	if (event === 'trip') {
		const caught = captureBriefError(() =>
			tracker.add({ event: 'trip', limit: 'turns', evidence: 'tripped' }),
		)
		if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
		return {
			to: tracker.status.state,
			result: caught.error !== undefined ? 'refused' : 'stopped',
		}
	}
	if (event === 'settle') {
		const caught = captureBriefError(() => {
			tracker.add({ event: 'settle', outcome: 'o1', met: true, evidence: 'ok' })
			tracker.add({ event: 'settle', outcome: 'c1', met: true, evidence: 'ok' })
		})
		if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
		return {
			to: tracker.status.state,
			result: caught.error !== undefined ? 'refused' : 'completed',
		}
	}
	const caught = captureBriefError(() => tracker.add({ event: 'note', text: 'progress note' }))
	if (caught.code === 'DESTROYED') return { to: 'destroyed', result: 'refused' }
	return {
		to: tracker.status.state,
		result: caught.error !== undefined ? 'refused' : 'accepted',
	}
}

/** Constructs real `BriefTracker` lifecycle transition cases covering every row of `tracker.md`. */
export function buildTrackerCases(): readonly MatrixCase[] {
	const states: ReadonlyArray<BriefState | 'destroyed'> = [
		'ready',
		'active',
		'done',
		'stopped',
		'destroyed',
	]
	return states.flatMap((from) =>
		BRIEF_TRACKER_EVENTS.map((event): MatrixCase => {
			const tracker = createBriefTracker(buildFullBrief())
			if (from === 'active') tracker.add({ event: 'note', text: 'seed' })
			else if (from === 'done') {
				tracker.add({ event: 'settle', outcome: 'o1', met: true, evidence: 'o1 ok' })
				tracker.add({ event: 'settle', outcome: 'c1', met: true, evidence: 'c1 ok' })
			} else if (from === 'stopped')
				tracker.add({ event: 'trip', limit: 'turns', evidence: 'seed trip' })
			else if (from === 'destroyed') tracker.destroy()
			const observed = observeTrackerEvent(tracker, event, from)
			tracker.destroy()
			return { subject: { from, event }, observed }
		}),
	)
}

/** Constructs sequential `StateScenario` chains verifying live `BriefTracker` door sequences. */
export function buildTrackerScenarios(): ReadonlyArray<
	StateScenario<string, string, TrackerScenarioContext>
> {
	return [
		{
			transition: {
				name: 'ready -> active on append',
				from: 'ready',
				event: 'append',
				to: 'active',
			},
			arrange: () => undefined,
			act: (context) => {
				context.tracker.add({ event: 'note', text: 'started' })
			},
			assert: (context) => {
				if (context.tracker.status.state !== 'active') throw new Error('Expected active state')
			},
		},
		{
			transition: {
				name: 'active -> done on settle',
				from: 'active',
				event: 'settle',
				to: 'done',
			},
			arrange: (context) => {
				context.tracker.add({ event: 'note', text: 'working' })
			},
			act: (context) => {
				context.tracker.add({ event: 'settle', outcome: 'o1', met: true, evidence: 'o1' })
				context.tracker.add({ event: 'settle', outcome: 'c1', met: true, evidence: 'c1' })
			},
			assert: (context) => {
				if (context.tracker.status.state !== 'done') throw new Error('Expected done state')
			},
		},
		{
			transition: {
				name: 'done -> stopped on trip',
				from: 'done',
				event: 'trip',
				to: 'stopped',
			},
			arrange: (context) => {
				context.tracker.add({ event: 'settle', outcome: 'o1', met: true, evidence: 'o1' })
				context.tracker.add({ event: 'settle', outcome: 'c1', met: true, evidence: 'c1' })
			},
			act: (context) => {
				context.tracker.add({ event: 'trip', limit: 'turns', evidence: 'late trip' })
			},
			assert: (context) => {
				if (context.tracker.status.state !== 'stopped') throw new Error('Expected stopped state')
			},
		},
		{
			transition: {
				name: 'stopped -> destroyed on destroy',
				from: 'stopped',
				event: 'destroy',
				to: 'destroyed',
			},
			arrange: (context) => {
				context.tracker.add({ event: 'trip', limit: 'turns', evidence: 'trip' })
			},
			act: (context) => {
				context.tracker.destroy()
			},
			assert: (context) => {
				if (captureBriefError(() => context.tracker.status).code !== 'DESTROYED') {
					throw new Error('Expected DESTROYED after destroy')
				}
			},
		},
	]
}

/** Constructs real `parseWire` + `admitWire` cases covering every row of `wire.md`. */
export function buildWireCases(): readonly MatrixCase[] {
	const ticket = buildWireTicket()
	const contract = buildWireContract()
	const subjects: readonly MatrixSubject[] = [
		{ truncated: true, decision: 'met', record: 'valid', witness: true },
		{ truncated: false, decision: 'abstain', record: 'abstain', witness: true },
		{ truncated: false, decision: 'abstain', record: 'empty', witness: true },
		{ truncated: false, decision: 'abstain', record: 'valid', witness: true },
		{ truncated: false, decision: 'abstain', record: 'invalid', witness: true },
		{ truncated: false, decision: 'abstain', record: 'ungrounded', witness: true },
		{ truncated: false, decision: 'missing', record: 'valid', witness: true },
		{ truncated: false, decision: 'met', record: 'empty', witness: true },
		{ truncated: false, decision: 'met', record: 'valid', witness: false },
		{ truncated: false, decision: 'met', record: 'invalid', witness: false },
		{ truncated: false, decision: 'met', record: 'ungrounded', witness: false },
		{ truncated: false, decision: 'met', record: 'invalid', witness: true },
		{ truncated: false, decision: 'met', record: 'ungrounded', witness: true },
		{ truncated: false, decision: 'met', record: 'valid', witness: true },
	]
	return subjects.map((subject) => {
		const witnessLine = subject.witness
			? 'Check: revenue 1200 1200 same\nReadings: revenue=[1200]'
			: 'Check: revenue 1200 9999 same'
		const jsonLine =
			subject.record === 'valid'
				? '{"revenue":1200,"status":"met"}'
				: subject.record === 'abstain'
					? '{"abstain":true}'
					: subject.record === 'invalid'
						? '{"revenue":1200}'
						: subject.record === 'ungrounded'
							? '{"revenue":9999,"status":"met"}'
							: ''
		const verdictLine = subject.decision === 'missing' ? '' : `Verdict: ${String(subject.decision)}`
		const raw = [witnessLine, jsonLine, verdictLine].filter(Boolean).join('\n')
		const wire: BriefWire | undefined = parseWire(raw)
		const admission = admitWire(
			ticket,
			wire,
			contract,
			subject.truncated === true ? { truncated: true } : undefined,
		)
		return {
			subject,
			observed: {
				verdict: admission.verdict,
				code: admission.faults[0]?.code ?? 'clear',
			},
		}
	})
}

/** Builds the `@orkestrel/reason` positive-only `LogicalDefinition` proving standing state precedence. */
export function buildStandingReasonDefinition(): LogicalDefinition {
	return createLogicalDefinition('standing-proof', 'Standing precedence rules', [
		createRule(
			'r-stopped',
			[createAtom('tripped', 'equals', true)],
			createAtom('stopped', 'equals', true),
		),
		createRule(
			'r-blocked-faults',
			[createAtom('tripped', 'equals', false), createAtom('structuralFaults', 'equals', true)],
			createAtom('blocked', 'equals', true),
		),
		createRule(
			'r-blocked-gaps',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', true),
			],
			createAtom('blocked', 'equals', true),
		),
		createRule(
			'r-done',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', false),
				createAtom('requiredMet', 'equals', true),
				createAtom('canaryMet', 'equals', true),
				createAtom('truncated', 'equals', false),
			],
			createAtom('done', 'equals', true),
		),
		createRule(
			'r-active-truncated',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', false),
				createAtom('hasEntries', 'equals', true),
				createAtom('truncated', 'equals', true),
			],
			createAtom('active', 'equals', true),
		),
		createRule(
			'r-active-canary',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', false),
				createAtom('requiredMet', 'equals', true),
				createAtom('canaryMet', 'equals', false),
				createAtom('hasEntries', 'equals', true),
				createAtom('truncated', 'equals', false),
			],
			createAtom('active', 'equals', true),
		),
		createRule(
			'r-active-partial',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', false),
				createAtom('requiredMet', 'equals', false),
				createAtom('hasEntries', 'equals', true),
				createAtom('truncated', 'equals', false),
			],
			createAtom('active', 'equals', true),
		),
		createRule(
			'r-ready',
			[
				createAtom('tripped', 'equals', false),
				createAtom('structuralFaults', 'equals', false),
				createAtom('openGap', 'equals', false),
				createAtom('requiredMet', 'equals', false),
				createAtom('hasEntries', 'equals', false),
				createAtom('truncated', 'equals', false),
			],
			createAtom('ready', 'equals', true),
		),
	])
}

/** Verifies that a {@link LogicalDefinition} asserts only positive boolean flag conclusions (`scanConclusionValues`). */
export function findFalseStandingConclusions(definition: LogicalDefinition): readonly string[] {
	return definition.rules.flatMap((rule) =>
		scanConclusionValues(rule.conclusion).filter((entry) => entry === 'false'),
	)
}

/** Verifies exhaustive parity between `@orkestrel/reason` and `computeBriefStatus` over the 68 reachable states of the 128-combination 7-bit space. */
export function proveStandingReasonParity(): {
	readonly checked: number
	readonly total: number
	readonly mismatches: readonly string[]
} {
	const definition = buildStandingReasonDefinition()
	const reason: ReasonInterface = createReason({ reasoners: [createLogicalReasoner()] })
	const mismatches: string[] = []
	const evaluated: number[] = []
	try {
		for (const mask of Array.from({ length: 128 }, (_, index) => index)) {
			const tripped = (mask & 1) !== 0
			const structuralFaults = (mask & 2) !== 0
			const openGap = (mask & 4) !== 0
			const requiredMet = (mask & 8) !== 0
			const canaryMet = (mask & 16) !== 0
			const hasEntries = (mask & 32) !== 0
			const truncated = (mask & 64) !== 0
			const reachable = !hasEntries ? !tripped && !requiredMet && !canaryMet && !truncated : true
			if (!reachable) continue
			evaluated.push(mask)
			const subject = {
				tripped,
				structuralFaults,
				openGap,
				requiredMet,
				canaryMet,
				hasEntries,
				truncated,
			}
			const reasoned = reason.reason(subject, definition)
			const metIds =
				reasoned.reasoning === 'logical'
					? reasoned.rules.filter((r) => r.state === 'met').map((r) => r.id)
					: []
			const reasonedState = metIds.includes('r-stopped')
				? 'stopped'
				: metIds.some((id) => id.startsWith('r-blocked'))
					? 'blocked'
					: metIds.includes('r-done')
						? 'done'
						: metIds.some((id) => id.startsWith('r-active'))
							? 'active'
							: metIds.includes('r-ready')
								? 'ready'
								: undefined
			const brief = buildFullBrief({
				...(structuralFaults ? { outcomes: [{ id: 'o1', text: 'Missing' }] } : {}),
				...(openGap && !hasEntries
					? { gaps: [{ id: 'g-open', question: 'Unassumed question?' }] }
					: {}),
			})
			const entries: BriefEntry[] = []
			if (tripped) entries.push({ event: 'trip', limit: 'turns', evidence: 'tripped' })
			if (openGap && hasEntries)
				entries.push({ event: 'ask', id: 'ask-mask', question: 'Open gap?' })
			if (!structuralFaults && hasEntries) {
				if (requiredMet || truncated) {
					entries.push({
						event: 'settle',
						outcome: 'o1',
						met: requiredMet,
						evidence: 'r1',
						...(truncated ? { truncated: true } : {}),
					})
				}
				if (canaryMet) entries.push({ event: 'settle', outcome: 'c1', met: true, evidence: 'c1' })
				if (!requiredMet && !truncated && !canaryMet && !openGap && !tripped) {
					entries.push({ event: 'note', text: 'entry seed' })
				}
			} else if (hasEntries && !tripped && !openGap) {
				entries.push({ event: 'note', text: 'fault seed' })
			}
			const derived = computeBriefStatus(brief, entries).state
			if (reasonedState !== derived) {
				mismatches.push(
					`mask=${String(mask)}: reason=${String(reasonedState)} vs computeBriefStatus=${derived}`,
				)
			}
		}
		return { checked: evaluated.length, total: 128, mismatches }
	} finally {
		reason.destroy()
	}
}
