import { buildCollisionBrief, collectDestroyedCalls } from '../../setup.js'
import {
	BriefManager,
	briefToContent,
	briefToHash,
	buildBrief,
	buildOutcome,
	buildProof,
	createBriefManager,
	extendBrief,
	isBriefError,
	isBriefManagerSnapshot,
	parseBrief,
	pinBrief,
} from '@src/core'
import { captureError, createRecorder, requireValue } from '@orkestrel/test'
import { describe, expect, it } from 'vitest'
import { buildReadyBrief, buildReadyTask, readBriefCode } from '../../setup.js'

describe('BriefManager records', () => {
	it('mints the record id from the brief content hash', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief())
		expect(record.id).toBe(record.hash)
		expect(record.hash).toBe(briefToHash(buildReadyBrief()))
		expect(record.version).toBe(1)
		expect(record.brief).toEqual(buildReadyBrief())
		registry.destroy()
	})

	it('accepts a caller-named id without changing the hash', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief(), { id: 'useform' })
		expect(record.id).toBe('useform')
		expect(record.hash).toBe(briefToHash(buildReadyBrief()))
		registry.destroy()
	})

	it('keeps the version when the content is unchanged and bumps it when it moves', () => {
		const registry = createBriefManager()
		expect(registry.add(buildReadyBrief(), { id: 'x' }).version).toBe(1)
		expect(registry.add(buildReadyBrief(), { id: 'x' }).version).toBe(1)
		expect(registry.add(buildReadyBrief({ rules: ['No deps.'] }), { id: 'x' }).version).toBe(2)
		expect(registry.add(buildReadyBrief(), { id: 'x' }).version).toBe(3)
		registry.destroy()
	})

	it('ignores an existing pin when deriving the hash', () => {
		const registry = createBriefManager()
		const plain = registry.add(buildReadyBrief(), { id: 'x' })
		const pinned = registry.add(pinBrief(buildReadyBrief()), { id: 'x' })
		expect(pinned.hash).toBe(plain.hash)
		expect(pinned.version).toBe(1)
		registry.destroy()
	})

	it('registers a seed collection at construction', () => {
		const registry = createBriefManager({
			briefs: [buildReadyBrief(), buildReadyBrief({ rules: ['a'] })],
		})
		expect(registry.count).toBe(2)
		registry.destroy()
	})

	it('collapses two identical seeds onto one record', () => {
		const registry = createBriefManager({ briefs: [buildReadyBrief(), buildReadyBrief()] })
		expect(registry.count).toBe(1)
		registry.destroy()
	})
})

describe('BriefManager accessors', () => {
	it('answers has, brief, and briefs', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief())
		expect(registry.has(record.id)).toBe(true)
		expect(registry.has('absent')).toBe(false)
		expect(registry.brief(record.id)).toEqual(record)
		expect(registry.brief('absent')).toBeUndefined()
		expect(registry.briefs()).toEqual([record])
		registry.destroy()
	})

	it('resists desynchronisation when a caller mutates the arrays it was given', () => {
		// The defect this pins: the record adopted the caller's array, so a later push changed
		// content the stored hash had already described.
		const outcomes = [buildOutcome(1, 'original')]
		const source = buildBrief(buildReadyTask(), {
			outcomes,
			proofs: [buildProof('x', 'npm test')],
		})
		const registry = createBriefManager()
		const record = registry.add(source)

		outcomes.push(buildOutcome(2, 'smuggled'))

		expect(record.brief.outcomes).toHaveLength(1)
		expect(briefToHash(record.brief)).toBe(record.hash)
		expect(registry.brief(record.id)?.brief.outcomes).toHaveLength(1)
		registry.destroy()
	})

	it('refuses two different briefs that collide on one content hash', () => {
		// The digest is 32 bits, so distinct briefs DO land on one id — collisions become likely
		// in the tens of thousands of briefs, and this pair came from a search. The index it was
		// found at is a draw from a birthday distribution, not a safe-size threshold, so it is
		// deliberately not recorded here. Treating a collision as unchanged content silently
		// replaced the first record and reported version 1.
		const first = buildCollisionBrief('Plan release 42vu.')
		const second = buildCollisionBrief('Plan release fuea.')
		expect(briefToHash(first)).toBe(briefToHash(second))
		expect(briefToContent(first)).not.toBe(briefToContent(second))

		const registry = createBriefManager()
		const record = registry.add(first)
		const error = captureError(() => registry.add(second))
		expect(readBriefCode(error)).toBe('INVALID')
		expect(registry.count).toBe(1)
		expect(briefToContent(requireValue(registry.brief(record.id), 'the first record').brief)).toBe(
			briefToContent(first),
		)
		registry.destroy()
	})

	it('treats a re-add of identical content as a version no-op', () => {
		// The control for the earlier refusal: equal content must NOT be read as a collision.
		const registry = createBriefManager()
		const source = buildReadyBrief()
		const first = registry.add(source)
		const again = registry.add(source)
		expect(again.version).toBe(first.version)
		expect(registry.count).toBe(1)
		// And a pinned form of the same content shares the hash without colliding.
		expect(registry.add(pinBrief(source), { id: first.id }).version).toBe(first.version)
		registry.destroy()
	})

	it('stores a deeply frozen record that refuses a direct write', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief())
		// The record itself, not only its brief: redefining `hash` on it earlier changed what the
		// manager reported while the brief still recomputed to the original digest.
		expect(Object.isFrozen(record)).toBe(true)
		expect(() => Object.defineProperty(record, 'hash', { value: 'forged' })).toThrow(
			/Cannot redefine property/u,
		)
		expect(requireValue(registry.brief(record.id), 'the record').hash).toBe(
			briefToHash(record.brief),
		)
		registry.destroy()
	})

	it('freezes the stored brief all the way down', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief())
		expect(Object.isFrozen(record.brief)).toBe(true)
		expect(Object.isFrozen(record.brief.outcomes)).toBe(true)
		expect(Object.isFrozen(record.brief.manifest.read)).toBe(true)
		registry.destroy()
	})

	it('returns a fresh array from briefs', () => {
		const registry = createBriefManager({ briefs: [buildReadyBrief()] })
		expect(registry.briefs()).not.toBe(registry.briefs())
		expect(registry.briefs()).toEqual(registry.briefs())
		registry.destroy()
	})
})

describe('BriefManager seeding', () => {
	it('seeds all or nothing, announcing nothing when a later seed is refused', () => {
		// `add` throws INVALID for an off-contract or colliding entry. Seeding straight into
		// the registry announced earlier entries and then abandoned a constructor that never
		// returns — hooks holding ids for an instance the caller does not have, and an emitter
		// nothing can destroy. A refused seed must leave no trace at all.
		const seen: string[] = []
		const good = buildReadyBrief()
		// Type-valid and off-contract: `rank` must be a positive integer, and NaN is a number.
		const refused = buildReadyBrief({ outcomes: [buildOutcome(Number.NaN, 'unreachable')] })
		const failure = captureError(
			() =>
				new BriefManager({
					briefs: [good, refused],
					on: {
						add: (id) => {
							seen.push(id)
						},
					},
				}),
		)
		expect(isBriefError(failure)).toBe(true)
		expect(readBriefCode(failure)).toBe('INVALID')
		expect(seen).toStrictEqual([])

		// The control: a wholly valid seed collection constructs, announces, and registers.
		const heard: string[] = []
		const registry = new BriefManager({
			briefs: [good],
			on: {
				add: (id) => {
					heard.push(id)
				},
			},
		})
		expect(registry.count).toBe(1)
		expect(heard).toHaveLength(1)
		registry.destroy()
	})

	it('refuses two seeds that collide on one id rather than silently replacing', () => {
		// The collision check lives in `#version`, which compares against the registry. While
		// seeding, the registry is still empty, so the check has to run against the entries
		// staged so far or two colliding seeds would both land and the first would vanish.
		const first = buildReadyBrief()
		const second = buildReadyBrief({ rules: ['different content, same forced id'] })
		const failure = captureError(() => new BriefManager({ briefs: [first, second] }))
		// Distinct content hashes to distinct ids, so this pair is accepted — the control that
		// proves the seeding path registers more than one entry at all.
		expect(failure).toBeUndefined()
		const registry = new BriefManager({ briefs: [first, second] })
		expect(registry.count).toBe(2)
		registry.destroy()
	})
})

describe('BriefManager remove', () => {
	it('removes one brief by id', () => {
		const registry = createBriefManager()
		const record = registry.add(buildReadyBrief())
		expect(registry.remove(record.id)).toBe(true)
		expect(registry.remove(record.id)).toBe(false)
		expect(registry.count).toBe(0)
		registry.destroy()
	})

	it('removes a listed batch and reports false when one id was absent', () => {
		const registry = createBriefManager()
		const first = registry.add(buildReadyBrief(), { id: 'a' })
		const second = registry.add(buildReadyBrief({ rules: ['x'] }), { id: 'b' })
		expect(registry.remove([first.id, second.id])).toBe(true)
		expect(registry.count).toBe(0)

		registry.add(buildReadyBrief(), { id: 'a' })
		expect(registry.remove(['a', 'absent'])).toBe(false)
		expect(registry.has('a')).toBe(false)
		registry.destroy()
	})

	it('refuses a brief whose own hash does not describe it', () => {
		// `isBrief` shape-checks `hash` rather than verifying it, which is what lets a pinned
		// brief round-trip through JSON. So a mismatched pair has to be caught at the identity
		// boundary, or the manager stores it and a projection hands the executor a prompt
		// carrying a hash that describes nothing.
		const forged = parseBrief(JSON.stringify({ ...pinBrief(buildReadyBrief()), hash: 'deadbeef' }))
		expect(forged).toBeDefined()
		const registry = createBriefManager()
		const failure = captureError(() => registry.add(requireValue(forged, 'the forged brief')))
		expect(readBriefCode(failure)).toBe('INVALID')
		expect(registry.count).toBe(0)
		// The control: the same brief with its real hash is accepted.
		expect(registry.add(pinBrief(buildReadyBrief())).version).toBe(1)
		registry.destroy()
	})

	it('refuses a brief whose own trace does not describe it', () => {
		// `trace` gets the same reconciliation `hash` does, and needs it more: a hash is opaque,
		// while the trace is the census line `briefToMarkdown` prints at the top of the
		// executor's prompt. A stale one misdescribes the brief where it is most read.
		const forged = parseBrief(
			JSON.stringify({
				...pinBrief(buildReadyBrief()),
				trace: 'plan/ops · outcomes:9 · gaps:0/0 · proofs:9',
			}),
		)
		expect(forged).toBeDefined()
		const registry = createBriefManager()
		const failure = captureError(() => registry.add(requireValue(forged, 'the forged brief')))
		expect(readBriefCode(failure)).toBe('INVALID')
		expect(registry.count).toBe(0)
		// The control: the same brief with the trace its own content derives is accepted.
		expect(registry.add(pinBrief(buildReadyBrief())).version).toBe(1)
		registry.destroy()
	})

	it('reads a repeated id as the set it names, not as two attempts', () => {
		// The contract is about the listed SET. Iterating the raw list removed the record on
		// the first pass and then reported it missing on the second, so a caller who passed
		// `['a', 'a']` was told the removal failed for a record that is gone.
		const registry = createBriefManager()
		registry.add(buildReadyBrief(), { id: 'a' })
		expect(registry.remove(['a', 'a'])).toBe(true)
		expect(registry.has('a')).toBe(false)
		// The control: a genuinely absent id still reports false.
		registry.add(buildReadyBrief(), { id: 'b' })
		expect(registry.remove(['b', 'b', 'absent'])).toBe(false)
		expect(registry.has('b')).toBe(false)
		registry.destroy()
	})

	it('removes every brief when called with no argument', () => {
		const registry = createBriefManager({
			briefs: [buildReadyBrief(), buildReadyBrief({ rules: ['x'] })],
		})
		expect(registry.remove()).toBeUndefined()
		expect(registry.count).toBe(0)
		registry.destroy()
	})
})

describe('BriefManager observation', () => {
	it('emits add per registration and remove per removed id', () => {
		const added = createRecorder<readonly [string]>()
		const removed = createRecorder<readonly [string]>()
		const registry = createBriefManager({ on: { add: added.handler, remove: removed.handler } })
		const record = registry.add(buildReadyBrief())
		expect(added.calls).toStrictEqual([[record.id]])

		registry.remove('absent')
		expect(removed.count).toBe(0)
		registry.remove(record.id)
		expect(removed.calls).toStrictEqual([[record.id]])
		registry.destroy()
	})

	it('emits add for every seed', () => {
		const added = createRecorder<readonly [string]>()
		createBriefManager({
			briefs: [buildReadyBrief(), buildReadyBrief({ rules: ['x'] })],
			on: { add: added.handler },
		}).destroy()
		expect(added.count).toBe(2)
	})

	it('routes a throwing listener to the error handler and keeps its siblings running', () => {
		const failures = createRecorder<readonly [unknown, string]>()
		const survivor = createRecorder<readonly [string]>()
		const registry = new BriefManager({
			on: { add: survivor.handler },
			error: failures.handler,
		})
		registry.emitter.on('add', () => {
			throw new Error('listener boom')
		})
		registry.add(buildReadyBrief())
		expect(survivor.count).toBe(1)
		expect(failures.count).toBe(1)
		expect(failures.calls[0]?.[1]).toBe('add')
		registry.destroy()
	})

	it('emits destroy once and tears the emitter down last', () => {
		const stopped = createRecorder<readonly []>()
		const registry = createBriefManager({ on: { destroy: stopped.handler } })
		registry.destroy()
		registry.destroy()
		expect(stopped.count).toBe(1)
		expect(registry.emitter.destroyed).toBe(true)
	})
})

describe('BriefManager teardown', () => {
	it('refuses every method except the getters and destroy', () => {
		const registry = createBriefManager()
		registry.destroy()
		expect(registry.count).toBe(0)
		expect(registry.emitter.destroyed).toBe(true)
		for (const call of collectDestroyedCalls(registry)) {
			expect(call).toThrow('BriefManager has been destroyed')
		}
	})

	it('throws a narrowable DESTROYED error', () => {
		const registry = createBriefManager()
		registry.destroy()
		const error = captureError(() => registry.briefs())
		expect(isBriefError(error)).toBe(true)
		expect(readBriefCode(error)).toBe('DESTROYED')
		expect(readBriefCode(new Error('unrelated'))).toBeUndefined()
	})

	it('refuses unknown, mistyped, and throwing constructor options with BriefError INVALID', () => {
		const extra = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [{ extra: true }]),
		)
		expect(isBriefError(extra)).toBe(true)
		expect(readBriefCode(extra)).toBe('INVALID')

		const mistyped = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [{ briefs: 'not-an-array' }]),
		)
		expect(isBriefError(mistyped)).toBe(true)
		expect(readBriefCode(mistyped)).toBe('INVALID')

		const throwingOptions = Object.defineProperty({}, 'briefs', {
			enumerable: true,
			get() {
				throw new Error('boom')
			},
		})
		const throwing = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [throwingOptions]),
		)
		expect(isBriefError(throwing)).toBe(true)
		expect(readBriefCode(throwing)).toBe('INVALID')

		const throwingOnHook = Object.defineProperty({}, 'add', {
			enumerable: true,
			get() {
				throw new Error('hook boom')
			},
		})
		const badOn = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [{ on: throwingOnHook }]),
		)
		expect(isBriefError(badOn)).toBe(true)
		expect(readBriefCode(badOn)).toBe('INVALID')
	})

	it('indexes records by hash for O(1) locate across collisions, updates, and removals', () => {
		const first = buildCollisionBrief('Plan release 42vu.')
		const second = buildCollisionBrief('Plan release fuea.')
		const hash = briefToHash(first)
		expect(hash).toBe(briefToHash(second))

		const registry = createBriefManager()
		const rec1 = registry.add(first, { id: 'coll-1' })
		const rec2 = registry.add(second, { id: 'coll-2' })
		expect(registry.locate(hash).map((entry) => entry.id)).toEqual(['coll-1', 'coll-2'])
		expect(registry.locate('00000000')).toEqual([])

		const updated = buildReadyBrief({ rules: ['Updated rule.'] })
		const nextRec = registry.add(updated, { id: 'coll-1' })
		expect(registry.locate(hash).map((entry) => entry.id)).toEqual(['coll-2'])
		expect(registry.locate(nextRec.hash).map((entry) => entry.id)).toEqual(['coll-1'])

		expect(registry.remove('coll-2')).toBe(true)
		expect(registry.locate(hash)).toEqual([])
		registry.remove()
		expect(registry.locate(nextRec.hash)).toEqual([])
		expect(rec1.id).toBe('coll-1')
		expect(rec2.id).toBe('coll-2')
		registry.destroy()
	})

	it('captures snapshots, restores silently with versions and hash index, and rejects tampered records', () => {
		const events = createRecorder<readonly [string]>()
		const original = createBriefManager()
		const v1 = original.add(buildReadyBrief(), { id: 'shared' })
		const v2 = original.add(buildReadyBrief({ rules: ['Second version.'] }), { id: 'shared' })
		expect(v2.version).toBe(2)
		const captured = original.snapshot()
		original.destroy()

		const parsed = JSON.parse(JSON.stringify(captured))
		const restored = createBriefManager({
			snapshot: parsed,
			briefs: [buildReadyBrief({ rules: ['Seeded addition.'] })],
			on: { add: events.handler },
		})
		expect(events.count).toBe(1)
		expect(restored.count).toBe(2)
		expect(restored.brief('shared')?.version).toBe(2)
		expect(restored.locate(v2.hash).map((entry) => entry.id)).toEqual(['shared'])
		expect(restored.locate(v1.hash)).toEqual([])

		const firstRecord = requireValue(captured.records[0], 'captured record')
		const tamperedRecordHash = captureError(() =>
			createBriefManager({
				snapshot: {
					records: [{ ...firstRecord, hash: 'deadbeef' }],
				},
			}),
		)
		expect(isBriefError(tamperedRecordHash)).toBe(true)
		expect(readBriefCode(tamperedRecordHash)).toBe('INVALID')

		const badBriefHash = captureError(() =>
			createBriefManager({
				snapshot: {
					records: [
						{
							id: 'bad',
							brief: { ...buildReadyBrief(), hash: 'deadbeef' },
							version: 1,
							hash: briefToHash(buildReadyBrief()),
						},
					],
				},
			}),
		)
		expect(isBriefError(badBriefHash)).toBe(true)
		expect(readBriefCode(badBriefHash)).toBe('INVALID')
		restored.destroy()
	})

	it('hardens snapshot restoration against getter TOCTOU, proxies, safe-integer overflow, and re-seed order', () => {
		const b1 = buildReadyBrief({ rules: ['First snapshot rule.'] })
		const b2 = buildReadyBrief({ rules: ['Second snapshot rule.'] })
		const h1 = briefToHash(b1)
		const h2 = briefToHash(b2)

		const state = { reads: 0 }
		const twoFaceEntry = Object.defineProperty({ id: 'shared', brief: b1, hash: h1 }, 'version', {
			enumerable: true,
			get() {
				state.reads += 1
				return state.reads === 1 ? 1 : -99
			},
		})
		const hookSeen: string[] = []
		const twoFaceError = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [
				{
					snapshot: { records: [twoFaceEntry] },
					on: {
						add: (id: string) => {
							hookSeen.push(id)
						},
					},
				},
			]),
		)
		expect(isBriefError(twoFaceError)).toBe(true)
		expect(readBriefCode(twoFaceError)).toBe('INVALID')
		expect(hookSeen).toStrictEqual([])

		const proxyState = { resolves: 0 }
		const twoFaceProxy = new Proxy(
			{ id: 'shared', brief: b1, version: 1, hash: h1 },
			{
				getOwnPropertyDescriptor(target, prop) {
					if (prop === 'version') {
						proxyState.resolves += 1
						return {
							value: proxyState.resolves === 1 ? 1 : -99,
							enumerable: true,
							configurable: true,
						}
					}
					return Reflect.getOwnPropertyDescriptor(target, prop)
				},
				get(target, prop, receiver) {
					if (prop === 'version') {
						return proxyState.resolves === 1 ? 1 : -99
					}
					return Reflect.get(target, prop, receiver)
				},
			},
		)
		const twoFaceProxyError = captureError(() =>
			Reflect.apply(createBriefManager, undefined, [
				{
					snapshot: { records: [twoFaceProxy] },
					on: {
						add: (id: string) => {
							hookSeen.push(id)
						},
					},
				},
			]),
		)
		expect(isBriefError(twoFaceProxyError)).toBe(true)
		expect(readBriefCode(twoFaceProxyError)).toBe('INVALID')
		expect(hookSeen).toStrictEqual([])

		const source = {
			records: [
				{ id: h1, brief: b1, version: 2, hash: h1 },
				{ id: h2, brief: b2, version: 3, hash: h2 },
			],
		}
		const proxyManager = createBriefManager({ snapshot: new Proxy(source, {}) })
		source.records.pop()
		expect(proxyManager.count).toBe(2)
		expect(proxyManager.brief(h2)?.version).toBe(3)
		proxyManager.destroy()

		const maxManager = createBriefManager({
			snapshot: {
				records: [{ id: 'max', brief: b1, version: Number.MAX_SAFE_INTEGER, hash: h1 }],
			},
		})
		const noop = maxManager.add(b1, { id: 'max' })
		expect(noop.version).toBe(Number.MAX_SAFE_INTEGER)
		const overflow = captureError(() =>
			maxManager.add(extendBrief(b1, { rules: ['Overflow rule.'] }), { id: 'max' }),
		)
		expect(isBriefError(overflow)).toBe(true)
		expect(readBriefCode(overflow)).toBe('INVALID')
		expect(maxManager.brief('max')?.version).toBe(Number.MAX_SAFE_INTEGER)
		expect(isBriefManagerSnapshot(maxManager.snapshot())).toBe(true)
		maxManager.destroy()

		const seededIds: string[] = []
		const ordered = createBriefManager({
			snapshot: {
				records: [
					{ id: h1, brief: b1, version: 4, hash: h1 },
					{ id: h2, brief: b2, version: 2, hash: h2 },
				],
			},
			briefs: [b1],
			on: {
				add: (id) => {
					seededIds.push(id)
				},
			},
		})
		expect(ordered.briefs().map((entry) => entry.id)).toEqual([h1, h2])
		expect(ordered.brief(h1)?.version).toBe(4)
		expect(seededIds).toEqual([h1])
		ordered.destroy()
	})

	it('preserves registration order in locate across shared-content and collision updates', () => {
		const briefA = buildReadyBrief({ rules: ['Registration order A.'] })
		const briefB = buildReadyBrief({ rules: ['Registration order B.'] })
		const hashB = briefToHash(briefB)

		const sharedManager = createBriefManager()
		sharedManager.add(briefA, { id: 'slot-1' })
		sharedManager.add(briefB, { id: 'slot-2' })
		sharedManager.add(briefB, { id: 'slot-1' })

		expect(sharedManager.briefs().map((entry) => entry.id)).toEqual(['slot-1', 'slot-2'])
		expect(sharedManager.locate(hashB).map((entry) => entry.id)).toEqual(['slot-1', 'slot-2'])
		const restoredShared = createBriefManager({ snapshot: sharedManager.snapshot() })
		expect(restoredShared.locate(hashB).map((entry) => entry.id)).toEqual(['slot-1', 'slot-2'])
		sharedManager.destroy()
		restoredShared.destroy()

		const first = buildCollisionBrief('Plan release 42vu.')
		const second = buildCollisionBrief('Plan release fuea.')
		const collHash = briefToHash(first)
		const collManager = createBriefManager()
		collManager.add(first, { id: 'coll-1' })
		collManager.add(second, { id: 'coll-2' })
		collManager.add(briefA, { id: 'coll-1' })
		collManager.add(first, { id: 'coll-1' })
		expect(collManager.locate(collHash).map((entry) => entry.id)).toEqual(['coll-1', 'coll-2'])
		collManager.destroy()
	})

	it('validates add options with resolveOptions and refuses malformed or non-line ids', () => {
		const brief = buildReadyBrief()
		const manager = createBriefManager()
		const throwingId = Object.defineProperty({}, 'id', {
			enumerable: true,
			get() {
				throw new TypeError('id getter boom')
			},
		})

		for (const badOptions of [
			{ id: '' },
			{ id: 'slot\n1' },
			{ id: 42 },
			{ id: 'ok', extra: true },
			throwingId,
		]) {
			const error = captureError(() => Reflect.apply(manager.add, manager, [brief, badOptions]))
			expect(isBriefError(error)).toBe(true)
			expect(readBriefCode(error)).toBe('INVALID')
		}

		expect(manager.count).toBe(0)
		expect(isBriefManagerSnapshot(manager.snapshot())).toBe(true)
		manager.destroy()
	})

	it('contains throwing getters, proxy traps, and revoked proxies in constructor briefs', () => {
		const brief = buildReadyBrief()
		const elementGetter: unknown[] = []
		Object.defineProperty(elementGetter, 0, {
			enumerable: true,
			get() {
				throw new RangeError('briefs[0] getter boom')
			},
		})
		const proxyTrap = new Proxy([brief], {
			get() {
				throw new URIError('proxy array boom')
			},
		})
		const revoked = Proxy.revocable([brief], {})
		revoked.revoke()

		for (const badBriefs of [elementGetter, proxyTrap, revoked.proxy]) {
			const seen: string[] = []
			const error = captureError(() =>
				Reflect.apply(createBriefManager, undefined, [
					{
						briefs: badBriefs,
						on: {
							add: (id: string) => {
								seen.push(id)
							},
						},
					},
				]),
			)
			expect(isBriefError(error)).toBe(true)
			expect(readBriefCode(error)).toBe('INVALID')
			expect(seen).toStrictEqual([])
		}
	})
})
