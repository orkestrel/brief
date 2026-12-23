import { createRecorder } from '@orkestrel/test'
import { BriefError, briefToHash, isBrief, scanBrief } from '@src/core'
import { describe, expect, it } from 'vitest'
import {
	buildAccessorBrief,
	buildFullBrief,
	buildLargeEntries,
	buildMinimalBrief,
	buildSeededBrief,
	buildSingleReadBriefProxy,
	buildSingleReadEntryProxy,
	buildStandingReasonDefinition,
	buildTexts,
	buildWireContract,
	buildWireTicket,
	captureBriefError,
	findFalseStandingConclusions,
	measureGrowth,
	proveStandingReasonParity,
} from './setup.js'

describe('brief test setup fixtures', () => {
	it('builds structurally valid minimal, full, and seeded briefs across generator modes', () => {
		const minimal = buildMinimalBrief()
		const full = buildFullBrief()
		expect(isBrief(minimal)).toBe(true)
		expect(isBrief(full)).toBe(true)
		expect(scanBrief(minimal)).toStrictEqual([])
		expect(scanBrief(full)).toStrictEqual([])
		for (const seed of [0, 1, 2, 3, 4, 17]) {
			const seeded = buildSeededBrief(seed)
			expect(isBrief(seeded)).toBe(true)
			expect(scanBrief(seeded)).toStrictEqual([])
		}
		expect(buildLargeEntries(4)).toHaveLength(4)
	})

	it('provides working wire contract, bounded ticket, proxy probes, and error helpers', () => {
		const contract = buildWireContract()
		expect(contract.is({ revenue: 1200, status: 'met' })).toBe(true)
		expect(contract.is({ revenue: 1200 })).toBe(false)
		const ticket = buildWireTicket()
		expect(ticket.tokens).toBeLessThanOrEqual(ticket.ceiling)
		const caught = captureBriefError(() => {
			throw new BriefError('Boom', { code: 'LIMIT' })
		})
		expect(caught.code).toBe('LIMIT')
		expect(contract.is({ revenue: 5, status: 'unmet' })).toBe(true)

		const accessorRecorder = createRecorder<[]>()
		const accessorBrief = buildAccessorBrief(accessorRecorder)
		expect(typeof accessorBrief).toBe('object')
		expect(accessorRecorder.count).toBe(0)

		const briefRecorder = createRecorder<[]>()
		const proxyBrief = buildSingleReadBriefProxy(briefRecorder)
		expect(proxyBrief).toBeDefined()

		const entryRecorder = createRecorder<[]>()
		const proxyEntry = buildSingleReadEntryProxy(entryRecorder)
		expect(proxyEntry).toBeDefined()
		expect(briefToHash(buildMinimalBrief())).toHaveLength(16)
	})

	it('builds every text up to a length and refuses quadratic growth', () => {
		expect(buildTexts(['a', '1'], 2)).toStrictEqual(['', 'a', '1', 'aa', 'a1', '1a', '11'])
		const small = `${'0'.repeat(5_000)}1`
		const large = `${'0'.repeat(20_000)}1`
		expect(measureGrowth((text) => text.replace(/0+$/u, ''), small, large)).toBeGreaterThan(10)
	})

	it('asserts only positive conclusions on the standing reasoner definition and proves reachable parity', () => {
		expect(findFalseStandingConclusions(buildStandingReasonDefinition())).toStrictEqual([])
		const proof = proveStandingReasonParity()
		expect(proof.checked).toBe(68)
		expect(proof.total).toBe(128)
		expect(proof.mismatches).toStrictEqual([])
	})
})
