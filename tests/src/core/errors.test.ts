import { BRIEF_ERROR_BRAND, BriefError, isBriefError } from '@src/core'
import { describe, expect, it } from 'vitest'
import { captureBriefError } from '../../setup.js'

describe('BriefError', () => {
	it('defaults code to INVALID and stamps the non-enumerable own brand', () => {
		const error = new BriefError('Invalid brief payload')
		expect(error.name).toBe('BriefError')
		expect(error.code).toBe('INVALID')
		expect(error.message).toBe('Invalid brief payload')
		expect(error.context).toBeUndefined()
		expect(isBriefError(error)).toBe(true)
		const brand = Object.getOwnPropertyDescriptor(error, BRIEF_ERROR_BRAND)
		expect(brand?.value).toBe(error)
		expect(brand?.enumerable).toBe(false)
		expect(brand?.writable).toBe(false)
	})

	it('preserves explicit code, context, and non-undefined causes including null', () => {
		const rootCause = new Error('underlying parser fault')
		const withErrorCause = new BriefError('Refused', {
			code: 'REFUSED',
			context: { field: 'outcomes' },
			cause: rootCause,
		})
		expect(withErrorCause.code).toBe('REFUSED')
		expect(withErrorCause.context).toStrictEqual({ field: 'outcomes' })
		expect(withErrorCause.cause).toBe(rootCause)
		expect(isBriefError(withErrorCause)).toBe(true)

		const withNullCause = new BriefError('Null cause allowed', { code: 'LIMIT', cause: null })
		expect(withNullCause.code).toBe('LIMIT')
		expect(withNullCause.cause).toBeNull()
		expect(isBriefError(withNullCause)).toBe(true)
	})

	it('refuses invalid options at the door through resolveOptionFields', () => {
		expect(() => Reflect.construct(BriefError, ['Bad code', { code: 'UNKNOWN' }])).toThrow(
			/valid option/i,
		)
		expect(() =>
			Reflect.construct(BriefError, ['Unknown key', { code: 'INVALID', extraKey: 1 }]),
		).toThrow(/unknown|unexpected|valid/i)
	})
})

describe('isBriefError', () => {
	it('accepts subclasses while rejecting fake brands, proxies, invalid codes, and array contexts', () => {
		class DerivedBriefError extends BriefError {}
		const derived = new DerivedBriefError('Derived fault', { code: 'DESTROYED' })
		expect(isBriefError(derived)).toBe(true)

		const plainError = new Error('Plain error')
		Object.defineProperty(plainError, BRIEF_ERROR_BRAND, { value: plainError })
		expect(isBriefError(plainError)).toBe(false)

		const inheritedCode = Object.create(new BriefError('Parent', { code: 'INVALID' }))
		Object.defineProperty(inheritedCode, BRIEF_ERROR_BRAND, { value: inheritedCode })
		expect(isBriefError(inheritedCode)).toBe(false)

		const arrayContextError = new BriefError('Valid base', { code: 'INVALID' })
		Object.defineProperty(arrayContextError, 'context', { value: ['bad'] })
		expect(isBriefError(arrayContextError)).toBe(false)

		const badCodeError = new BriefError('Bad code override', { code: 'INVALID' })
		Object.defineProperty(badCodeError, 'code', { value: 'UNKNOWN' })
		expect(isBriefError(badCodeError)).toBe(false)

		const proxied = new Proxy(new BriefError('Proxied error', { code: 'INVALID' }), {})
		expect(isBriefError(proxied)).toBe(false)

		expect(isBriefError(null)).toBe(false)
		expect(isBriefError({ code: 'INVALID' })).toBe(false)
		expect(
			captureBriefError(() => {
				throw new BriefError('Limit exceeded', { code: 'LIMIT' })
			}).code,
		).toBe('LIMIT')
	})
})
