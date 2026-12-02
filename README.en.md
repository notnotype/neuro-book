<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="420" alt="NeuroBook" />
</picture>

**The creative writing IDE that gets your novel finished.**

[Install](#install-and-run) · [Features](#what-it-does-today) · [Write a plugin](#write-a-plugin) · [Roadmap](#roadmap) · [Discord](https://discord.gg/bSQB7mNpHB) · QQ Group 287447372

[![Release](https://img.shields.io/github/v/release/notnotype/neuro-book?include_prereleases&label=release)](https://github.com/notnotype/neuro-book/releases)
[![npm](https://img.shields.io/npm/v/@notnotype/neuro-book?label=npm)](https://www.npmjs.com/package/@notnotype/neuro-book)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](LICENSE)
[![Discord](https://img.shields.io/badge/Discord-join%20community-5865F2?logo=discord&logoColor=white)](https://discord.gg/bSQB7mNpHB)
![QQ Group](https://img.shields.io/badge/QQ%20Group-287447372-12B7F5?logo=qq&logoColor=white)
[简体中文](README.md) · **English**

</div>

Everyone has a novel in them, and most of those novels die halfway — not from lack of talent, but from lack of engineering. NeuroBook is a creative writing IDE for long-form fiction that brings software engineering practice and creative writing methodology into one workbench. You keep full creative authorship; agents sit beside your desk to assist with brainstorming, editorial review, lore organization, research, and rough drafting — never taking over your voice. Your book lives in your own Markdown folder, ready to take anywhere.

> [!NOTE]
> **Currently in canary (0.19.x).** The workbench, Markdown editor, World Engine, plot tracking views, agent assistance with built-in companion Lyra, plugin platform, and desktop builds are all working and actively evolving (see the [roadmap](#roadmap)). APIs and details may still change; feedback is welcome.

## Install and run

### Option 1: Desktop app (recommended)

Download a build from [GitHub Releases](https://github.com/notnotype/neuro-book/releases) — standalone window with a bundled runtime, no Bun installation required:

- **Windows (x64)**: installer (`Setup.zip`) and portable archive (`portable.zip`)
- **macOS (Apple Silicon)**: `macos-arm64.dmg` preview build

> Builds are not yet code-signed; see the release notes for first-launch instructions on Windows SmartScreen and macOS Gatekeeper. The desktop app shares its data directory with the `nbook` CLI.

### Option 2: CLI / browser (`nbook`)

Requires [Bun](https://bun.sh) 1.4.4 or newer (NeuroBook runs on Bun):

```sh
bun add -g @notnotype/neuro-book
nbook
```

`nbook` starts the server in the foreground and opens your browser; Ctrl-C stops it, and running it again focuses the running instance. The server binds to loopback only; on a remote machine, forward it with `ssh -L 4217:127.0.0.1:4217 <host>`. Data lives in your platform's data directory (`~/.local/share/neuro-book` on Linux), and books default to `NeuroBook` under your documents folder (`~/NeuroBook` when none exists). Options, data locations, and upgrades are documented in the [app package notes](packages/neuro-book/scripts/app-package/README.md) (Chinese).

## What it does today

- **Study & Bookshelf**: the home screen when no book is open — today's word delta, total word count, where you left off, and one-click resume; create books, open existing folders, and customize covers and metadata.
- **Customizable Workbench**: activity bar, dual sidebars, split editor groups, bottom panel, and status bar; drag, split, or maximize views with persisted layouts; command palette (`Ctrl/Cmd+Shift+P`), quick open, themes, and writing & model usage statistics (heatmaps and trends).
- **Files & Binders**: explorer for plain, content, and binder (`.binder`) folders with drag-and-drop ordering, rename, and batch actions; external edits on disk sync immediately.
- **Long-Form Markdown Editor**: rich-text and source modes tailored to your book's dialect (preserving Chinese typesetting rules and unrecognized syntax), document properties, and margin comments; plus an image viewer and sandboxed HTML preview.
- **World Engine**: event-sourced lore built on timelines and snapshots for characters, factions, locations, items, and concepts — inspect any entity's exact state at any chapter with change provenance, inline editing, undoable receipts, pending queue, and revision history.
- **Plot Tracking**: built-in global tables for *Who Knows What* (character & reader knowledge matrix), *Foreshadowing Ledger*, and *Goals*, synchronized with plotlines, character tabs, and the selected chapter timeline position.
- **Agent Assistance & Companion Lyra**: authorship stays in your hands — the right-rail conversation panel pairs you with built-in companion Lyra and configurable agents for editorial critique, brainstorming, research, lore upkeep, and drafting assistance, backed by tiered approval gates, custom model providers & roles, Skills, stickers, and inline selection actions.
- **Open Plugin Platform**: views, commands, menus, status bar items, settings sections, and editors are all extensible — built-in features use the exact same plugin system. Install extensions from the Plugins settings page or via `nbook plugin install`.

<img src="docs/images/readme/bookshelf.webp" width="100%" alt="Study and bookshelf: today's word count, recent writing excerpts, quick resume, and book cards" />

<img src="docs/images/readme/workbench.webp" width="100%" alt="Workbench: chapter binder on the left, Markdown manuscript in the center, and Lyra providing editorial feedback in the right rail" />

<img src="docs/images/readme/world-engine.webp" width="100%" alt="World Engine: character entry computed at the end of Chapter 3 with per-chapter state change markers" />

<img src="docs/images/readme/plot-secrets.webp" width="100%" alt="Plot tracking: Who Knows What matrix comparing what characters and readers know about each secret and when it is planned to be revealed" />

## Write a plugin

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

Plugins are written in TypeScript and Vue. The SDK package `@notnotype/nb-plugin-sdk` ships the author command `nbooke`; no global install needed:

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

The generated plugin adds a view to the sidebar, a command to the palette, and an entry to settings — change it and it's yours. Author docs, available APIs, and examples are in the [SDK author guide](packages/neuro-book/plugin-sdk/README.md) (Chinese). Plugins are fully trusted and can access all your books and machine resources; install only from sources you trust.

## Roadmap

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

Language models can produce a fluent paragraph, yet long-form fiction breaks down without engineering: lore buried in chat history drifts; foreshadowing planted early is forgotten chapters later; drafts, worldbuilding, and plot discussions splinter across separate apps. With the workbench, World Engine, plot views, agent assistance, and desktop builds landed in 0.19.x, next up are:

- **Full Plot Workbench**: chapter worksheets, interactive timelines, carrier / causal tree views, inline table editing, and creative decision records (ADRs).
- **Companion Long-Term Memory & Scheduled Tasks**: cross-session memory and periodic review for Lyra and custom companions so you stop repeating context across a long book.
- **Image Generation & Visual Asset Workbench**: recipe workbench, tag library, and book asset management for character portraits and illustrations (see the [Image Generation v1 proposal](docs/proposals/image-generation-v1.md), Chinese).
- **Cross-Platform Packaging & Ecosystem**: code-signed desktop builds, Linux desktop packages, workbench polish, and plugin ecosystem growth.

Usable on its own today: the story graph `nbstory`, which turns a novel into a spoiler-free memory graph you can query by reading position, with a CLI, web viewer, built-in Q&A, and a Skill for external agents (`bun add -g @notnotype/nb-story`; see [nb-story](packages/nb-story/README.md)).

Every core design has a lineage — proven software engineering practice on one side, creative writing theory on the other:

| NeuroBook feature           | Software engineering heritage             | Creative writing heritage                                   |
| --------------------------- | ----------------------------------------- | ----------------------------------------------------------- |
| World Engine                | Event Sourcing (Martin Fowler)            | The Story Bible                                             |
| Foreshadowing ledger        | Technical debt tracking (Ward Cunningham) | Chekhov's gun; Sanderson's promise / progress / payoff      |
| Chapter information control | Least privilege / information hiding      | Hitchcock's bomb under the table                            |
| Carrier / causal trees      | Separation of concerns                    | fabula / sjuzhet                                            |
| Creative decision records   | ADRs (Michael Nygard)                     | The Chinese commentary tradition (Jin Shengtan, Zhiyanzhai) |
| Modes + approval gates      | Code review, plan / apply                 | Editorial review                                            |

## Previous version

0.10.x (Windows portable build, NeuroBook Manager, Docker) is on [Releases](https://github.com/notnotype/neuro-book/releases) and no longer maintained; its documentation is in [`docs/archived/`](docs/archived/vitepress/locales/en-US/index.md).

## npm packages

All published under `@notnotype` on npm, licensed AGPL-3.0-only except nb-layout (MIT). The app and the SDK ship build output ([ADR 0033](docs/adr/0033-app-delivered-as-built-npm-package.md)); nb-layout ships compiled output for any Vue 3 and Vite host, not only Bun; the rest ship source and run on Bun only ([ADR 0029](docs/adr/0029-workspace-packages-publish-source-to-npm.md)).

| Package | Contents |
|---|---|
| [`@notnotype/neuro-book`](packages/neuro-book/scripts/app-package/README.md) | The NeuroBook app and the `nbook` command |
| [`@notnotype/nb-plugin-sdk`](packages/neuro-book/plugin-sdk/README.md) | Plugin SDK and the `nbooke` author command |
| [`@notnotype/nb-story`](packages/nb-story/README.md) | Story graph: the `nbstory` CLI, local web viewer and Q&A, a Skill for external agents |
| [`@notnotype/nb-harness`](packages/nb-harness/README.md) | Agent harness: profiles, tools and a run |
| [`@notnotype/nb-profile`](packages/nb-profile/README.md) | Profile definition, loading and JSX rendering |
| [`@notnotype/nb-session`](packages/nb-session/README.md) | Agent session logs |
| [`@notnotype/nb-flock`](packages/nb-flock/README.md) | Process-level exclusive file lock, released when the process exits |
| [`@notnotype/nb-runtime`](packages/nb-runtime/README.md) | Kernel: lifecycle, services, plugins, startup gates, diagnostics, remote services |
| [`@notnotype/nb-ui`](packages/nb-ui/README.md) | Vue base components and themes (compiled by the host with Vite and Tailwind v4) |
| [`@notnotype/nb-agent-ui`](packages/nb-agent-ui/README.md) | Agent conversation view |
| [`@notnotype/nb-form`](packages/nb-form/README.md) | Forms drawn from a data schema |
| [`@notnotype/nb-markdown`](packages/nb-markdown/README.md) | Markdown language, codecs and components |
| [`@notnotype/nb-layout`](packages/nb-layout/README.md) | Layout: nested grid, size solver, drop targets and Vue components (MIT, published as compiled output, see [ADR 0054](docs/adr/0054-nb-layout-general-library.md)) |

## Contributing to NeuroBook

Run from source: `bun install` at the repository root, then `bun run dev` in `packages/neuro-book`. Package responsibilities and dependency directions are in [Monorepo module boundaries](docs/modules/monorepo-boundaries.md), the workflow in the [contributing guide](CONTRIBUTING.md), and the current state in [PROJECT-STATUS.md](PROJECT-STATUS.md) (all in Chinese).

## Community

- 💬 Discord: https://discord.gg/bSQB7mNpHB
- 🐧 QQ group: 287447372

Come say hi — feature requests, bug reports, or just tell us about the book you're writing.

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
