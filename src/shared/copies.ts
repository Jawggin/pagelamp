/** Names typed one to a line, without blanks or repeats. */
export const copyNames = (text: string): string[] => { const seen = new Set<string>(); return text.split(/[\n,;]/).map(n => n.replace(/\s+/g, ' ').trim().slice(0, 60)).filter(n => n && !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase())).slice(0, 200); };
