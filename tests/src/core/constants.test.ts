import { CURRENCY_CODES } from '@src/core'
import { describe, expect, it } from 'vitest'

describe('CURRENCY_CODES', () => {
	it('lists 178 frozen, sorted, distinct codes of three capital letters', () => {
		expect(CURRENCY_CODES).toHaveLength(178)
		expect(Object.isFrozen(CURRENCY_CODES)).toBe(true)
		expect(CURRENCY_CODES.filter((code) => !/^[A-Z]{3}$/.test(code))).toEqual([])
		expect([...CURRENCY_CODES].sort()).toEqual(CURRENCY_CODES)
		expect(new Set(CURRENCY_CODES).size).toBe(178)
	})
})
