import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'
import type { RecordOptions } from '@orkestrel/interpret'
import type {
	Brief,
	BriefManagerEventMap,
	BriefManagerInterface,
	BriefManagerOptions,
	BriefManagerSnapshot,
	BriefRecord,
} from './types.js'
import { Emitter } from '@orkestrel/emitter'
import {
	attempt,
	cloneJSONRecord,
	defaultOption,
	errorToMessage,
	holds,
	isArray,
	isFunction,
	isRecord,
	isSafeInteger,
	isString,
	optionalOption,
	optionFaultToError,
	pickDefined,
	resolveOptions,
} from '@orkestrel/contract'
import { snapshotBrief } from './cloners.js'
import { BriefError, isBriefError } from './errors.js'
import { briefToContent, briefToHash, briefToTrace } from './helpers.js'
import { isBriefManagerSnapshot, isLine } from './validators.js'

/**
 * Implements the self-owning, versioned and content-hashed brief registry.
 *
 * @remarks
 * Record ids are MINTED from each brief's own content hash unless the caller names one,
 * so registering unchanged content twice is a version no-op and two callers who compiled
 * the same request land on the same id with no coordination. A call after `destroy()`
 * throws `BriefError('DESTROYED', …)`.
 *
 * @example
 * ```ts
 * import { BriefManager, buildBrief, buildDirective } from '@orkestrel/brief'
 *
 * const briefs = new BriefManager()
 * const record = briefs.add(buildBrief(buildDirective('document', 'writing', 'Write the brief guide.')))
 * record.id === record.hash // true
 * briefs.destroy()
 * ```
 */
export class BriefManager implements BriefManagerInterface {
	readonly #emitter: Emitter<BriefManagerEventMap>
	readonly #records = new Map<string, BriefRecord>()
	readonly #hashes = new Map<string, Map<string, BriefRecord>>()
	#destroyed = false

	constructor(options?: BriefManagerOptions) {
		const resolved = resolveOptions(
			options,
			{
				snapshot: optionalOption(isBriefManagerSnapshot),
				briefs: defaultOption(
					(value): value is readonly Brief[] => holds(() => isArray(value)),
					[],
				),
				on: optionalOption((value): value is EmitterHooks<BriefManagerEventMap> =>
					holds(() => isRecord(value)),
				),
				error: optionalOption((value): value is EmitterErrorHandler => isFunction(value)),
			},
			{
				door: 'BriefManager',
				refuse: (fault) => {
					const detail = optionFaultToError(fault, 'BriefManager')
					return new BriefError('INVALID', detail.message, {
						faults: [fault],
						...(detail.cause === undefined ? {} : { cause: detail.cause }),
					})
				},
			},
		)
		// Seeding is ALL-OR-NOTHING. Stage snapshot records and brief seeds before building
		// `#emitter` so any hash/trace mismatch throws before emitting or leaking an unowned
		// emitter. Snapshot entries hydrate silently without `add` events; `briefs` seeds emit.
		const staged = new Map<string, BriefRecord>()
		const restored = new Map<string, BriefRecord>()
		if (resolved.snapshot !== undefined) {
			const captured = attempt(() => cloneJSONRecord(resolved.snapshot))
			if (!captured.success || !isBriefManagerSnapshot(captured.value)) {
				throw new BriefError(
					'INVALID',
					'Brief manager snapshot carries data that cannot be read as one value',
					{ field: 'snapshot' },
				)
			}
			for (const entry of captured.value.records) {
				const record = this.#stageSnapshot(entry)
				restored.set(record.id, record)
				staged.set(record.id, record)
			}
		}
		const added = new Map<string, BriefRecord>()
		const stagedBriefs = attempt(() => {
			for (const entry of resolved.briefs) {
				const record = this.#stage(entry, staged)
				staged.set(record.id, record)
				added.set(record.id, record)
			}
		})
		if (!stagedBriefs.success) {
			if (isBriefError(stagedBriefs.error)) throw stagedBriefs.error
			throw new BriefError('INVALID', errorToMessage(stagedBriefs.error), {
				field: 'briefs',
				cause: stagedBriefs.error,
			})
		}
		const emitterAttempt = attempt(
			() =>
				new Emitter<BriefManagerEventMap>(pickDefined({ on: resolved.on, error: resolved.error })),
		)
		if (!emitterAttempt.success) {
			throw new BriefError('INVALID', errorToMessage(emitterAttempt.error), {
				field: 'on',
				cause: emitterAttempt.error,
			})
		}
		this.#emitter = emitterAttempt.value
		for (const record of restored.values()) {
			this.#records.set(record.id, record)
			this.#index(record)
		}
		for (const record of added.values()) this.#commit(record)
	}

	get emitter(): EmitterInterface<BriefManagerEventMap> {
		return this.#emitter
	}

	get count(): number {
		this.#refuseDestroyed()
		return this.#records.size
	}

	has(id: string): boolean {
		this.#refuseDestroyed()
		return this.#records.has(id)
	}

	brief(id: string): BriefRecord | undefined {
		this.#refuseDestroyed()
		return this.#records.get(id)
	}

	briefs(): readonly BriefRecord[] {
		this.#refuseDestroyed()
		return [...this.#records.values()]
	}

	locate(hash: string): readonly BriefRecord[] {
		this.#refuseDestroyed()
		return [...(this.#hashes.get(hash)?.values() ?? [])]
	}

	snapshot(): BriefManagerSnapshot {
		this.#refuseDestroyed()
		return Object.freeze({
			records: Object.freeze(
				[...this.#records.values()].map((record) =>
					Object.freeze({
						id: record.id,
						brief: snapshotBrief(record.brief),
						version: record.version,
						hash: record.hash,
					}),
				),
			),
		})
	}

	add(brief: Brief, options?: RecordOptions): BriefRecord {
		this.#refuseDestroyed()
		const record = this.#stage(brief, this.#records, options)
		this.#commit(record)
		return record
	}

	remove(ids: readonly string[]): boolean
	remove(id: string): boolean
	remove(): void
	remove(target?: string | readonly string[]): boolean | void {
		this.#refuseDestroyed()
		if (target === undefined) {
			for (const id of [...this.#records.keys()]) this.#discard(id)
			return
		}
		if (isString(target)) return this.#discard(target)
		// Deduplicated, because the contract is about the listed SET. A repeated id was removed
		// on its first pass and then reported missing on its second, so `remove(['a', 'a'])`
		// returned false for a record it had already removed.
		return new Set(target).values().reduce((removed, id) => this.#discard(id) && removed, true)
	}

	destroy(): void {
		if (this.#destroyed) return
		this.#destroyed = true
		this.#records.clear()
		this.#hashes.clear()
		this.#emitter.emit('destroy')
		this.#emitter.destroy()
	}

	// Build the record without registering or announcing it. Split out of `add` so the
	// constructor can validate every seed before committing any: `snapshotBrief` and `#version`
	// both throw INVALID, and seeding straight into the registry left earlier entries announced
	// on an instance that never returned. `against` is the registry to version against — the
	// live one for `add`, the in-progress staging map while seeding, so two colliding seeds are
	// caught the same way two colliding adds are.
	#stage(
		source: Brief,
		against: ReadonlyMap<string, BriefRecord>,
		options?: RecordOptions,
	): BriefRecord {
		const resolvedOptions = resolveOptions(
			options,
			{
				id: optionalOption(isLine),
			},
			{
				door: 'BriefManager.add',
				refuse: (fault) => {
					const detail = optionFaultToError(fault, 'BriefManager.add')
					return new BriefError('INVALID', detail.message, {
						faults: [fault],
						...(detail.cause === undefined ? {} : { cause: detail.cause }),
					})
				},
			},
		)
		// Snapshot first: a record whose brief still aliases the caller's arrays would let a
		// later push change content this hash already described.
		const owned = snapshotBrief(source)
		const hash = briefToHash(owned)
		this.#assertIdentity(owned, hash)
		const id = resolvedOptions.id ?? hash
		const previous = against.get(id)
		return Object.freeze({
			id,
			brief: owned,
			version: previous === undefined ? 1 : this.#version(previous, owned, hash),
			hash,
		})
	}

	#stageSnapshot(entry: BriefRecord): BriefRecord {
		const owned = snapshotBrief(entry.brief)
		const hash = briefToHash(owned)
		if (entry.hash !== hash) {
			throw new BriefError('INVALID', 'Snapshot record hash does not match brief content', {
				field: 'hash',
				hash: entry.hash,
			})
		}
		this.#assertIdentity(owned, hash)
		return Object.freeze({
			id: entry.id,
			brief: owned,
			version: entry.version,
			hash,
		})
	}

	#assertIdentity(owned: Brief, hash: string): void {
		// An inbound brief's own `hash` is shape-checked, not verified — that is what lets a
		// pinned brief round-trip through JSON. So a record arriving with a hash that
		// contradicts its content is refused HERE, at the identity boundary, rather than
		// stored and later projected into an executor's prompt as if it were pinned.
		if (owned.hash !== undefined && owned.hash !== hash) {
			throw new BriefError('INVALID', 'Brief carries a hash that does not describe it', {
				field: 'hash',
				hash: owned.hash,
			})
		}
		// `trace` gets the same reconciliation, and needs it more: `hash` is an opaque digest a
		// reader cannot check, while `trace` is the census line `briefToMarkdown` prints at the
		// top of the executor's prompt. A stale one misdescribes the brief exactly where it is
		// most read.
		const trace = briefToTrace(owned)
		if (owned.trace !== undefined && owned.trace !== trace) {
			throw new BriefError('INVALID', 'Brief carries a trace that does not describe it', {
				field: 'trace',
				trace: owned.trace,
			})
		}
	}

	// Register a staged record and announce it. Nothing here can throw, which is what makes
	// seeding all-or-nothing after every entry has been staged.
	#commit(record: BriefRecord): void {
		const previous = this.#records.get(record.id)
		const moved = previous !== undefined && previous.hash !== record.hash
		if (moved) {
			this.#unindex(previous)
		}
		this.#records.set(record.id, record)
		this.#index(record, moved)
		this.#emitter.emit('add', record.id)
	}

	#index(record: BriefRecord, repositioned = false): void {
		const bucket = this.#hashes.get(record.hash)
		if (bucket === undefined) {
			const created = new Map<string, BriefRecord>()
			created.set(record.id, record)
			this.#hashes.set(record.hash, created)
			return
		}
		if (!repositioned || bucket.has(record.id)) {
			bucket.set(record.id, record)
			return
		}
		const ordered = new Map<string, BriefRecord>()
		for (const [id, entry] of this.#records) {
			if (id === record.id || bucket.has(id)) ordered.set(id, entry)
		}
		this.#hashes.set(record.hash, ordered)
	}

	#unindex(record: BriefRecord): void {
		const bucket = this.#hashes.get(record.hash)
		if (bucket === undefined) return
		bucket.delete(record.id)
		if (bucket.size === 0) this.#hashes.delete(record.hash)
	}

	// The version a re-add earns, and the one place a digest collision is caught. The hash is
	// eight hex digits, so two DIFFERENT briefs can land on one id; treating that as
	// "unchanged content" would silently replace the first and report version 1. Content is
	// compared canonically, and only equal content is a version no-op.
	#version(previous: BriefRecord, incoming: Brief, hash: string): number {
		if (previous.hash !== hash) {
			const next = previous.version + 1
			if (!isSafeInteger(next)) {
				throw new BriefError('INVALID', 'Brief record version exceeds the maximum safe integer', {
					field: 'version',
				})
			}
			return next
		}
		// Compare exactly what the hash describes. `briefToHash` strips `trace` and `hash`
		// first, so a draft and its own pinned form share a hash while their whole records
		// differ — comparing whole records would report that as a collision.
		if (briefToContent(previous.brief) === briefToContent(incoming)) return previous.version
		throw new BriefError(
			'INVALID',
			'Two different briefs share one content hash — name them with distinct ids',
			{ field: 'hash', hash },
		)
	}

	// Deletes one record and emits only when a record was actually there.
	#discard(id: string): boolean {
		const existing = this.#records.get(id)
		if (existing === undefined) return false
		this.#records.delete(id)
		this.#unindex(existing)
		this.#emitter.emit('remove', id)
		return true
	}

	// Every method except the getters and `destroy` refuses a destroyed manager.
	#refuseDestroyed(): void {
		if (this.#destroyed) {
			throw new BriefError('DESTROYED', 'BriefManager has been destroyed')
		}
	}
}
