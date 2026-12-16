export type Fetch = typeof fetch

export interface Config {
  host: string
  fetch?: Fetch
  proxy?: boolean
  headers?: HeadersInit
}

// request types

export interface Options {
  /** @deprecated No longer supported; removed from requests with a warning. */
  numa: boolean
  num_ctx: number
  num_batch: number
  num_gpu: number
  main_gpu: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  low_vram: boolean
  /** @deprecated No longer supported; removed from requests with a warning. */
  f16_kv: boolean
  /** @deprecated No longer supported; removed from requests with a warning. */
  logits_all: boolean
  /** @deprecated No longer supported; removed from requests with a warning. */
  vocab_only: boolean
  use_mmap: boolean
  /** @deprecated No longer supported; removed from requests with a warning. */
  use_mlock: boolean
  /** @deprecated No longer supported; removed from requests with a warning. */
  embedding_only: boolean
  num_thread: number
  draft_num_predict: number

  // Runtime options
  num_keep: number
  seed: number
  num_predict: number
  top_k: number
  top_p: number
  min_p: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  tfs_z: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  typical_p: number
  repeat_last_n: number
  temperature: number
  repeat_penalty: number
  presence_penalty: number
  frequency_penalty: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  mirostat: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  mirostat_tau: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  mirostat_eta: number
  /** @deprecated No longer supported; removed from requests with a warning. */
  penalize_newline: boolean
  stop: string[]
}

export interface GenerateRequest {
  model: string
  prompt: string
  suffix?: string
  system?: string
  template?: string
  context?: number[]
  stream?: boolean
  raw?: boolean
  format?: string | object
  images?: Uint8Array[] | string[]
  keep_alive?: string | number // a number (seconds) or a string with a duration unit suffix ("300ms", "1.5h", "2h45m", etc)
  think?: boolean | string
  logprobs?: boolean
  top_logprobs?: number

  // Experimental image generation parameters
  width?: number
  height?: number
  steps?: number

  options?: Partial<Options>
}

export interface Message {
  role: string
  content: string
  thinking?: string
  images?: Uint8Array[] | string[]
  tool_calls?: ToolCall[]
  tool_name?: string
}

export interface ToolCall {
  function: {
    name: string;
    description?: string;
    arguments: {
      [key: string]: any;
    };
  };
}

export interface Tool {
  type: string;
  function: {
    name?: string;
    description?: string;
    type?: string;
    parameters?: {
      type?: string;
      $defs?: any;
      items?: any;
      required?: string[];
      properties?: {
        [key: string]: {
          type?: string | string[];
          items?: any;
          description?: string;
          enum?: any[];
        };
      };
    };
  };
}

export interface ChatRequest {
  model: string
  messages?: Message[]
  stream?: boolean
  format?: string | object
  keep_alive?: string | number // a number (seconds) or a string with a duration unit suffix ("300ms", "1.5h", "2h45m", etc)
  tools?: Tool[]
  think?: boolean | string
  logprobs?: boolean
  top_logprobs?: number

  options?: Partial<Options>
}

export interface PullRequest {
  model: string
  insecure?: boolean
  stream?: boolean
}

export interface PushRequest {
  model: string
  insecure?: boolean
  stream?: boolean
}

export interface CreateRequest {
  model: string
  from?: string
  stream?: boolean
  quantize?: string
  template?: string
  license?: string | string[]
  system?: string
  parameters?: Record<string, unknown>
  messages?: Message[]
  adapters?: Record<string, string>
}

export interface DeleteRequest {
  model: string
}

export interface CopyRequest {
  source: string
  destination: string
}

export interface ShowRequest {
  model: string
  system?: string
  template?: string
  options?: Partial<Options>
}

export interface EmbedRequest {
  model: string
  input: string | string[]
  truncate?: boolean
  keep_alive?: string | number // a number (seconds) or a string with a duration unit suffix ("300ms", "1.5h", "2h45m", etc)
  dimensions?: number

  options?: Partial<Options>
}

export interface EmbeddingsRequest {
  model: string
  prompt: string
  keep_alive?: string | number // a number (seconds) or a string with a duration unit suffix ("300ms", "1.5h", "2h45m", etc)

  options?: Partial<Options>
}

// response types
export interface TokenLogprob {
  token: string
  logprob: number
  bytes?: number[]
}

export interface Logprob extends TokenLogprob {
  top_logprobs?: TokenLogprob[]
}

export interface GenerateResponse {
  model: string
  created_at: Date
  response?: string
  thinking?: string
  done: boolean
  done_reason: string
  context: number[]
  total_duration: number
  load_duration: number
  prompt_eval_count: number
  prompt_eval_cached_count?: number
  prompt_eval_duration: number
  eval_count: number
  eval_duration: number
  logprobs?: Logprob[]

  // Image generation response fields
  image?: string // Base64-encoded generated image data
  completed?: number // Number of completed steps (for streaming progress)
  total?: number // Total number of steps (for streaming progress)
}

export interface ChatResponse {
  model: string
  created_at: Date
  message: Message
  done: boolean
  done_reason: string
  total_duration: number
  load_duration: number
  prompt_eval_count: number
  prompt_eval_cached_count?: number
  prompt_eval_duration: number
  eval_count: number
  eval_duration: number
  logprobs?: Logprob[]
}

export interface EmbedResponse {
  model: string
  embeddings: number[][]
  total_duration: number
  load_duration: number
  prompt_eval_count: number
}

export interface EmbeddingsResponse {
  embedding: number[]
}

export interface ProgressResponse {
  status: string
  digest: string
  total: number
  completed: number
}

export interface ModelResponse {
  name: string
  modified_at: Date
  model: string
  remote_model?: string
  remote_host?: string
  size: number
  digest: string
  details: ModelDetails
  expires_at: Date
  size_vram: number
}

export interface ModelDetails {
  parent_model: string
  format: string
  family: string
  families: string[]
  parameter_size: string
  quantization_level: string
}

export interface ShowResponse {
  license: string
  licenses?: string[]
  modelfile: string
  parameters: string
  template: string
  template_source?: string
  parser?: string
  renderer?: string
  thinking?: {
    values: (boolean | string)[]
    default: boolean | string
  }
  system: string
  details: ModelDetails
  messages: Message[]
  modified_at: Date
  model_info: Map<string, any>,
  capabilities: string[],
  projector_info?: Map<string, any>
}

export interface VersionResponse {
  version: string
}

export interface ListResponse {
  models: ModelResponse[]
}

export interface ErrorResponse {
  error: string
}

export interface StatusResponse {
  status: string
}

export interface WebSearchRequest {
  query: string
  maxResults?: number
}

export interface WebSearchResult {
  content: string
}

export interface WebSearchResponse {
  results: WebSearchResult[]
}

// Fetch types
export interface WebFetchRequest {
  url: string
}

export interface WebFetchResponse {
  title: string
  url: string
  content: string
  links: string[]
}

/** Text or structured JSON rendered as text by System One. */
export type SystemOneContent = string | Record<string, unknown> | unknown[]

export interface SystemOneChoiceQuestion {
  type: 'choice'
  instructions: SystemOneContent
  /** Ordered choices; null uses the choice key as its description. */
  criteria: Record<string, string | null>
}

export interface SystemOneNoulQuestion {
  type: 'noul'
  instructions: SystemOneContent
  criteria?: { false?: string; true?: string }
}

export interface SystemOneScoreQuestion {
  type: 'score'
  instructions: SystemOneContent
  /** Descriptions ordered from lowest to highest score. */
  criteria: string[]
}

export type SystemOneQuestion = SystemOneChoiceQuestion | SystemOneNoulQuestion | SystemOneScoreQuestion

export interface SystemOneRequest {
  model: string
  state: SystemOneContent
  /** Images shared by all questions; PNG, JPEG, or WebP. */
  images?: Uint8Array[] | string[]
  questions: Record<string, SystemOneQuestion>
  keep_alive?: string | number
}

export interface SystemOneNoulAnswer {
  type: 'noul'
  /** Probability of true. */
  noul: number
}

export interface SystemOneChoiceAnswer {
  type: 'choice'
  choice: string
  probabilities: Record<string, number>
  confidence: number
}

export interface SystemOneScoreAnswer {
  type: 'score'
  /** Expected zero-based score, which may be fractional. */
  score: number
  legend: Record<string, string>
  probabilities: Record<string, number>
  confidence: number
}

export type SystemOneAnswer = SystemOneNoulAnswer | SystemOneChoiceAnswer | SystemOneScoreAnswer

export interface SystemOneUsage {
  input_tokens: number
  output_tokens: number
}

export interface SystemOneResponse {
  model: string
  answers: Record<string, SystemOneAnswer>
  usage: SystemOneUsage
}
