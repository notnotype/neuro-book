<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="360" alt="NeuroBook" />
</picture>

**From words to world.**

[**Download Desktop**](https://github.com/notnotype/neuro-book/releases) · [Website](https://neurobook.net/) · [Quick Start](#quick-start) · [Features](#features) · [Why It Works This Way](#why-it-works-this-way) · [Write a Plugin](#write-a-plugin) · [Roadmap](#roadmap)

[![Release](https://img.shields.io/github/v/release/notnotype/neuro-book?include_prereleases&label=release&style=flat-square)](https://github.com/notnotype/neuro-book/releases)
[![npm](https://img.shields.io/npm/v/@notnotype/neuro-book?label=npm&style=flat-square)](https://www.npmjs.com/package/@notnotype/neuro-book)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue?style=flat-square)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-join%20community-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.gg/bSQB7mNpHB)
![QQ Group](https://img.shields.io/badge/QQ%20Group-287447372-12B7F5?style=flat-square&logo=qq&logoColor=white)

[简体中文](README.md) · **English**

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/hero-en-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/hero-en.webp" />
  <img src="docs/images/readme/hero-en.webp" width="100%" alt="NeuroBook, a writing IDE for long-form fiction: the Writing scene with entity highlights, inline foreshadowing notes, chapter cards on the left, the five-tab Chapter Plot panel on the right, and a branching story worldline below" />
</picture>

</div>

NeuroBook is an IDE for writing long novels. Your manuscript, canon, plot, and AI all live in the same book. Change a piece of canon or plot in one chapter, and character states, foreshadowing, and who-knows-what are recalculated from there. The AI reads those same records before it writes a word.

A book is a folder on your computer and the manuscript is plain Markdown, so you can take it anywhere.

| | Markdown editor | AI chat | NeuroBook |
| --- | --- | --- | --- |
| **Canon** | Static notes you update by hand | Pasted into the prompt until it no longer fits | Changes with the plot; pick any chapter and see things as they stood |
| **Continuity** | Search and memory | The model's best guess | Cause, foreshadowing, time, and knowledge are on record, and contradictions get flagged |
| **What AI can do** | Usually nothing | Hand you text to paste | Read and edit prose and canon, check the records, run commands, delegate to subagents |
| **Where the book lives** | Your disk | A provider's chat history | Your disk |

> [!NOTE]
> **Canary (0.21.x).** NeuroBook is usable for daily writing, but the interface and APIs are still changing. Back up your book before upgrading. See the [roadmap](#roadmap) for what comes next.

## Features

*The screenshots use a Chinese sample novel. The interface is available in English and Chinese.*

### Five scenes, one click from a full IDE

Writing, Canon, Causality, Arrange, and Agent (plus the experimental Roleplay scene) each bring one job to the front. The Writing scene gives you expandable chapter cards, a manuscript page with entity highlights and inline foreshadowing notes, a collapsible Chapter Plot panel on the right, and a Zen mode for distraction-free drafting. When you want the file tree, split editors, and bottom panel, switch to IDE mode; your open tabs and cursor stay where they were. Themes include Beige, Buff, Study, and macOS, each in light and dark.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/scenes-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/scenes.gif" />
  <img src="docs/images/readme/scenes.gif" width="100%" alt="Switching between the Writing, Canon, Causality, Arrange, and Agent scenes, then into the full IDE with the same tabs open" />
</picture>

### World Engine: canon that follows the plot

You record what changed ("in Chapter 2 she spends the money"), and NeuroBook works out where everyone stands. Move to any chapter and appearance, stats, belongings, and relationships return to that moment. Click a value to see which line of prose it came from, edit it in place, or undo it. The Canon Atlas gathers every character, faction, place, item, and thread with its plot references; each entry has its own dossier, and you can compare any two chapters side by side.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" />
  <img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="A character dossier moving from the start of the story to the end of Chapter 3, one chapter at a time: values update with each chapter, and clicking her savings lists every change behind the number" />
</picture>

### Story time: calendars, fuzzy dates, and worldlines

Write time the way novels do: "early on the 5th of Frostmoon", "three days later", "the year she turned fourteen". Exact dates land on a calendar page. Vague ones are drawn as a range, never as an invented date. When two statements conflict, NeuroBook shows how far apart they are and which one to change. The calendar editor gives you month and year views to customize months, leap years, eras, and times of day, showing which lines a change affects before you save. Time loops, branches, dreams, and what-ifs each get a worldline, and a day that repeats can be read next to the original. The timeline lives in the Causality scene and in the Plot sidebar.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/story-timeline.webp" />
  <img src="docs/images/readme/story-timeline.webp" width="100%" alt="The story timeline: calendar pages laid out in a custom calendar, with the selected beat’s time and where it came from on the right and worldlines branching off below" />
</picture>

### Cause, foreshadowing, and who knows what

The plot is made of beats. Link them by cause and effect in the causal net, then arrange them into chapters—even side by side in dual view. The same beats can be read in the order they happen or the order you tell them, alongside foreshadowing, knowledge, goals, timeline, and open decisions in one hub.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/causal-net.webp" />
  <img src="docs/images/readme/causal-net.webp" width="100%" alt="The causal net: one card per beat, laid out in order, with arrows from causes to consequences" />
</picture>

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/foreshadowing.webp" />
  <img src="docs/images/readme/foreshadowing.webp" width="100%" alt="The foreshadowing view: one row per thread on a shared chapter axis, marking where it is planted, echoed, and paid off" />
</picture>

**Foreshadowing**: where each thread is planted, echoed, and paid off, and how long it has been silent.

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/knowledge-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/knowledge.webp" />
  <img src="docs/images/readme/knowledge.webp" width="100%" alt="Who Knows What: under each secret, when and how every character learned it, and how much the reader knows" />
</picture>

**Who Knows What**: who learns a secret and when, who has it wrong, and what the reader knows.

</td>
</tr>
</table>

### Brief, rewrite, check

- **Before you write**, keep your outline, beats, scene notes, cast, and threads at hand in the Chapter Plot panel; gather the chapter's cast, secrets, forms of address, foreshadowing, and constraints into one brief for yourself or the AI, and compare multiple draft takes.
- **While you write**, canon entities highlight automatically with one-click jump to their dossiers, and foreshadowing or knowledge notes sit quietly under the line; select a passage and press `Ctrl/Cmd+J` to rewrite on the page and accept or reject changes piece by piece.
- **After you write**, match prose against chapter beats or have the AI check the chapter against your plot records—listing possible continuity errors, early reveals, and unrecorded facts, each with the line it came from.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/inline-ai.webp" />
  <img src="docs/images/readme/inline-ai.webp" width="100%" alt="Rewriting on the page: the instruction sits under the selected sentence, with old and new wording compared so each change can be accepted or rejected" />
</picture>

### Agents, bots, and Codex that do the work

The built-in writing assistant and bots can read your manuscript, canon, and plot. They can also write code, work with files on your computer, and run terminal commands. There are two approval settings: they act without asking by default, or you can switch to "Ask first" beside the input box. Lyra, the built-in companion, and any bots you create have their own personas and memory. Each can hold several chats at once and hand work to subagents.

<table>
<tr>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/agent.webp" />
  <img src="docs/images/readme/agent.webp" width="100%" alt="The Agent scene: bots on the left, and a conversation with Lyra, who checked the plot records before suggesting the next chapter" />
</picture>

**Agent scene**: Lyra checks the records before she answers.

</td>
<td width="50%" valign="top">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/codex.webp" />
  <img src="docs/images/readme/codex.webp" width="100%" alt="The Codex view: the official Codex reading the current book inside NeuroBook, with model and reasoning effort next to the input box" />
</picture>

**Codex view**: your own official Codex, working directly in the book’s folder, with model choice and usage limits. It stays separate from your Codex memory.

</td>
</tr>
</table>

- **Bring your own model**: DeepSeek, Anthropic, OpenRouter, and other providers; any OpenAI-compatible endpoint; or local models through Ollama and LM Studio, with role-first model picking and adjustable reasoning effort. Signing in with a ChatGPT account is available as a trial.
- **Connect other agents**: Dedicated external agent settings with status-bar usage limits; Codex, Claude Code, and others can read and edit the same book over MCP or the `nbook` command.

> [!IMPORTANT]
> Agents and Codex run with your user account's permissions and do not ask before each action by default. "Ask first" does not cover Codex's own commands and file edits. Keep important books in Git or backed up.

### Roleplay (experimental)

Import a text-based SillyTavern card and play it out turn by turn with a game master. Retry, rewrite, branch, and save; dice are rolled by the program, not the model. Time, place, who is present, and how they are doing stay in view on the right, and characters who don't know a secret won't blurt it out. Turn the passages you like into a chapter or canon entries. External links and scripts in a card are stripped on import, with a report. A card's own interactive panel runs only in an offline sandbox, with permissions you grant one at a time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/roleplay-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/roleplay.webp" />
  <img src="docs/images/readme/roleplay.webp" width="100%" alt="The Roleplay scene: turns with the game master in the center, with the time, place, cast, and each character’s condition on the right" />
</picture>

### The study, market radar, and export

With no book open, you are in the study: how much you wrote today, the passage where you stopped, and one click to continue. Start a new book from a template, or pick a star from a map of genres and work out the title, world, and characters with Lyra (trial).

- **Market Radar (AI 扫榜)**: Open from the study topbar to track public web-fiction rankings, compare genre trends, spot newcomer opportunities, compare opening three chapters side by side, or hand a track to an agent or new-book draft (for local research).
- **Export (EPUB / Markdown / TXT)**: Export the whole book, selected chapters, or the current chapter as standard EPUB (with cover, title page, volume dividers, and typography options), Markdown, or plain text—private notes are stripped automatically, and plugins can add custom formats.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" />
  <img src="docs/images/readme/bookshelf.webp" width="100%" alt="The study: today’s word count, the last passage you worked on, and your books" />
</picture>

## Why it works this way

Long novels and large codebases share a problem: change one thing and the effects scatter. NeuroBook pairs the ways software engineers handle that with ideas writers have long had.

| NeuroBook | From software engineering | From the craft of fiction |
| --- | --- | --- |
| World Engine | Event sourcing (Martin Fowler) | The story bible |
| Beats, story order, and chapter arrangement | Separating data from its views | Fabula and syuzhet: the story and its telling |
| Causal net | Dependency graphs: causes come before effects | Forster's distinction between story and plot |
| Story time and custom calendars | Simple Temporal Networks | Chronologies, and dates as loose as "that winter" |
| Worldlines | Branches that share a single past | Time loops, parallel worlds, and what-ifs |
| Foreshadowing | Tracking technical debt (Ward Cunningham) | Chekhov's gun; Sanderson's promise, progress, payoff |
| Knowledge and secrecy levels | Least privilege and information hiding | Hitchcock's bomb under the table |
| Decisions and constraints | Architecture decision records (Michael Nygard) | The Chinese commentary tradition (Jin Shengtan, Zhiyanzhai) |
| Chapter briefs and checks | Specs first, continuous integration | Rounds of editorial review |

## Quick start

| Option | Platform | How to get it |
| --- | --- | --- |
| **Windows desktop** | Windows 10 / 11 x64 | Download `Setup.zip` (installer, updates itself) or `portable.zip` (tells you about new versions; you replace it yourself) from [GitHub Releases](https://github.com/notnotype/neuro-book/releases) |
| **macOS desktop (preview)** | Apple Silicon | Download `macos-arm64.dmg` from [GitHub Releases](https://github.com/notnotype/neuro-book/releases) |
| **`nbook` command** | Linux / macOS / Windows | Install [Bun](https://bun.sh) 1.4.4+, run the two lines below, and use NeuroBook in your browser |

```sh
bun add -g @notnotype/neuro-book
nbook
```

On first launch you choose a theme, how you like to write, and how much AI help you want, then connect a model. Every step can be skipped, and you can write without a model. Desktop builds are not code-signed; follow the release notes to get past the system warning.

**Upgrading from 0.20 or earlier**: the world data format has changed. Quit NeuroBook, read the report, then migrate. Your original world is backed up automatically before it is converted.

```sh
nbook migrate --all --dry-run   # report only, changes nothing
nbook migrate --all             # migrate app data and every book on your shelf
```

`nbook migrate` needs 0.21.3 or later, so use the [latest GitHub release](https://github.com/notnotype/neuro-book/releases/latest). In the installed Windows app (not the portable one), turn on "Use nbook in the terminal" in settings, then run the two commands above. Or download the release source, run `bun install`, and replace `nbook` with `bun packages/neuro-book/src/cli/main.ts`. The npm version can lag behind the release, so check `nbook --version` first.

The desktop app and `nbook` share one data directory. For data locations, remote access, and command options, see the [app package guide](packages/neuro-book/scripts/app-package/README.md) (Chinese).

## Write a plugin

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

Views, commands, settings pages, editors, themes, agent tools, and bot presets are all registered by plugins, and the built-in features use the same interfaces. Plugins are written in TypeScript and Vue:

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

Publish a finished plugin through GitHub Releases or list it on the [official marketplace](https://market.neurobook.net). The API and examples are in the [SDK author guide](packages/neuro-book/plugin-sdk/README.md) (Chinese). Plugins have the same access to your books and computer as NeuroBook itself, so install only from sources you trust.

## Roadmap

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

- **Online tabletop play**: the third phase of Roleplay, a separate scene for multiplayer sessions run by a host ([design](docs/proposals/rp-mode-v2.md)).
- **Author's notes and writing styles**: notes for the whole book or one chapter, marked either "for the AI" or "only for me"; styles you can try out, pin to a version, and share ([proposal](docs/proposals/book-genesis-notes-and-style-ecosystem.md)).
- **Image generation and visual assets**: a recipe workbench, tag library, and image management for portraits and illustrations ([proposal](docs/proposals/image-generation-v1.md)).
- **Desktop**: Linux desktop packages.

The proposals are in Chinese.

Also available on its own: `nbstory` turns a novel into a story graph you can query by reading position without spoilers. It comes with a CLI, web viewer, Q&A, and a Skill for external agents (`bun add -g @notnotype/nb-story`; see [nb-story](packages/nb-story/README.md)).

## Developer reference

<details>
<summary><strong>Run from source &amp; package index</strong></summary>

<br />

Run from source: `bun install` at the repository root, then `bun run dev` in `packages/neuro-book`. Package responsibilities and dependency directions are in [Monorepo module boundaries](docs/modules/monorepo-boundaries.md), the workflow in the [contributing guide](CONTRIBUTING.md), and the current state in [PROJECT-STATUS.md](PROJECT-STATUS.md) (all in Chinese).

- **App and hosts**: [NeuroBook](packages/neuro-book/README.md) · [Cosmos, a personal intelligence workbench](packages/cosmos/AGENTS.md) · [nb-runtime (kernel)](packages/nb-runtime/README.md) · [nb-host](packages/nb-host/README.md) · [legacy app (reference only)](packages/neuro-book-legacy/AGENTS.md)
- **UI and layout**: [nb-ui](packages/nb-ui/README.md) · [nb-layout](packages/nb-layout/README.md) · [nb-workbench-layout](packages/nb-workbench-layout/README.md) · [nb-tree](packages/nb-tree/AGENTS.md) · [nb-form](packages/nb-form/README.md) · [nb-markdown-core](packages/nb-markdown-core/README.md) · [nb-markdown](packages/nb-markdown/README.md) · [nb-agent-ui](packages/nb-agent-ui/README.md) · [nb-reader](packages/nb-reader/README.md) · [nb-workflow-ui](packages/nb-workflow-ui/README.md)
- **Agents and models**: [nb-harness](packages/nb-harness/README.md) · [nb-models](packages/nb-models/README.md) · [nb-page-agent](packages/nb-page-agent/README.md) · [nb-workflow](packages/nb-workflow/README.md) · [nb-profile (discontinued)](packages/nb-profile/README.md) · [nb-session (discontinued)](packages/nb-session/README.md)
- **World and plot**: [nb-canon](packages/nb-canon/README.md) · [nb-time](packages/nb-time/README.md) · [nb-tavern-card](packages/nb-tavern-card/README.md) · [nb-story](packages/nb-story/README.md) · [nb-history](packages/nb-history/README.md) · [nb-memory](packages/nb-memory/README.md)
- **Plugin distribution and official sites**: [Plugin SDK](packages/neuro-book/plugin-sdk/README.md) · [nb-plugin-format](packages/nb-plugin-format/README.md) · [official site packages (nb-site-*)](packages/nb-site-server/AGENTS.md) · [docs-site](packages/docs-site/README.md)
- **Foundations and tools**: [owned-process](packages/owned-process/README.md) · [file-snapshot-cache](packages/file-snapshot-cache/README.md) · [nb-flock](packages/nb-flock/README.md) · [nb-file-lock](packages/nb-file-lock/README.md) · [neuro-book-contracts](packages/neuro-book-contracts/README.md) · [neuro-book-test-support](packages/neuro-book-test-support/README.md) · [dev-panel (nbdev)](packages/dev-panel/README.md)

</details>

<details>
<summary><strong>npm packages (<code>@notnotype</code>, 14 published)</strong></summary>

<br />

All published under `@notnotype` on npm, licensed AGPL-3.0-only except nb-layout (MIT). The app and the SDK ship build output ([ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)); nb-layout ships compiled output for any Vue 3 and Vite host, not only Bun; the rest ship source and run on Bun only ([ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)).

| Package | Contents |
|---|---|
| [`@notnotype/neuro-book`](packages/neuro-book/scripts/app-package/README.md) | The NeuroBook app and the `nbook` command |
| [`@notnotype/nb-plugin-sdk`](packages/neuro-book/plugin-sdk/README.md) | Plugin SDK and the `nbooke` author command |
| [`@notnotype/nb-story`](packages/nb-story/README.md) | Story graph: the `nbstory` CLI, local web viewer and Q&A, a Skill for external agents |
| [`@notnotype/nb-harness`](packages/nb-harness/README.md) | Agent harness: profiles, tools and a run |
| [`@notnotype/nb-profile`](packages/nb-profile/README.md) | Profile definition, loading and JSX rendering (discontinued, replaced by the nb-harness kernel) |
| [`@notnotype/nb-session`](packages/nb-session/README.md) | Agent session logs (discontinued, replaced by the nb-harness kernel) |
| [`@notnotype/nb-flock`](packages/nb-flock/README.md) | Process-level exclusive file lock, released when the process exits |
| [`@notnotype/nb-runtime`](packages/nb-runtime/README.md) | Kernel: lifecycle, services, plugins, startup gates, diagnostics, remote services |
| [`@notnotype/nb-ui`](packages/nb-ui/README.md) | Vue base components and themes (compiled by the host with Vite and Tailwind v4) |
| [`@notnotype/nb-agent-ui`](packages/nb-agent-ui/README.md) | Agent conversation view |
| [`@notnotype/nb-form`](packages/nb-form/README.md) | Forms drawn from a data schema |
| [`@notnotype/nb-markdown-core`](packages/nb-markdown-core/README.md) | Pure-TS Markdown dialect predicates, lexing core and word count |
| [`@notnotype/nb-markdown`](packages/nb-markdown/README.md) | Markdown language, codecs and components |
| [`@notnotype/nb-layout`](packages/nb-layout/README.md) | Layout: nested grid, size solver, drop targets and Vue components (MIT, published as compiled output, see [ADR 0054](docs/adr/0054-nb-layout-general-library.md)) |

</details>

<details>
<summary><strong>Previous version (0.10.x)</strong></summary>

<br />

0.10.x (Windows portable build, NeuroBook Manager, Docker) is on [Releases](https://github.com/notnotype/neuro-book/releases) and no longer maintained; its archived documentation has been removed from `master` and remains available under tag [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254) or Git history.

</details>

## Community

- LINUX DO: https://linux.do/
- 💬 Discord: https://discord.gg/bSQB7mNpHB
- 🐧 QQ group: 287447372

Bug reports, feature ideas, or notes on what you're writing are all welcome.

## Contributing

Please read the [contributing guide](CONTRIBUTING.md) (Chinese) first.

> [!NOTE]
> **Join the NeuroBook team as a core developer**
>
> If you'd like to be involved for the long run, you're welcome on the team. You don't need to write code; heavy users are just as welcome.
>
> We're looking for help with:
> - Prompts and writing workflows: review, outlining, and canon upkeep
> - Front-end and visual design: workbench details, themes, and plugin UI
> - Community, documentation, testing, and feedback from writing real long-form work
>
> To apply, email notnotype@gmail.com.

## License

NeuroBook is free and open-source software licensed under the [GNU Affero General Public License v3.0 only](LICENSE), identified by the SPDX expression `AGPL-3.0-only`. The license permits use, study, modification, distribution, and commercial use. Modified versions that are distributed or made available to users over a network must provide the corresponding source code under the AGPLv3.

The NeuroBook name, logo, and mascot "Lyra" are not covered by the AGPL and remain all rights reserved; see [BRAND.md](BRAND.md) for nominative use, non-commercial fan works, and what a fork must replace. Original works created, edited, or published with NeuroBook do not automatically become subject to the AGPL merely because the software was used. Independently licensed third-party components in this repository remain under their respective licenses. The layout library `packages/nb-layout` (`@notnotype/nb-layout`) is an exception, licensed under [MIT](packages/nb-layout/LICENSE) ([ADR 0054](docs/adr/0054-nb-layout-general-library.md)). Copyright © 2026 notnotype.

## Star History

<a href="https://www.star-history.com/?repos=notnotype%2Fneuro-book&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&theme=dark&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
 </picture>
</a>
