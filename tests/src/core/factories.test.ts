import { createBriefContract, createBriefTracker, createEntryContract } from '@src/core'
import { describe, expect, it } from 'vitest'
import { buildFullBrief, buildMinimalBrief, captureBriefError } from '../../setup.js'

describe('factory doors', () => {
	it('creates live BriefTracker and closed Brief contract bundles', () => {
		const tracker = createBriefTracker(buildMinimalBrief())
		expect(tracker.status.state).toBe('ready')
		tracker.destroy()

		const contract = createBriefContract()
		expect(contract.is(buildFullBrief())).toBe(true)
		expect(contract.is({ goal: 'x', outcomes: [] })).toBe(false)
	})

	it('compiles entry contracts excluding uncapped spend and lockless lock limits and validating options', () => {
		const full = buildFullBrief()
		const modelContract = createEntryContract(full)
		expect(modelContract.is({ event: 'settle', outcome: 'o1', met: true, evidence: 'ok' })).toBe(
			true,
		)
		expect(
			modelContract.is({ event: 'settle', outcome: 'missing', met: true, evidence: 'ok' }),
		).toBe(false)
		expect(modelContract.is({ event: 'decide', gap: 'g1', answer: 'final' })).toBe(true)
		expect(modelContract.is({ event: 'note', text: 'observation' })).toBe(true)
		expect(modelContract.is({ event: 'spend', limit: 'turns', amount: 1 })).toBe(false)

		const allEvents = createEntryContract(full, { events: ['spend', 'lock', 'trip'] })
		expect(allEvents.is({ event: 'spend', limit: 'turns', amount: 3 })).toBe(true)
		expect(allEvents.is({ event: 'spend', limit: 'errCap', amount: 1 })).toBe(false)
		expect(allEvents.is({ event: 'lock', limit: 'srcLock', satisfied: true })).toBe(true)
		expect(allEvents.is({ event: 'lock', limit: 'turns', satisfied: true })).toBe(false)
		expect(allEvents.is({ event: 'trip', limit: 'errCap', evidence: 'tripped' })).toBe(true)

		expect(
			captureBriefError(() =>
				createEntryContract(buildMinimalBrief(), { events: ['decide', 'trip'] }),
			).code,
		).toBe('INVALID')
		expect(
			captureBriefError(() =>
				Reflect.apply(createEntryContract, undefined, [full, { events: 'note' }]),
			).code,
		).toBe('INVALID')
	})
})
