import { createLogicalReasoner, createReason } from '@orkestrel/reason'
import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	executeScenarios,
	readMatrixCheck,
	renderMatrixFindings,
	renderMatrixOwed,
	replaceMatrixOutcome,
	replaceMatrixRow,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixReason,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { listMatrices, readMatrices, readMatrix } from '@orkestrel/test/server'
import { BRIEF_EVENTS, BRIEF_WIRE_DECISIONS, createBriefTracker } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	BRIEF_ADMISSION_SPOKEN,
	BRIEF_LIMIT_SPOKEN,
	BRIEF_REVISION_SPOKEN,
	BRIEF_STANDING_SPOKEN,
	BRIEF_TRACKER_EVENTS,
	BRIEF_TRACKER_INITIAL,
	BRIEF_TRACKER_SPOKEN,
	BRIEF_TRACKER_STATES,
	BRIEF_TRACKER_TERMINAL,
	BRIEF_WIRE_SPOKEN,
	buildAdmissionCases,
	buildFullBrief,
	buildLimitCases,
	buildRevisionCases,
	buildStandingCases,
	buildStandingReasonDefinition,
	buildTrackerCases,
	buildTrackerScenarios,
	buildWireCases,
	findFalseStandingConclusions,
	proveStandingReasonParity,
} from './setup.js'
import { resolveBriefMatrixDirectory } from './setupServer.js'

const MATRIX_DIRECTORY = resolveBriefMatrixDirectory()
const EXPECTED_MATRICES = Object.freeze([
	'admission',
	'limit',
	'revision',
	'standing',
	'tracker',
	'wire',
])

describe('brief matrix inventory', () => {
	it('discovers and parses all six tracked matrices with zero static or owed findings', () => {
		expect(listMatrices(MATRIX_DIRECTORY)).toStrictEqual([...EXPECTED_MATRICES])
		const matrices = readMatrices(MATRIX_DIRECTORY)
		expect(matrices.map((matrix) => matrix.scope)).toStrictEqual([...EXPECTED_MATRICES])
		expect(renderMatrixFindings(matrices.flatMap((matrix) => scanMatrix(matrix)))).toBe('')
		const owed = collectMatrixOwed(matrices)
		expect(owed).toStrictEqual([])
		expect(renderMatrixOwed(owed)).toBe('')
	})
})

describe('standing decision matrix', () => {
	const standing = readMatrix(MATRIX_DIRECTORY, 'standing')
	const cases = buildStandingCases()
	const subjects = cases.map((entry) => entry.subject)

	it('passes static, spoken, idle, silent, and live status precedence scans', () => {
		expect(renderMatrixFindings(scanMatrix(standing))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(standing, BRIEF_STANDING_SPOKEN))).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(standing, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(standing, subjects, 'standing'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(standing, cases, 'ruled'))).toBe('')
	})

	it('detects planted row drops, mutated verdicts, conflicts, and ungrounded prose', () => {
		const dropped = dropMatrixRow(standing, 'standing-1')
		expect(scanMatrixSilent(dropped, subjects, 'standing').length).toBeGreaterThan(0)
		expect(
			scanMatrixCases(
				replaceMatrixOutcome(standing, 'standing-1', 'standing', 'blocked'),
				cases,
				'ruled',
			).length,
		).toBeGreaterThan(0)
		expect(
			scanMatrix(appendMatrixConflict(standing, 'standing-1', 'standing', 'blocked')).length,
		).toBeGreaterThan(0)
		const ungrounded = replaceMatrixWhy(
			replaceMatrixRow(standing, 'standing-2', (row) => ({ ...row, checks: [] })),
			'standing-2',
			'Checks faults without matching column rule.',
		)
		expect(scanMatrixSpoken(ungrounded, BRIEF_STANDING_SPOKEN).length).toBeGreaterThan(0)
	})

	it('proves standing.md through scanMatrixReason and 7-bit standing parity against @orkestrel/reason', () => {
		expect(findFalseStandingConclusions(buildStandingReasonDefinition())).toStrictEqual([])
		const reason = createReason({ reasoners: [createLogicalReasoner()] })
		try {
			expect(renderMatrixFindings(scanMatrixReason(standing, subjects, reason))).toBe('')
		} finally {
			reason.destroy()
		}
		const proof = proveStandingReasonParity()
		expect(proof.checked).toBe(68)
		expect(proof.total).toBe(128)
		expect(proof.mismatches).toStrictEqual([])
	})
})

describe('limit, admission, revision, and wire matrices', () => {
	it('proves the limit matrix against live spend, clause, trip, and lock folding', () => {
		const matrix = readMatrix(MATRIX_DIRECTORY, 'limit')
		const cases = buildLimitCases()
		const subjects = cases.map((c) => c.subject)
		expect(renderMatrixFindings(scanMatrix(matrix))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(matrix, BRIEF_LIMIT_SPOKEN))).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(matrix, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'limit'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'standing'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'ruled'))).toBe('')
	})

	it('proves the admission matrix against live scanBrief and scanEntry gates', () => {
		const matrix = readMatrix(MATRIX_DIRECTORY, 'admission')
		const cases = buildAdmissionCases()
		const subjects = cases.map((c) => c.subject)
		expect(renderMatrixFindings(scanMatrix(matrix))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(matrix, BRIEF_ADMISSION_SPOKEN))).toBe('')
		expect(renderMatrixFindings(scanMatrixUnlisted(matrix, 'event', BRIEF_EVENTS))).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(matrix, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'verdict'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'code'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'ruled'))).toBe('')
	})

	it('proves the revision matrix against live reviseBrief lineage and carry behavior', () => {
		const matrix = readMatrix(MATRIX_DIRECTORY, 'revision')
		const cases = buildRevisionCases()
		const subjects = cases.map((c) => c.subject)
		expect(renderMatrixFindings(scanMatrix(matrix))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(matrix, BRIEF_REVISION_SPOKEN))).toBe('')
		expect(renderMatrixFindings(scanMatrixUnlisted(matrix, 'event', BRIEF_EVENTS))).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(matrix, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'linked'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'disposition'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'ruled'))).toBe('')
	})

	it('proves the wire matrix against live parseWire and admitWire gates', () => {
		const matrix = readMatrix(MATRIX_DIRECTORY, 'wire')
		const cases = buildWireCases()
		const subjects = cases.map((c) => c.subject)
		expect(renderMatrixFindings(scanMatrix(matrix))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(matrix, BRIEF_WIRE_SPOKEN))).toBe('')
		expect(
			renderMatrixFindings(
				scanMatrixUnlisted(matrix, 'decision', [...BRIEF_WIRE_DECISIONS, 'missing']),
			),
		).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(matrix, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'verdict'))).toBe('')
		expect(renderMatrixFindings(scanMatrixSilent(matrix, subjects, 'code'))).toBe('')
		expect(renderMatrixFindings(scanMatrixCases(matrix, cases, 'ruled'))).toBe('')
	})
})

describe('tracker lifecycle transition matrix', () => {
	const trackerMatrix = readMatrix(MATRIX_DIRECTORY, 'tracker')
	const cases = buildTrackerCases()
	const subjects = cases.map((c) => c.subject)

	it('satisfies state-event completeness, catalog coverage, and transition invariants', () => {
		expect(renderMatrixFindings(scanMatrix(trackerMatrix))).toBe('')
		expect(
			renderMatrixFindings(
				scanMatrixTransitions(trackerMatrix, {
					states: BRIEF_TRACKER_STATES,
					events: BRIEF_TRACKER_EVENTS,
					initial: BRIEF_TRACKER_INITIAL,
					terminal: BRIEF_TRACKER_TERMINAL,
				}),
			),
		).toBe('')
		expect(
			renderMatrixFindings(scanMatrixUnlisted(trackerMatrix, 'from', BRIEF_TRACKER_STATES)),
		).toBe('')
		expect(
			renderMatrixFindings(scanMatrixUnlisted(trackerMatrix, 'event', BRIEF_TRACKER_EVENTS)),
		).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(trackerMatrix, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(trackerMatrix, BRIEF_TRACKER_SPOKEN))).toBe('')
	})

	it('matches live BriefTracker transitions and sequential scenarios', async () => {
		expect(renderMatrixFindings(scanMatrixCases(trackerMatrix, cases, 'ruled'))).toBe('')
		await executeScenarios(buildTrackerScenarios(), () => ({
			tracker: createBriefTracker(buildFullBrief()),
		}))
	})

	it('detects planted transition drops, terminal exits, sink rows, and unlisted catalogs', () => {
		const dropped = dropMatrixRow(trackerMatrix, 'tracker-1')
		expect(
			scanMatrixTransitions(dropped, {
				states: BRIEF_TRACKER_STATES,
				events: BRIEF_TRACKER_EVENTS,
				initial: BRIEF_TRACKER_INITIAL,
				terminal: BRIEF_TRACKER_TERMINAL,
			}).length,
		).toBeGreaterThan(0)
		const terminalExit = replaceMatrixOutcome(trackerMatrix, 'tracker-24', 'to', 'ready')
		expect(
			scanMatrixTransitions(terminalExit, {
				states: BRIEF_TRACKER_STATES,
				events: BRIEF_TRACKER_EVENTS,
				initial: BRIEF_TRACKER_INITIAL,
				terminal: BRIEF_TRACKER_TERMINAL,
			}).length,
		).toBeGreaterThan(0)
		const activeSink = trackerMatrix.rows
			.filter((row) =>
				row.checks.some(
					(check) => check.field === 'from' && readMatrixCheck(check, { from: 'active' }) === 'met',
				),
			)
			.reduce(
				(current, row) => replaceMatrixOutcome(current, row.id, 'to', 'active'),
				trackerMatrix,
			)
		expect(
			scanMatrixTransitions(activeSink, {
				states: BRIEF_TRACKER_STATES,
				events: BRIEF_TRACKER_EVENTS,
				initial: BRIEF_TRACKER_INITIAL,
				terminal: BRIEF_TRACKER_TERMINAL,
			}).length,
		).toBeGreaterThan(0)
		expect(
			scanMatrixUnlisted(trackerMatrix, 'from', [...BRIEF_TRACKER_STATES, 'orphan']).length,
		).toBeGreaterThan(0)
	})
})
