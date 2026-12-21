import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { afterAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { Ollama as BrowserOllama } from '../src/browser'
import { Ollama } from '../src/index'
import { type Difference, driftReport, typeDifferences } from './response-drift'

const model = 'example'
const cases = {
  show: {
    route: '/api/show',
    method: 'post',
    call: (client: BrowserOllama) => client.show({ model }),
  },
  list: {
    route: '/api/tags',
    method: 'get',
    call: (client: BrowserOllama) => client.list(),
  },
  chat: {
    route: '/api/chat',
    method: 'post',
    call: (client: BrowserOllama) => client.chat({ model, stream: false }),
  },
  generate: {
    route: '/api/generate',
    method: 'post',
    call: (client: BrowserOllama) =>
      client.generate({ model, prompt: '', stream: false }),
  },
  'chat stream': {
    route: '/api/chat',
    method: 'post',
    call: (client: BrowserOllama) => client.chat({ model, stream: true }),
  },
  'generate stream': {
    route: '/api/generate',
    method: 'post',
    call: (client: BrowserOllama) => client.generate({ model, prompt: '', stream: true }),
  },
} as const

type Case = keyof typeof cases
type StreamChunk<T> = T extends AsyncIterable<infer Chunk> ? Chunk : T
export type ResponseTypes = {
  [K in Case]: StreamChunk<Awaited<ReturnType<(typeof cases)[K]['call']>>>
}

const knownTypeGaps: Record<Case, Record<string, string>> = {
  show: {
    modified_at: 'Date',
    model_info: 'Map<string, any>',
  },
  list: {
    'models[].modified_at': 'Date',
  },
  chat: {
    created_at: 'Date',
  },
  generate: {
    created_at: 'Date',
  },
  'chat stream': {
    created_at: 'Date',
  },
  'generate stream': {
    created_at: 'Date',
  },
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Path = (string | number)[]
type Schema = boolean | SchemaObject
type SchemaObject = {
  $ref?: string
  type?: string | string[]
  format?: string
  properties?: Record<string, Schema>
  items?: Schema
  oneOf?: Schema[]
  anyOf?: Schema[]
  enum?: Json[]
  additionalProperties?: boolean | Schema
  allOf?: Schema[]
  prefixItems?: Schema[]
  patternProperties?: Record<string, Schema>
}
type Spec = {
  components: { schemas: Record<string, Schema> }
  paths: Record<
    string,
    Record<
      string,
      { responses: { '200': { content?: Record<string, { schema?: Schema }> } } }
    >
  >
}
type Sample = { path: Path; value: Json; scalarType?: 'string' | 'number' }

const fieldName = (path: Path) =>
  path
    .map((key) => (typeof key === 'number' ? '[]' : `.${key}`))
    .join('')
    .slice(1)

const scalars: Record<string, Json[]> = {
  string: ['sample'],
  integer: [37, 0],
  number: [-0.5],
  boolean: [true, false],
  null: [null],
}

function* samples(
  spec: Spec,
  schema: Schema,
  path: Path = [],
): Generator<Sample | { path: Path }> {
  if (schema === false) return
  if (schema === true) {
    yield { path, value: 'sample' }
    return
  }
  if (schema.$ref) {
    const ref = /^#\/components\/schemas\/([^/]+)$/.exec(schema.$ref)
    const target = ref && spec.components.schemas[ref[1]]
    if (target == null) {
      yield { path }
      return
    }
    yield* samples(spec, target, path)
    return
  }
  if (
    schema.allOf ||
    schema.prefixItems ||
    schema.patternProperties ||
    typeof schema.additionalProperties === 'object'
  ) {
    yield { path }
    return
  }
  if (schema.enum) {
    for (const value of schema.enum) yield { path, value }
    return
  }
  const variants = schema.oneOf ?? schema.anyOf
  if (variants) {
    for (const variant of variants) yield* samples(spec, variant, path)
    return
  }
  if (Array.isArray(schema.type)) {
    for (const type of schema.type) yield* samples(spec, { ...schema, type }, path)
    return
  }
  if (
    schema.properties &&
    Object.keys(schema.properties).length &&
    (schema.type === 'object' || schema.type === undefined)
  ) {
    for (const [key, child] of Object.entries(schema.properties)) {
      yield* samples(spec, child, [...path, key])
    }
    return
  }
  if (schema.type === 'array' && typeof schema.items === 'object') {
    yield* samples(spec, schema.items, [...path, 0])
    return
  }
  if (schema.type === 'object') {
    const value: Json =
      fieldName(path) === 'details'
        ? {
            parent_model: '',
            format: 'gguf',
            family: 'test',
            families: ['test'],
            parameter_size: '1B',
            quantization_level: 'F16',
          }
        : { sample: 'value' }
    yield { path, value }
    return
  }
  const type = schema.type
  if (!type || !Object.prototype.hasOwnProperty.call(scalars, type)) {
    yield { path }
    return
  }
  const key = path[path.length - 1]
  const dateTime =
    type === 'string' &&
    (schema.format === 'date-time' || key === 'created_at' || key === 'modified_at')
  const scalarType =
    type === 'integer' || type === 'number'
      ? 'number'
      : type === 'string'
        ? 'string'
        : undefined
  for (const value of dateTime ? ['2026-01-02T03:04:05Z'] : scalars[type]) {
    yield { path, value, scalarType }
  }
}

const mediaType = (name: Case) =>
  name.endsWith(' stream') ? 'application/x-ndjson' : 'application/json'

it('samples nullable objects and their nested union fields', () => {
  const schema: Schema = {
    type: ['object', 'null'],
    properties: {
      values: {
        type: ['array', 'null'],
        items: { oneOf: [{ type: 'string', enum: ['ready'] }, { type: 'boolean' }] },
      },
    },
  }
  const spec: Spec = { components: { schemas: {} }, paths: {} }
  expect([...samples(spec, schema, ['thinking'])]).toEqual([
    { path: ['thinking', 'values', 0], value: 'ready' },
    { path: ['thinking', 'values', 0], value: true },
    { path: ['thinking', 'values', 0], value: false },
    { path: ['thinking', 'values'], value: null },
    { path: ['thinking'], value: null },
  ])
})

function checkResponseTypes(
  checks: { name: Case; sample: Sample }[],
  responseTypes = "import type { ResponseTypes } from './response-fields.test'",
) {
  const fileName = fileURLToPath(
    new URL('./response-fields.generated.ts', import.meta.url),
  )
  const declarations = [
    responseTypes,
    'type At<T, P> = P extends [infer K, ...infer Rest] ? At<Step<NonNullable<T>, K>, Rest> : Exclude<T, undefined>',
    'type Step<T, K> = K extends number ? T extends readonly (infer Item)[] ? Item : never : K extends keyof T ? T[K] : never',
    'declare function check<T>(value: T): void',
  ]
  const lines = checks.map(({ name, sample: { path, value, scalarType } }) => {
    const keys = path.map((key) =>
      typeof key === 'number' ? 'number' : JSON.stringify(key),
    )
    const argument = scalarType
      ? `${JSON.stringify(value)} as ${scalarType}`
      : JSON.stringify(value)
    return `check<At<ResponseTypes[${JSON.stringify(name)}], [${keys.join(', ')}]>>(${argument})`
  })
  const configPath = fileURLToPath(new URL('../tsconfig.json', import.meta.url))
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile)
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
  }
  const { options, errors } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    dirname(configPath),
    { noEmit: true },
    configPath,
  )
  if (errors.length > 0) {
    throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, '\n'))
  }
  const source = ts.createSourceFile(
    fileName,
    [...declarations, ...lines].join('\n'),
    options.target ?? ts.ScriptTarget.ES5,
    true,
  )
  const host = ts.createCompilerHost(options)
  const getSourceFile = host.getSourceFile
  host.getSourceFile = (file, ...args) =>
    normalize(file) === fileName ? source : getSourceFile(file, ...args)
  const program = ts.createProgram([fileName], options, host)
  const checker = program.getTypeChecker()
  const gaps: Partial<Record<Case, Record<string, string>>> = {}
  for (const diagnostic of ts.getPreEmitDiagnostics(program)) {
    const line =
      diagnostic.file === source && diagnostic.start !== undefined
        ? source.getLineAndCharacterOfPosition(diagnostic.start).line
        : -1
    const check = checks[line - declarations.length]
    const statement = source.statements[line]
    if (
      !check ||
      !statement ||
      !ts.isExpressionStatement(statement) ||
      !ts.isCallExpression(statement.expression)
    ) {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
    }
    const type = checker.getTypeFromTypeNode(statement.expression.typeArguments![0])
    const caseGaps = (gaps[check.name] ??= Object.create(null))
    caseGaps[fieldName(check.sample.path)] =
      type.flags & ts.TypeFlags.Never ? 'missing' : checker.typeToString(type)
  }
  return gaps
}

function responseChecks(spec: Spec, names: Case[]) {
  const checks: { name: Case; sample: Sample }[] = []
  const missingMedia: Difference[] = []
  for (const name of names) {
    const { route, method } = cases[name]
    const response = spec.paths[route][method].responses['200']
    if ('$ref' in response) {
      throw new Error(`Unsupported response reference for ${name}: ${response.$ref}`)
    }
    const type = mediaType(name)
    const media = response.content?.[type]
    if (!media) {
      missingMedia.push([name, '', `missing ${type} in 200 response`])
      continue
    }
    if (media.schema == null) {
      throw new Error(`Cannot sample ${name}: no schema for ${type}`)
    }
    for (const sample of samples(spec, media.schema)) {
      if (!('value' in sample)) {
        throw new Error(
          `Cannot sample ${name}: unsupported schema at ${fieldName(sample.path) || '(response)'}`,
        )
      }
      checks.push({ name, sample })
    }
  }
  return { checks, missingMedia }
}

function generateSpec(content: Record<string, { schema: Schema }>): Spec {
  return {
    components: { schemas: {} },
    paths: { '/api/generate': { post: { responses: { '200': { content } } } } },
  }
}

it('stops the comparison when a response field cannot be sampled', () => {
  const schema = {
    type: 'object',
    properties: { done: { allOf: [{ type: 'boolean' }] } },
  }
  const spec = generateSpec({ 'application/json': { schema } })
  expect(() => responseChecks(spec, ['generate'])).toThrow(
    'Cannot sample generate: unsupported schema at done',
  )
})

it('reports missing media without resolving its known gaps or skipping other responses', () => {
  const schema = { type: 'object', properties: { done: { enum: [true] } } }
  const spec = generateSpec({ 'application/json': { schema } })
  const { checks, missingMedia } = responseChecks(spec, ['generate stream', 'generate'])
  expect(checks).toEqual([{ name: 'generate', sample: { path: ['done'], value: true } }])
  const known = { 'generate stream': { created_at: 'Date' } }
  expect(typeDifferences({}, known, missingMedia)).toEqual([
    ['generate stream', '', 'missing application/x-ndjson in 200 response'],
  ])
})

it('reports missing JSON and streaming fields', () => {
  const schema = {
    type: 'object',
    properties: {
      done: { enum: [true, false] },
      draft_eval_count: { anyOf: [false, { type: 'integer' }] },
    },
  }
  const spec = generateSpec({
    'application/json': { schema },
    'application/x-ndjson': { schema },
  })
  const { checks, missingMedia } = responseChecks(spec, ['generate', 'generate stream'])
  const gaps = checkResponseTypes(
    checks,
    'type ResponseTypes = { generate: { done: boolean }; "generate stream": { done: boolean } }',
  )
  const report = driftReport(typeDifferences(gaps, {}, missingMedia))
  for (const name of ['generate', 'generate stream']) {
    expect(report).toContain(`- ${name} \`draft_eval_count\` — \`missing\``)
  }
  expect(report).not.toContain('`done`')
}, 15_000)

const reportPath = process.env.OLLAMA_OPENAPI_REPORT
const specPath = process.env.OLLAMA_OPENAPI_SPEC
if ((process.env.CI || reportPath) && !specPath) {
  throw new Error(
    'Set OLLAMA_OPENAPI_SPEC in CI to the schema pinned in test/openapi-ref.',
  )
}

describe.skipIf(!specPath)('OpenAPI response fields', () => {
  const names = Object.keys(cases) as Case[]
  const { checks, missingMedia } = specPath
    ? responseChecks(parse(readFileSync(specPath, 'utf8')), names)
    : { checks: [], missingMedia: [] }
  const differences: Difference[] = []
  if (reportPath) {
    afterAll(() => writeFileSync(reportPath, driftReport(differences, console.log)))
  }

  describe.each([
    ['Node', Ollama],
    ['browser', BrowserOllama],
  ] as const)('%s client', (clientName, Client) => {
    it.each(names)('preserves fields from %s', async (name) => {
      const { route, method, call } = cases[name]
      const contentType = mediaType(name)
      const stream = contentType === 'application/x-ndjson'
      for (const check of checks) {
        if (check.name !== name) continue
        const { path, value } = check.sample
        const field = fieldName(path)
        const part = field === 'done' && value === false ? 0 : 1
        const payload = path.reduceRight<Json>(
          (child, key) => (typeof key === 'number' ? [child] : { [key]: child }),
          value,
        )
        const events =
          part === 0
            ? [payload, { done: true }]
            : [{ done: false }, { done: true, ...(payload as object) }]
        const client = new Client({
          host: 'http://ollama.test',
          fetch: async (url, init) => {
            expect(new URL(String(url)).pathname).toBe(route)
            expect((init?.method ?? 'GET').toLowerCase()).toBe(method)
            if (route === '/api/chat' || route === '/api/generate') {
              expect(JSON.parse(String(init?.body)).stream).toBe(stream)
            }
            const body = stream
              ? events.map((event) => `${JSON.stringify(event)}\n`).join('')
              : JSON.stringify(payload)
            return new Response(body, { headers: { 'content-type': contentType } })
          },
        })
        const result = await call(client)
        expect(Symbol.asyncIterator in result).toBe(stream)
        let reply: unknown = result
        if (Symbol.asyncIterator in result) {
          const chunks: { done: boolean }[] = []
          for await (const chunk of result) chunks.push(chunk)
          expect(chunks.map((chunk) => chunk.done)).toEqual([false, true])
          reply = chunks[part]
        }
        if (!reportPath) {
          expect.soft(reply, field).toHaveProperty(path, value)
        } else {
          try {
            expect(reply).toHaveProperty(path, value)
          } catch {
            differences.push([name, field, `${clientName} did not preserve the value`])
          }
        }
      }
    })
  })

  it('exposes documented fields in the public TypeScript return types', () => {
    const gaps = checkResponseTypes(checks)
    if (reportPath) {
      differences.push(...typeDifferences(gaps, knownTypeGaps, missingMedia))
    } else {
      expect(missingMedia).toEqual([])
      expect(gaps).toEqual(knownTypeGaps)
    }
  }, 15_000)

  it('reports missing and mistyped declarations', () => {
    const checks = [
      { name: 'list', sample: { path: ['models', 0, 'example_new_metric'], value: 37 } },
      { name: 'generate stream', sample: { path: ['example_new_metric'], value: 37 } },
      { name: 'generate stream', sample: { path: ['eval_count'], value: 'sample' } },
    ] satisfies Parameters<typeof checkResponseTypes>[0]
    const responseTypes =
      'type ResponseTypes = { list: { models: { name: string }[] }; "generate stream": { eval_count: number } }'
    expect(checkResponseTypes(checks, responseTypes)).toEqual({
      list: { 'models[].example_new_metric': 'missing' },
      'generate stream': { example_new_metric: 'missing', eval_count: 'number' },
    })
  }, 15_000)
})
