# `t02-markdown-core-extract` 实施计划

## 1. Context

- **目标**：按 [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4 与 [提案 `site-novels.md`](../../../../../docs/proposals/site-novels.md) 4.9 节，抽出零 Vue / Tiptap / DOM / 平台 API 依赖的纯 TS 工作区包 `@notnotype/nb-markdown-core`，承载 NeuroBook Markdown 方言常量与属性编解码、标签扫描、侧翼判断、`marked` 词法底座、内置方言纯 TS 词法（含批注 `<comment>` / `<inline-comment>`、`ruby`、`align`、`bilingual`、`callout`、`html-embed`、`text-marks`）与写作字数统计。
- **动机**：官方小说站后端（`@notnotype/nb-site-novels`）与前端（`@notnotype/nb-site-novels-web`）必须与桌面端及 `nb-canon` 共享同一份方言词法、批注识别与写作字数真相源，且不能把 `vue` / `@tiptap/*` 拉进 `nb-site-server` 的依赖白名单。同时 `nb-canon` 借此彻底去掉对 `@notnotype/nb-markdown` 的依赖。
- **依据**：
  - [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4
  - [`docs/proposals/site-novels.md`](../../../../../docs/proposals/site-novels.md) 4.9 节
  - [`docs/specs/workspace/markdown-dialect.md`](../../../../../docs/specs/workspace/markdown-dialect.md)
  - [`docs/specs/workspace/markdown-syntaxes.md`](../../../../../docs/specs/workspace/markdown-syntaxes.md)
  - [`docs/specs/workbench/editor.md`](../../../../../docs/specs/workbench/editor.md) 输出 27
  - [`docs/standards/releasing.md`](../../../../../docs/standards/releasing.md) 与 `scripts/release/packages.ts`
- **工作方式与约束**：
  - 纯内部抽包共享，**不改变任何既有行为合同与字数口径**。
  - 代码改动在实现 worktree `.worktree/w00059-site-novels`（分支 `feat/w00059-site-novels`）；Work/Task 记录只在主工作区 `master` 维护。
  - `@notnotype/nb-markdown` 属于 `RELEASE_PACKAGES`（以源码发布到 npm），其运行时依赖 `@notnotype/nb-markdown-core` 必须同样满足 `scripts/release/packages.ts` 校验并登记为 `workspace:^`（已记入 `pending-confirmations.md` 待开发者在发布前追认并按 `releasing.md` 首发）。

## 2. 技术选型

| 通用问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| Markdown 词法引擎 | `marked@17.0.6` + `marked-cjk-friendly@0.1.2` | 仓库已有且锁同版本，与 `nb-markdown` 编辑器及 `nb-canon` 逐字一致 | 另引 markdown-it / remark 会造成 CJK 强调与块切分分叉 |
| HTML 实体解码 | `entities@8.0.0` | 仓库已有且锁同版本，`parseAttributes` 与 `word-count` 复用 | 手写实体表不完整且易漏命名实体 |
| 共用代码落位 | 新建独立小包 `packages/nb-markdown-core` | 相比留在 `nb-markdown` 子路径：新公开 1 个小包（3 个子路径），使用者少装全部 Vue / TipTap / `nb-ui`（约 13 个包），无需在 `nb-site-server` 白名单开洞 | 留在 `nb-markdown/marked` 会将 `vue` / `@tiptap/*` 纳入 `nb-site-server` 依赖树 |

## 3. 关键设计

### 3.1 `packages/nb-markdown-core/`（新建）

- **清单与元数据**：
  - `package.json`：`name: "@notnotype/nb-markdown-core"`，`version: "0.1.0"`，`license: "AGPL-3.0-only"`，`publishConfig: { access: "public" }`，`engines: { bun: ">=1.3.14" }`，`repository` 指向 `packages/nb-markdown-core`，`type: "module"`，`files: ["src", "!src/**/*.test.ts", "README.md", "LICENSE"]`。
  - `dependencies`：**仅** `entities: "8.0.0"`、`marked: "17.0.6"`、`marked-cjk-friendly: "0.1.2"`。
  - `devDependencies`：`@notnotype/neuro-book-test-support: "workspace:*"`、`@types/bun: "^1.3.14"`、`typescript: "^6.0.3"`。
  - `LICENSE`：逐字节复制仓库根 `LICENSE`。
  - `README.md`、`AGENTS.md`（引用 `../../AGENTS.md`）、`tsconfig.json`（`lib: ["ESNext"]`，不含 DOM，严格模式）。
- **子路径导出（按运行时依赖分层，避免轻消费方误拉 `marked`）**：
  - `"."` → `./src/index.ts`（**运行时仅引 `entities`，不引 `marked`**）：
    - `src/dialect.ts`（迁自 `nb-markdown/src/markdown-dialect.ts`）：`READABLE_INLINE_HTML`、`VOID_HTML_TAGS`、`OPENS_HTML_BLOCK`、`LONE_TAG`、`MATH_INLINE_SOURCE`、`FOOTNOTE_REF_SOURCE`、`ATTRIBUTES_SOURCE`、`parseAttributes`、`escapeAttribute`。
    - `src/flanking.ts`（迁自 `nb-markdown/src/language/syntax/flanking.ts`）：`isSpace`、`isPunctuation`、`leftFlanking`、`rightFlanking`。
    - `src/color.ts`（迁自 `nb-markdown/src/language/syntax/text-marks/index.ts`）：`isColor`、`onlyColor`。
    - `src/builtin-dialects.ts`：纯 TS 结构类型 `DialectDeclarationLike`（`{ readonly order: number; readonly blockTags?: ReadonlyArray<string>; readonly inlineTags?: ReadonlyArray<string>; readonly tagWords?: ReadonlyArray<{ readonly tag: string; readonly content: "count" | "skip" }> }`）与 `BUILTIN_DIALECT_DECLARATIONS`（与原 `neuro-book/.../dialects.ts` `BUILTIN_DIALECTS` 逐项一致），零 TypeBox 依赖。
    - `src/word-count.ts`（迁自 `neuro-book/src/plugins/markdown/shared/word-count.ts`）：`DialectTable`、`dialectTable`、`countWords`、`BUILTIN_DIALECT_TABLE`、`FRONTMATTER_PATTERN`、`BOM_PATTERN`。
  - `"./tags"` → `./src/tags.ts`（**运行时仅引 `entities`，对 `marked` 仅 `import type`**）：
    - 迁自 `nb-markdown/src/language/syntax/tags.ts`：`OpenTag`、`BlockTagToken`、`openTagAt`、`openTagIndex`、`lexingInline`、`nextMatch`、`lastMatch`、`skipInline`、`closeInline`、`closeBlock`、`paragraphEnd`、`blockStart`、`blockTagExtension`。
  - `"./marked"` → `./src/marked/index.ts`（运行时仅引 `marked`、`marked-cjk-friendly`、`entities`）：
    - `src/marked/raw.ts`（迁自 `nb-markdown/src/marked/raw.ts`）：`createRawMarked`。
    - `src/marked/lexing.ts`（迁自 `nb-markdown/src/marked/lexing.ts`）：`ATOM_CAPACITY`、`atomAt`、`createLexing`、`isAtomIdentity`、`lexAtoms`、`PLACEHOLDER_SOURCE`、`placeholderAt`，及类型 `Atom`、`AtomPlacement`、`AtomSpan`、`LexedAtoms`、`Lexing`、`MarkdownLexing`。
    - `src/marked/core.ts`（迁自 `nb-markdown/src/marked/core.ts`）：`coreLexing`、`isBreakOnlyHtml`、`cellCount`。
    - `src/marked/dialects.ts`（从 `nb-markdown/src/language/syntax/*` 抽出的纯 TS 词法扩展，供 `nb-markdown` 与 `nb-site-novels` 共用同一份 tokenizer）：
      - `COMMENT_TAG_NAMES`、`type CommentToken`、`commentTokenizer`、`commentLexing`
      - `CALLOUT_HEAD_PATTERN`、`type CalloutHead`、`parseCalloutHead`
      - `ALIGN_VALUES`、`type AlignValue`、`alignTokenizer`、`alignLexing`
      - `bilingualTokenizer`、`bilingualLexing`
      - `HTML_EMBED_OPEN_LINE`、`HTML_EMBED_CLOSE_LINE`、`htmlEmbedTokenizer`、`htmlEmbedLexing`
      - `type RubyStyle`、`type RubyToken`、`rubyTokenizer`、`rubyLexing`
      - `TEXT_MARK_TAGS`、`type TextMarkToken`、`equalsHighlight`、`textMarksTokenizer`、`textMarksLexing`
      - `builtinDialectLexings`（按 `order` 排序：`commentLexing`、`alignLexing`、`bilingualLexing`、`htmlEmbedLexing`、`rubyLexing`、`textMarksLexing`；`callout` 在 blockquote `read` 阶段由 `parseCalloutHead` 识别，`sticker` 依赖表情表留在 `nb-markdown`）。
    - 再导出 `nextMatch`（保持与原 `@notnotype/nb-markdown/marked` 导出一致）。
- **包内守卫与测试**：
  - `src/boundary.test.ts`：使用 `@notnotype/neuro-book-test-support/import-boundary` 校验：
    1. `.` 与 `./tags` 文件运行时只引 `entities`（`./tags` 允许 `import type` `marked`），不引 `src/marked/`；
    2. 全包只引 `marked`、`marked-cjk-friendly`、`entities`，零 `vue` / `@tiptap/*` / `node:*` / `bun:*` / `typebox` / 宿主源码。
  - `src/word-count.test.ts`：迁自 `neuro-book/src/plugins/markdown/shared/word-count.test.ts`（覆盖全部既有断言）。
  - `src/marked/dialects.test.ts`：验证 `comment`（行内、块、`<inline-comment>`、嵌套、空批注不认领）、`ruby`（`text` 属性、`<rt>`、空注音、含格式不认领）、`align`、`bilingual`、`callout`、`html-embed`、`text-marks`（含 `isColor` 合法/非法集与 `==` 侧翼）的纯 TS 分词结果与 `createLexing` 组合。
- **不变量**：
  - `lexingInline` 的 `inlineText`/`inlineSerial`/`remembered` 记忆状态只有一份实例（位于 `@notnotype/nb-markdown-core/tags`），防止双份模块导致 `nextMatch` 记忆失效退化为平方级。
  - `dialectTable` 的 FNV-1a 指纹输出与旧实现逐字符一致（书架已有统计缓存依赖 `fingerprint`）。

### 3.2 `packages/nb-markdown/`（迁移消费者，保持公开导出不变）

- `package.json`：`dependencies` 新增 `"@notnotype/nb-markdown-core": "workspace:^"`。
- 删除重复源码：`src/markdown-dialect.ts`、`src/language/syntax/tags.ts`、`src/language/syntax/flanking.ts`、`src/marked/core.ts`、`src/marked/lexing.ts`、`src/marked/raw.ts`。
- 公开入口保持兼容 re-export（因 `@notnotype/nb-markdown` 已发 0.3.0）：
  - `src/index.ts`：`export {ATTRIBUTES_SOURCE, escapeAttribute, FOOTNOTE_REF_SOURCE, LONE_TAG, MATH_INLINE_SOURCE, OPENS_HTML_BLOCK, parseAttributes, READABLE_INLINE_HTML, VOID_HTML_TAGS} from "@notnotype/nb-markdown-core";`
  - `src/language/index.ts`：从 `@notnotype/nb-markdown-core/tags` 再导出原标签扫描函数与类型。
  - `src/marked/index.ts`：从 `@notnotype/nb-markdown-core/marked` 再导出原导出表。
- 内部文件改直接导入 `@notnotype/nb-markdown-core` / `/tags` / `/marked`：
  - `src/language/language.ts`、`src/language/syntax/types.ts`、`src/language/codec/render/escape.ts`、`src/language/codec/properties.test.ts`、`src/language/codec/language-options.test.ts`；
  - `src/language/syntax/{core,raw,comment,ruby,align,bilingual,callout,html-embed,text-marks}/index.ts` 与 `core/write.ts` 复用 `@notnotype/nb-markdown-core/marked` 导出的 tokenizer、`blockOpens`/`inlineTags` 与 `isColor`/`onlyColor`/`parseCalloutHead`。
  - **注意**：`src/language/syntax/text-marks/index.ts` 原本 `export function isColor`，改为 re-export `isColor` 保持兼容。
- 更新 `src/boundary.test.ts`：允许 `core` 与 `promptTextFiles` 引 `@notnotype/nb-markdown-core`（根入口不带 `marked`），`marked` 允许引 `@notnotype/nb-markdown-core/marked`（且不再检查已删掉的本地 `tags.ts`）。
- 保留 `src/marked/lexing.test.ts`（继续对照 `createMarkdownLanguage` 交叉验证语料）。

### 3.3 `packages/nb-canon/`（解除对 `nb-markdown` 依赖）

- `package.json`：`dependencies` 将 `"@notnotype/nb-markdown": "workspace:*"` 替换为 `"@notnotype/nb-markdown-core": "workspace:*"`。
- `src/grammar/check.ts`、`src/grammar/parse.ts`：导入路径改为 `"@notnotype/nb-markdown-core/marked"`；更新 `src/grammar/index.ts` / `tags.ts` 注释。
- `tests/architecture.test.ts`：`./grammar` 依赖断言更新为 `["@notnotype/nb-markdown-core/marked", "acorn"]`。

### 3.4 `packages/neuro-book/`（迁移 `word-count` 与架构白名单）

- `package.json`：`dependencies` 新增 `"@notnotype/nb-markdown-core": "workspace:*"`（保留 `entities` 若包内仍有其它直接引用；先 grep 核实）。
- 删除 `src/plugins/markdown/shared/word-count.ts` 与 `src/plugins/markdown/shared/word-count.test.ts`（已迁入 `packages/nb-markdown-core/src/`）。
- `src/plugins/markdown/shared/dialects.ts`：`BUILTIN_DIALECTS` 直接引用 `BUILTIN_DIALECT_DECLARATIONS`（保持 `DialectDeclaration` TypeBox schema 校验不变）。
- `src/plugins/markdown/shared/contracts.ts`：从 `@notnotype/nb-markdown-core` 导出 `countWords`、`dialectTable`、`type DialectTable` 与 `BUILTIN_DIALECT_TABLE`。
- 更新 3 个测试文件导入路径（`src/plugins/editor/status-items.test.ts`、`src/plugins/projects/stats-tracker.test.ts`、`src/plugins/markdown/web/word-count.test.ts`）改为 `@notnotype/nb-markdown-core` 或 `nbook/plugins/markdown/shared/contracts`（统一用 `@notnotype/nb-markdown-core`）。
  - 保留 `src/plugins/markdown/web/word-count.test.ts`（它用 `nb-markdown/language` 的真实编解码器语料逐块核对 `countWords` 与 `BUILTIN_DIALECTS` 顺序/标签名）。
- `src/architecture.test.ts`：`PACKAGE_SIDES` 新增：
  - `{specifier: "@notnotype/nb-markdown-core", side: "neutral"}`
  - `{specifier: "@notnotype/nb-markdown-core/tags", side: "neutral"}`
  - `{specifier: "@notnotype/nb-markdown-core/marked", side: "neutral"}`

### 3.5 根工作区与发布清单

- 根 `package.json`：`workspaces` 在 `packages/nb-markdown` 前加入 `"packages/nb-markdown-core"`。
- `bun install` 刷新 `bun.lock`（避免 `staleLockfileVersions` 报错）。
- `scripts/release/packages.ts`：`RELEASE_PACKAGES` 在 `"nb-markdown"` 前加入 `"nb-markdown-core"`。
- `scripts/release/packages.test.ts`：更新断言 `10` → `11`，增加 `nb-markdown-core` 排在 `nb-markdown` 之前的顺序断言。

## 4. Spec 与文档改动

| 文件 | 改动 |
|---|---|
| `packages/nb-markdown-core/{README.md,AGENTS.md,LICENSE}` | 新建包说明、作用域入口（链接 `../../AGENTS.md`）与根许可副本 |
| `packages/nb-markdown/AGENTS.md` | 更新纯 TS 入口依赖说明（`nb-markdown-core`） |
| `docs/modules/monorepo-boundaries.md` | 新增 `nb-markdown-core` 行；更新 `nb-markdown` 行与 `nb-story` 发布依赖数（9 → 10） |
| `docs/standards/releasing.md` | 更新以源码发布的工作区包数（10 → 11，依赖 9 → 10） |
| `README.md`、`README.en.md` | 包索引与已发布 npm 包表加入 `@notnotype/nb-markdown-core`（13 → 14） |

（注：不改动 `docs/specs/` 行为合同，不改已接受 ADR 正文。）

## 5. 切片

1. **切片 1：新建 `packages/nb-markdown-core` 并注册 workspace + 锁文件**（对应 3.1、3.5 前半）
   - 创建 `packages/nb-markdown-core/` 全部源码、元数据与测试（`boundary.test.ts`、`word-count.test.ts`、`marked/dialects.test.ts`）；加入根 `package.json` `workspaces`；运行 `bun install --offline` 刷新 `bun.lock`。
   - 自跑验证：`bun run --cwd packages/nb-markdown-core typecheck && bun run --cwd packages/nb-markdown-core test`。
   - 单独提交：`feat(nb-markdown-core): extract pure-TS markdown lexing, dialects, and word-count package`。
2. **切片 2：迁移 `nb-markdown`、`nb-canon`、`neuro-book` 消费方与架构守卫**（对应 3.2、3.3、3.4）
   - 切换三包依赖与导入，删除 `nb-markdown` 与 `neuro-book` 中的重复文件，更新 `boundary.test.ts` 与 `architecture.test.ts`，`bun install --offline` 刷新 `bun.lock`。
   - 自跑验证：
     - `bun run --cwd packages/nb-markdown typecheck && bun run --cwd packages/nb-markdown test`
     - `bun run --cwd packages/nb-canon typecheck && bun run --cwd packages/nb-canon test`
     - `bun test --cwd packages/neuro-book src/architecture.test.ts src/plugins/markdown/web/word-count.test.ts src/plugins/editor/status-items.test.ts src/plugins/projects/stats-tracker.test.ts`
     - `bun run --cwd packages/neuro-book typecheck`（串行执行）
   - 单独提交：`refactor(markdown): migrate nb-markdown, nb-canon, and neuro-book to @notnotype/nb-markdown-core`。
3. **切片 3：登记发布清单与边界文档同步**（对应 3.5 后半、4）
   - 更新 `scripts/release/packages.ts`、`packages.test.ts`、`docs/modules/monorepo-boundaries.md`、`docs/standards/releasing.md`、`README.md`、`README.en.md`、`packages/nb-markdown/AGENTS.md`。
   - 自跑验证：`bun run release:check && bun test scripts/release/packages.test.ts && bun run docs:check && bun run governance:check`。
   - 单独提交：`chore(release): register @notnotype/nb-markdown-core in release list and docs`。

## 6. 验收映射

| 依据 | 覆盖测试 / 命令 |
|---|---|
| ADR 0066 决策 4（零 Vue/Tiptap 依赖白名单） | `packages/nb-markdown-core/src/boundary.test.ts`、`packages/nb-markdown/src/boundary.test.ts`、`packages/nb-canon/tests/architecture.test.ts`、`packages/neuro-book/src/architecture.test.ts` |
| `workspace.markdown-dialect`（原样、方言词法、`comment`/`ruby`/`align`/`bilingual`/`callout`/`html-embed`/`text-marks`） | `packages/nb-markdown-core/src/marked/dialects.test.ts`、`packages/nb-markdown` 全部 `codec/*.test.ts` 与 `marked/lexing.test.ts` |
| `workspace.markdown-syntaxes`（词法原子、内置方言顺序与标签一致） | `packages/nb-markdown/src/marked/lexing.test.ts`、`packages/nb-canon/tests/grammar.test.ts`、`packages/neuro-book/src/plugins/markdown/web/word-count.test.ts` |
| `workbench.editor` 输出 27（写作字数口径与指纹不变） | `packages/nb-markdown-core/src/word-count.test.ts`、`packages/neuro-book/src/plugins/markdown/web/word-count.test.ts`、`status-items.test.ts`、`stats-tracker.test.ts` |
| npm 源码发布合规（ADR 0029） | `bun run release:check`、`bun test scripts/release/packages.test.ts` |

## 7. 验证

- 按 `docs/testing/README.md` 串行运行各包 `typecheck` / `test`（遵守 `scripts/cli/heavy.ts` 并发上限）。
- **不跑 Playwright e2e**：本次为纯内部 TS 抽包，零 DOM / 样式 / 交互改动，已由全量 `nb-markdown` / `nb-canon` 测试（含 happy-dom）与 `neuro-book` 语料一致性测试覆盖。
- **未验证边界**：`bun run release:smoke`（完整 npm tarball 打包与 Vite 外部宿主装包冒烟）耗时长，若 `release:check` 与 `packages.test.ts` 全绿则本 Task 不跑完整 tarball 发布冒烟，留待实际发版前执行（或在 `t02` 收口说明）。

## 8. 测试分工

无子代理写 e2e；全部测试由主会话在对应切片内完成。

## 9. 不做与风险

- **不做**：不把 `sticker`（依赖宿主表情表）、`prompt-text`（依赖 `@notnotype/nb-ui/text`）、`link-syntax` / `targets` 抽进 `nb-markdown-core`；不实现小说站发布安全白名单 HTML 净化器（留给 `t04`，它将在 `nb-markdown-core/marked` 之上构建）；不发布 npm 包（不执行 `release:publish`）。
- **风险与兜底**：
  1. `nb-markdown` 与 `nb-markdown-core` 混留双份 `tags.ts` 会让 `lexingInline` 的记忆表分裂导致平方级退化 → 切片 2 直接删除 `nb-markdown/src/language/syntax/tags.ts`，并用真实 `nb-markdown` 语料与 `boundary.test.ts` 兜底。
  2. `nb-markdown-core` 尚无 npm 远端首发版本，下次正式发布 `nb-markdown` / `nb-story` 前需按 `docs/standards/releasing.md` 本机首发一次 → 已登记至 `pending-confirmations.md`。
  3. `dialectTable` 指纹变化会让既有桌面端书架统计缓存失效 → 在 `word-count.test.ts` 中显式锁定 `BUILTIN_DIALECT_TABLE.fingerprint` 与抽包前计算值一致。
