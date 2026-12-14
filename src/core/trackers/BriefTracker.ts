import type { EmitterErrorHandler, EmitterHooks, EmitterInterface } from '@orkestrel/emitter'
import type {
	Brief,
	BriefEntry,
	BriefRecord,
	BriefStatus,
	BriefTrackerEventMap,
	BriefTrackerInterface,
	BriefTrackerOptions,
} from '../types.js'
import {
	arrayOf,
	defaultOption,
	INTRINSICS,
	isFunction,
	isRecord,
	optionalOption,
	optionFaultToError,
	pickDefined,
	resolveOptionFields,
} from '@orkestrel/contract'
import { Emitter } from '@orkestrel/emitter'
import { snapshotBriefEntry } from '../cloners.js'
import { EMPTY_ENTRIES } from '../constants.js'
import { BriefError } from '../errors.js'
import {
	briefToHash,
	computeBriefStatus,
	normalizeBrief,
	scanBrief,
	scanEntry,
} from '../helpers.js'

/** Tracks append-only {@link BriefEntry} updates over one immutable content-addressed {@link Brief}. */
export class BriefTracker implements BriefTrackerInterface {
	readonly #brief: Brief
	readonly #hash: string
	readonly #entries: BriefEntry[]
	readonly #emitter: Emitter<BriefTrackerEventMap>
	#destroyed: boolean

	/** Constructs a tracker validating `brief`, optional seed `entries`, and listener hooks; throws `BriefError` when invalid or refused. */
	constructor(brief: Brief, options?: BriefTrackerOptions) {
		const resolved = resolveOptionFields(
			options,
			{
				entries: defaultOption(
					arrayOf((_v): _v is unknown => true),
					EMPTY_ENTRIES,
				),
				on: optionalOption((v): v is EmitterHooks<BriefTrackerEventMap> => isRecord(v)),
				error: optionalOption((v): v is EmitterErrorHandler => isFunction(v)),
			},
			{
				door: 'BriefTracker',
				refuse: (f) =>
					new BriefError(optionFaultToError(f, 'BriefTracker').message, {
						code: 'INVALID',
						context: { path: f.path },
					}),
			},
		)
		const owned = normalizeBrief(brief)
		const faults = scanBrief(owned)
		if (faults.length > 0)
			throw new BriefError(faults[0]?.message ?? 'Invalid brief', {
				code: 'REFUSED',
				context: { faults },
			})
		const staged: BriefEntry[] = []
		for (const entry of resolved.entries) {
			const ownedEntry = snapshotBriefEntry(entry)
			const entryFaults = scanEntry(owned, staged, ownedEntry)
			if (entryFaults.length > 0)
				throw new BriefError(entryFaults[0]?.message ?? 'Entry refused', {
					code: 'REFUSED',
					context: { faults: entryFaults },
				})
			staged.push(ownedEntry)
		}
		this.#brief = owned
		this.#hash = briefToHash(owned)
		this.#entries = staged
		this.#emitter = new Emitter(pickDefined({ on: resolved.on, error: resolved.error }))
		this.#destroyed = false
	}

	/** Holds the typed event emitter carrying entry, trip, complete, and destroy events. */
	get emitter(): EmitterInterface<BriefTrackerEventMap> {
		return this.#emitter
	}

	/** Holds the immutable normalized brief tracked by this instance. */
	get brief(): Brief {
		return this.#brief
	}

	/** Holds the 16-hex 64-bit content hash of `brief`. */
	get hash(): string {
		return this.#hash
	}

	/** Holds a frozen copy of all appended entries in registration order; throws `BriefError` when destroyed. */
	get entries(): readonly BriefEntry[] {
		this.#assertAlive()
		return INTRINSICS.freeze([...this.#entries])
	}

	/** Computes the derived {@link BriefStatus} across all appended entries; throws `BriefError` when destroyed. */
	get status(): BriefStatus {
		this.#assertAlive()
		return computeBriefStatus(this.#brief, this.#entries)
	}

	/** Validates and appends one raw {@link BriefEntry}, emitting events and returning the next {@link BriefStatus}. */
	add(entry: BriefEntry): BriefStatus {
		this.#assertAlive()
		const owned = snapshotBriefEntry(entry)
		const faults = scanEntry(this.#brief, this.#entries, owned)
		if (faults.length > 0)
			throw new BriefError(faults[0]?.message ?? 'Entry refused', {
				code: 'REFUSED',
				context: { faults },
			})
		const priorLimits = computeBriefStatus(this.#brief, this.#entries).limits
		this.#entries.push(owned)
		const next = computeBriefStatus(this.#brief, this.#entries)
		if (owned.event === 'settle') this.#emitter.emit('settle', owned)
		else if (owned.event === 'ask') this.#emitter.emit('ask', owned)
		else if (owned.event === 'decide') this.#emitter.emit('decide', owned)
		else if (owned.event === 'note') this.#emitter.emit('note', owned)
		else if (owned.event === 'spend') this.#emitter.emit('spend', owned)
		else this.#emitter.emit('limit', owned)
		for (let i = 0; i < next.limits.length; i += 1) {
			const limit = next.limits[i]
			const prior = priorLimits[i]
			if (limit !== undefined && limit.tripped && prior?.tripped !== true)
				this.#emitter.emit('trip', limit)
		}
		if (next.state === 'done') this.#emitter.emit('complete', next)
		return next
	}

	/** Captures an immutable portable {@link BriefRecord} snapshot of the brief, hash, and entries. */
	snapshot(): BriefRecord {
		this.#assertAlive()
		return INTRINSICS.freeze({
			brief: this.#brief,
			hash: this.#hash,
			entries: INTRINSICS.freeze([...this.#entries]),
		})
	}

	/** Tears down the tracker idempotently, releasing its entries and emitter. */
	destroy(): void {
		if (this.#destroyed) return
		this.#destroyed = true
		this.#entries.length = 0
		this.#emitter.emit('destroy')
		this.#emitter.destroy()
	}

	#assertAlive(): void {
		if (this.#destroyed)
			throw new BriefError('BriefTracker has been destroyed', { code: 'DESTROYED' })
	}
}
