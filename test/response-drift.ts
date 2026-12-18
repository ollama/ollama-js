import { createHash } from 'node:crypto'

type Gaps = Record<string, Record<string, string> | undefined>
export type Difference = [name: string, field: string, reason: string]

export function typeDifferences(actual: Gaps, known: Gaps, unsupported: Difference[]) {
  const differences = [...unsupported]
  for (const [name, gaps] of Object.entries(actual)) {
    for (const [field, type] of Object.entries(gaps ?? {})) {
      if (type !== known[name]?.[field]) {
        differences.push([
          name,
          field,
          type === 'missing' ? 'missing' : `declared as ${type}`,
        ])
      }
    }
  }
  for (const [name, gaps] of Object.entries(known)) {
    for (const field of Object.keys(gaps ?? {})) {
      // An unsupported parent can hide a known gap in any of its children.
      const unchecked = unsupported.some(
        ([key, parent]) =>
          key === name &&
          (!parent ||
            field === parent ||
            field.startsWith(parent + '.') ||
            field.startsWith(parent + '[')),
      )
      if (!unchecked && !actual[name]?.[field]) {
        differences.push([name, field, 'remove the resolved exception'])
      }
    }
  }
  return differences
}

const limit = 30

export function driftReport(differences: Difference[], log?: (text: string) => void) {
  if (!differences.length) return ''
  // Multiple samples can expose the same gap. Hash every distinct finding, even below the cutoff.
  const findings = [...new Set(differences.map((entry) => JSON.stringify(entry)))].sort()
  const fingerprint = createHash('sha256').update(JSON.stringify(findings)).digest('hex')
  const details = findings.map((entry) => {
    const [name, field, reason]: Difference = JSON.parse(entry)
    const label = field.replace(/[^a-zA-Z0-9_.\[\]-]/g, '?').slice(0, 120) || '(response)'
    const detail = reason.replace(/[`\r\n]/g, "'").slice(0, 180)
    return `- ${name} \`${label}\` — \`${detail}\``
  })
  log?.(details.join('\n'))
  const report = [
    'The JavaScript SDK differs from the latest Ollama OpenAPI spec in these response fields.',
    '',
    ...details.slice(0, limit),
  ]
  if (details.length > limit)
    report.push('', `The workflow log lists all ${details.length} differences.`)
  return [...report, '', `<!-- sdk-response-drift: ${fingerprint} -->\n`].join('\n')
}
