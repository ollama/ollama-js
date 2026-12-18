import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, expectTypeOf, it } from 'vitest'
import type { Ollama as BrowserOllama } from '../src/browser'
import type {
  AbortableAsyncIterator,
  ChatRequest,
  ChatResponse,
  GenerateResponse,
  Ollama,
  ProgressResponse,
} from '../src/index'

type Stream<T extends object> = AbortableAsyncIterator<T>

// Type-checked below, never executed against a server.
function checkCalls(
  browser: BrowserOllama,
  node: Ollama,
  chat: ChatRequest,
  stream: boolean,
) {
  const model = 'example'
  const request = { model, prompt: 'Hello' }
  expectTypeOf(browser.generate(request)).resolves.toEqualTypeOf<GenerateResponse>()
  expectTypeOf(
    browser.generate({ ...request, stream: false }),
  ).resolves.toEqualTypeOf<GenerateResponse>()
  expectTypeOf(browser.generate({ ...request, stream: true })).resolves.toEqualTypeOf<
    Stream<GenerateResponse>
  >()
  expectTypeOf(browser.generate({ ...request, stream })).resolves.toEqualTypeOf<
    GenerateResponse | Stream<GenerateResponse>
  >()
  expectTypeOf(node.chat(chat)).resolves.toEqualTypeOf<
    ChatResponse | Stream<ChatResponse>
  >()

  type Progress = ProgressResponse | Stream<ProgressResponse>
  expectTypeOf(browser.create({ model, stream })).resolves.toEqualTypeOf<Progress>()
  expectTypeOf(node.create({ model, stream })).resolves.toEqualTypeOf<Progress>()
  expectTypeOf(node.pull({ model, stream })).resolves.toEqualTypeOf<Progress>()
  expectTypeOf(node.push({ model, stream })).resolves.toEqualTypeOf<Progress>()
}

it('infers literal and runtime stream options in both clients', () => {
  const file = fileURLToPath(import.meta.url)
  const program = ts.createProgram([file], {
    strict: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const diagnostics = program.getSemanticDiagnostics(program.getSourceFile(file))
  expect(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
  ).toEqual([])
})
