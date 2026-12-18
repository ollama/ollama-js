import { readFileSync } from 'node:fs'
import { dirname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { Ollama as BrowserOllama } from '../src/browser'
import { Ollama } from '../src/index'

const model = 'example'
const finalEvalCount = 37
const clients = [
  ['Node', Ollama],
  ['browser', BrowserOllama],
] as const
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
type Schema = {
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
      { responses: { '200': { content: Record<string, { schema: Schema }> } } }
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

function* samples(spec: Spec, schema: Schema, path: Path = []): Generator<Sample> {
  if (schema.$ref) {
    const ref = /^#\/components\/schemas\/([^/]+)$/.exec(schema.$ref)
    const target = ref && spec.components.schemas[ref[1]]
    if (!target)
      throw new Error(`Unsupported reference at ${fieldName(path)}: ${schema.$ref}`)
    yield* samples(spec, target, path)
    return
  }
  if (
    schema.allOf ||
    schema.prefixItems ||
    schema.patternProperties ||
    typeof schema.additionalProperties === 'object'
  ) {
    throw new Error(
      `Add a response sample for ${fieldName(path)}: ${JSON.stringify(schema)}`,
    )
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
  if (schema.type === 'array' && schema.items) {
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
    throw new Error(
      `Add a response sample for ${fieldName(path)}: ${JSON.stringify(schema)}`,
    )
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

const ndjson = (events: Json[]) =>
  events.map((event) => `${JSON.stringify(event)}\n`).join('')

function responseSchema(spec: Spec, name: Case): Schema {
  const { route, method } = cases[name]
  return spec.paths[route][method].responses['200'].content[mediaType(name)].schema
}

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
    'declare function checkScalar<T, Scalar>(value: T, matches: 0 extends (1 & T) ? never : [T] extends [Scalar] ? true : never): void',
  ]
  const lines = checks.map(({ name, sample: { path, value, scalarType } }) => {
    const keys = path.map((key) =>
      typeof key === 'number' ? 'number' : JSON.stringify(key),
    )
    const argument = scalarType
      ? `${JSON.stringify(value)} as ${scalarType}`
      : JSON.stringify(value)
    const responseType = `At<ResponseTypes[${JSON.stringify(name)}], [${keys.join(', ')}]>`
    if (path.length === 1 && path[0] === 'eval_count' && scalarType === 'number') {
      // The argument checks the schema type against the declaration. The flag checks the reverse.
      return `checkScalar<${responseType}, ${scalarType}>(${argument}, true)`
    }
    return `check<${responseType}>(${argument})`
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
    const caseGaps = (gaps[check.name] ??= {})
    caseGaps[fieldName(check.sample.path)] =
      type.flags & ts.TypeFlags.Never ? 'missing' : checker.typeToString(type)
  }
  return gaps
}

const specPath = process.env.OLLAMA_OPENAPI_SPEC
if (process.env.CI && !specPath) {
  throw new Error(
    'Set OLLAMA_OPENAPI_SPEC in CI to the schema pinned in test/openapi-ref.',
  )
}

describe.each(clients)('%s streaming failures', (_, Client) => {
  it.each([
    { name: 'an error record', tail: [{ error: 'generation interrupted' }], error: 'generation interrupted' },
    { name: 'early EOF', tail: [], error: 'Did not receive done or success response in stream.' },
  ])('rejects on $name after yielding output', async ({ tail, error }) => {
    const first = { done: false, response: 'partial' }
    const client = new Client({
      host: 'http://ollama.test',
      fetch: async () =>
        new Response(ndjson([first, ...tail]), {
          headers: { 'content-type': 'application/x-ndjson' },
        }),
    })
    const response = await client.generate({ model, prompt: '', stream: true })
    const stream = response[Symbol.asyncIterator]()
    await expect(stream.next()).resolves.toEqual({ done: false, value: first })
    await expect(stream.next()).rejects.toThrow(error)
  })
})

describe.skipIf(!specPath)('pinned OpenAPI response fields', () => {
  const spec: Spec = specPath && parse(readFileSync(specPath, 'utf8'))
  const names = Object.keys(cases) as Case[]

  describe.each(clients)('%s client', (_, Client) => {
    it.each(names)('preserves fields from %s', async (name) => {
      const { route, method, call } = cases[name]
      const contentType = mediaType(name)
      const stream = contentType === 'application/x-ndjson'
      for (const { path, value } of samples(spec, responseSchema(spec, name))) {
        const field = fieldName(path)
        const intermediate =
          (field === 'done' && value === false) ||
          ['message', 'response', 'thinking'].includes(String(path[0]))
        const part = intermediate ? 0 : 1
        const payload = path.reduceRight<Json>(
          (child, key) => (typeof key === 'number' ? [child] : { [key]: child }),
          value,
        ) as Record<string, Json>
        const first = { ...(intermediate ? payload : {}), done: false }
        const final = { eval_count: finalEvalCount, ...(intermediate ? {} : payload), done: true }
        const client = new Client({
          host: 'http://ollama.test',
          fetch: async (url, init) => {
            expect(new URL(String(url)).pathname).toBe(route)
            expect((init?.method ?? 'GET').toLowerCase()).toBe(method)
            if (route === '/api/chat' || route === '/api/generate') {
              expect(JSON.parse(String(init?.body)).stream).toBe(stream)
            }
            const body = stream ? ndjson([first, final]) : JSON.stringify(payload)
            return new Response(body, { headers: { 'content-type': contentType } })
          },
        })
        const result = await call(client)
        expect(Symbol.asyncIterator in result).toBe(stream)
        if (Symbol.asyncIterator in result) {
          const chunks: { done: boolean }[] = []
          for await (const chunk of result) chunks.push(chunk)
          expect(chunks.map((chunk) => chunk.done)).toEqual([false, true])
          expect(chunks[1]).toHaveProperty('eval_count', final.eval_count)
          expect.soft(chunks[part], field).toHaveProperty(path, value)
        } else {
          expect.soft(result, field).toHaveProperty(path, value)
        }
      }
    })
  })

  it('exposes documented fields in the public TypeScript return types', () => {
    const checks = names.flatMap((name) =>
      [...samples(spec, responseSchema(spec, name))].map((sample) => ({ name, sample })),
    )
    // The final chat event carries metrics absent from the pinned stream schema.
    checks.push({ name: 'chat stream', sample: { path: ['eval_count'], value: finalEvalCount, scalarType: 'number' } })
    expect(checkResponseTypes(checks)).toEqual(knownTypeGaps)
  }, 15_000)

  it('reports missing and mistyped declarations', () => {
    const checks = [
      { name: 'list', sample: { path: ['models', 0, 'example_new_metric'], value: 37 } },
      { name: 'generate stream', sample: { path: ['example_new_metric'], value: 37 } },
      { name: 'generate', sample: { path: ['eval_count'], value: 'sample' } },
      { name: 'generate stream', sample: { path: ['eval_count'], value: 37, scalarType: 'number' } },
    ] satisfies Parameters<typeof checkResponseTypes>[0]
    const responseTypes =
      'type ResponseTypes = { list: { models: { name: string }[] }; "generate stream": { eval_count: number | string }; generate: { eval_count: number } }'
    expect(checkResponseTypes(checks, responseTypes)).toEqual({
      list: { 'models[].example_new_metric': 'missing' },
      'generate stream': { example_new_metric: 'missing', eval_count: 'string | number' },
      generate: { eval_count: 'number' },
    })
  }, 15_000)
})
