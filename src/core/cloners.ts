import type { Brief, BriefEntry, BriefRecord } from './types.js'
import {
	attempt,
	cloneJSONRecord,
	INTRINSICS,
	isArray,
	isRecord,
	isSuccess,
} from '@orkestrel/contract'
import { BriefError } from './errors.js'
import { isBrief, isBriefEntry, isBriefRecord } from './validators.js'

/** Freezes plain arrays and objects owned by this package recursively in place. */
export function freezeGraph<T>(value: T): T {
	const stack: unknown[] = [value]
	const seen = new INTRINSICS.set<unknown>()
	while (stack.length > 0) {
		const current = stack[stack.length - 1]
		stack.length -= 1
		if (current === null || typeof current !== 'object' || seen.has(current)) continue
		seen.add(current)
		if (isArray(current)) {
			for (let i = 0; i < current.length; i += 1) stack[stack.length] = current[i]
			INTRINSICS.freeze(current)
		} else if (isRecord(current)) {
			const keys = INTRINSICS.keys(current)
			for (let i = 0; i < keys.length; i += 1) {
				const key = keys[i]
				if (key !== undefined) stack[stack.length] = INTRINSICS.reflect.read(current, key)
			}
			INTRINSICS.freeze(current)
		}
	}
	return value
}

/** Captures an owned, deeply frozen clone of one {@link Brief} using a single accessor pass. */
export function snapshotBrief(value: unknown): Brief {
	const copy = attempt(() => cloneJSONRecord(value))
	if (!isSuccess(copy)) throw new BriefError('Invalid JSON', { code: 'INVALID', cause: copy.error })
	if (!isBrief(copy.value)) throw new BriefError('Invalid brief', { code: 'INVALID' })
	return copy.value
}

/** Captures an owned, deeply frozen clone of one {@link BriefEntry} using a single accessor pass. */
export function snapshotBriefEntry(value: unknown): BriefEntry {
	const copy = attempt(() => cloneJSONRecord(value))
	if (!isSuccess(copy)) throw new BriefError('Invalid JSON', { code: 'INVALID', cause: copy.error })
	if (!isBriefEntry(copy.value)) throw new BriefError('Invalid entry', { code: 'INVALID' })
	return copy.value
}

/** Captures an owned, deeply frozen clone of one {@link BriefRecord} using a single accessor pass. */
export function snapshotBriefRecord(value: unknown): BriefRecord {
	const copy = attempt(() => cloneJSONRecord(value))
	if (!isSuccess(copy)) throw new BriefError('Invalid JSON', { code: 'INVALID', cause: copy.error })
	if (!isBriefRecord(copy.value)) throw new BriefError('Invalid record', { code: 'INVALID' })
	return copy.value
}
