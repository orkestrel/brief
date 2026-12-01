import { resolveRoot } from '@orkestrel/test'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Resolves the repository directory holding tracked Markdown decision matrices. */
export function resolveBriefMatrixDirectory(): string {
	return join(fileURLToPath(resolveRoot(import.meta)), 'tests', 'fixtures', 'matrices')
}
