export type Answer = { at: number; durationMs: number; contextPercent?: number }
export type Tokens = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}
export type Category = { name: string; tokens: number; color: string; kind: string }
// An agent as last seen in `$.agent.list()`, with its report once it ended.
export type AgentSnap = {
  id: string
  parentId?: string
  type: string
  description: string
  label: string
  model?: string
  effort?: string
  status: string
  startTime: number
  endTime?: number
  seenAt: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  usd?: number
  // Claude Code priced a model it does not know at another's rates.
  isGuessed?: true
  report?: string
}
export type GitInfo = {
  cwd: string
  isRepo: boolean
  branch: string
  hash: string
  ahead: number
  behind: number
  add: number
  del: number
  untracked: number
}
export type Breakdown = { at: number; total: number; max: number; categories: Category[] }
// The window auto-compaction measures against (the breakdown's `rawMaxTokens`), which can be
// smaller than the model's, and the token count at which it compacts; absent when it is off.
export type Compact = { window: number; threshold?: number; source: string }

declare module 'claude-code' {
  interface PluginState {
    pulse: {
      answers: Record<string, Answer>
      isOpen: StateFamily<boolean>
      offsetMin: number
      usage: SessionUsage | null
      tokens: Shaped<Tokens | null>
      breakdown: Breakdown | null
      compact: Compact | null
      isTokensShown: boolean
      isContextShown: boolean
      isSourcesShown: boolean
      lastText: string | null
      tick: number
      agents: Record<string, AgentSnap>
      isAgentsShown: boolean
      agentOpen: Record<string, boolean>
      mainModel: string | null
      mainEffort: string | null
      git: GitInfo | null
      home: string
      lang: 'en' | 'es' | 'fr' | 'ru'
    }
  }
}
