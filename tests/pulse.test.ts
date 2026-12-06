import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

// 2026-10-14 11:32:05 UTC is a Wednesday; the machine is at UTC+3.
const ROW = '2f836e48-04ed-4753-b7b3-259ce359e6ef'
// How Claude Code sometimes names the drawn block of the same row.
const DRAWN = '2f836e48-04ed-4753-b7b3-000000000000'
const NARRATION = '4f6289c9-4dea-4395-b466-22a386f11e8b'
const NOW = Date.UTC(2026, 9, 14, 11, 32, 5)

const CONTEXT = { tokens: 169_000, window: 1_000_000, percent: 17 }
const LIMITS = [
  { kind: 'five_hour', percentUsed: 31, resetsAt: '2026-10-14T15:00:00Z' },
  { kind: 'seven_day', percentUsed: 45, resetsAt: '2026-10-17T10:00:00Z' },
]
const BREAKDOWN = {
  categories: [
    { name: 'Messages', tokens: 120_000, color: 'suggestion', isDeferred: false, kind: 'used' as const },
    { name: 'Free space', tokens: 800_000, color: 'inactive', isDeferred: false, kind: 'free' as const },
  ],
  totalTokens: 169_000,
  maxTokens: 1_000_000,
  rawMaxTokens: 1_000_000,
  autocompactSource: 'model-default' as const,
  percentage: 17,
  gridRows: [],
  model: 'Opus 5.5',
  memoryFiles: [],
  mcpTools: [],
  agents: [],
  isAutoCompactEnabled: false,
  apiUsage: null,
}

const GIT_STATUS = [
  '# branch.oid 0811b4a1234567890abcdef',
  '# branch.head agents-tz-statusline',
  '# branch.upstream origin/agents-tz-statusline',
  '# branch.ab +2 -0',
  '1 .M N... 100644 100644 100644 a b hooks/register.tsx',
  '? notes.txt',
  '',
].join('\n')

const AGENT = {
  id: 'a1',
  description: 'find the mod API',
  type: 'Explore',
  status: 'running' as const,
  kind: 'local_agent' as const,
  taskStatus: 'running' as const,
  label: 'reading claude-code.d.ts',
  startTime: NOW - 90_000,
  cwd: '/',
  model: 'claude-sonnet-5-5',
  effort: 'medium' as const,
  tokenCount: 20_000,
  tokenSamples: [],
  hasRow: true,
  usage: [
    {
      input_tokens: 1200,
      output_tokens: 3400,
      cache_read_input_tokens: 120_000,
      cache_creation_input_tokens: 8000,
      model: 'claude-sonnet-5-5',
    },
  ],
  cost: { usd: 0.3 },
}
const AGENTS = [
  AGENT,
  { ...AGENT, id: 'a2', description: 'review the diff', type: 'general-purpose', status: 'completed' as const, cost: { usd: 0.15 } },
]

// `settings` false: the test answers settings.read and env.get itself.
function world(
  on: On,
  settings = true,
  priced: { agents?: typeof AGENTS; cost?: { usd: number; hasUnknownPrice?: true }; breakdown?: typeof BREAKDOWN } = {},
) {
  mock.clock(on, { now: NOW })
  mock.store(on)
  on('process.run', ($, e) => {
    const [cmd = '', ...rest] = e.argv
    const zone = cmd === 'env' ? (rest[0] ?? '').slice(3) : ''
    const found = (stdout: string, exitCode = 0) => ({
      value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    })
    if (cmd === 'date') return found('+0300\n')
    if (cmd === 'env') return found(zone === 'Asia/Tokyo' ? '+0900\n' : '+0000\n')
    if (cmd === 'test') return found('', rest[1] === '/usr/share/zoneinfo/Asia/Tokyo' ? 0 : 1)
    if (cmd === 'git' && rest.includes('status')) return found(GIT_STATUS)
    if (cmd === 'git') return found(' 2 files changed, 12 insertions(+), 3 deletions(-)\n')
    return found('{"total": [142, 80763, 10102549, 194292]}\n')
  })
  on('session.id', () => ({ value: 'sid' }))
  on('session.cwd', () => ({ value: '/home/dev/claude-mods/pulse' }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  if (settings) {
    on('env.get', ($, e) => ({ value: e.name === 'HOME' ? '/home/dev' : undefined }))
    on('settings.read', () => ({ value: { effortLevel: 'high' } }))
  }
  on('agent.report', ($, e) => ({ text: e.text }))
  on('agent.list', () => ({ value: priced.agents ?? AGENTS }))
  on('session.usage', ($, e) => ({
    value: {
      startedAt: NOW,
      context: e?.breakdown === undefined ? CONTEXT : { ...CONTEXT, breakdown: priced.breakdown ?? BREAKDOWN },
      rateLimits: LIMITS,
      cost: priced.cost ?? { usd: 1.5 },
    },
  }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.measure', ($, e) => ({ changed: e.changed }))
  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.status', () => ({ value: undefined }))
  // Standing in for the engine: its own drawing.
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    // The engine draws a statusLine text's SGR styles; the stand-in drops them.
    if (e.component === 'StatusLine') return Text({ children: String(e.props.text).replace(/\x1b\[[0-9;]*m/g, '') })
    return Text({ children: e.component })
  })
}

const RU = { options: { language: 'ru' } }

test('the last reply of a turn shows its time, a press shows the date and context', RU, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  for (const uuid of [NARRATION, ROW]) {
    await $.session.append({
      door: 'response',
      uuid,
      origin: { kind: 'model', model: 'm' },
      message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: uuid }] },
    })
  }
  await $.turn.complete({ answer: ROW, durationMs: 72_000, isAborted: false, turnId: 't1', reason: 'answer' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const props = { text: 'ответ', isFirstOfReply: true }
    const reply = await $.ui.mount({ plugin: 'pulse', surface, component: 'AssistantMessage', props, requestId: DRAWN })
    expect((await reply.find({ key: 'time' }))?.text).toBe('◷ 14:32')
    await reply.press({ key: 'time' })
    expect((await reply.find({ key: 'time' }))?.text).toBe('◷ 14:32:05 · ср, 14 окт · отвечал 1 мин 12 с · контекст 17%')
    await reply.press({ key: 'time' })
    expect((await reply.find({ key: 'time' }))?.text).toBe('◷ 14:32')
    await reply.unmount()

    const narration = await $.ui.mount({ plugin: 'pulse', surface, component: 'AssistantMessage', props, requestId: NARRATION })
    expect(await narration.find({ key: 'time' })).toBeUndefined()
    await narration.unmount()
  }
})

test('the ring opens the usage pane, which breaks the context down', RU, async ($, on) => {
  world(on)
  const opened: string[] = []
  on('ui.panes', () => ({ value: [] }))
  on('ui.open', ($, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const footer = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect((await footer.find({ key: 'usage' }))?.text).toBe('◔ 17%')
  await footer.press({ key: 'usage' })
  expect(opened).toEqual(['usage'])

  const pane = await $.ui.mount({
    plugin: 'pulse',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'usage',
    props: {
      title: 'Расход',
      isFocused: false,
      bodyColumns: 40,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 30 },
      view: {},
    },
  })
  expect(await pane.find({ text: 'сброс в 18:00 · через 3 ч 28 мин' })).toBeDefined()
  expect(await pane.find({ text: 'сброс сб 13:00 · через 2 д 22 ч 28 мин' })).toBeDefined()
  expect((await pane.drawn()).type).toBe('Box')
  expect(await pane.find({ text: /Messages/ })).toBeUndefined()
  await pane.press({ key: 'context' })
  expect(await pane.find({ text: /Messages/ })).toBeDefined()
  expect(await pane.find({ text: /120k\s+12\.0%/ })).toBeDefined()
  await pane.press({ key: 'tokens' })
  expect(await pane.find({ text: '10.1M' })).toBeDefined()
  expect(await pane.find({ text: '80.8k' })).toBeDefined()
  await pane.press({ key: 'sources' })
  expect(await pane.find({ text: '70% · $1.05' })).toBeDefined()
  expect(await pane.find({ text: '20% · $0.30' })).toBeDefined()
  expect(await pane.find({ text: '10% · $0.15' })).toBeDefined()
  expect(await pane.find({ text: 'основной диалог' })).toBeDefined()
})

// The reply from the first test: time, date, duration and context in each language.
async function chip($: Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[0]) {
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.session.append({
    door: 'response',
    uuid: ROW,
    origin: { kind: 'model', model: 'm' },
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: 'x' }] },
  })
  await $.turn.complete({ answer: ROW, durationMs: 72_000, isAborted: false, turnId: 't1', reason: 'answer' })
  const reply = await $.ui.mount({
    plugin: 'pulse',
    surface: 'terminal',
    component: 'AssistantMessage',
    props: { text: 'x', isFirstOfReply: true },
    requestId: ROW,
  })
  await reply.press({ key: 'time' })
  const text = (await reply.find({ key: 'time' }))?.text
  await reply.unmount()
  return text
}

const CHIPS = {
  en: '◷ 14:32:05 · Wed, Oct 14 · answered in 1 min 12 s · context 17%',
  es: '◷ 14:32:05 · mié, 14 oct · respondió en 1 min 12 s · contexto 17%',
  fr: '◷ 14:32:05 · mer. 14 oct. · réponse en 1 min 12 s · contexte 17 %',
  ru: '◷ 14:32:05 · ср, 14 окт · отвечал 1 мин 12 с · контекст 17%',
} as const

for (const [language, expected] of Object.entries(CHIPS)) {
  test(`the chip speaks ${language} when it is chosen`, { options: { language } }, async ($, on) => {
    world(on)
    expect(await chip($)).toBe(expected)
  })
}

// Auto-compaction at 400k on a 1M model: 169k is 42% of the way to compaction, not 17%.
const COMPACT_400K = {
  ...BREAKDOWN,
  maxTokens: 400_000,
  rawMaxTokens: 400_000,
  autocompactSource: 'settings' as const,
  isAutoCompactEnabled: true,
  autoCompactThreshold: 387_000,
}

test('the ring, the pane and the reply chip measure against the auto-compact window', RU, async ($, on) => {
  world(on, true, { breakdown: COMPACT_400K })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [] }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const footer = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect((await footer.find({ key: 'usage' }))?.text).toBe('◑ 42%')

  const pane = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'Pane', requestId: 'usage', props: PANE_PROPS })
  expect(await pane.find({ text: '169k из 400k' })).toBeDefined()
  expect(await pane.find({ text: 'окно автокомпакта · модель 1M · сжатие при 387k' })).toBeDefined()

  await $.session.append({
    door: 'response',
    uuid: ROW,
    origin: { kind: 'model', model: 'm' },
    message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text: ROW }] },
  })
  await $.turn.complete({ answer: ROW, durationMs: 72_000, isAborted: false, turnId: 't1', reason: 'answer' })
  const props = { text: 'ответ', isFirstOfReply: true }
  const reply = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'AssistantMessage', props, requestId: ROW })
  await reply.press({ key: 'time' })
  expect((await reply.find({ key: 'time' }))?.text).toMatch(/контекст 42%$/)
})

test('without a smaller auto-compact window the ring keeps the model window', RU, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const footer = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect((await footer.find({ key: 'usage' }))?.text).toBe('◔ 17%')
  const pane = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'Pane', requestId: 'usage', props: PANE_PROPS })
  expect(await pane.find({ text: /окно автокомпакта/ })).toBeUndefined()
})

test('a smaller window that appears later reaches the ring with the next context change', RU, async ($, on) => {
  const priced: { breakdown?: typeof BREAKDOWN } = {}
  world(on, true, priced)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const footer = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  expect((await footer.find({ key: 'usage' }))?.text).toBe('◔ 17%')

  priced.breakdown = COMPACT_400K
  await $.session.measure({ changed: ['context'] })
  expect((await footer.find({ key: 'usage' }))?.text).toBe('◑ 42%')
  const pane = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'Pane', requestId: 'usage', props: PANE_PROPS })
  expect(await pane.find({ text: 'окно автокомпакта · модель 1M · сжатие при 387k' })).toBeDefined()
})

test('auto takes Claude Code’s language setting first', async ($, on) => {
  world(on, false)
  on('settings.read', () => ({ value: { language: 'Español' } }))
  on('env.get', () => ({ value: 'fr_FR.UTF-8' }))
  expect(await chip($)).toBe(CHIPS.es)
})

test('auto falls back to the system locale', async ($, on) => {
  world(on, false)
  on('settings.read', () => ({ value: {} }))
  on('env.get', ($, e) => ({ value: e.name === 'LANG' ? 'fr_FR.UTF-8' : undefined }))
  expect(await chip($)).toBe(CHIPS.fr)
})

test('auto is English when nothing names a language', async ($, on) => {
  world(on, false)
  on('settings.read', () => ({ value: {} }))
  on('env.get', ($, e) => ({ value: e.name === 'LANG' ? 'C.UTF-8' : undefined }))
  expect(await chip($)).toBe(CHIPS.en)
})

test('the pane is English when English is chosen', { options: { language: 'en' } }, async ($, on) => {
  world(on)
  on('ui.panes', () => ({ value: [] }))
  const titles: string[] = []
  on('ui.open', ($, e) => {
    titles.push(e.title ?? '')
    return { value: { isPlaced: true } }
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const footer = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'SessionMode', props: { modes: [] } })
  await footer.press({ key: 'usage' })
  expect(titles).toEqual(['Usage'])

  const pane = await $.ui.mount({
    plugin: 'pulse',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'usage',
    props: { title: 'Usage', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
  })
  expect(await pane.find({ text: 'Subscription limits' })).toBeDefined()
  expect(await pane.find({ text: 'resets at 18:00 · in 3 h 28 min' })).toBeDefined()
  expect(await pane.find({ text: 'resets Sat 13:00 · in 2 d 22 h 28 min' })).toBeDefined()
  expect(await pane.find({ text: '169k of 1M' })).toBeDefined()
  await pane.press({ key: 'sources' })
  expect(await pane.find({ text: 'main conversation' })).toBeDefined()
})

const PANE_PROPS = { title: 'Usage', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } as const

test('the pane lists each agent with its model, effort, share and report', { options: { language: 'en' } }, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.agent.report({
    agentId: 'a2',
    subagentType: 'general-purpose',
    provider: { kind: 'builtin' },
    status: 'completed',
    text: 'No bugs found.',
  } as never)

  const pane = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'Pane', requestId: 'usage', props: PANE_PROPS })
  expect((await pane.find({ key: 'agents' }))?.text).toBe('▸ agents · 1 running · 1 done')
  expect(await pane.find({ text: /find the mod API/ })).toBeUndefined()
  await pane.press({ key: 'agents' })
  expect((await pane.find({ key: 'agent-a1' }))?.text).toBe('find the mod API')
  expect(await pane.find({ text: /Explore · Sonnet 5\.5 · medium/ })).toBeDefined()
  expect(await pane.find({ text: /1 min 30 s · 20%/ })).toBeDefined()
  expect(await pane.find({ text: /reading claude-code\.d\.ts/ })).toBeDefined()
  expect(await pane.find({ text: 'No bugs found.' })).toBeUndefined()
  await pane.press({ key: 'agent-a2' })
  expect(await pane.find({ text: 'No bugs found.' })).toBeDefined()
  expect(await pane.find({ text: /Output 3\.4k/ })).toBeDefined()
})

test('a model with no known price marks the figures as rough', RU, async ($, on) => {
  world(on, true, {
    agents: [{ ...AGENT, cost: { usd: 0.3, hasUnknownPrice: true as const } }] as unknown as typeof AGENTS,
    cost: { usd: 1.5, hasUnknownPrice: true },
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const pane = await $.ui.mount({ plugin: 'pulse', surface: 'terminal', component: 'Pane', requestId: 'usage', props: PANE_PROPS })
  await pane.press({ key: 'sources' })
  expect(await pane.find({ text: '20% · ≈$0.30' })).toBeDefined()
  expect(await pane.find({ text: '80% · $1.20' })).toBeDefined()
  expect(await pane.find({ text: /^≈ цена некоторых моделей неизвестна/ })).toBeDefined()
  expect(await pane.find({ text: /≈\$1\.50 по ценам API/ })).toBeDefined()
  await pane.press({ key: 'agents' })
  expect(await pane.find({ text: /· ≈20%/ })).toBeDefined()
})

test('a named time zone moves the reply time', { options: { language: 'ru', timezone: 'Asia/Tokyo' } }, async ($, on) => {
  world(on)
  expect(await chip($)).toBe('◷ 20:32:05 · ср, 14 окт · отвечал 1 мин 12 с · контекст 17%')
})

test('a fixed offset moves the reply time', { options: { language: 'ru', timezone: 'UTC-05:00' } }, async ($, on) => {
  world(on)
  expect(await chip($)).toBe('◷ 06:32:05 · ср, 14 окт · отвечал 1 мин 12 с · контекст 17%')
})

test('an unknown time zone falls back to the machine’s and says so', { options: { language: 'ru', timezone: 'Mars/Olympus' } }, async ($, on) => {
  world(on)
  const toasts: string[] = []
  on('ui.toast', ($, e) => {
    toasts.push(String(e.text))
    return { value: undefined }
  })
  expect(await chip($)).toBe(CHIPS.ru)
  expect(toasts).toEqual(['pulse: неизвестный часовой пояс «Mars/Olympus», берётся системный'])
})

test('the status line shows model, effort, branch, commit, sync, changes and folder', { options: { language: 'en' } }, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const line = await $.ui.mount({
    plugin: 'pulse',
    surface: 'terminal',
    component: 'StatusLine',
    props: { text: 'from the command', isManaged: false, isWorking: false, maxRows: 5, columns: 100 },
  })
  expect((await line.find({ text: /Opus/ }))?.text).toBe('Opus 5.5 | high | ⎇ agents-tz-statusline 0811b4a ↑2 | +12 -3 ?1\n~/claude-mods/pulse')
})

test('the status line is the command’s when the option is off', { options: { language: 'en', statusLine: false } }, async ($, on) => {
  world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const line = await $.ui.mount({
    plugin: 'pulse',
    surface: 'terminal',
    component: 'StatusLine',
    props: { text: 'from the command', isManaged: false, isWorking: false, maxRows: 5, columns: 100 },
  })
  expect(await line.find({ text: 'from the command' })).toBeDefined()
})
