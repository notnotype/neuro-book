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
| **Windows desktop** | Windows 10 / 11 x64 | Download `Setup.zip` (installer, auto-updating) or `portable.zip` (portable) from [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) |
| **macOS desktop (preview)** | Apple Silicon (`arm64`) | Download `macos-arm64.dmg` from [Latest Release](https://github.com/notnotype/neuro-book/releases/latest) |
| **`nbook` CLI** | Linux / macOS / Windows | Install [Bun](https://bun.sh) 1.4.4+ and run the two lines below to open NeuroBook in your browser |

```sh
bun add -g @notnotype/neuro-book
nbook
```

**Start writing in 3 steps**: ① Download the desktop app or run `nbook` → ② Pick a theme and create or open a local book folder (plain Markdown manuscript, always yours to take anywhere) → ③ Optionally connect DeepSeek, Anthropic, OpenRouter, local models, or external agents (every step can be skipped; works offline without AI).

> [!NOTE]
> **Canary (`0.21.x`)**: Ready for daily writing while interfaces and APIs continue to evolve—back up your book before upgrading. Desktop builds are not yet code-signed; follow the release notes to bypass the OS prompt on first launch. Agents and Codex run with your user account's permissions, so keep important books in Git or backed up.

<details>
<summary>Upgrading from 0.20 or earlier (migration commands) &amp; data directory</summary>

The world data format changed in `0.21.x`. Quit NeuroBook before migrating (your original data is backed up automatically; `nbook migrate` requires `0.21.3+`, available in [Latest Release](https://github.com/notnotype/neuro-book/releases/latest)):

```sh
nbook migrate --all --dry-run   # report only, changes nothing
nbook migrate --all             # migrate app data and every book on your shelf
```

In the installed Windows app, enable "Use nbook in the terminal" in settings. The desktop app and `nbook` share one data directory; for remote access and CLI options, see the [app package guide](packages/neuro-book/scripts/app-package/README.md) (Chinese).

</details>

## Core Experience

*The screenshots use a Chinese sample novel. The interface is available in English and Chinese.*

<table>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/inline-ai-dark.webp" /><img src="docs/images/readme/inline-ai.webp" width="100%" alt="Writing scene and inline AI rewrite" /></picture>
<strong>Writing Scene &amp; Inline Rewrite</strong><br />
Canon entities highlight inline alongside quiet foreshadowing notes, while the Chapter Plot panel keeps outlines, beats, scene notes, cast, and threads at hand. Select any passage and press <code>Ctrl/Cmd+J</code> for piece-by-piece inline rewrites, or drop into Zen mode.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/world-engine-dark.webp" /><img src="docs/images/readme/world-engine.webp" width="100%" alt="World Engine and character dossier" /></picture>
<strong>World Engine &amp; Canon Atlas</strong><br />
Record only what changed in each chapter—stats, appearance, belongings, and relationships recalculate automatically as you move across chapters. Click any value to trace its source sentence, compare two chapters side by side, or browse the Canon Atlas.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/story-timeline-dark.webp" /><img src="docs/images/readme/story-timeline.webp" width="100%" alt="Custom calendar and multi-worldline story timeline" /></picture>
<strong>Causality, Arrangement &amp; Story Timeline</strong><br />
Link plot beats into a causal net and arrange them into chapters; custom calendars and fuzzy dates (like "three days later") catch conflicts automatically across foreshadowing, knowledge tables, open decisions, and branching/what-if worldlines.
</td>
<td width="50%" valign="top">
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/agent-dark.webp" /><img src="docs/images/readme/agent.webp" width="100%" alt="Companion Lyra and Agent collaboration" /></picture>
<strong>Lyra, Agents &amp; Full IDE</strong><br />
Built-in companion Lyra and custom bots check your canon and plot records before answering. Use the built-in official Codex view or connect external agents via MCP / <code>nbook</code>, and switch to full <code>IDE</code> mode with your file tree and splits without losing tabs.
</td>
</tr>
</table>

<details>
<summary><strong>Show more features &amp; screenshots (Five Scenes · Causal Net · Foreshadowing · Who Knows What · Codex · Roleplay · Study &amp; Export)</strong></summary>

- **Five scenes & full IDE**: Dedicated Writing, Canon, Causality, Arrange, Agent, and experimental Roleplay scenes with Beige, Buff, Study, and macOS light/dark themes.
- **Pre-write briefs & post-write checks**: Gather present cast, secrets, and forms of address before drafting; audit finished chapters against your records for continuity slips, early reveals, and unlogged facts.
- **Roleplay (experimental)**: Import text-based SillyTavern cards with branching, saves, programmatic dice rolls, and an offline sandbox panel, then turn favorite turns into chapters or canon.
- **Study, Market Radar & export**: Daily word counts, web-fiction trend radar with opening-three-chapter comparisons, and one-click export to standard EPUB, Markdown, or plain text (with private notes stripped).

| Causal Net | Foreshadowing |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/causal-net-dark.webp" /><img src="docs/images/readme/causal-net.webp" width="100%" alt="Causal Net" /></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/foreshadowing-dark.webp" /><img src="docs/images/readme/foreshadowing.webp" width="100%" alt="Foreshadowing timeline" /></picture> |
| **Codex View** | **The Study** |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/codex-dark.webp" /><img src="docs/images/readme/codex.webp" width="100%" alt="Codex View" /></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/readme/bookshelf-dark.webp" /><img src="docs/images/readme/bookshelf.webp" width="100%" alt="The Study bookshelf" /></picture> |

</details>

## Why NeuroBook

| | Markdown editor | AI chat | NeuroBook |
| --- | --- | --- | --- |
| **Canon** | Static notes you update by hand | Pasted into prompts until it no longer fits | Evolves with the plot; pick any chapter to see things as they stood |
| **Continuity** | Search and memory | The model's best guess | Cause, foreshadowing, time, and knowledge are tracked and contradictions flagged |
| **What AI can do** | Usually nothing | Hands you text to paste | Reads and edits prose & canon, checks records, rewrites inline, runs tools & subagents |
| **Where the book lives** | Your disk | A provider's chat history | Your disk (plain Markdown, portable anytime) |

## Plugins, Community & License

- **Plugins & ecosystem**: Views, themes, editors, agent tools, and bot presets all use the same plugin API and can be published on the [official marketplace](https://market.neurobook.net) (see the [SDK author guide](packages/neuro-book/plugin-sdk/README.md), Chinese). Also available standalone: [`nbstory`](packages/nb-story/README.md) (`bun add -g @notnotype/nb-story`), a spoiler-free story graph CLI and viewer.
- **Community & contributing**: [Discord](https://discord.gg/bSQB7mNpHB) · QQ Group `287447372` · [LINUX DO](https://linux.do/) · Read the [contributing guide](CONTRIBUTING.md) (Chinese) or email `notnotype@gmail.com` to join the core team.

<details>
<summary>Developer reference, roadmap &amp; legacy 0.10.x</summary>

- **Run from source**: Run `bun install` at the repository root, then `bun run dev` in `packages/neuro-book`. See [Monorepo module boundaries](docs/modules/monorepo-boundaries.md), [PROJECT-STATUS.md](PROJECT-STATUS.md), and plugin scaffolding: `bunx -p @notnotype/nb-plugin-sdk nbooke create my-plugin`.
- **Roadmap** (proposals in Chinese): [Online tabletop play](docs/proposals/rp-mode-v2.md) · [Author's notes & writing styles](docs/proposals/book-genesis-notes-and-style-ecosystem.md) · [Image generation & visual assets](docs/proposals/image-generation-v1.md) · Linux desktop packages.
- **Published npm packages (`@notnotype`, 14)**: `@notnotype/neuro-book`, `nb-plugin-sdk`, `nb-story`, `nb-harness`, `nb-runtime`, `nb-ui`, `nb-agent-ui`, `nb-form`, `nb-markdown-core`, `nb-markdown`, `nb-layout` (MIT), `nb-flock`, and more.
- **Legacy `0.10.x`**: No longer maintained; see [Releases](https://github.com/notnotype/neuro-book/releases) or historical tag [`v0.10.2`](https://github.com/notnotype/neuro-book/tree/v0.10.2-canary.20260908.091411Z.2e86c254).

</details>

**License**: Open source under [AGPL-3.0-only](LICENSE) (`packages/nb-layout` is [MIT](packages/nb-layout/LICENSE)). Original works you write with NeuroBook remain entirely yours and are not subject to the AGPL. The NeuroBook name, logo, and mascot "Lyra" are all rights reserved; see [BRAND.md](BRAND.md). Copyright © 2026 notnotype.
