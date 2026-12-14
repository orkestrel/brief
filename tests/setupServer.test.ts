import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { listMatrices } from '@orkestrel/test/server'
import { describe, expect, it } from 'vitest'
import { resolveBriefMatrixDirectory } from './setupServer.js'

describe('resolveBriefMatrixDirectory', () => {
	it('resolves the tracked matrices fixture directory with the package scopes', () => {
		const directory = resolveBriefMatrixDirectory()
		expect(existsSync(directory)).toBe(true)
		expect(existsSync(join(directory, 'standing.md'))).toBe(true)
		expect(listMatrices(directory)).toStrictEqual([
			'admission',
			'limit',
			'revision',
			'standing',
			'tracker',
			'wire',
		])
	})
})
