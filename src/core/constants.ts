import type {
	BriefAccess,
	BriefComparison,
	BriefEntry,
	BriefErrorCode,
	BriefEvent,
	BriefLockCondition,
	BriefState,
	BriefVerifier,
	BriefWireDecision,
} from './types.js'

/** Lists the admitted access permissions for a brief reference target, frozen. */
export const BRIEF_ACCESSES: readonly BriefAccess[] = Object.freeze([
	'read',
	'write',
	'lock',
	'deny',
])

/** Lists the admitted proof verifier modes for a deliverable outcome, frozen. */
export const BRIEF_VERIFIERS: readonly BriefVerifier[] = Object.freeze([
	'command',
	'contract',
	'metric',
	'artifact',
	'manual',
])

/** Lists the admitted numeric comparison operators for metric clauses, frozen. */
export const BRIEF_COMPARISONS: readonly BriefComparison[] = Object.freeze([
	'below',
	'atMost',
	'equals',
	'atLeast',
	'above',
])

/** Lists the admitted invariant conditions enforced by a limit lock, frozen. */
export const BRIEF_LOCK_CONDITIONS: readonly BriefLockCondition[] = Object.freeze([
	'absent',
	'present',
	'clean',
	'confined',
])

/** Lists the derived lifecycle states computed for a brief and its entries, frozen. */
export const BRIEF_STATES: readonly BriefState[] = Object.freeze([
	'blocked',
	'ready',
	'active',
	'done',
	'stopped',
])

/** Lists every append-only entry event supported by status folding, frozen. */
export const BRIEF_EVENTS: readonly BriefEvent[] = Object.freeze([
	'settle',
	'ask',
	'decide',
	'note',
	'spend',
	'trip',
	'lock',
])

/** Lists the entry events a language model can author inside one-shot entries, excluding host budget events. */
export const MODEL_EVENTS: readonly BriefEvent[] = Object.freeze(['settle', 'decide', 'note'])

/** Lists every machine-readable error code thrown by brief misuse doors, frozen. */
export const BRIEF_ERROR_CODES: readonly BriefErrorCode[] = Object.freeze([
	'INVALID',
	'REFUSED',
	'LIMIT',
	'DESTROYED',
])

/** Lists the closed verdict literals accepted on small-model wire output, frozen. */
export const BRIEF_WIRE_DECISIONS: readonly BriefWireDecision[] = Object.freeze([
	'met',
	'unmet',
	'abstain',
])

/** Lists the alphabetic currency codes of ISO 4217 List One, as SIX published it on 2026-09-17, frozen. */
export const CURRENCY_CODES: readonly string[] = Object.freeze([
	'AED',
	'AFN',
	'ALL',
	'AMD',
	'AOA',
	'ARS',
	'AUD',
	'AWG',
	'AZN',
	'BAM',
	'BBD',
	'BDT',
	'BHD',
	'BIF',
	'BMD',
	'BND',
	'BOB',
	'BOV',
	'BRL',
	'BSD',
	'BTN',
	'BWP',
	'BYN',
	'BZD',
	'CAD',
	'CDF',
	'CHE',
	'CHF',
	'CHW',
	'CLF',
	'CLP',
	'CNY',
	'COP',
	'COU',
	'CRC',
	'CUP',
	'CVE',
	'CZK',
	'DJF',
	'DKK',
	'DOP',
	'DZD',
	'EGP',
	'ERN',
	'ETB',
	'EUR',
	'FJD',
	'FKP',
	'GBP',
	'GEL',
	'GHS',
	'GIP',
	'GMD',
	'GNF',
	'GTQ',
	'GYD',
	'HKD',
	'HNL',
	'HTG',
	'HUF',
	'IDR',
	'ILS',
	'INR',
	'IQD',
	'IRR',
	'ISK',
	'JMD',
	'JOD',
	'JPY',
	'KES',
	'KGS',
	'KHR',
	'KMF',
	'KPW',
	'KRW',
	'KWD',
	'KYD',
	'KZT',
	'LAK',
	'LBP',
	'LKR',
	'LRD',
	'LSL',
	'LYD',
	'MAD',
	'MDL',
	'MGA',
	'MKD',
	'MMK',
	'MNT',
	'MOP',
	'MRU',
	'MUR',
	'MVR',
	'MWK',
	'MXN',
	'MXV',
	'MYR',
	'MZN',
	'NAD',
	'NGN',
	'NIO',
	'NOK',
	'NPR',
	'NZD',
	'OMR',
	'PAB',
	'PEN',
	'PGK',
	'PHP',
	'PKR',
	'PLN',
	'PYG',
	'QAR',
	'RON',
	'RSD',
	'RUB',
	'RWF',
	'SAR',
	'SBD',
	'SCR',
	'SDG',
	'SEK',
	'SGD',
	'SHP',
	'SLE',
	'SOS',
	'SRD',
	'SSP',
	'STN',
	'SVC',
	'SYP',
	'SZL',
	'THB',
	'TJS',
	'TMT',
	'TND',
	'TOP',
	'TRY',
	'TTD',
	'TWD',
	'TZS',
	'UAH',
	'UGX',
	'USD',
	'USN',
	'UYI',
	'UYU',
	'UYW',
	'UZS',
	'VED',
	'VES',
	'VND',
	'VUV',
	'WST',
	'XAD',
	'XAF',
	'XAG',
	'XAU',
	'XBA',
	'XBB',
	'XBC',
	'XBD',
	'XCD',
	'XCG',
	'XDR',
	'XOF',
	'XPD',
	'XPF',
	'XPT',
	'XSU',
	'XTS',
	'XUA',
	'XXX',
	'YER',
	'ZAR',
	'ZMW',
	'ZWG',
])

/** Holds a frozen empty entry array used as default tracker option seed. */
export const EMPTY_ENTRIES: readonly BriefEntry[] = Object.freeze([])

/** Identifies the non-enumerable own brand symbol stamped on every {@link BriefError} instance. */
export const BRIEF_ERROR_BRAND: symbol = Symbol.for('@orkestrel/brief.BriefError')

/** Sets the conservative prompt token budget ceiling for 1024-token scratch contexts. */
export const DEFAULT_TICKET_CEILING = 768

/** Sets the flat-choice outcome threshold beyond which small-model selection degrades without grouping. */
export const MAX_FLAT_OUTCOMES = 20

/** Sets the initial 64-bit FNV-1a offset basis used by content hashing. */
export const FNV64_OFFSET = 0xcbf29ce484222325n

/** Sets the 64-bit FNV-1a prime multiplier used by content hashing. */
export const FNV64_PRIME = 0x100000001b3n

/** Masks BigInt intermediate values to 64 unsigned bits during FNV-1a hashing. */
export const FNV64_MASK = 0xffffffffffffffffn

/** Matches any Unicode line terminator inside single-line text validation. */
export const LINE_BREAK_PATTERN: RegExp = /[\r\n\u2028\u2029]/u

/** Matches a complete single-line string containing zero line terminators. */
export const SINGLE_LINE_PATTERN: RegExp = /^[^\r\n\u2028\u2029]*$/

/** Matches lines made solely of spaces or tabs inside CommonMark fence calculation. */
export const BLANK_PATTERN: RegExp = /^[ \t]+$/u

/** Matches stable single-token identifiers safe for Markdown list markers and JSON contracts. */
export const ID_PATTERN: RegExp = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

/** Matches 16-character lowercase hexadecimal 64-bit content digests. */
export const HASH_PATTERN: RegExp = /^[0-9a-f]{16}$/u
