# pulse

**English** · [Русский](README.ru.md) · [Español](README.es.md) · [Français](README.fr.md)

A mod for Claude Code in the terminal that shows when each reply came and how much of your context and subscription limits is used.

![pulse: time under every reply, the context ring and the Usage pane](assets/screenshot.png)

- **Time under every reply.** A `◷ 14:32` chip under the last text of each reply. Click it for the seconds, the date, how long the reply took and how full the context was at that moment.
- **Context ring in the status line.** `○ ◔ ◑ ◕ ●` with a percentage, on the right of the bottom line. The percentage is of the window the session works in: the auto-compact window when a smaller one is set (`CLAUDE_CODE_AUTO_COMPACT_WINDOW` or settings), otherwise the model's. Click it to open the **Usage** pane:
  - context, with a breakdown by category;
  - subscription limits (5 hours, week) with the time left until each resets;
  - agents: each subagent of the session with its task, type, model, effort, how long it ran and its share of the session; click one for its tokens and report. Finished agents stay in the list;
  - what uses the limits: the main conversation and each kind of subagent;
  - the session's tokens.
- **Status line.** Model | effort | git branch, commit, `↑`/`↓` commits to push or pull | `+added -deleted ?new`, and the folder below.

It costs nothing: the numbers arrive with the model's replies, and the context breakdown is a local estimate. Costs and shares are Claude Code's own estimate at API prices; `≈` marks them where a model has no known price and was counted at another's rates.

## Install

At the prompt of Claude Code in a terminal:

```
/plugin install pulse --marketplace MSSergeev/pulse
```

Answer `y` to add the marketplace, pick a scope (user is the usual one) and the language. From a shell:

```
claude plugin install pulse --marketplace MSSergeev/pulse
```

In the desktop app: + next to the prompt box → Plugins → Add marketplace `MSSergeev/pulse` → Add plugin.

Update: `claude plugin update pulse@pulse`.

## Language

English, Spanish, French and Russian. The install asks for one; change it later in `/config`, in the pulse row. The choice is saved in `~/.claude/settings.json` and applies to every session.

`auto`, the default, takes Claude Code's own response language (the `language` setting), then the system language (`LC_ALL`, `LC_MESSAGES`, `LANG`), and falls back to English.

## Options

In `/config`, in the pulse rows:

- **Time zone** for reply times and resets: a zone's name (`Europe/Moscow`), `UTC` or an offset (`+03:00`). Empty: the machine's.
- **Status line**: on by default. pulse then draws the line in place of a `statusLine` command's output; turn it off to keep your own.

## Requirements

- Claude Code with mod support (checked on 2.1.299 and later).
- `python3`, for the session's tokens.
- `git`, for the status line.
