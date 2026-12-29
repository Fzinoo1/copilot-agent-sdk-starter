const MAX_TERMS = 10

/**
 * Reduces user text to plain lowercase words. Search operators (AND, OR, NOT, NEAR) only work in
 * upper case, and property filters need a colon, so nothing left here can alter the query.
 */
export function toSearchTerms(text: string): string[] {
  const words = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words)].slice(0, MAX_TERMS)
}
