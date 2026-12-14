import type { BriefErrorCode, BriefErrorOptions } from './types.js'
import {
	defaultOption,
	holds,
	INTRINSICS,
	isFunction,
	isInstance,
	isObject,
	isRecord,
	isUndefined,
	notOf,
	optionalOption,
	resolveOptionFields,
} from '@orkestrel/contract'
import { BRIEF_ERROR_BRAND } from './constants.js'
import { isBriefErrorCode } from './validators.js'

/** Represents the error class thrown for invalid caller inputs, blocked limits, or destroyed trackers. */
export class BriefError extends Error {
	readonly code: BriefErrorCode
	readonly context?: Readonly<Record<string, unknown>>

	/** Constructs a branded error; `options.code` defaults to `'INVALID'` and throws `ContractError` on invalid options. */
	constructor(message: string, options?: BriefErrorOptions) {
		const resolved = resolveOptionFields(
			options,
			{
				code: defaultOption(isBriefErrorCode, 'INVALID'),
				context: optionalOption(isRecord),
				cause: optionalOption(notOf(isUndefined)),
			},
			{ door: 'BriefError' },
		)
		super(message, resolved.cause !== undefined ? { cause: resolved.cause } : undefined)
		Object.defineProperty(this, BRIEF_ERROR_BRAND, { value: this })
		this.name = 'BriefError'
		this.code = resolved.code
		if (resolved.context !== undefined) this.context = resolved.context
	}
}

/** Narrows an unknown caught value to a {@link BriefError} with valid own `code` and `context`. */
export function isBriefError(value: unknown): value is BriefError {
	return holds(() => {
		if (!isInstance(value, INTRINSICS.error)) return false
		if (INTRINSICS.prototype(value) === INTRINSICS.error.prototype) return false
		const brand = INTRINSICS.describe(value, BRIEF_ERROR_BRAND)
		if (brand?.value !== value) return false
		if (!INTRINSICS.own(value, 'code')) return false
		const code = INTRINSICS.reflect.read(value, 'code')
		const context = INTRINSICS.own(value, 'context')
			? INTRINSICS.reflect.read(value, 'context')
			: undefined
		return (
			isBriefErrorCode(code) &&
			(context === undefined ||
				isRecord(context) ||
				(isObject(context) && !INTRINSICS.array(context)) ||
				isFunction(context))
		)
	})
}
