import { requireValue } from '@orkestrel/test'
import * as barrel from '@src/core'
import {
	admitWire,
	briefToCommit,
	briefToDispatch,
	briefToHash,
	briefToPhase,
	buildTicket,
	createBriefTracker,
	parseBriefMarkdown,
	parseWire,
	renderBrief,
	reviseBrief,
	settlementToEntries,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import { buildFullBrief, buildWireContract } from '../../setup.js'

const EXPECTED_RUNTIME_EXPORTS = Object.freeze(
	[
		'BLANK_PATTERN',
		'BRIEF_ACCESSES',
		'BRIEF_COMPARISONS',
		'BRIEF_ERROR_BRAND',
		'BRIEF_ERROR_CODES',
		'BRIEF_EVENTS',
		'BRIEF_LOCK_CONDITIONS',
		'BRIEF_STATES',
		'BRIEF_VERIFIERS',
		'BRIEF_WIRE_DECISIONS',
		'BriefError',
		'BriefTracker',
		'CURRENCY_CODES',
		'DEFAULT_TICKET_CEILING',
		'EMPTY_ENTRIES',
		'FNV64_MASK',
		'FNV64_OFFSET',
		'FNV64_PRIME',
		'HASH_PATTERN',
		'ID_PATTERN',
		'LINE_BREAK_PATTERN',
		'MAX_FLAT_OUTCOMES',
		'MODEL_EVENTS',
		'SINGLE_LINE_PATTERN',
		'admitWire',
		'briefEntryShape',
		'briefIdShape',
		'briefRecordShape',
		'briefShape',
		'briefToCommit',
		'briefToContent',
		'briefToDispatch',
		'briefToHash',
		'briefToMeasure',
		'briefToPhase',
		'buildTicket',
		'clauseShape',
		'collectNumerals',
		'computeBriefStatus',
		'createBriefContract',
		'createBriefTracker',
		'createEntryContract',
		'estimateScratchTokens',
		'freezeGraph',
		'hasTargetOverlap',
		'hashShape',
		'isBrief',
		'isBriefAccess',
		'isBriefClause',
		'isBriefComparison',
		'isBriefEntry',
		'isBriefError',
		'isBriefErrorCode',
		'isBriefHash',
		'isBriefId',
		'isBriefLockCondition',
		'isBriefRecord',
		'isBriefTrackerOptions',
		'isBriefVerifier',
		'isBriefWire',
		'isBriefWireDecision',
		'isLine',
		'isText',
		'lineShape',
		'matchesBriefClause',
		'normalizeBrief',
		'normalizeNumeral',
		'parseBriefJSON',
		'parseBriefMarkdown',
		'parseBriefRecord',
		'parseBulletGroups',
		'parseClauseText',
		'parseEntry',
		'parseWire',
		'renderBrief',
		'renderBriefStatus',
		'reviseBrief',
		'scanBrief',
		'scanEntry',
		'scanGrounding',
		'settlementToEntries',
		'snapshotBrief',
		'snapshotBriefEntry',
		'snapshotBriefRecord',
		'subjectToGivens',
		'textShape',
		'textToFencedLines',
	].sort(),
)

describe('@orkestrel/brief barrel exports and end-to-end contract workflow', () => {
	it('exposes the public runtime API surface', () => {
		expect(Object.keys(barrel).sort()).toEqual(EXPECTED_RUNTIME_EXPORTS)
		expect(Object.keys(barrel)).toHaveLength(87)
		expect('createBriefCompiler' in barrel).toBe(false)
		expect('createBriefManager' in barrel).toBe(false)
	})

	it('runs creation, Markdown round-trip, tracker progression, workflow/memory projection, scratch admission, and revision', () => {
		const brief = buildFullBrief()
		const markdown = renderBrief(brief)
		const parsed = requireValue(parseBriefMarkdown(markdown), 'round-tripped Markdown brief parses')
		expect(briefToHash(parsed)).toBe(briefToHash(brief))

		const tracker = createBriefTracker(parsed)
		const dispatchOpen = briefToDispatch(tracker.brief, tracker.entries)
		const ticket = buildTicket({
			schema: 'MetricExtract',
			outcome: 'c1',
			fields: ['revenue', 'status'],
			sources: ['Observed metrics: errors=0 and revenue=500.', 'Audit trace: revenue=500 matched.'],
		})
		const wire = parseWire(
			'Check: rev 500 500 same\nReadings: vals=[500]\n{"revenue":500,"status":"met"}\nVerdict: met',
		)
		const admission = admitWire(ticket, wire, buildWireContract())
		expect(admission.verdict).toBe('accepted')
		if (admission.verdict !== 'accepted') throw new Error('Expected accepted wire admission')
		tracker.add(admission.entry)

		const phase = briefToPhase(tracker.brief, tracker.entries)
		const fromWorkflow = settlementToEntries(tracker.brief, {
			results: phase.definition.tasks.map((task) => ({ task, status: 'completed' })),
		})
		for (const entry of fromWorkflow) tracker.add(entry)
		expect(tracker.status.state).toBe('done')

		const commit = briefToCommit(tracker.brief, tracker.entries, { session: 'integration-s1' })
		expect(commit.artifact.hash).toBe(tracker.hash)

		const dispatchAfter = briefToDispatch(tracker.brief, tracker.entries)
		expect(dispatchAfter.contract).toBe(dispatchOpen.contract)

		const revised = reviseBrief(tracker.snapshot(), { output: 'Updated deliverable format' })
		expect(revised.brief.parent).toBe(tracker.hash)
		expect(revised.entries.some((e) => e.event === 'settle')).toBe(true)
		tracker.destroy()
	})
})
