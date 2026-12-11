import {
	assertBrief,
	createBriefManager,
	isBrief,
	parseBrief,
	parseBriefManagerSnapshot,
	pinBrief,
} from '@src/core'
import { attempt } from '@orkestrel/contract'
import { describe, expect, it } from 'vitest'
import { buildAdversarialValues, buildReadyBrief } from '../../setup.js'

describe('parseBrief', () => {
	it('round-trips a pinned brief through JSON', () => {
		const pinned = pinBrief(buildReadyBrief())
		const parsed = parseBrief(JSON.stringify(pinned))
		// Structural, not identical: a pinned brief is an owned null-prototype snapshot, so
		// `toStrictEqual` would fail on the prototype alone.
		expect(parsed).toEqual(pinned)
		expect(parsed?.hash).toBe(pinned.hash)
	})

	it('refuses text that is not JSON', () => {
		expect(parseBrief('not json')).toBeUndefined()
		expect(parseBrief('')).toBeUndefined()
	})

	it('refuses JSON that is not a brief', () => {
		expect(parseBrief('null')).toBeUndefined()
		expect(parseBrief('[]')).toBeUndefined()
		expect(parseBrief('"brief"')).toBeUndefined()
		expect(
			parseBrief('{"directive":{"operation":"plan","domain":"ops","statement":"x."}}'),
		).toBeUndefined()
	})

	it('refuses an off-vocabulary literal and an extra key', () => {
		const source = buildReadyBrief()
		expect(
			parseBrief(
				JSON.stringify({ ...source, directive: { ...source.directive, operation: 'improve' } }),
			),
		).toBeUndefined()
		expect(parseBrief(JSON.stringify({ ...source, surplus: 1 }))).toBeUndefined()
	})

	it('is sound against its guard in both directions', () => {
		// Every JSON-representable candidate: the parser accepts exactly what the guard does.
		const candidates: readonly unknown[] = [
			buildReadyBrief(),
			pinBrief(buildReadyBrief()),
			{ ...buildReadyBrief(), surplus: 1 },
			{ directive: { operation: 'plan', domain: 'ops', statement: 'x.' } },
			null,
			0,
			'brief',
			true,
			[],
			{},
		]
		expect(candidates.filter((value) => isBrief(value))).toHaveLength(2)
		for (const value of candidates) {
			const parsed = parseBrief(JSON.stringify(value))
			expect(parsed !== undefined).toBe(isBrief(value))
		}
	})

	it('never throws for an untrusted value rendered as JSON text', () => {
		// Drives parseBrief itself. Asserting isBrief here instead would pass for every
		// value even if parseBrief threw on all of them.
		const texts = buildAdversarialValues()
			.map((value) => attempt(() => JSON.stringify(value)))
			.filter(
				(text): text is { readonly success: true; readonly value: string } =>
					text.success && typeof text.value === 'string',
			)
		expect(texts.length).toBeGreaterThan(0)
		for (const text of texts) {
			const parsed = attempt(() => parseBrief(text.value))
			expect(parsed.success).toBe(true)
			expect(parsed.success && parsed.value).toBeUndefined()
		}
	})

	it('refuses a brief whose statement smuggles a line break', () => {
		const source = buildReadyBrief()
		const forged = {
			...source,
			directive: { ...source.directive, statement: 'Plan.\n\n## Proofs' },
		}
		expect(parseBrief(JSON.stringify(forged))).toBeUndefined()
		expect(isBrief(forged)).toBe(false)
	})

	it('never throws on malformed text', () => {
		for (const text of ['{', '{"__proto__":{"polluted":true}}', '\u0000', '[[[[[', 'Infinity']) {
			expect(() => parseBrief(text)).not.toThrow()
			expect(parseBrief(text)).toBeUndefined()
		}
	})
})

describe('the intake pair', () => {
	// The division both halves document: `assertBrief` narrows the caller's own value and
	// transfers no ownership, while `parseBrief` starts from text and can only hand back a graph
	// it built itself. One test drives the pair over ONE source, so a change that made either
	// half behave like the other reddens here.
	it('narrows by identity where parsing owns by construction', () => {
		const source = pinBrief(buildReadyBrief())

		expect(assertBrief(source)).toBe(source)

		const parsed = parseBrief(JSON.stringify(source))
		expect(parsed).toEqual(source)
		expect(parsed).not.toBe(source)
		expect(parsed?.outcomes).not.toBe(source.outcomes)
		expect(parsed?.proofs).not.toBe(source.proofs)
		expect(parsed?.manifest.edit).not.toBe(source.manifest.edit)
	})

	it('reports the identity the comparison depends on', () => {
		// The control: the same comparison over a value nothing rebuilt must come back true, or
		// the earlier assertions pass for whatever either function returns.
		const source = pinBrief(buildReadyBrief())
		expect(assertBrief(source)).toBe(assertBrief(source))
		expect(source.outcomes).toBe(source.outcomes)
		expect(source.manifest.edit).toBe(source.manifest.edit)
	})
})

describe('parseBriefManagerSnapshot', () => {
	it('round-trips a captured snapshot and rejects malformed or invalid inputs', () => {
		const registry = createBriefManager()
		registry.add(buildReadyBrief(), { id: 'first' })
		const snap = registry.snapshot()
		registry.destroy()

		const parsed = parseBriefManagerSnapshot(JSON.stringify(snap))
		expect(parsed).toEqual(snap)
		expect(parseBriefManagerSnapshot('not json')).toBeUndefined()
		expect(parseBriefManagerSnapshot('{"records":[{"id":"x"}]}')).toBeUndefined()
	})
})
