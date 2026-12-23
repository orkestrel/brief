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
	collectNumerals,
	computeBriefStatus,
	estimateScratchTokens,
	hasTargetOverlap,
	matchesBriefClause,
	normalizeBrief,
	normalizeNumeral,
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
	buildTexts,
	buildWireContract,
	buildWireTicket,
	captureBriefError,
	GROUNDING_TEXTS,
	GROUNDING_VALUES,
	measureGrowth,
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

describe('scanGrounding', () => {
	it.each(GROUNDING_TEXTS)(
		'admits the held values and refuses the others in $text',
		({ text, held, refused }) => {
			const claims = [
				held.flatMap((entry) => (typeof entry === 'object' ? (entry[0] ?? []) : [entry])),
				...held.flatMap((entry) => (typeof entry === 'object' ? entry : [])),
			]
			expect({
				keys: collectNumerals(text)
					.map((readings) => readings.map((reading) => reading.map(normalizeNumeral)))
					.flatMap((readings): ReadonlyArray<string | readonly string[][]> =>
						readings.length === 1 ? readings.flat() : [readings],
					),
				unheld: claims.filter((claim) => scanGrounding([text], claim).length > 0),
				admitted: refused.filter((value) => scanGrounding([text], value).length === 0),
			}).toStrictEqual({
				keys: held.map((entry) =>
					typeof entry === 'object'
						? entry.map((reading) => reading.map((value) => normalizeNumeral(String(value))))
						: normalizeNumeral(String(entry)),
				),
				unheld: [],
				admitted: [],
			})
		},
	)

	it.each(GROUNDING_VALUES)(
		'reports the expected faults for $name in the value',
		({ sources, value, messages }) => {
			expect(scanGrounding(sources, value)).toStrictEqual(
				messages.map((message) => ({ code: 'UNGROUNDED', field: 'record', message })),
			)
		},
	)

	it('grounds every numeral of a text in that text', { timeout: 60_000 }, () => {
		expect(
			buildTexts([...'120ae_.,'], 6).filter((text) =>
				collectNumerals(text)
					.flat(2)
					.some((numeral) => scanGrounding([text], numeral).length > 0),
			),
		).toStrictEqual([])
	})

	it.each([
		{ name: 'digits', head: '', unit: '7', tail: '' },
		{ name: 'digits of an opaque run', head: '', unit: '7', tail: '_' },
		{ name: 'zeros', head: '1', unit: '0', tail: '' },
		{ name: 'zeros before a last digit', head: '1', unit: '0', tail: '1' },
		{ name: 'exponent digits', head: '1e', unit: '7', tail: '' },
		{ name: 'open exponents', head: '', unit: '1e', tail: '' },
		{ name: 'digits and dots', head: '', unit: '1.', tail: '' },
		{ name: 'the letter T', head: '', unit: 'T', tail: '' },
		{ name: 'escaped quotes', head: '', unit: '"', tail: '' },
		{ name: 'group members', head: '5', unit: ',120', tail: '' },
		{ name: 'list members', head: '5', unit: ',12', tail: '' },
		{ name: 'members of an opaque run', head: '5', unit: ',120', tail: '_' },
		{ name: 'letters', head: '1', unit: 'a', tail: '' },
		{ name: 'letters of an opaque run', head: '1', unit: 'a', tail: '_' },
		{ name: 'letters without case', head: '1', unit: '元', tail: '-5' },
		{ name: 'marks after a letter without case', head: 'か', unit: '\u3099', tail: '-5' },
		{ name: 'marks after a cased letter', head: '1e', unit: '\u0300', tail: '-5' },
		{ name: 'separate runs', head: '', unit: '1 ', tail: '' },
		{ name: 'spaced blocks', head: '1', unit: ' 120', tail: '' },
		{ name: 'dot groups', head: '1', unit: '.120', tail: '' },
		{ name: 'group members before a last digit', head: '1', unit: ',120', tail: '4' },
	])(
		'refuses quadratic growth over a long run of $name',
		{ timeout: 60_000 },
		({ head, unit, tail }) => {
			expect(
				measureGrowth(
					(text) => scanGrounding([text], text),
					head + unit.repeat(50_000) + tail,
					head + unit.repeat(200_000) + tail,
				),
			).toBeLessThan(10)
		},
	)

	it.each([
		{ name: '16 million letters', head: '', unit: 'a', count: 16_000_000 },
		{ name: '16 million letters after a digit', head: '1', unit: 'a', count: 16_000_000 },
		{ name: '16 million Cyrillic letters after a digit', head: '1', unit: 'к', count: 16_000_000 },
		{ name: '16 million digits', head: '', unit: '7', count: 16_000_000 },
		{ name: '16 million exponent digits', head: '1e', unit: '7', count: 16_000_000 },
		{ name: '16 million characters of a list', head: '2', unit: ',1.5', count: 4_000_000 },
		{ name: '16 million characters of a group', head: '1', unit: ',120', count: 4_000_000 },
		{ name: '16 million characters of dot groups', head: '1', unit: '.120', count: 4_000_000 },
		{ name: '8 million quotation marks', head: '', unit: '"', count: 8_000_000 },
		{ name: '8 million quotation marks after 元', head: '元', unit: '"', count: 8_000_000 },
		{ name: '8 million combining marks after か', head: '5か', unit: '\u3099', count: 8_000_000 },
	])('admits a value that repeats $name', { timeout: 60_000 }, ({ head, unit, count }) => {
		const text = head + unit.repeat(count)
		expect(scanGrounding([text], text)).toStrictEqual([])
	})
})

describe('collectNumerals', () => {
	it('returns every reading of each written number without its unit, currency, or context', () => {
		expect(collectNumerals('-$1,200.50 and 701.6m, .5 or 2e-5')).toStrictEqual([
			[['-1,200.50'], ['-1', '200.50']],
			[['701.6']],
			[['.5']],
			[['2e-5']],
		])
		expect(collectNumerals('true,\u22125,120,clean')).toStrictEqual([
			[['\u22125,120'], ['\u22125', '120'], ['\u22125.120']],
		])
		expect(collectNumerals('1.234,56')).toStrictEqual([[['1.234', '56'], ['1,234.56']]])
		expect(collectNumerals('1 250 000')).toStrictEqual([[['1'], ['1250000']], [['250']], [['000']]])
		expect(collectNumerals('１２０')).toStrictEqual([[['120']]])
		expect(collectNumerals('2½ of A12')).toStrictEqual([[['2½']]])
		expect(collectNumerals('')).toStrictEqual([])
		expect(collectNumerals('no number')).toStrictEqual([])
	})

	it('returns the reading of one run of 8 million characters', { timeout: 60_000 }, () => {
		const list = `${'1.5,'.repeat(2_000_000)}2`
		expect(collectNumerals('a'.repeat(8_000_000))).toStrictEqual([])
		expect(collectNumerals(list).flat(2).join(',') === list).toBe(true)
	})

	it('returns every digit of a run or none of them', { timeout: 60_000 }, () => {
		const texts = buildTexts([...'120ae_.,'], 6)
		const runs = [
			...texts,
			...texts.filter((text) => text.length < 5).map((text) => `1,200e${text}`),
		].filter((text) => /^(?:[120ae_]|(?<=[120])[.,](?=[120]))+$/u.test(text))
		expect(runs).toContain('1.2,0a')
		expect(runs).toContain('1,200e1')
		expect(
			runs.filter((text) =>
				collectNumerals(text)
					.flat()
					.some(
						(reading) =>
							reading.join('').replaceAll(/[^0-9]/gu, '') !== text.replaceAll(/[^0-9]/gu, ''),
					),
			),
		).toStrictEqual([])
		expect(
			texts.filter(
				(text) => /^[0-9]+$/u.test(text) && collectNumerals(text).flat(2).join(' ') !== text,
			),
		).toStrictEqual([])
	})
})

describe('normalizeNumeral', () => {
	it('returns one exact key for every spelling of a number', () => {
		expect(['1,200.50', '1200.5', '01200.500', '12005e-1'].map(normalizeNumeral)).toStrictEqual([
			'12005e-1',
			'12005e-1',
			'12005e-1',
			'12005e-1',
		])
		expect(['-.5', '\u22120.5', '-5E\u22121'].map(normalizeNumeral)).toStrictEqual([
			'-5e-1',
			'-5e-1',
			'-5e-1',
		])
		expect(['0', '-0', '0.00', '0e5'].map(normalizeNumeral)).toStrictEqual(['0', '0', '0', '0'])
		expect(['1000', '1e+3', '1e3'].map(normalizeNumeral)).toStrictEqual(['1e3', '1e3', '1e3'])
	})

	it('keeps digits and exponents past the range of a double', () => {
		expect(normalizeNumeral('12345678901234567891')).toBe('12345678901234567891e0')
		expect(normalizeNumeral('1e-400')).toBe('1e-400')
		expect(normalizeNumeral('1.5e99999999999999999999')).toBe('1.5e99999999999999999999')
		expect(normalizeNumeral('1.5e-0001000000000000000')).toBe('1.5e-0001000000000000000')
		const signed = ['1.5e+1000000000000000', '1.5e\u22121000000000000000']
		expect(signed.map(normalizeNumeral)).toStrictEqual(signed)
	})

	it('normalizes an exponent of 15 digits and drops leading zeros of an exponent', () => {
		expect(normalizeNumeral('1.5e999999999999999')).toBe('15e999999999999998')
		expect(normalizeNumeral(`1e${'0'.repeat(40)}5`)).toBe('1e5')
	})

	it('returns an opaque key unchanged', () => {
		const keys = ['2½', '1e5½', '10⁻⁵', '1,2½', '']
		expect(keys.map(normalizeNumeral)).toStrictEqual(keys)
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

	it('refuses a wire record with 800,000 ungrounded numbers', { timeout: 60_000 }, () => {
		const revenue = Array.from({ length: 800_000 }, (_, index) => String(index + 1)).join(' ')
		const admission = admitWire(
			buildWireTicket({ sources: ['none'] }),
			parseWire(`${JSON.stringify({ revenue, status: 'met' })}\nVerdict: met`),
			buildWireContract(),
		)
		expect(admission.verdict).toBe('refused')
		expect(admission.faults).toHaveLength(800_001)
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
