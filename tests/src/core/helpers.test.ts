import { createRecorder } from '@orkestrel/test'
import {
	admitWire,
	briefToCommit,
	briefToContent,
	briefToDispatch,
	briefToHash,
	briefToMeasure,
	briefToPhase,
	buildTicket,
	computeBriefStatus,
	estimateScratchTokens,
	hasTargetOverlap,
	matchesBriefClause,
	normalizeBrief,
	parseWire,
	renderBrief,
	renderBriefStatus,
	reviseBrief,
	scanBrief,
	scanEntry,
	scanGrounding,
	settlementToEntries,
	subjectToGivens,
	textToFencedLines,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildAccessorBrief,
	buildFullBrief,
	buildLargeEntries,
	buildMinimalBrief,
	buildSingleReadBriefProxy,
	buildSingleReadEntryProxy,
	buildWireContract,
	buildWireTicket,
	captureBriefError,
} from '../../setup.js'

describe('normalization, hashing, overlaps, and clause helpers', () => {
	it('normalizes empty sections away so equivalent specs produce identical 16-hex 64-bit hashes', () => {
		const base = buildMinimalBrief()
		const padded = buildMinimalBrief({
			references: [],
			rules: [],
			gaps: [],
			context: '',
			output: '',
		})
		const hash = briefToHash(base)
		expect(hash).toMatch(/^[0-9a-f]{16}$/u)
		expect(briefToHash(padded)).toBe(hash)
		expect(briefToContent(padded)).toBe(briefToContent(base))
		expect(normalizeBrief(padded).references).toBeUndefined()
	})

	it('detects glob prefix overlaps and evaluates finite metric clauses strictly', () => {
		expect(hasTargetOverlap('src/**', 'src/core/helpers.ts')).toBe(true)
		expect(hasTargetOverlap('src/*', 'docs/readme.md')).toBe(false)
		expect(
			matchesBriefClause({ metric: 'loss', operator: 'below', value: 0.5 }, { loss: 0.2 }),
		).toBe(true)
		expect(matchesBriefClause({ metric: 'toString', operator: 'equals', value: 0 }, {})).toBe(false)
		expect(
			matchesBriefClause({ metric: 'loss', operator: 'above', value: 0.5 }, { loss: Number.NaN }),
		).toBe(false)
	})
})

describe('contract scanning, deterministic status folding, and linear scaling', () => {
	it('scans structural faults accurately and keeps status derivation linear over 10,000 entries', () => {
		const full = buildFullBrief()
		expect(scanBrief(full)).toStrictEqual([])
		expect(scanBrief(buildMinimalBrief({ goal: '   ' }))[0]?.code).toBe('GOAL_EMPTY')
		expect(scanBrief(buildMinimalBrief({ outcomes: [] }))[0]?.code).toBe('OUTCOME_MISSING')
		expect(
			scanBrief(
				buildMinimalBrief({
					references: [{ target: 'a/**', access: 'deny', note: 'x', authoritative: true }],
				}),
			)[0]?.code,
		).toBe('DENY_AUTHORITY')

		const small = buildLargeEntries(100)
		const large = buildLargeEntries(10_000)
		const t0 = performance.now()
		const s1 = computeBriefStatus(full, small)
		const s2 = computeBriefStatus(full, large, { notes: 3 })
		const elapsed = performance.now() - t0
		expect(s1.state).toBe('active')
		expect(s2.state).toBe('active')
		expect(s2.notes).toHaveLength(3)
		expect(elapsed).toBeLessThan(2000)
		expect(briefToMeasure(full, large).outcomes).toBe(3)

		const minimal = buildMinimalBrief()
		const truncated = computeBriefStatus(minimal, [
			{ event: 'settle', outcome: 'o1', met: true, truncated: true, evidence: 'cut off' },
		])
		expect(truncated.outcomes[0]?.state).toBe('unmet')
		expect(truncated.state).toBe('active')
	})

	it('rejects malformed parent hashes in reviseBrief and collides duplicate ask IDs in scanEntry', () => {
		const brief = buildFullBrief()
		const hash = briefToHash(brief)
		expect(
			scanEntry(
				brief,
				[
					{ event: 'ask', id: 'q1', question: 'Q?' },
					{ event: 'decide', gap: 'q1', answer: 'A' },
				],
				{
					event: 'ask',
					id: 'q1',
					question: 'Reopen?',
				},
			)[0]?.code,
		).toBe('ID_DUPLICATE')

		expect(
			captureBriefError(() =>
				reviseBrief({ brief, hash: 'short', entries: [] }, { context: 'new' }),
			).code,
		).toBe('INVALID')
		const revised = reviseBrief(
			{ brief, hash, entries: [{ event: 'note', text: 'drop' }] },
			{ context: 'changed' },
		)
		expect(revised.brief.parent).toBe(hash)
		expect(revised.entries).toStrictEqual([])
		expect(Object.isFrozen(revised)).toBe(true)
		expect(Object.isFrozen(revised.entries)).toBe(true)

		const recAcc = createRecorder<[]>()
		expect(
			captureBriefError(() =>
				Reflect.apply(reviseBrief, undefined, [
					{ brief: buildAccessorBrief(recAcc), hash, entries: [] },
					{ context: 'c' },
				]),
			).code,
		).toBe('INVALID')
	})
})

describe('KV-cache prefix invariance, projections, tickets, grounding, and wire admission', () => {
	it('keeps Contract zone Markdown byte-identical across entry progressions while projecting DTOs cleanly', () => {
		const brief = buildFullBrief()
		const d0 = briefToDispatch(brief, [])
		const d1 = briefToDispatch(brief, [{ event: 'spend', limit: 'turns', amount: 3 }])
		expect(renderBrief(brief)).toBe(d0.contract)
		expect(d1.contract).toBe(d0.contract)
		expect(d1.desk).not.toBe(d0.desk)
		expect(d1.bound.turns).toBe(13)
		expect(d1.authority).toStrictEqual(['src/core/**'])
		expect(textToFencedLines('```hi```')[0]).toBe('````')
		expect(renderBriefStatus(brief, computeBriefStatus(brief, [])).startsWith('## Status')).toBe(
			true,
		)

		const commit = briefToCommit(brief, [{ event: 'decide', gap: 'g1', answer: 'final' }], {
			session: 's1',
		})
		expect(commit.artifact.category).toBe('brief')
		expect(commit.episode?.session).toBe('s1')
		expect(subjectToGivens({ a: '1', b: { c: 2 } })).toHaveLength(2)

		const phase = briefToPhase(
			brief,
			[{ event: 'settle', outcome: 'o1', met: true, evidence: 'done' }],
			{
				concurrency: 2,
			},
		)
		expect(phase.definition.tasks.map((t) => t.id)).toStrictEqual(['c1', 'opt1'])
		const entries = settlementToEntries(brief, {
			results: [
				{ task: 'o1', status: 'failed', failure: { origin: 'tool', message: 'line1\nline2' } },
			],
		})
		expect(entries[0]).toStrictEqual({
			event: 'settle',
			outcome: 'o1',
			met: false,
			evidence: 'tool: line1 line2',
		})
	})

	it('enforces bounded tickets, numeric grounding multiplicity, and fail-closed wire admission', () => {
		const ticket = buildWireTicket()
		const contract = buildWireContract()
		expect(estimateScratchTokens('123')).toBe(3)
		expect(
			captureBriefError(() =>
				buildTicket({ schema: 'S', fields: ['a'], sources: ['source'], ceiling: Number.NaN }),
			).code,
		).toBe('LIMIT')

		expect(scanGrounding(['value 12 and 12'], { a: 12, b: 12 })).toStrictEqual([])
		expect(scanGrounding(['value 12'], { a: 12, b: 12 })[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['value 12'], undefined)[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['Document 1: count 21'], { revenue: 1e21 })[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['1 and -7'], { revenue: 1e-7 })[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['model-5'], { delta: -5 })[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['Q3 revenue=500.'], { revenue: 500 })).toStrictEqual([])
		expect(
			scanGrounding(['Q3 revenue was $1,200.50 (up 12.0% from 1,000,000).'], {
				revenue: 1200.5,
				pct: 12,
				base: 1000000,
			}),
		).toStrictEqual([])
		expect(scanGrounding(['Values: 1, 200'], { revenue: 1200 })[0]?.code).toBe('UNGROUNDED')
		expect(scanGrounding(['value 1200'], [1, 200])[0]?.code).toBe('UNGROUNDED')

		expect(
			admitWire(ticket, parseWire('{"revenue":1200,"status":"met"}'), contract).faults[0]?.code,
		).toBe('WIRE_MALFORMED')
		expect(
			admitWire(
				buildWireTicket({ sources: ['Q3 revenue reported as 500.'] }),
				parseWire('{"revenue":999,"status":"met"}\nVerdict: met'),
				contract,
			).faults[0]?.code,
		).toBe('UNGROUNDED')
		expect(
			admitWire(ticket, parseWire('{"abstain":true,"secret":1}\nVerdict: abstain'), contract)
				.faults[0]?.code,
		).toBe('WIRE_MALFORMED')
		expect(
			admitWire(
				ticket,
				parseWire('{"abstain":true,"revenue":null,"status":null}\nVerdict: abstain'),
				contract,
			),
		).toMatchObject({ verdict: 'abstained', faults: [] })
		expect(
			admitWire(
				ticket,
				parseWire(
					'Check: rev 1 1 same\nReadings: vals=[1]\n{"revenue":1200,"status":"met"}\nVerdict: met',
				),
				contract,
			).faults[0]?.code,
		).toBe('WITNESS_INVALID')
		const multiSourceTicket = buildWireTicket({ sources: ['Doc1: 12', 'Doc2: 14', 'Doc3: 99'] })
		expect(
			admitWire(
				multiSourceTicket,
				parseWire(
					'Check: third 99 99 same\nReadings: nums=[12, 99]\n{"revenue":12,"status":"met"}\nVerdict: met',
				),
				contract,
			).verdict,
		).toBe('accepted')
	})

	it('enforces single-read ownership and accessor refusal across reviseBrief inputs', () => {
		const brief = buildMinimalBrief()
		const hash = briefToHash(brief)
		const recReads = createRecorder<[]>()
		const proxyRec = {
			brief: buildSingleReadBriefProxy(recReads),
			hash,
			entries: [],
		}
		const fromProxy = Reflect.apply(reviseBrief, undefined, [proxyRec, { context: 'clean' }])
		expect(fromProxy.brief.parent).toBe(hash)
		expect(recReads.count).toBe(1)

		const accReads = createRecorder<[]>()
		expect(
			captureBriefError(() =>
				Reflect.apply(reviseBrief, undefined, [
					{ brief: buildAccessorBrief(accReads), hash, entries: [] },
					{ context: 'x' },
				]),
			).code,
		).toBe('INVALID')
		expect(accReads.count).toBe(0)

		const patchReads = createRecorder<[]>()
		const accPatch = {}
		Object.defineProperty(accPatch, 'context', {
			enumerable: true,
			configurable: true,
			get() {
				patchReads.handler()
				return 'injected'
			},
		})
		expect(
			captureBriefError(() =>
				Reflect.apply(reviseBrief, undefined, [{ brief, hash, entries: [] }, accPatch]),
			).code,
		).toBe('INVALID')
		expect(patchReads.count).toBe(0)

		const carryReads = createRecorder<[]>()
		const carried: ReturnType<typeof reviseBrief> = Reflect.apply(reviseBrief, undefined, [
			{ brief, hash, entries: [] },
			{ context: 'ok' },
			{ carry: [buildSingleReadEntryProxy(carryReads)] },
		])
		expect(carried.entries).toStrictEqual([])
		expect(carryReads.count).toBe(1)
		expect(
			captureBriefError(() =>
				Reflect.apply(reviseBrief, undefined, [
					{ brief, hash, entries: [] },
					{ context: 'ok' },
					{ carry: new Array(2) },
				]),
			).code,
		).toBe('INVALID')
	})
})
