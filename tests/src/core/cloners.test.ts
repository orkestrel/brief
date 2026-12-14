import { createRecorder } from '@orkestrel/test'
import {
	briefToHash,
	freezeGraph,
	snapshotBrief,
	snapshotBriefEntry,
	snapshotBriefRecord,
} from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildAccessorBrief,
	buildFullBrief,
	buildSingleReadBriefProxy,
	captureBriefError,
} from '../../setup.js'

describe('freezeGraph and owned snapshots', () => {
	it('freezes nested plain object and array graphs in place including cycles', () => {
		const cyclic: Record<string, unknown> = { list: [{ label: 'ok' }] }
		cyclic.self = cyclic
		const frozen = freezeGraph(cyclic)
		expect(frozen).toBe(cyclic)
		expect(Object.isFrozen(frozen)).toBe(true)
		expect(Object.isFrozen(frozen.list)).toBe(true)
	})

	it('captures deeply frozen owned snapshots of briefs, entries, and records', () => {
		const input = buildFullBrief()
		const ownedBrief = snapshotBrief(input)
		expect(ownedBrief).toEqual(input)
		expect(Object.getPrototypeOf(ownedBrief)).toBeNull()
		expect(Object.isFrozen(ownedBrief)).toBe(true)
		expect(Object.isFrozen(ownedBrief.outcomes)).toBe(true)

		const ownedEntry = snapshotBriefEntry({ event: 'note', text: 'ok' })
		expect(Object.isFrozen(ownedEntry)).toBe(true)

		const ownedRecord = snapshotBriefRecord({
			brief: input,
			hash: briefToHash(input),
			entries: [ownedEntry],
		})
		expect(Object.isFrozen(ownedRecord)).toBe(true)
		expect(Object.isFrozen(ownedRecord.entries)).toBe(true)
	})

	it('enforces single-read proxy ownership and throws BriefError INVALID on accessors or invalid values', () => {
		const counter = createRecorder<[]>()
		const proxy = buildSingleReadBriefProxy(counter)
		const snapshot = snapshotBrief(proxy)
		expect(snapshot.goal).toBe('Verify minimal specification')
		expect(counter.count).toBe(1)

		const accessorCounter = createRecorder<[]>()
		expect(captureBriefError(() => snapshotBrief(buildAccessorBrief(accessorCounter))).code).toBe(
			'INVALID',
		)
		expect(accessorCounter.count).toBe(0)

		expect(captureBriefError(() => snapshotBrief({ goal: '', outcomes: [] })).code).toBe('INVALID')
		expect(
			captureBriefError(() => snapshotBriefEntry({ event: 'spend', limit: 'turns', amount: -5 }))
				.code,
		).toBe('INVALID')
		expect(
			captureBriefError(() =>
				snapshotBriefRecord({ brief: buildFullBrief(), hash: 'bad', entries: [] }),
			).code,
		).toBe('INVALID')
	})
})
