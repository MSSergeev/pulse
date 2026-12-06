import { atom, memberOf, read, update } from 'claude-code'
import type { AgentInfo, EngineInterface, Register, SessionContextUsage, SessionRateLimit } from 'claude-code'

import type { AgentSnap, Answer, Breakdown, Compact, GitInfo } from '../types'
import { LANGS, STRINGS, langOf } from './i18n'
import type { Lang, Strings } from './i18n'

const answers = atom({ plugin: 'pulse', key: 'answers' } as const, {})
const isOpen = atom({ plugin: 'pulse', key: 'isOpen' } as const, false)
const offsetMin = atom({ plugin: 'pulse', key: 'offsetMin' } as const, 0)
const usage = atom({ plugin: 'pulse', key: 'usage' } as const, null)
// Shape label: a value of an older form (with `by`) is dropped when the mod reloads.
const tokens = atom({ plugin: 'pulse', key: 'tokens' } as const, null, { shape: 'totals' })
const breakdown = atom({ plugin: 'pulse', key: 'breakdown' } as const, null)
// The auto-compact window: the ring and the pane measure the context against it, since that is
// where the session compacts, not the model's own window (1M on some models, compaction at less).
const compact = atom({ plugin: 'pulse', key: 'compact' } as const, null)
const isTokensShown = atom({ plugin: 'pulse', key: 'isTokensShown' } as const, false)
const isContextShown = atom({ plugin: 'pulse', key: 'isContextShown' } as const, false)
// The main loop's last text block in a turn is the reply. Kept in state, not in a module
// variable: the mod can reload in the middle of a turn.
const lastText = atom({ plugin: 'pulse', key: 'lastText' } as const, null)
const isSourcesShown = atom({ plugin: 'pulse', key: 'isSourcesShown' } as const, false)
// Interface language: the mod's option, or with `auto` the one found in session.start.
const lang = atom({ plugin: 'pulse', key: 'lang' } as const, 'en')
// A tick every minute redraws the pane, so "time left until reset" stays fresh between replies.
const tick = atom({ plugin: 'pulse', key: 'tick' } as const, 0)
// The session's agents as last seen: the engine drops a finished one from its list, this keeps it.
const agents = atom({ plugin: 'pulse', key: 'agents' } as const, {})
const isAgentsShown = atom({ plugin: 'pulse', key: 'isAgentsShown' } as const, false)
const agentOpen = atom({ plugin: 'pulse', key: 'agentOpen' } as const, {})
// The status line: the main loop's model and effort, and the repository it stands in.
const mainModel = atom({ plugin: 'pulse', key: 'mainModel' } as const, null)
const mainEffort = atom({ plugin: 'pulse', key: 'mainEffort' } as const, null)
const git = atom({ plugin: 'pulse', key: 'git' } as const, null)
const home = atom({ plugin: 'pulse', key: 'home' } as const, '')

const PANE = 'usage'
const KEEP = 2000
const RING = ['○', '◔', '◑', '◕', '●']
const AGENTS_SHOWN = 15
const REPORT_CHARS = 600
// `idle` is a teammate between turns: live, not finished.
const LIVE = new Set(['pending', 'running', 'waiting', 'idle'])

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    const chosen = await pickLang($, options.language)
    await update($, lang, () => chosen)

    await refreshOffset($, options.timezone, true)

    const stored = (await $.store.get('answers')) as Record<string, Answer> | undefined
    if (stored !== undefined) {
      const byRow = Object.fromEntries(Object.entries(stored).map(([id, answer]) => [rowKey(id), answer]))
      await update($, answers, live => ({ ...byRow, ...live }))
    }

    const fresh = await $.session.usage()
    await update($, usage, () => fresh)
    await refreshBreakdown($)
    $.ui.status(undefined)

    const kept = (await $.store.get('agents')) as { session: string; list: Record<string, AgentSnap> } | undefined
    if (kept !== undefined && kept.session === (await $.session.id())) {
      await update($, agents, live => ({ ...kept.list, ...live }))
    }
    await pollAgents($)

    if (options.statusLine !== false) {
      const dir = await $.env.get('HOME').catch(() => undefined)
      await update($, home, () => dir ?? '')
      const model = await $.session.model().catch(() => undefined)
      if (model !== undefined) await update($, mainModel, () => model)
      const effort =
        (await $.env.get('CLAUDE_CODE_EFFORT_LEVEL').catch(() => undefined)) ??
        (await $.settings.read({ key: 'effortLevel' }).catch(() => undefined))
      if (typeof effort === 'string' && effort !== '') await update($, mainEffort, () => effort)
      await refreshGit($, true)
    }

    const at = await $.clock.now()
    await update($, tick, () => at)
    $.clock.every(60_000, async () => {
      const at = await $.clock.now()
      await update($, tick, () => at)
      await refreshOffset($, options.timezone, false)
      if (options.statusLine !== false) await refreshGit($, false)
    })
    $.clock.every(3_000, () => pollAgents($))

    return next(e)
  })

  // The main loop's model and effort as each request goes out: what the status line shows.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined && options.statusLine !== false) {
      await update($, mainModel, () => e.model)
      const effort = e.effort === undefined ? null : String(e.effort)
      await update($, mainEffort, was => effort ?? was)
    }

    return yield* next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const spawned = await next(e)
    await pollAgents($)

    return spawned
  })

  // A run's end: its status and report, kept after the engine forgets the agent.
  on('agent.report', async ($, e, next) => {
    const delivered = await next(e)
    await pollAgents($)
    const at = await $.clock.now()
    const status = e.status === 'stopped' ? 'killed' : e.status
    const text = e.text.trim()
    const all = await update($, agents, list => {
      const was = list[e.agentId]
      if (was === undefined) return list
      return { ...list, [e.agentId]: { ...was, status, endTime: was.endTime ?? at, report: cut(text, REPORT_CHARS) } }
    })
    await $.store.set('agents', { session: await $.session.id(), list: all })

    return delivered
  })

  on('session.measure', async ($, e, next) => {
    const fresh = await $.session.usage()
    await update($, usage, () => fresh)
    // The breakdown carries the auto-compact window, so it follows every move of the context.
    if (e.changed.includes('context') || (await read($, isContextShown))) await refreshBreakdown($)
    if (await read($, isTokensShown)) await refreshTokens($)
    if (options.statusLine !== false) await refreshGit($, false)

    return next(e)
  })

  on('session.append', { door: 'response' }, async ($, e, next) => {
    const stored = await next(e)
    const hasText = e.message.content.some(b => b.type === 'text' && String(b.text).trim() !== '')
    if (e.agentId === undefined && hasText && stored.deny === undefined) {
      await update($, lastText, () => stored.uuid)
    }

    return stored
  })

  on('turn.complete', async ($, e, next) => {
    const id = await read($, lastText)
    if (e.agentId === undefined && id !== null) {
      await update($, lastText, () => null)
      const { context } = await $.session.usage()
      const answer: Answer = {
        at: await $.clock.now(),
        durationMs: e.durationMs,
        contextPercent: fillOf(context, await read($, compact)).percent,
      }
      const all = await update($, answers, list => newest({ ...list, [rowKey(id)]: answer }))
      await $.store.set('answers', all)
    }

    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const answer = (await read($, answers))[rowKey(e.requestId)]
    if (answer === undefined) return next(e)

    const open = memberOf(isOpen, e)
    const offset = await read($, offsetMin)
    const t = STRINGS[await read($, lang)]
    const label = (await read($, open)) ? fullTime(t, answer, offset) : hhmm(local(answer.at, offset))
    const { Box, Button } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {await next(e)}
        <Box key="chip" paddingLeft={2}>
          <Button
            key="time"
            plain
            dimColor
            hover={{ underline: true }}
            onPress={() => update($, open, isShown => !isShown)}
          >
            ◷ {label}
          </Button>
        </Box>
      </Box>
    )
  })

  // The ring on the right of the bottom line; the desktop app has its own.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)

    const now = await read($, usage)
    const percent = now === null ? undefined : fillOf(now.context, await read($, compact)).percent
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box key="ring" flexDirection="row" gap={1}>
        {await next(e)}
        <Button key="usage" plain hover={{ underline: true }} onPress={() => togglePane($)}>
          <Text color={tone(percent ?? 0)}>{ring(percent ?? 0)}</Text>
          <Text dimColor> {percent === undefined ? '—' : `${percent}%`}</Text>
        </Button>
      </Box>
    )
  })

  // Model | effort | branch, commit, ahead/behind | changes; the folder below. In place of a
  // statusLine command, whose output it replaces.
  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    if (options.statusLine === false || e.props.isManaged) return next(e)
    const text = statusText(await read($, mainModel), await read($, mainEffort), await read($, git), await read($, home))

    return next({ ...e, props: { ...e.props, text } })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const t = STRINGS[await read($, lang)]
    const now = await read($, usage)
    const offset = await read($, offsetMin)
    const sum = await read($, tokens)
    const parts = await read($, breakdown)
    const isContext = await read($, isContextShown)
    const isTokens = await read($, isTokensShown)
    const nowMs = (await read($, tick)) || (await $.clock.now())
    const width = Math.max(10, e.props.bodyColumns - 1)

    const bar = (segments: { share: number; color: string }[]) => {
      let used = 0
      const drawn = segments.map(({ share, color }) => {
        const line = segments.length === 1 ? fill(share, width) : '━'.repeat(Math.round(share * width))
        const cut = line.slice(0, width - used)
        used += cut.length
        return <Text color={color}>{cut}</Text>
      })
      return (
        <Text>
          {drawn}
          <Text dimColor>{'─'.repeat(width - used)}</Text>
        </Text>
      )
    }
    const row = (title: string, value: string, color?: string) => (
      <Box justifyContent="space-between">
        <Text>{title}</Text>
        <Text color={color} weight="semibold">
          {value}
        </Text>
      </Box>
    )
    const heading = (title: string) => (
      <Box marginTop={1}>
        <Text weight="bold">{title}</Text>
      </Box>
    )
    const toggle = (key: string, isShown: boolean, title: string, flip: () => unknown) => (
      <Box key={`${key}-box`}>
        <Button key={key} plain dimColor hover={{ underline: true }} onPress={flip}>
          {isShown ? '▾' : '▸'} {title}
        </Button>
      </Box>
    )

    if (now === null) return <Text dimColor>{t.noData}</Text>

    const shrunk = await read($, compact)
    const context = fillOf(now.context, shrunk)
    const percent = context.percent ?? 0
    const label = context.percent === undefined ? '—' : `${percent}%`
    const isSources = await read($, isSourcesShown)
    const isAgents = await read($, isAgentsShown)
    const opened = await read($, agentOpen)
    const shown = ordered(await read($, agents))
    const sessionUsd = now.cost?.usd ?? 0
    const nowLive = Math.max(nowMs, ...shown.map(a => a.seenAt))
    // Claude Code priced a model it does not know at another's rates: the figures are rough.
    const isGuessed = now.cost?.hasUnknownPrice === true
    const spent = sources(sessionUsd, shown, isGuessed)

    return (
      <Box flexDirection="column">
        <Text weight="bold">{t.context}</Text>
        {row(
          context.tokens === undefined ? t.notMeasured : t.of(fmt(context.tokens), fmt(context.window)),
          label,
          tone(percent),
        )}
        {context.window < now.context.window && (
          <Text dimColor>
            {t.compactNote(fmt(now.context.window), shrunk?.threshold === undefined ? undefined : fmt(shrunk.threshold))}
          </Text>
        )}
        {bar(
          isContext && parts !== null
            ? parts.categories
                .filter(c => c.kind === 'used')
                .map(c => ({ share: c.tokens / parts.max, color: c.color }))
            : [{ share: percent / 100, color: tone(percent) }],
        )}
        {toggle('context', isContext, t.breakdown, async () => {
          const isShown = await update($, isContextShown, shown => !shown)
          if (isShown) await refreshBreakdown($)
        })}
        {isContext && parts !== null && (
          <Box flexDirection="column">
            {parts.categories.map(c => (
              <Box justifyContent="space-between">
                <Text>
                  <Text color={c.color}>●</Text> {c.name}
                </Text>
                <Text dimColor>
                  {fmt(c.tokens).padStart(6)}
                  {c.kind === 'deferred' ? '      —' : `${((c.tokens / parts.max) * 100).toFixed(1)}%`.padStart(7)}
                </Text>
              </Box>
            ))}
            <Text dimColor>{t.estimateAt(hhmm(local(parts.at, offset)))}</Text>
          </Box>
        )}

        {heading(t.limits)}
        {now.rateLimits.length === 0 && <Text dimColor>{t.noLimits}</Text>}
        {now.rateLimits.map(limit => (
          <Box flexDirection="column" marginTop={1}>
            {row(t.windows[limit.kind] ?? limit.kind, `${limit.percentUsed}%`, tone(limit.percentUsed))}
            {bar([{ share: limit.percentUsed / 100, color: tone(limit.percentUsed) }])}
            <Text dimColor>{resetLabel(t, limit, offset, nowMs)}</Text>
          </Box>
        ))}
        {toggle('agents', isAgents, agentsTitle(t, shown), () => update($, isAgentsShown, shown => !shown))}
        {isAgents && shown.length === 0 && <Text dimColor>{t.noAgents}</Text>}
        {isAgents &&
          shown.slice(0, AGENTS_SHOWN).map(a => {
            const isLive = LIVE.has(a.status)
            const isOpen = opened[a.id] === true
            const share =
              a.usd !== undefined && sessionUsd > 0
                ? `${a.isGuessed ? '≈' : ''}${Math.round((a.usd / sessionUsd) * 100)}%`
                : fmt(a.output)
            const took = duration(t, (a.endTime ?? nowLive) - a.startTime)
            const setup = [a.type, a.model === undefined ? '' : modelName(a.model), a.effort ?? ''].filter(p => p !== '')
            const doing = firstLine(a.label)
            return (
              <Box flexDirection="column" marginTop={1}>
                <Box justifyContent="space-between">
                  <Box key={`agent-${a.id}-box`}>
                    <Text color={statusColor(a.status)}>{statusIcon(a.status)} </Text>
                    <Button
                      key={`agent-${a.id}`}
                      plain
                      hover={{ underline: true }}
                      onPress={() => update($, agentOpen, all => ({ ...all, [a.id]: !isOpen }))}
                    >
                      {(a.parentId === undefined ? '' : '↳ ') + a.description}
                    </Button>
                  </Box>
                  <Text dimColor>
                    {took} · {share}
                  </Text>
                </Box>
                <Text dimColor>  {setup.join(' · ')}</Text>
                {isLive && doing !== '' && doing !== a.description && (
                  <Text dimColor>  … {cut(doing, Math.max(10, width - 4))}</Text>
                )}
                {isOpen && (
                  <Box flexDirection="column" paddingLeft={2}>
                    <Text dimColor>
                      {t.input} {fmt(a.input)} · {t.output} {fmt(a.output)} · {t.cacheRead} {fmt(a.cacheRead)} ·{' '}
                      {t.cacheWrite} {fmt(a.cacheWrite)}
                      {a.usd === undefined ? '' : ` · ${a.isGuessed ? '≈' : ''}${t.atApiPrices(a.usd.toFixed(2))}`}
                    </Text>
                    {a.report !== undefined && a.report !== '' && <Text>{a.report}</Text>}
                  </Box>
                )}
              </Box>
            )
          })}
        {isAgents && shown.length > 0 && <Text dimColor>{t.agentsNote}</Text>}
        {toggle('sources', isSources, t.sources, () => update($, isSourcesShown, shown => !shown))}
        {isSources && spent.length === 0 && <Text dimColor>{t.noData}</Text>}
        {isSources && spent.length > 0 && (
          <Box flexDirection="column">
            {spent.map(one => (
              <Box flexDirection="column">
                {row(
                  one.name === '@main' ? t.main : one.name,
                  `${Math.round((one.usd / sessionUsd) * 100)}% · ${one.isGuessed ? '≈' : ''}$${one.usd.toFixed(2)}`,
                )}
                {bar([{ share: one.usd / sessionUsd, color: 'suggestion' }])}
              </Box>
            ))}
            <Text dimColor>{t.sourcesNote}</Text>
            {isGuessed && <Text dimColor>{t.unknownPrice}</Text>}
          </Box>
        )}

        {heading(t.session)}
        <Text dimColor>
          {t.since(hhmm(local(now.startedAt, offset)))}
          {now.cost === undefined ? '' : ` · ${isGuessed ? '≈' : ''}${t.atApiPrices(now.cost.usd.toFixed(2))}`}
        </Text>
        {toggle('tokens', isTokens, t.tokens, async () => {
          const isShown = await update($, isTokensShown, shown => !shown)
          if (isShown) await refreshTokens($)
        })}
        {isTokens && sum !== null && (
          <Box flexDirection="column">
            {row(t.input, fmt(sum.input))}
            {row(t.output, fmt(sum.output))}
            {row(t.cacheRead, fmt(sum.cacheRead))}
            {row(t.cacheWrite, fmt(sum.cacheWrite))}
            <Text dimColor>{t.tokensNote}</Text>
          </Box>
        )}
      </Box>
    )
  })
}

// The mod's option; with `auto`, Claude Code's response language (the `language` setting),
// then the system language (LC_ALL, LC_MESSAGES, LANG), then English.
async function pickLang($: EngineInterface, chosen: unknown): Promise<Lang> {
  if (typeof chosen === 'string' && (LANGS as readonly string[]).includes(chosen)) return chosen as Lang
  const setting = await $.settings.read({ key: 'language' }).catch(() => undefined)
  const found =
    langOf(setting) ??
    langOf(await $.env.get('LC_ALL').catch(() => undefined)) ??
    langOf(await $.env.get('LC_MESSAGES').catch(() => undefined)) ??
    langOf(await $.env.get('LANG').catch(() => undefined))

  return found ?? 'en'
}

// What `$.agent.list()` says of each agent, merged into what was kept: a finished agent
// leaves the list, its last reading stays.
async function pollAgents($: EngineInterface) {
  const list = await $.agent.list().catch(() => [] as AgentInfo[])
  const at = await $.clock.now()
  const was = await read($, agents)
  const fresh: Record<string, AgentSnap> = {}
  for (const info of list) {
    const next = snap(info, was[info.id], at)
    const old = was[info.id]
    if (old === undefined || !sameSnap(old, next)) fresh[info.id] = next
  }
  // A live agent gone from the list has ended unseen: it ends at its last reading.
  const listed = new Set(list.map(info => info.id))
  for (const old of Object.values(was)) {
    if (!listed.has(old.id) && LIVE.has(old.status)) fresh[old.id] = { ...old, status: 'completed', endTime: old.seenAt }
  }
  if (Object.keys(fresh).length === 0) return
  const all = await update($, agents, list => ({ ...list, ...fresh }))
  const hasEnded = Object.values(fresh).some(a => !LIVE.has(a.status))
  if (hasEnded) await $.store.set('agents', { session: await $.session.id(), list: all })
}

function snap(info: AgentInfo, was: AgentSnap | undefined, at: number): AgentSnap {
  const used = info.usage ?? []
  const sum = (key: 'input_tokens' | 'output_tokens' | 'cache_read_input_tokens' | 'cache_creation_input_tokens') =>
    used.reduce((n, u) => n + (u[key] ?? 0), 0)
  const status = info.status
  const isEnded = !LIVE.has(status)
  const one: AgentSnap = {
    id: info.id,
    type: info.type,
    description: info.description,
    label: info.label,
    status,
    startTime: info.startTime,
    input: sum('input_tokens'),
    output: sum('output_tokens'),
    cacheRead: sum('cache_read_input_tokens'),
    cacheWrite: sum('cache_creation_input_tokens'),
    seenAt: at,
  }
  if (info.parentId !== undefined) one.parentId = info.parentId
  const model = info.model ?? info.lastRequest?.model ?? was?.model
  if (model !== undefined) one.model = model
  const effort = info.effort ?? info.lastRequest?.effort
  if (effort !== undefined) one.effort = String(effort)
  else if (was?.effort !== undefined) one.effort = was.effort
  // A resumed agent runs again: its end is cleared, and set anew when it ends.
  if (isEnded) one.endTime = was?.endTime ?? at
  if (was?.report !== undefined) one.report = was.report
  // Usage starts over after /resume: keep whichever whole reading is larger, cost with it.
  const total = (a: { input: number; output: number; cacheRead: number; cacheWrite: number }) =>
    a.input + a.output + a.cacheRead + a.cacheWrite
  const usd = info.cost?.usd
  if (usd !== undefined) one.usd = usd
  if (info.cost?.hasUnknownPrice === true || was?.isGuessed === true) one.isGuessed = true
  if (was !== undefined && total(was) > total(one)) {
    if (was.usd !== undefined) one.usd = was.usd
    else delete one.usd
    one.input = was.input
    one.output = was.output
    one.cacheRead = was.cacheRead
    one.cacheWrite = was.cacheWrite
  }

  return one
}

// seenAt alone moving is no change worth a redraw.
const sameSnap = (a: AgentSnap, b: AgentSnap) => JSON.stringify({ ...a, seenAt: 0 }) === JSON.stringify({ ...b, seenAt: 0 })

// Live ones first, newest first; then the finished, the latest to end first.
function ordered(all: Record<string, AgentSnap>): AgentSnap[] {
  return Object.values(all).sort((a, b) => {
    const live = Number(LIVE.has(b.status)) - Number(LIVE.has(a.status))
    if (live !== 0) return live
    return (b.endTime ?? b.startTime) - (a.endTime ?? a.startTime)
  })
}

function agentsTitle(t: Strings, all: AgentSnap[]): string {
  const live = all.filter(a => LIVE.has(a.status)).length
  const done = all.length - live
  const parts = [live > 0 ? t.agentsLive(live) : '', done > 0 ? t.agentsDone(done) : ''].filter(p => p !== '')

  return parts.length === 0 ? t.agents : `${t.agents} · ${parts.join(' · ')}`
}

const statusIcon = (status: string) =>
  status === 'idle' ? '◌' : LIVE.has(status) ? '●' : status === 'completed' ? '✓' : status === 'failed' ? '✗' : status === 'killed' ? '⊘' : '◌'
const statusColor = (status: string) =>
  status === 'idle'
    ? ('inactive' as const)
    : LIVE.has(status)
    ? ('warning' as const)
    : status === 'completed'
      ? ('success' as const)
      : status === 'failed' || status === 'killed'
        ? ('error' as const)
        : ('inactive' as const)

// "claude-sonnet-5-5" → "Sonnet 5.5", "claude-opus-4-1-20250805" → "Opus 4.1", "opus[1m]" → "Opus (1M)".
function modelName(id: string): string {
  const wide = /\[1m\]$/i.test(id) ? ' (1M)' : ''
  const bare = id.replace(/\[1m\]$/i, '').replace(/^claude-/, '').replace(/-\d{8}$/, '')
  const m = /^([a-z]+)-(\d+)(?:-(\d+))?$/.exec(bare)
  const name = m === null ? bare : `${cap(m[1] ?? '')} ${m[2]}${m[3] === undefined ? '' : `.${m[3]}`}`

  return (/^[a-z]+$/.test(name) ? cap(name) : name) + wide
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const firstLine = (s: string) => (s.split('\n').find(l => l.trim() !== '') ?? '').trim()
const cut = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1)}…`)

// The time zone: the `timezone` option (`Europe/Moscow`, `UTC`, `+03:00`), else the machine's.
// A named zone is read again each minute, so a change to or from summer time shows.
let badZone = ''
async function refreshOffset($: EngineInterface, zone: unknown, isStart: boolean) {
  const name = typeof zone === 'string' ? zone.trim() : ''
  const fixed = fixedOffset(name)
  if (fixed !== undefined) {
    if (isStart) await update($, offsetMin, () => fixed)
    return
  }
  let argv = ['date', '+%z']
  if (name !== '') {
    const isZone =
      /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/.test(name) &&
      (await $.process.run(['test', '-f', `/usr/share/zoneinfo/${name}`]).catch(() => undefined))?.exitCode === 0
    if (isZone) argv = ['env', `TZ=${name}`, 'date', '+%z']
    else if (badZone !== name) {
      badZone = name
      $.ui.toast(STRINGS[await read($, lang)].badZone(name))
    }
  }
  const date = await $.process.run(argv).catch(() => undefined)
  const offset = parseOffset(date?.stdout ?? '') ?? -new Date().getTimezoneOffset()
  await update($, offsetMin, was => (was === offset ? was : offset))
}

// `UTC`, `GMT`, `Z`, `+3`, `-05:30`, `UTC+03:00`; undefined for a zone's name or nothing.
function fixedOffset(name: string): number | undefined {
  if (/^(utc|gmt|z)$/i.test(name)) return 0
  const m = /^(?:utc|gmt)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(name)
  if (m === null) return undefined

  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0))
}

// Branch, commit, ahead/behind and changes of the session's folder, read again at most every
// two seconds.
let gitAt = 0
async function refreshGit($: EngineInterface, isForced: boolean) {
  const at = await $.clock.now()
  if (!isForced && at - gitAt < 2_000) return
  gitAt = at
  const cwd = await $.session.cwd()
  const status = await $.process
    .run(['git', '-C', cwd, 'status', '--porcelain=v2', '--branch', '--untracked-files=all'])
    .catch(() => undefined)
  if (status === undefined || status.exitCode !== 0) {
    await update($, git, () => ({ cwd, isRepo: false, branch: '', hash: '', ahead: 0, behind: 0, add: 0, del: 0, untracked: 0 }))
    return
  }
  const diff = await $.process.run(['git', '-C', cwd, 'diff', 'HEAD', '--shortstat']).catch(() => undefined)
  const found = { ...parseGit(status.stdout, diff?.stdout ?? ''), cwd }
  await update($, git, was => (JSON.stringify(was) === JSON.stringify(found) ? was : found))
}

export function parseGit(status: string, shortstat: string): Omit<GitInfo, 'cwd'> {
  let branch = ''
  let hash = ''
  let ahead = 0
  let behind = 0
  let untracked = 0
  for (const line of status.split('\n')) {
    if (line.startsWith('# branch.oid ')) hash = line.slice(13).trim()
    else if (line.startsWith('# branch.head ')) branch = line.slice(14).trim()
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      ahead = Number(m?.[1] ?? 0)
      behind = Number(m?.[2] ?? 0)
    } else if (line.startsWith('? ')) untracked += 1
  }
  hash = hash === '(initial)' ? '' : hash.slice(0, 7)
  const add = Number(/(\d+) insertion/.exec(shortstat)?.[1] ?? 0)
  const del = Number(/(\d+) deletion/.exec(shortstat)?.[1] ?? 0)

  return { isRepo: true, branch: branch === '(detached)' ? '' : branch, hash, ahead, behind, add, del, untracked }
}

// The line ~/.claude/statusline.sh drew, as SGR: the engine draws a statusLine text's styles.
export function statusText(model: string | null, effort: string | null, g: GitInfo | null, home: string): string {
  const C = '\x1b[36m', Y = '\x1b[33m', M = '\x1b[35m', G = '\x1b[32m', R = '\x1b[31m', B = '\x1b[34m'
  const D = '\x1b[2m', N = '\x1b[0m'
  const sep = `${D} | ${N}`
  let first = `${C}${model === null ? '?' : modelName(model)}${N}`
  if (effort !== null) first += `${sep}${Y}${effort}${N}`
  if (g !== null && g.isRepo) {
    const where = g.branch === '' ? `${M}⎇ ${g.hash}${N}` : `${M}⎇ ${g.branch}${N}${g.hash === '' ? '' : ` ${D}${g.hash}${N}`}`
    const sync = [g.ahead > 0 ? `↑${g.ahead}` : '', g.behind > 0 ? `↓${g.behind}` : ''].filter(p => p !== '').join(' ')
    first += `${sep}${where}${sync === '' ? '' : ` ${C}${sync}${N}`}`
    first += `${sep}${G}+${g.add}${N} ${R}-${g.del}${N}${g.untracked > 0 ? ` ${D}?${g.untracked}${N}` : ''}`
  }
  const cwd = g?.cwd ?? ''
  const shown = home !== '' && (cwd === home || cwd.startsWith(`${home}/`)) ? `~${cwd.slice(home.length)}` : cwd

  return shown === '' ? first : `${first}\n${B}${shown}${N}`
}

// The session's cost by who spent it, from Claude Code's own estimate (/cost): each agent type's
// agents, and the main conversation as the rest. Largest first.
export function sources(
  sessionUsd: number,
  all: AgentSnap[],
  isSessionGuessed: boolean,
): { name: string; usd: number; isGuessed: boolean }[] {
  if (sessionUsd <= 0) return []
  const by = new Map<string, { usd: number; isGuessed: boolean }>()
  for (const a of all) {
    if (a.usd === undefined || a.usd <= 0) continue
    const was = by.get(a.type) ?? { usd: 0, isGuessed: false }
    by.set(a.type, { usd: was.usd + a.usd, isGuessed: was.isGuessed || a.isGuessed === true })
  }
  const agentsUsd = [...by.values()].reduce((n, one) => n + one.usd, 0)
  const isAgentGuessed = [...by.values()].some(one => one.isGuessed)
  // The rest is the main conversation's; a guess the agents do not account for is its own.
  const main = { name: '@main', usd: Math.max(0, sessionUsd - agentsUsd), isGuessed: isSessionGuessed && !isAgentGuessed }
  const list = [main, ...[...by].map(([name, one]) => ({ name, ...one }))]

  return list.filter(one => one.usd > 0).sort((a, b) => b.usd - a.usd)
}

async function togglePane($: EngineInterface) {
  const isUp = (await $.ui.panes()).some(pane => pane.id === PANE)
  if (isUp) await $.ui.close({ id: PANE })
  else await $.ui.open({ id: PANE, title: STRINGS[await read($, lang)].paneTitle, closeOnEscape: true })
}

// `summary` counts locally and sends nothing; `full` sends token-count requests, as /context does.
async function refreshBreakdown($: EngineInterface) {
  const found = (await $.session.usage({ breakdown: 'summary' })).context.breakdown
  if (found === undefined) return

  const at = await $.clock.now()
  const parts: Breakdown = {
    at,
    total: found.totalTokens,
    max: found.rawMaxTokens,
    categories: found.categories.map(({ name, tokens, color, kind }) => ({ name, tokens, color, kind })),
  }
  await update($, breakdown, () => parts)
  const window: Compact = {
    window: found.rawMaxTokens,
    ...(found.isAutoCompactEnabled && found.autoCompactThreshold !== undefined
      ? { threshold: found.autoCompactThreshold }
      : {}),
  }
  await update($, compact, () => window)
}

// The context against the auto-compact window when it is smaller than the model's: `tokens`
// and `percent` come from the last API response, the window from the latest breakdown.
function fillOf(context: SessionContextUsage, shrunk: Compact | null) {
  if (shrunk === null || shrunk.window <= 0 || shrunk.window >= context.window) return context
  // 0 to 100, as the status line's own percent.
  const percent = context.tokens === undefined ? undefined : Math.min(100, Math.round((context.tokens / shrunk.window) * 100))
  return { ...context, window: shrunk.window, percent }
}

// A transcript can exceed 4 MB, the limit of $.fs.read, so a script does the counting.
async function refreshTokens($: EngineInterface) {
  const script = `${$.plugin.root}/scripts/session_tokens.py`
  const ran = await $.process.run(['python3', '-I', script, await $.session.id()])
  if (ran.exitCode !== 0) throw new Error(`session_tokens.py: ${ran.stderr.trim()}`)

  const found = JSON.parse(ran.stdout) as { total: number[] }
  const [input = 0, output = 0, cacheRead = 0, cacheWrite = 0] = found.total
  await update($, tokens, () => ({ input, output, cacheRead, cacheWrite }))
}

// A reply is drawn under either its transcript row's uuid or a derived id: the first four
// groups match, the last is a block number (`…-000000000000`). So the key is the first
// four groups (seen 2026-10-15, Claude Code 2.1.299).
const rowKey = (id: string) => id.slice(0, 23)

function newest(all: Record<string, Answer>): Record<string, Answer> {
  return Object.fromEntries(
    Object.entries(all)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(0, KEEP),
  )
}

// The mod runtime may not know the machine's time zone: the offset comes from `date +%z`,
// and local time is read from the UTC fields of the shifted date.
function parseOffset(z: string): number | undefined {
  const m = /^([+-])(\d\d)(\d\d)$/.exec(z.trim())
  if (m === null) return undefined

  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}

const local = (ms: number, offset: number) => new Date(ms + offset * 60_000)
const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`

function fullTime(t: Strings, answer: Answer, offset: number): string {
  const d = local(answer.at, offset)
  const day = t.day(t.weekdays[d.getUTCDay()] ?? '', d.getUTCDate(), t.months[d.getUTCMonth()] ?? '')
  const context = answer.contextPercent === undefined ? '' : ` · ${t.contextShort(answer.contextPercent)}`

  return `${hhmm(d)}:${pad(d.getUTCSeconds())} · ${day} · ${t.answered(duration(t, answer.durationMs))}${context}`
}

function duration(t: Strings, ms: number): string {
  const { s: S, min: M, h: H } = t.units
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s} ${S}`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} ${M} ${s % 60} ${S}`

  return `${Math.floor(m / 60)} ${H} ${m % 60} ${M}`
}

function resetLabel(t: Strings, limit: SessionRateLimit, offset: number, nowMs: number): string {
  if (limit.resetsAt === undefined) return ''
  const at = Date.parse(limit.resetsAt)
  const d = local(at, offset)
  const when = limit.kind === 'five_hour' ? t.resetAt(hhmm(d)) : t.resetOn(t.weekdays[d.getUTCDay()] ?? '', hhmm(d))

  return at > nowMs ? `${when} · ${t.inTime(remaining(t, at - nowMs))}` : when
}

// Time left: "2 h 15 min", "3 d 5 h 12 min", "42 min"; minutes round up, so "0 min"
// never shows before the reset has come.
function remaining(t: Strings, ms: number): string {
  const { d: D, h: H, min: M } = t.units
  const total = Math.max(1, Math.ceil(ms / 60_000))
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const minutes = total % 60
  const parts = [days > 0 ? `${days} ${D}` : '', days > 0 || hours > 0 ? `${hours} ${H}` : '', `${minutes} ${M}`]

  return parts.filter(p => p !== '').join(' ')
}

// A thin bar in half-cell steps: ╸ is the left half of a heavy line.
function fill(share: number, width: number): string {
  const halves = Math.round(Math.max(0, Math.min(1, share)) * width * 2)

  return '━'.repeat(Math.floor(halves / 2)) + (halves % 2 === 1 ? '╸' : '')
}


const ring = (percent: number) => RING[Math.max(0, Math.min(4, Math.round(percent / 25)))] ?? '○'
const tone = (percent: number) =>
  percent >= 90 ? ('error' as const) : percent >= 70 ? ('warning' as const) : ('suggestion' as const)
const fmt = (n: number) =>
  n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(n)
