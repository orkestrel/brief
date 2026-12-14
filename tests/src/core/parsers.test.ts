import { createRecorder, requireValue } from '@orkestrel/test'
import {
	briefToHash,
	parseBriefJSON,
	parseBriefMarkdown,
	parseBriefRecord,
	parseBulletGroups,
	parseClauseText,
	parseEntry,
	parseWire,
	renderBrief,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildAccessorBrief,
	buildFullBrief,
	buildMinimalBrief,
	buildSeededBrief,
	buildSingleReadBriefProxy,
	buildSingleReadEntryProxy,
} from '../../setup.js'

describe('JSON, entry, record, and clause parsers', () => {
	it('parses normalized JSON briefs, entries, records, and single-line clauses fail-closed', () => {
		const brief = buildFullBrief()
		const json = JSON.stringify(brief)
		const parsed = requireValue(parseBriefJSON(json), 'valid JSON brief parses')
		expect(briefToHash(parsed)).toBe(briefToHash(brief))
		expect(parseBriefJSON('{broken')).toBeUndefined()

		const entry = parseEntry({ event: 'note', text: 'recorded' })
		expect(entry).toEqual({ event: 'note', text: 'recorded' })
		expect(Object.getPrototypeOf(entry)).toBeNull()
		expect(Object.isFrozen(entry)).toBe(true)
		expect(parseEntry({ event: 'spend', limit: 'x', amount: -1 })).toBeUndefined()

		const record = parseBriefRecord({ brief, hash: briefToHash(brief), entries: [entry] })
		expect(record?.hash).toBe(briefToHash(brief))
		expect(parseBriefRecord({ brief, hash: 'bad', entries: [] })).toBeUndefined()
		expect(
			parseBriefRecord({
				brief: buildMinimalBrief(),
				hash: briefToHash(buildMinimalBrief()),
				entries: new Array(2),
			}),
		).toBeUndefined()

		expect(parseClauseText('loss atMost 0.25')).toStrictEqual({
			metric: 'loss',
			operator: 'atMost',
			value: 0.25,
		})
		expect(parseClauseText('loss\natMost 0.25')).toBeUndefined()
		expect(parseClauseText('loss atMost NaN')).toBeUndefined()
	})

	it('reads untrusted proxy inputs at most once and refuses accessor getters before freezing', () => {
		const counter = createRecorder<[]>()
		const proxy = buildSingleReadBriefProxy(counter)
		expect(
			parseBriefRecord({ brief: proxy, hash: briefToHash(buildFullBrief()), entries: [] }),
		).toBeDefined()
		expect(counter.count).toBe(1)

		const accessorCounter = createRecorder<[]>()
		expect(parseEntry(buildAccessorBrief(accessorCounter))).toBeUndefined()
		expect(accessorCounter.count).toBe(0)

		const recordCounter = createRecorder<[]>()
		const entryProxy = buildSingleReadEntryProxy(recordCounter)
		const entry = parseEntry(entryProxy)
		expect(entry).toEqual({ event: 'note', text: 'ok' })
		expect(recordCounter.count).toBe(1)
	})
})

describe('Markdown contract and scratch wire parsers', () => {
	it('groups bullets cleanly and achieves 100% hash round-trip across 60 seeded specifications', () => {
		expect(parseBulletGroups(['- a: 1', '  b: 2', '- c: 3'])).toStrictEqual([
			['a: 1', 'b: 2'],
			['c: 3'],
		])
		expect(parseBulletGroups(['  orphan'])).toBeUndefined()

		for (const seed of Array.from({ length: 60 }, (_, index) => index)) {
			const seeded = buildSeededBrief(seed)
			const markdown = renderBrief(seeded)
			const reparsed = requireValue(parseBriefMarkdown(markdown), `seed ${String(seed)} parses`)
			expect(briefToHash(reparsed)).toBe(briefToHash(seeded))
		}
	})

	it('refuses unknown headers, duplicate sub-lines, unclosed fences, and malformed wires', () => {
		const baseMd = renderBrief(buildFullBrief())
		expect(parseBriefMarkdown(`${baseMd}\n\n## Unknown`)).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Do it\n\n## Limits\n- l1: Cap\n  cap:   ',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Do it\n\n## Examples\n- example\n  note: only note',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Optional\n  optional: yes\n  optional: yes',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Ok\n\n## References\n- read src/**\n  note: s\n  authoritative: yes\n  authoritative: yes',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Ok\n\n## Gaps\n- g1: Which?\n  candidates: a\n  candidates: b',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown(
				'# Brief: Goal\n\n## Outcomes\n- o1: Ok\n\n## Gaps\n- g1: Which?\n  assumption: a\n  assumption: b',
			),
		).toBeUndefined()
		expect(
			parseBriefMarkdown('# Brief: Goal\n\n## Outcomes\n- o1: Ok\n\n## Context\n```'),
		).toBeUndefined()

		expect(parseWire('')).toBeUndefined()
		expect(parseWire('  Verdict: met')).toBeUndefined()
		expect(parseWire('Readings: vals=[1, , 2]\nVerdict: met')).toBeUndefined()
		expect(parseWire('Verdict: met\nVerdict: unmet')).toBeUndefined()

		const validWire = parseWire(
			'Check: rev 1200 1200 same\nReadings: vals=[1200]\n{"revenue":1200,"status":"met"}\nVerdict: met',
		)
		expect(validWire?.decision).toBe('met')
		expect(validWire?.witnesses).toHaveLength(2)
	})
})
