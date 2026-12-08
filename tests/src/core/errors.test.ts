import { BriefError, isBriefError } from '@src/core'
import { describe, expect, it } from 'vitest'

describe('isBriefError context', () => {
	it('accepts a class instance as context', () => {
		const context = new Date(0)
		const error = new BriefError('INVALID', 'invalid')
		Object.defineProperty(error, 'context', { value: context })
		expect(isBriefError(error)).toBe(true)
		expect(error.context).toBe(context)
	})

	it('accepts a callable object as context', () => {
		const error = new BriefError('INVALID', 'invalid')
		Object.defineProperty(error, 'context', { value: Math.max })
		expect(isBriefError(error)).toBe(true)
		expect(error.context).toBe(Math.max)
	})

	it('accepts every documented BriefErrorCode and rejects bogus codes or plain errors', () => {
		for (const code of [
			'INTERPRET_FAILED',
			'DRAFT_FAILED',
			'GATE_FAILED',
			'PIN_FAILED',
			'BLOCKED',
			'INVALID',
			'DESTROYED',
		] as const) {
			expect(isBriefError(new BriefError(code, 'msg'))).toBe(true)
		}
		const bogus = new BriefError('INVALID', 'bogus')
		Object.defineProperty(bogus, 'code', { value: 'BOGUS' })
		expect(isBriefError(bogus)).toBe(false)
		expect(isBriefError(new Error('plain'))).toBe(false)
	})
})
