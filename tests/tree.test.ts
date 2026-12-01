import {
	appendMatrixConflict,
	collectMatrixOwed,
	dropMatrixRow,
	executeScenarios,
	filterMatrixRows,
	renderMatrixFindings,
	renderMatrixOwed,
	replaceMatrixOutcome,
	replaceMatrixRow,
	replaceMatrixWhy,
	scanMatrix,
	scanMatrixCases,
	scanMatrixIdle,
	scanMatrixSilent,
	scanMatrixSpoken,
	scanMatrixTransitions,
	scanMatrixUnlisted,
} from '@orkestrel/test'
import { listMatrices, readMatrices, readMatrix } from '@orkestrel/test/server'
import { createBriefManager } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	BRIEF_MANAGER_EVENTS,
	BRIEF_MANAGER_GUARDS,
	BRIEF_MANAGER_INITIAL,
	BRIEF_MANAGER_SPOKEN,
	BRIEF_MANAGER_STATES,
	BRIEF_MANAGER_TERMINAL,
	BRIEF_READINESS_SPOKEN,
	buildManagerCases,
	buildManagerScenarios,
	buildReadinessCases,
} from './setup.js'
import { resolveBriefMatrixDirectory } from './setupServer.js'

const MATRIX_DIRECTORY = resolveBriefMatrixDirectory()

describe('brief matrix inventory', () => {
	it('discovers and parses every tracked matrix with zero static or owed findings', () => {
		expect(listMatrices(MATRIX_DIRECTORY)).toStrictEqual(['manager', 'readiness'])
		const matrices = readMatrices(MATRIX_DIRECTORY)
		expect(matrices.map((matrix) => matrix.scope)).toStrictEqual(['manager', 'readiness'])
		const findings = matrices.flatMap((matrix) => scanMatrix(matrix))
		expect(renderMatrixFindings(findings)).toBe('')
		const owed = collectMatrixOwed(matrices)
		expect(owed).toStrictEqual([])
		expect(renderMatrixOwed(owed)).toBe('')
	})
})

describe('readiness decision matrix', () => {
	const readiness = readMatrix(MATRIX_DIRECTORY, 'readiness')
	const cases = buildReadinessCases()
	const subjects = cases.map((entry) => entry.subject)

	it('passes static conflict, spoken grounding, and idle-row scans', () => {
		expect(renderMatrixFindings(scanMatrix(readiness))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(readiness, BRIEF_READINESS_SPOKEN))).toBe('')
		expect(renderMatrixFindings(scanMatrixIdle(readiness, subjects))).toBe('')
	})

	it('covers all readiness outcome keys without silent subjects or behavioral drift', () => {
		expect(renderMatrixFindings(scanMatrixCases(readiness, cases, 'ruled'))).toBe('')
		for (const key of [
			'emitted',
			'specified',
			'aimed',
			'proven',
			'disjoint',
			'granted',
			'single',
		]) {
			expect(renderMatrixFindings(scanMatrixSilent(readiness, subjects, key))).toBe('')
		}
	})

	it('detects planted row drops, outcome mutations, conflicts, and ungrounded prose', () => {
		const dropped = dropMatrixRow(readiness, 'readiness-1')
		expect(scanMatrixSilent(dropped, subjects, 'emitted').length).toBeGreaterThan(0)
		expect(scanMatrixCases(dropped, cases, 'ruled').length).toBeGreaterThan(0)

		const mutated = replaceMatrixOutcome(readiness, 'readiness-1', 'emitted', 'blocked')
		expect(scanMatrixCases(mutated, cases, 'ruled').length).toBeGreaterThan(0)

		const conflicted = appendMatrixConflict(readiness, 'readiness-1', 'emitted', 'blocked')
		expect(scanMatrix(conflicted).length).toBeGreaterThan(0)

		const ungrounded = replaceMatrixWhy(
			replaceMatrixRow(readiness, 'readiness-10', (row) => ({ ...row, checks: [] })),
			'readiness-10',
			'Checks blocking gaps without naming the column.',
		)
		expect(scanMatrixSpoken(ungrounded, BRIEF_READINESS_SPOKEN).length).toBeGreaterThan(0)
	})
})

describe('manager lifecycle transition matrix', () => {
	const manager = readMatrix(MATRIX_DIRECTORY, 'manager')
	const cases = buildManagerCases()
	const subjects = cases.map((entry) => entry.subject)

	it('satisfies state-event completeness, catalog coverage, and transition invariants', () => {
		expect(renderMatrixFindings(scanMatrix(manager))).toBe('')
		expect(
			renderMatrixFindings(
				scanMatrixTransitions(manager, {
					states: BRIEF_MANAGER_STATES,
					events: BRIEF_MANAGER_EVENTS,
					initial: BRIEF_MANAGER_INITIAL,
					terminal: BRIEF_MANAGER_TERMINAL,
					guards: BRIEF_MANAGER_GUARDS,
				}),
			),
		).toBe('')
		expect(renderMatrixFindings(scanMatrixUnlisted(manager, 'from', BRIEF_MANAGER_STATES))).toBe('')
		expect(renderMatrixFindings(scanMatrixUnlisted(manager, 'event', BRIEF_MANAGER_EVENTS))).toBe(
			'',
		)
		expect(renderMatrixFindings(scanMatrixIdle(manager, subjects))).toBe('')
		expect(renderMatrixFindings(scanMatrixSpoken(manager, BRIEF_MANAGER_SPOKEN))).toBe('')
	})

	it('matches every live BriefManager transition and sequential door scenario', async () => {
		expect(renderMatrixFindings(scanMatrixCases(manager, cases, 'ruled'))).toBe('')
		await executeScenarios(buildManagerScenarios(), () => ({
			manager: createBriefManager(),
			firstId: 'first',
			secondId: 'second',
		}))
	})

	it('detects planted transition drops, terminal exits, sink states, and unlisted catalogs', () => {
		const dropped = dropMatrixRow(manager, 'manager-1')
		expect(
			scanMatrixTransitions(dropped, {
				states: BRIEF_MANAGER_STATES,
				events: BRIEF_MANAGER_EVENTS,
				initial: BRIEF_MANAGER_INITIAL,
				terminal: BRIEF_MANAGER_TERMINAL,
				guards: BRIEF_MANAGER_GUARDS,
			}).length,
		).toBeGreaterThan(0)

		const terminalExit = replaceMatrixOutcome(manager, 'manager-15', 'to', 'empty')
		expect(
			scanMatrixTransitions(terminalExit, {
				states: BRIEF_MANAGER_STATES,
				events: BRIEF_MANAGER_EVENTS,
				initial: BRIEF_MANAGER_INITIAL,
				terminal: BRIEF_MANAGER_TERMINAL,
				guards: BRIEF_MANAGER_GUARDS,
			}).length,
		).toBeGreaterThan(0)

		const filtered = filterMatrixRows(manager, (row) => row.id !== 'manager-6')
		expect(
			scanMatrixTransitions(filtered, {
				states: BRIEF_MANAGER_STATES,
				events: BRIEF_MANAGER_EVENTS,
				initial: BRIEF_MANAGER_INITIAL,
				terminal: BRIEF_MANAGER_TERMINAL,
				guards: BRIEF_MANAGER_GUARDS,
			}).length,
		).toBeGreaterThan(0)

		expect(
			scanMatrixUnlisted(manager, 'from', [...BRIEF_MANAGER_STATES, 'orphan']).length,
		).toBeGreaterThan(0)
	})
})
