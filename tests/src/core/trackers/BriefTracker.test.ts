import { createRecorder } from '@orkestrel/test'
import { briefToHash, BriefTracker } from '@src/core'
import { describe, expect, it } from 'vitest'
import { buildFullBrief, captureBriefError } from '../../../setup.js'

describe('BriefTracker', () => {
	it('constructs valid state from a normalized brief and emits typed progress events', () => {
		const brief = buildFullBrief()
		const settled: string[] = []
		const tripped: string[] = []
		const completed: string[] = []
		const destroyed: number[] = []

		const tracker = new BriefTracker(brief, {
			entries: [{ event: 'note', text: 'initial note' }],
			on: {
				settle: (entry) => settled.push(entry.outcome),
				trip: (limit) => tripped.push(limit.id),
				complete: (status) => completed.push(status.state),
				destroy: () => {
					destroyed.push(1)
				},
			},
		})
		expect(tracker.hash).toBe(briefToHash(brief))
		expect(tracker.entries).toHaveLength(1)
		expect(tracker.status.state).toBe('active')

		tracker.add({ event: 'settle', outcome: 'o1', met: true, evidence: 'o1 ok' })
		tracker.add({ event: 'settle', outcome: 'c1', met: true, evidence: 'c1 ok' })
		expect(settled).toStrictEqual(['o1', 'c1'])
		expect(completed).toStrictEqual(['done'])

		const snapshot = tracker.snapshot()
		expect(Object.isFrozen(snapshot)).toBe(true)
		expect(Object.isFrozen(snapshot.entries)).toBe(true)
		expect(snapshot.hash).toBe(tracker.hash)

		tracker.add({ event: 'trip', limit: 'turns', evidence: 'ceiling reached' })
		expect(tripped).toStrictEqual(['turns'])

		tracker.destroy()
		tracker.destroy()
		expect(destroyed).toHaveLength(1)
		expect(captureBriefError(() => tracker.entries).code).toBe('DESTROYED')
		expect(captureBriefError(() => tracker.status).code).toBe('DESTROYED')
		expect(captureBriefError(() => tracker.snapshot()).code).toBe('DESTROYED')
	})

	it('refuses invalid constructor options, defective briefs, accessor entries, and sparse entry arrays', () => {
		const defective = buildFullBrief({ outcomes: [{ id: 'o1', text: 'No proof' }] })
		expect(captureBriefError(() => new BriefTracker(defective)).code).toBe('REFUSED')
		expect(
			captureBriefError(() =>
				Reflect.construct(BriefTracker, [buildFullBrief(), { entries: new Array(2) }]),
			).code,
		).toBe('INVALID')
		const entryGetterReads = createRecorder<[]>()
		const accessorEntry = { event: 'note' }
		Object.defineProperty(accessorEntry, 'text', {
			enumerable: true,
			configurable: true,
			get() {
				entryGetterReads.handler()
				return 'note text'
			},
		})
		expect(
			captureBriefError(() =>
				Reflect.construct(BriefTracker, [buildFullBrief(), { entries: [accessorEntry] }]),
			).code,
		).toBe('INVALID')
		expect(entryGetterReads.count).toBe(0)
	})
})
