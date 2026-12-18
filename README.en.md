<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/neurobook-lockup-horizontal-reversed.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/neurobook-lockup-horizontal-badge.svg" />
  <img src="docs/images/readme/neurobook-lockup-horizontal-badge.svg" width="360" alt="NeuroBook" />
</picture>

**From words to world.**

[**Download Desktop**](https://github.com/notnotype/neuro-book/releases) · [Website](https://neurobook.net/) · [Quick Start](#quick-start) · [Core Capabilities](#core-capabilities) · [Why It Works This Way](#why-it-works-this-way) · [Write a Plugin](#write-a-plugin) · [Roadmap](#roadmap)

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
  <img src="docs/images/readme/hero-en.webp" width="100%" alt="NeuroBook: a creative writing IDE for long-form fiction with a Markdown workbench, event-sourced World Engine, plot secrets matrix, and agent editorial assistance" />
</picture>

</div>

NeuroBook is a creative writing IDE for long-form fiction. It keeps Markdown drafting, a timeline-based World Engine, plot tracking, and agent collaboration in one window. Agents can assist with brainstorming, lore upkeep, research, rough drafts, and editorial review, while text decisions stay with you. Books are stored in plain Markdown folders you can move anywhere.

> [!NOTE]
> **Canary (0.19.x).** Core features and desktop builds are working; APIs and details may still change. See the [roadmap](#roadmap).

## Core capabilities

### Workbench and review

Sidebars, split editor groups, and the bottom panel drag freely and persist layouts (`Ctrl/Cmd+Shift+P` opens the command palette). Manage `.binder` projects alongside plain folders in a Markdown editor with rich-text/source switching, document properties, margin comments, and external file sync. Built-in companion Lyra and custom agents live in the right rail with multi-provider routing, role tiers, Skills, and inline selection actions; sensitive write actions require approval.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/workbench-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/workbench.webp" />
  <img src="docs/images/readme/workbench.webp" width="100%" alt="Workbench: chapter binder on the left, Markdown manuscript in the center, and Lyra providing editorial feedback in the right rail" />
</picture>

### World Engine

Canon changes sit on the story timeline instead of a static wiki page. Switch to any chapter checkpoint to compute a character's appearance, stats, inventory, and relationships at that point, and click any underlined value to inspect its source and revision history. Supports inline edits and undo.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-timeline-dark.gif" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/world-engine-timeline.gif" />
  <img src="docs/images/readme/world-engine-timeline.gif" width="100%" alt="World Engine demo: switching between initial state, end of Chapter 1, and end of Chapter 2 recomputes character attributes and opens the change provenance popover" />
</picture>

*Switching checkpoints (Initial → End of Chapter 1 → End of Chapter 2) and clicking `24,500` to view change provenance.*

### Plot tracking

Three global tables track story state alongside the active chapter: **Who Knows What** (character and reader knowledge matrix), **Foreshadowing Ledger**, and **Goals**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/plot-secrets-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/plot-secrets.webp" />
  <img src="docs/images/readme/plot-secrets.webp" width="100%" alt="Plot tracking: Who Knows What matrix comparing what characters and readers know about each secret and when it is planned to be revealed" />
</picture>

### Study and bookshelf

The landing screen shows book cards, daily net delta and total word count, writing and model usage stats (heatmaps and trends), and recent excerpts so you can jump back in.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/readme/bookshelf.webp" />
  <img src="docs/images/readme/bookshelf.webp" width="100%" alt="Study and bookshelf: today's word count, recent writing excerpts, quick resume, and book cards" />
</picture>

## Why it works this way

Core modules and the concepts behind them:

| NeuroBook feature           | Software engineering heritage             | Creative writing heritage                                   |
| --------------------------- | ----------------------------------------- | ----------------------------------------------------------- |
| World Engine                | Event Sourcing (Martin Fowler)            | The Story Bible                                             |
| Foreshadowing ledger        | Technical debt tracking (Ward Cunningham) | Chekhov's gun; Sanderson's promise / progress / payoff      |
| Chapter information control | Least privilege / information hiding      | Hitchcock's bomb under the table                            |
| Carrier / causal trees      | Separation of concerns                    | fabula / sjuzhet                                            |
| Creative decision records   | ADRs (Michael Nygard)                     | The Chinese commentary tradition (Jin Shengtan, Zhiyanzhai) |
| Modes + approval gates      | Code review, plan / apply                 | Editorial review                                            |

## Quick start

| Option | Platform | Download / Run |
| --- | --- | --- |
| **Windows desktop** | Windows x64 | Download `Setup.zip` (installer) or `portable.zip` from [GitHub Releases](https://github.com/notnotype/neuro-book/releases); runtime bundled |
| **macOS desktop (preview)** | Apple Silicon | Download `macos-arm64.dmg` from [GitHub Releases](https://github.com/notnotype/neuro-book/releases) |
| **CLI (`nbook`)** | Linux / macOS / Windows | Requires [Bun](https://bun.sh) 1.4.4+; install globally and run |

```sh
bun add -g @notnotype/neuro-book
nbook
```

> Desktop builds are not code-signed yet; follow the release notes on first launch.
> The desktop app and `nbook` share one data directory (`~/.local/share/neuro-book` on Linux), and books default to `NeuroBook` under your documents folder (`~/NeuroBook` otherwise). `nbook` listens on loopback only; forward remote sessions with `ssh -L 4217:127.0.0.1:4217 <host>`. See the [app package notes](packages/neuro-book/scripts/app-package/README.md) (Chinese) for more options.

## Write a plugin

<img src="docs/images/readme/mood-write.webp" align="right" width="64" alt="" />

Views, commands, menus, status bar items, settings sections, and editors all register as plugins, including built-in features. Plugins use TypeScript and Vue:

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin
cd my-plugin && bun install
bun run build
nbook plugin install dist
```

The starter adds a sidebar view, a command, and a settings entry. API docs and examples live in the [SDK author guide](packages/neuro-book/plugin-sdk/README.md) (Chinese). Plugins run with full access to your books and machine; install only from trusted sources.

## Roadmap

<img src="docs/images/readme/mood-idea.webp" align="right" width="64" alt="" />

- **Full Plot Workbench**: chapter worksheets, interactive timelines, carrier / causal trees, inline table editing, and creative decision records (ADRs).
- **Companion memory & scheduled tasks**: cross-session memory and periodic review for Lyra and custom companions.
- **Image generation & visual assets**: recipe workbench, tag library, and asset management for portraits and illustrations ([proposal](docs/proposals/image-generation-v1.md), Chinese).
- **Packaging & ecosystem**: code-signed desktop builds, Linux desktop packages, and plugin ecosystem.

Available standalone: `nbstory` indexes a novel into a spoiler-free story graph queried by reading position, with a CLI, web viewer, Q&A, and a Skill for external agents (`bun add -g @notnotype/nb-story`; see [nb-story](packages/nb-story/README.md)).

## Developer reference

<details>
<summary><strong>Run from source &amp; workspace overview</strong></summary>

<br />

Run from source: `bun install` at the repository root, then `bun run dev` in `packages/neuro-book`. Package responsibilities and dependency directions are in [Monorepo module boundaries](docs/modules/monorepo-boundaries.md), the workflow in the [contributing guide](CONTRIBUTING.md), and the current state in [PROJECT-STATUS.md](PROJECT-STATUS.md) (all in Chinese).

</details>

<details>
<summary><strong>npm packages (<code>@notnotype</code>, 13 published, 1 pending initial publish)</strong></summary>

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
| [`@notnotype/nb-markdown-core`](packages/nb-markdown-core/README.md) | Pure-TS Markdown dialect predicates, lexing core and word count (pending initial publish) |
| [`@notnotype/nb-markdown`](packages/nb-markdown/README.md) | Markdown language, codecs and components |
| [`@notnotype/nb-layout`](packages/nb-layout/README.md) | Layout: nested grid, size solver, drop targets and Vue components (MIT, published as compiled output, see [ADR 0054](docs/adr/0054-nb-layout-general-library.md)) |

</details>

<details>
<summary><strong>Previous version (0.10.x)</strong></summary>

<br />

0.10.x (Windows portable build, NeuroBook Manager, Docker) is on [Releases](https://github.com/notnotype/neuro-book/releases) and no longer maintained; its archived documentation has been removed from `master` and remains available under tag [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254) or Git history.

</details>

## Community

- 💬 Discord: https://discord.gg/bSQB7mNpHB
- 🐧 QQ group: 287447372

Bug reports, feature ideas, or notes on what you're writing are all welcome.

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
