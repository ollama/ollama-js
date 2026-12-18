import { expect, it } from 'vitest'
import { type Difference, driftReport, typeDifferences } from './response-drift'

it('ignores accepted gaps and reports changed or resolved ones', () => {
  const known = { show: { modified_at: 'Date', model_info: 'Map<string, any>' } }
  expect(driftReport(typeDifferences(known, known, []))).toBe('')
  expect(typeDifferences({ show: { modified_at: 'number' } }, known, [])).toEqual([
    ['show', 'modified_at', 'declared as number'],
    ['show', 'model_info', 'remove the resolved exception'],
  ])
})

it('does not mark unchecked descendants as resolved', () => {
  const known = { list: { 'models[].modified_at': 'Date', models_count: 'missing' } }
  const unsupported: Difference = [
    'list',
    'models',
    'add a response sample for this schema',
  ]
  expect(typeDifferences({}, known, [unsupported])).toEqual([
    unsupported,
    ['list', 'models_count', 'remove the resolved exception'],
  ])
})

it('keeps the same fingerprint across duplicates and sample order changes', () => {
  const one: Difference = ['chat', 'one', 'missing']
  const two: Difference = ['generate', 'two', 'missing']
  expect(driftReport([one, two, one])).toBe(driftReport([two, one]))
})

it('fingerprints differences beyond the first 30 shown in the issue', () => {
  const fields = Array.from(
    { length: 30 },
    (_, i): Difference => ['list', 'field_' + i, 'missing'],
  )
  const first = driftReport([...fields, ['show', 'a', 'missing']])
  const second = driftReport([...fields, ['show', 'b', 'missing']])
  expect(first.match(/^- /gm)).toHaveLength(30)
  expect(first).toContain('all 31 differences')
  expect(first.split('<!--')[0]).toEqual(second.split('<!--')[0])
  expect(first).not.toEqual(second)
})

it('keeps field names inside Markdown code spans', () => {
  const report = driftReport([['show', 'a`b\n[x](y)', 'missing']])
  expect(report).toContain('`a?b?[x]?y?`')
})
