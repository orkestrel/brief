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
