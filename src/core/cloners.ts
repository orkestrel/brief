import type { Brief } from './types.js'
import { attempt, cloneJSONRecord, isArray, isFunction, isObject } from '@orkestrel/contract'
import { BriefError } from './errors.js'
import { isBrief } from './validators.js'

/**
 * Captures one stable, frozen view of a foreign contract value.
 *
 * @remarks
 * Rebuilds the root and every reachable plain container from its own enumerable members.
 * Unknown own members survive. Each published member absent from that copied own set is read
 * once and materialized, which admits a class that supplies its contract through prototype
 * accessors without leaving later reads attached to the live instance. Non-container leaves
 * retain their identity, including functions that `structuredClone` cannot carry.
 *
 * @param source - The foreign value to capture.
 * @param members - The published root member names to materialize when absent from its own set.
 * @returns A deeply frozen plain view, or `source` itself when it is a primitive.
 *
 * @example
 * ```ts
 * import { captureValue } from '@orkestrel/brief'
 *
 * const leaf = () => 'ready'
 * const owned = captureValue({ leaf }, ['leaf'])
 * Reflect.get(owned, 'leaf') === leaf // true — an uncloneable leaf keeps its identity
 * Object.isFrozen(owned) // true
 * ```
 */
export function captureValue(source: unknown, members: readonly string[]): unknown {
	if (!isObject(source) && !isFunction(source)) {
		return source
	}

	const target: object = isArray(source) ? [] : Object.create(null)
	const seen = new WeakMap<object, object>([[source, target]])
	const captured: object[] = [target]
	const pending: Array<
		readonly [source: object, target: object, members: readonly string[] | undefined]
	> = [[source, target, members]]

	while (pending.length > 0) {
		const frame = pending.pop()
		if (frame === undefined) continue
		const [current, view, expected] = frame
		const own = Reflect.ownKeys(current).flatMap<readonly [PropertyKey, unknown]>((key) => {
			const descriptor = Reflect.getOwnPropertyDescriptor(current, key)
			if (descriptor === undefined || !descriptor.enumerable) return []
			return [[key, 'value' in descriptor ? descriptor.value : Reflect.get(current, key)]]
		})
		const copied = new Set(own.map(([key]) => key))
		const entries = [
			...own,
			...Iterator.from(expected ?? [])
				.filter((key) => !copied.has(key))
				.map<readonly [PropertyKey, unknown]>((key) => [key, Reflect.get(current, key)])
				.toArray(),
		]

		for (const [key, value] of entries) {
			const existing = isObject(value) ? seen.get(value) : undefined
			const prototype =
				isObject(value) && existing === undefined ? Reflect.getPrototypeOf(value) : undefined
			const branch: object | undefined =
				isObject(value) &&
				existing === undefined &&
				(isArray(value) || prototype === null || prototype === Object.prototype)
					? isArray(value)
						? []
						: Object.create(null)
					: undefined
			if (branch !== undefined && isObject(value)) {
				seen.set(value, branch)
				captured.push(branch)
				pending.push([value, branch, undefined])
			}
			const owned = existing ?? branch ?? value
			Reflect.defineProperty(view, key, {
				value: owned,
				enumerable: true,
				configurable: false,
				writable: false,
			})
		}
	}

	for (const view of captured) Object.freeze(view)
	return target
}

/**
 * Returns a deeply owned, deeply frozen copy of a brief, refusing anything off-contract.
 *
 * @remarks
 * The one reading boundary this package has, used by the pin, the registry, and every
 * projection. It matters twice over. A brief built from caller collections ADOPTS those
 * arrays, so a later `outcomes.push` would change content a hash already described. And a
 * caller's object may answer differently on each read, so validating one reading and
 * rendering from a second let a brief that passed the contract render a row it does not
 * contain — this takes ONE reading, validates that, and freezes it.
 *
 * `cloneJSONRecord` is `@orkestrel/contract`'s primitive rather than the ambient
 * `structuredClone`: it deep-freezes, it refuses a value JSON cannot express, and it is a
 * captured import rather than a mutable global. The result is a null-prototype record, so
 * compare it structurally rather than by prototype.
 *
 * This file imports no sibling helper, which is what lets `helpers.ts` consume it without a
 * module cycle.
 *
 * @param source - The brief to snapshot.
 * @returns A deeply frozen `Brief` sharing no reference with `source`.
 * @throws {@link BriefError} `INVALID` when the value is off-contract or JSON cannot express it.
 *
 * @example
 * ```ts
 * import { buildBrief, buildDirective, buildOutcome, snapshotBrief } from '@orkestrel/brief'
 *
 * const outcomes = [buildOutcome(1, 'shipped')]
 * const owned = snapshotBrief(buildBrief(buildDirective('plan', 'ops', 'Plan the release.'), { outcomes }))
 * owned.outcomes === outcomes // false — the alias is broken
 * Object.isFrozen(owned.outcomes) // true
 * ```
 */
export function snapshotBrief(source: Brief): Brief {
	const owned = attempt(() => cloneJSONRecord(source))
	if (!owned.success || !isBrief(owned.value)) {
		throw new BriefError('INVALID', 'Brief carries data that cannot be read as one value', {
			field: 'brief',
		})
	}
	return owned.value
}
