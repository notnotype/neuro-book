<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="340" alt="NeuroBook" />
</picture>

**From words to world.**

A local-first IDE for long-form fiction — manuscript, canon, plot, and AI in one book.

[![Download Desktop](https://img.shields.io/badge/Download%20Desktop-Win%20%2F%20macOS-871222?style=for-the-badge&logo=github&logoColor=white)](https://github.com/notnotype/neuro-book/releases/latest)
[![CLI Quick Start](https://img.shields.io/badge/CLI%20Quick%20Start-nbook-2E211B?style=for-the-badge&logo=bun&logoColor=white)](#download--quick-start)
[![Website & Docs](https://img.shields.io/badge/Website%20%26%20Docs-neurobook.net-5C4D42?style=for-the-badge)](https://neurobook.net/)
[![Discord](https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.gg/bSQB7mNpHB)

[![Release](https://img.shields.io/github/v/release/notnotype/neuro-book?include_prereleases&label=release&style=flat-square)](https://github.com/notnotype/neuro-book/releases/latest)
[![npm](https://img.shields.io/npm/v/@notnotype/neuro-book?label=npm&style=flat-square)](https://www.npmjs.com/package/@notnotype/neuro-book)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL--3.0-blue?style=flat-square)](LICENSE)
![QQ Group](https://img.shields.io/badge/QQ%20Group-287447372-12B7F5?style=flat-square&logo=qq&logoColor=white)
&nbsp;·&nbsp; [简体中文](README.md) · **English**

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/hero-desk-en-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/hero-desk-en.webp" />
  <img src="docs/images/readme/hero-desk-en.webp" width="100%" alt="NeuroBook cover: One quiet desk for your entire novel. From words to world. The Writing scene with entity highlights, inline foreshadowing notes, chapter cards on the left, and the five-tab Chapter Plot panel on the right" />
</picture>

</div>

## Download & Quick Start

| Option | Platform | How to get it |
| --- | --- | --- |
| **Windows desktop** | Windows 10 / 11 x64 | Download `Setup.zip` (installer, updates itself) or `portable.zip` (portable; notifies you of new versions to replace manually) from [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) |
| **macOS desktop (preview)** | Apple Silicon (`arm64`) | Download `macos-arm64.dmg` from [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) |
| **`nbook` CLI** | Linux / macOS / Windows | Install [Bun](https://bun.sh) 1.4.4+ and run the two lines below to open NeuroBook in your browser |

```sh
bun add -g @notnotype/neuro-book
nbook
```

**Start writing in 3 steps**: ① Download the desktop app or run `nbook` → ② Pick a theme, writing style preference, and level of AI assistance, then create or open a local book folder (plain Markdown manuscript, always yours to take anywhere) → ③ Optionally connect DeepSeek, Anthropic, OpenRouter, local models, or external agents (every step can be skipped; works offline without a model).

> [!NOTE]
> **Canary (`0.21.x`)**: Usable for daily writing while interfaces and APIs continue to evolve—back up your book before upgrading. See the [roadmap](#plugins-developers--roadmap) for what comes next. Desktop builds are not yet code-signed; follow the release notes to get past the OS warning on Windows or macOS.

<details>
<summary>Upgrading from 0.20 or earlier (migration commands), terminal toggle &amp; data directory</summary>

The world data format changed in `0.21.x`. Quit NeuroBook, inspect the report, then migrate (your original world is backed up automatically before conversion):

```sh
nbook migrate --all --dry-run   # report only, changes nothing
nbook migrate --all             # migrate app data and every book on your shelf
```

- `nbook migrate` requires `0.21.3` or later, so use the [latest GitHub release](https://github.com/notnotype/neuro-book/releases/latest). The npm version can lag behind the release—check `nbook --version` first.
- In the installed Windows app (not the portable build), turn on "Use nbook in the terminal" in settings to run the commands above directly; or download the release source, run `bun install`, and replace `nbook` with `bun packages/neuro-book/src/cli/main.ts`.
- The desktop app and `nbook` share one data directory. For data locations, remote access, and CLI options, see the [app package guide](packages/neuro-book/scripts/app-package/README.md) (Chinese).

</details>

## Core Experience

*The screenshots use a Chinese sample novel. The interface is available in English and Chinese.*

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" /><img src="docs/images/readme/inline-ai.webp" width="100%" alt="Writing scene and inline AI rewrite" /></picture>
<strong>Writing Scene &amp; Inline Rewrite</strong><br />
Canon entities highlight inline (click to open dossiers) alongside quiet foreshadowing and knowledge notes, while the Chapter Plot panel keeps outlines, beats, scene notes, cast, and threads at hand. Select any passage and press <code>Ctrl/Cmd+J</code> for piece-by-piece inline rewrites, or drop into Zen mode.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-dark.webp" /><img src="docs/images/readme/world-engine.webp" width="100%" alt="World Engine and character dossier" /></picture>
<strong>World Engine &amp; Canon Atlas</strong><br />
Record only what changed in each chapter—stats, appearance, belongings, and relationships recalculate automatically as you move across chapters. Click any value to trace its source sentence, edit or undo in place, compare two chapters side by side, or browse the Canon Atlas.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" /><img src="docs/images/readme/story-timeline.webp" width="100%" alt="Custom calendar and multi-worldline story timeline" /></picture>
<strong>Causality, Arrangement &amp; Story Timeline</strong><br />
Link plot beats into a causal net, arrange them into chapters, and switch between story order and telling order. Custom calendars and fuzzy dates (like "early on the 5th of Frostmoon" or "three days later") flag conflicts automatically across foreshadowing, knowledge, goals, open decisions, and loop/branch/dream/what-if worldlines.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" /><img src="docs/images/readme/agent.webp" width="100%" alt="Companion Lyra and Agent collaboration" /></picture>
<strong>Lyra, Agents &amp; Full IDE</strong><br />
Built-in companion Lyra and custom bots check your canon and plot records before answering. Use the built-in official Codex view or connect external agents via MCP / <code>nbook</code>, and switch to full <code>IDE</code> mode with your file tree, split editors, and bottom panel without losing open tabs or cursor position.
</td>
</tr>
</table>

<details>
<summary><strong>Show more features &amp; all screenshots (Five Scenes GIF · World Engine GIF · Causal Net · Foreshadowing · Who Knows What · Codex · Roleplay · Study &amp; Export)</strong></summary>

<br />

- **Five scenes & full IDE**: Dedicated Writing, Canon, Causality, Arrange, Agent, and experimental Roleplay scenes with Beige, Buff, Study, and macOS light/dark themes; switching to full IDE keeps your open tabs and cursor in place.
- **World Engine & Story Time**: The Canon Atlas gathers every character, faction, place, item, and thread with its plot references. The calendar editor offers month and year views to customize months, leap years, eras, and times of day, showing affected lines before saving; vague dates are drawn as a range without inventing dates, and conflicts explain how far apart two lines are and which one to fix.
- **Pre-write briefs, draft takes & post-write checks**: Gather present cast, secrets, forms of address, foreshadowing, and constraints into a chapter brief and compare multiple draft takes; after writing, match prose against beats or audit the chapter against your records for continuity slips, early reveals, and unrecorded facts with source sentences.
- **Roleplay (experimental)**: Import text-based SillyTavern cards and play turn by turn with retry, rewrite, branching, saves, and programmatic dice rolls. Time, place, cast, and conditions stay visible on the right, and characters who don't know a secret won't blurt it out; turn favorite passages into chapters or canon. External links and scripts are stripped on import with a report, and interactive card panels run only in an offline sandbox with per-permission consent.
- **The study, genre star map, Market Radar & export**: See today's word count, resume your last passage, or start a new book from templates or a genre star map with Lyra (trial). Open **Market Radar (AI 扫榜)** from the study topbar to track public web-fiction rankings, genre trends, newcomer opportunities, and opening-three-chapter comparisons for local research. Export the whole book, selected chapters, or current chapter as standard EPUB (with cover, title page, volume dividers, and indentation options), Markdown, or plain text—private notes are stripped automatically, and plugins can add custom formats.

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/scenes-dark.gif" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/scenes.gif" /><img src="docs/images/readme/scenes.gif" width="100%" alt="Switching between five scenes and full IDE" /></picture>
<strong>Five scenes &amp; full IDE</strong>: Move across Writing, Canon, Causality, Arrange, and Agent, then switch to full IDE with tabs intact.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" /><img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="Character dossier recalculating across chapters" /></picture>
<strong>World Engine timeline</strong>: Step a character dossier chapter by chapter and click any value to trace every change in prose.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/causal-net.webp" /><img src="docs/images/readme/causal-net.webp" width="100%" alt="Causal net with beat cards and arrows" /></picture>
<strong>Causal Net</strong>: One card per beat linked by cause and consequence, with optional side-by-side arrangement view.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/foreshadowing.webp" /><img src="docs/images/readme/foreshadowing.webp" width="100%" alt="Foreshadowing timeline across chapters" /></picture>
<strong>Foreshadowing</strong>: Track where every thread is planted, echoed, and paid off, and how long it has been silent.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/knowledge-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/knowledge.webp" /><img src="docs/images/readme/knowledge.webp" width="100%" alt="Who Knows What secrecy matrix" /></picture>
<strong>Who Knows What</strong>: See who learned each secret and when, who has it wrong, and what the reader knows.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/codex.webp" /><img src="docs/images/readme/codex.webp" width="100%" alt="Official Codex view inside NeuroBook" /></picture>
<strong>Codex View</strong>: Use your own official Codex directly in the book folder with model choice, usage limits, and isolated memory.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/roleplay-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/roleplay.webp" /><img src="docs/images/readme/roleplay.webp" width="100%" alt="Roleplay scene with live state sidebar" /></picture>
<strong>Roleplay (experimental)</strong>: Turn-by-turn play with a game master alongside live time, place, cast, and character states.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" /><source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" /><img src="docs/images/readme/bookshelf.webp" width="100%" alt="The study bookshelf with daily word count" /></picture>
<strong>The Study</strong>: Today's word count, your last edited passage, your books, and the Market Radar entry point.
</td>
</tr>
</table>

</details>

## Why NeuroBook

Long novels and large codebases share a problem: change one thing and the effects scatter. NeuroBook pairs software-engineering rigor with the craft of fiction—plain Markdown folders on disk, an event-sourced World Engine, and a unified plugin architecture for both built-in and community features.

| | Markdown editor | AI chat | NeuroBook |
| --- | --- | --- | --- |
| **Canon** | Static notes you update by hand | Pasted into prompts until it no longer fits | Evolves with the plot; pick any chapter to see things as they stood |
| **Continuity** | Search and memory | The model's best guess | Cause, foreshadowing, time, and knowledge are tracked and contradictions flagged |
| **What AI can do** | Usually nothing | Hands you text to paste | Reads and edits prose & canon, checks records, rewrites inline, runs tools & subagents |
| **Where the book lives** | Your disk | A provider's chat history | Your disk (plain Markdown, portable anytime) |

<details>
<summary><strong>Why it works this way: Software engineering × Craft of fiction (9 mappings)</strong></summary>

<br />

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

</details>

## Plugins, Developers & Roadmap

- **Everything is a plugin**: Views, commands, settings pages, editors, themes, agent tools, and bot presets all use the same plugin API and can be listed on the [official marketplace](https://market.neurobook.net) (see the [SDK author guide](packages/neuro-book/plugin-sdk/README.md), Chinese).
- **Bring your own model & external agents**: Supports DeepSeek, Anthropic, OpenRouter, OpenAI-compatible endpoints, local Ollama / LM Studio models, and ChatGPT account sign-in (trial), plus the built-in official Codex view and external agents (Codex, Claude Code) via MCP or `nbook`.
- **Standalone tools & roadmap**: Also available standalone is [`nbstory`](packages/nb-story/README.md) (`bun add -g @notnotype/nb-story`), a spoiler-free story graph CLI, web viewer, Q&A, and external agent Skill; upcoming work covers online tabletop play, author's notes & writing styles, image generation, and Linux desktop packages.

<details>
<summary><strong>Write a plugin, external agents / MCP &amp; security boundaries</strong></summary>

<br />

### Write a plugin

Views, commands, settings pages, editors, themes, agent tools, and bot presets are all registered by plugins, and the built-in features use the same interfaces. Plugins are written in TypeScript and Vue:

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

Publish a finished plugin through GitHub Releases or list it on the [official marketplace](https://market.neurobook.net). The API and examples are in the [SDK author guide](packages/neuro-book/plugin-sdk/README.md) (Chinese). Plugins have the same access to your books and computer as NeuroBook itself, so install only from sources you trust.

### Models, external agents / MCP & personal subscriptions

- **Built-in assistant & bots**: Can read and edit manuscript, canon, and plot, write code, work with local files, and run terminal commands. Lyra and custom bots each keep their own persona and memory, hold multiple chats at once, and delegate to subagents.
- **Bring your own model**: DeepSeek, Anthropic, OpenRouter, any OpenAI-compatible endpoint, or local models via Ollama and LM Studio, with role-first model picking and adjustable reasoning effort; ChatGPT account sign-in is available as a trial.
- **External agents & subscriptions**: Dedicated external agent settings with status-bar usage limits; the built-in official Codex view works directly in the book folder with model choice, usage limits, and isolated memory; Codex, Claude Code, and other external agents can also read and edit the same book over MCP or `nbook`.

> [!IMPORTANT]
> Agents and Codex run with your user account's permissions. There are two approval settings: they act without asking by default, or you can switch to "Ask first" beside the input box. Note that "Ask first" does not cover Codex's own commands and file edits. Keep important books in Git or backed up.

</details>

<details>
<summary><strong>Developer reference (source build, monorepo package index, all 14 npm packages), roadmap &amp; legacy 0.10.x</strong></summary>

<br />

### Roadmap

- **Online tabletop play**: the third phase of Roleplay, a separate scene for multiplayer sessions run by a host ([design](docs/proposals/rp-mode-v2.md)).
- **Author's notes and writing styles**: notes for the whole book or one chapter, marked either "for the AI" or "only for me"; styles you can try out, pin to a version, and share ([proposal](docs/proposals/book-genesis-notes-and-style-ecosystem.md)).
- **Image generation and visual assets**: a recipe workbench, tag library, and image management for portraits and illustrations ([proposal](docs/proposals/image-generation-v1.md)).
- **Desktop**: Linux desktop packages.

*(Proposals are in Chinese.)*

### Run from source & monorepo package index

Run from source: `bun install` at the repository root, then `bun run dev` in `packages/neuro-book`. Package responsibilities and dependency directions are in [Monorepo module boundaries](docs/modules/monorepo-boundaries.md), the workflow in the [contributing guide](CONTRIBUTING.md), and the current state in [PROJECT-STATUS.md](PROJECT-STATUS.md) (all in Chinese).

- **App and hosts**: [NeuroBook](packages/neuro-book/README.md) · [Cosmos, a personal intelligence workbench](packages/cosmos/AGENTS.md) · [nb-runtime (kernel)](packages/nb-runtime/README.md) · [nb-host](packages/nb-host/README.md) · [legacy app (reference only)](packages/neuro-book-legacy/AGENTS.md)
- **UI and layout**: [nb-ui](packages/nb-ui/README.md) · [nb-layout](packages/nb-layout/README.md) · [nb-workbench-layout](packages/nb-workbench-layout/README.md) · [nb-tree](packages/nb-tree/AGENTS.md) · [nb-form](packages/nb-form/README.md) · [nb-markdown-core](packages/nb-markdown-core/README.md) · [nb-markdown](packages/nb-markdown/README.md) · [nb-agent-ui](packages/nb-agent-ui/README.md) · [nb-reader](packages/nb-reader/README.md) · [nb-workflow-ui](packages/nb-workflow-ui/README.md)
- **Agents and models**: [nb-harness](packages/nb-harness/README.md) · [nb-models](packages/nb-models/README.md) · [nb-page-agent](packages/nb-page-agent/README.md) · [nb-workflow](packages/nb-workflow/README.md) · [nb-profile (discontinued)](packages/nb-profile/README.md) · [nb-session (discontinued)](packages/nb-session/README.md)
- **World and plot**: [nb-canon](packages/nb-canon/README.md) · [nb-time](packages/nb-time/README.md) · [nb-tavern-card](packages/nb-tavern-card/README.md) · [nb-story](packages/nb-story/README.md) · [nb-history](packages/nb-history/README.md) · [nb-memory](packages/nb-memory/README.md)
- **Plugin distribution and official sites**: [Plugin SDK](packages/neuro-book/plugin-sdk/README.md) · [nb-plugin-format](packages/nb-plugin-format/README.md) · [official site packages (nb-site-*)](packages/nb-site-server/AGENTS.md) · [docs-site](packages/docs-site/README.md)
- **Foundations and tools**: [owned-process](packages/owned-process/README.md) · [file-snapshot-cache](packages/file-snapshot-cache/README.md) · [nb-flock](packages/nb-flock/README.md) · [nb-file-lock](packages/nb-file-lock/README.md) · [neuro-book-contracts](packages/neuro-book-contracts/README.md) · [neuro-book-test-support](packages/neuro-book-test-support/README.md) · [dev-panel (nbdev)](packages/dev-panel/README.md)

### Published npm packages (`@notnotype`, 14)

All published under `@notnotype` on npm, licensed AGPL-3.0-only except nb-layout (MIT). The app and the SDK ship build output ([ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)); nb-layout ships compiled output for any Vue 3 and Vite host, not only Bun; the rest ship source and run on Bun only ([ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)).

| Package | Contents |
| --- | --- |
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

### Legacy `0.10.x`

0.10.x (Windows portable build, NeuroBook Manager, Docker) is on [Releases](https://github.com/notnotype/neuro-book/releases) and no longer maintained; its archived documentation has been removed from `master` and remains available under tag [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254) or Git history.

</details>

## Community, Contributing & License

- **Community**: [LINUX DO](https://linux.do/) · 💬 [Discord](https://discord.gg/bSQB7mNpHB) · 🐧 QQ Group: `287447372` — bug reports, feature ideas, or notes on what you're writing are all welcome.
- **Contributing**: Please read the [contributing guide](CONTRIBUTING.md) (Chinese) first.

> [!NOTE]
> **Join the NeuroBook team as a core developer**
>
> If you'd like to be involved for the long run, you're welcome on the team. You don't need to write code; heavy users are just as welcome. We're looking for help with:
> - **Prompts and writing workflows**: review, outlining, and canon upkeep
> - **Front-end and visual design**: workbench details, themes, and plugin UI
> - **Community and content**: community, documentation, testing, and feedback from writing real long-form work
>
> To apply, email `notnotype@gmail.com`.

**License & Brand**: NeuroBook is free and open-source software licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (SPDX: `AGPL-3.0-only`). It permits use, study, modification, distribution, and commercial use; modified versions distributed or made available over a network must provide corresponding source code under AGPLv3. Original works created, edited, or published with NeuroBook do not automatically become subject to the AGPL merely because the software was used. Independently licensed third-party components remain under their respective licenses, and the layout library `packages/nb-layout` (`@notnotype/nb-layout`) is an exception licensed under [MIT](packages/nb-layout/LICENSE) ([ADR 0054](docs/adr/0054-nb-layout-general-library.md)). The NeuroBook name, logo, and mascot "Lyra" are not covered by the AGPL and remain all rights reserved; see [BRAND.md](BRAND.md) for nominative use, non-commercial fan works, and what a fork must replace. Copyright © 2026 notnotype.

## Star History

<a href="https://www.star-history.com/?repos=notnotype%2Fneuro-book&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&theme=dark&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=notnotype/neuro-book&type=date&legend=top-left&sealed_token=ago-VvdvFFQoL3gwjchdv-mcsM5c6Jq5jL8IHxVu4HwYL6d45RujQKDxAzgV-pzxLGddtmU92wJo44_ZhFx-zOI0MXUc46jN6Dq27ZwiLyXfoBdUYSJlVQ" />
 </picture>
</a>
