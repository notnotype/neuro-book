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
| 共用代码落位 | 新建独立小包 `packages/nb-markdown-core` | 相比留在 `nb-markdown` 子路径：新公开 1 个小包（2 个子路径 `.` 与 `./marked`），使用者少装全部 Vue / TipTap / `nb-ui`（约 13 个包），无需在 `nb-site-server` 白名单开洞 | 留在 `nb-markdown/marked` 会将 `vue` / `@tiptap/*` 纳入 `nb-site-server` 依赖树 |

## 3. 关键设计

### 3.1 `packages/nb-markdown-core/`（新建）

- **清单与元数据**：
  - `package.json`：`name: "@notnotype/nb-markdown-core"`，`version: "0.1.0"`，`license: "AGPL-3.0-only"`，`publishConfig: { access: "public" }`，`engines: { bun: ">=1.3.14" }`，`repository` 指向 `packages/nb-markdown-core`，`type: "module"`，`files: ["src", "!src/**/*.test.ts", "README.md", "LICENSE"]`。
  - `dependencies`：**仅** `entities: "8.0.0"`、`marked: "17.0.6"`、`marked-cjk-friendly: "0.1.2"`。
  - `devDependencies`：`@notnotype/neuro-book-test-support: "workspace:*"`、`@types/bun: "^1.3.14"`、`typescript: "^6.0.3"`。
  - `LICENSE`：逐字节复制仓库根 `LICENSE`。
  - `README.md`、`AGENTS.md`（引用 `../../AGENTS.md`）、`tsconfig.json`（`lib: ["ESNext"]`，不含 DOM，严格模式）。
- **子路径导出（仅 2 个子路径，按运行时依赖分层，避免轻消费方误拉 `marked`）**：
  - `"."` → `./src/index.ts`（**运行时仅引 `entities`，不引 `marked`**）：
    - `src/dialect.ts`（迁自 `nb-markdown/src/markdown-dialect.ts`，并收拢 `word-count` 与 `marked/dialects` 共用的行判据）：`READABLE_INLINE_HTML`、`VOID_HTML_TAGS`、`OPENS_HTML_BLOCK`、`LONE_TAG`、`MATH_INLINE_SOURCE`、`FOOTNOTE_REF_SOURCE`、`ATTRIBUTES_SOURCE`、`HTML_EMBED_OPEN_LINE`、`HTML_EMBED_CLOSE_SOURCE`、`HTML_EMBED_CLOSE_LINE`、`CALLOUT_HEAD_SOURCE`、`CALLOUT_HEAD_PATTERN`、`type CalloutHead`、`parseCalloutHead`、`parseAttributes`、`escapeAttribute`。
    - `src/flanking.ts`（迁自 `nb-markdown/src/language/syntax/flanking.ts`）：`isSpace`、`isPunctuation`、`leftFlanking`、`rightFlanking`。
    - `src/color.ts`（迁自 `nb-markdown/src/language/syntax/text-marks/index.ts`）：`isColor`、`onlyColor`。
    - `src/builtin-dialects.ts`：纯 TS 结构类型 `DialectDeclarationLike`（`{ readonly order: number; readonly blockTags?: ReadonlyArray<string>; readonly inlineTags?: ReadonlyArray<string>; readonly tagWords?: ReadonlyArray<{ readonly tag: string; readonly content: "count" | "skip" }> }`）与 `BUILTIN_DIALECT_DECLARATIONS`（以裸方言名 `"comment"`、`"callout"`、`"align"`、`"bilingual"`、`"html-embed"`、`"ruby"`、`"text-marks"`、`"sticker"` 为键，不带宿主插件前缀 `nbook.markdown.`），零 TypeBox 依赖。
    - `src/word-count.ts`（迁自 `neuro-book/src/plugins/markdown/shared/word-count.ts`）：`DialectTable`、`dialectTable`、`countWords`、`BUILTIN_DIALECT_TABLE`（`BOM` 与 `FRONTMATTER` 保持私有常量不导出；`EMBED_OPEN`/`EMBED_CLOSE`/`CALLOUT` 复用 `src/dialect.ts` 中的共用常量/正则源）。
  - `"./marked"` → `./src/marked/index.ts`（运行时仅引 `marked`、`marked-cjk-friendly`、`entities`；不再单独拆出 `./tags` 子路径，标签扫描工具与词法同属一入口）：
    - `src/marked/tags.ts`（迁自 `nb-markdown/src/language/syntax/tags.ts`）：`OpenTag`、`BlockTagToken`、`openTagAt`、`openTagIndex`、`lexingInline`、`nextMatch`、`lastMatch`、`skipInline`、`closeInline`、`closeBlock`、`paragraphEnd`、`blockStart`、`blockTagExtension`。
    - `src/marked/raw.ts`（迁自 `nb-markdown/src/marked/raw.ts`）：`createRawMarked`。
    - `src/marked/lexing.ts`（迁自 `nb-markdown/src/marked/lexing.ts`）：`ATOM_CAPACITY`、`atomAt`、`createLexing`、`isAtomIdentity`、`lexAtoms`、`PLACEHOLDER_SOURCE`、`placeholderAt`，及类型 `Atom`、`AtomPlacement`、`AtomSpan`、`LexedAtoms`、`Lexing`、`MarkdownLexing`。
    - `src/marked/core.ts`（迁自 `nb-markdown/src/marked/core.ts`）：`coreLexing`、`isBreakOnlyHtml`、`cellCount`。
    - `src/marked/dialects.ts`（从 `nb-markdown/src/language/syntax/*` 抽出的纯 TS 词法模块，只导出 `xxxLexing` 不重复导出 `xxxTokenizer`，且词法单元类型名与字段保持编辑器无关，不带 TipTap schema 名）：
      - `COMMENT_TAG_NAMES`、`type CommentToken`、`commentLexing`（token `commentInline`、`commentBlock`）
      - `ALIGN_VALUES`、`type AlignValue`、`alignLexing`（token `align`）
      - `bilingualLexing`（token `bilingual`）
      - `htmlEmbedLexing`（token `htmlEmbed`）
      - `type RubyStyle`（公开合同，描述原文写法 `attr` / `rt` / `bare`）、`type RubyToken`、`rubyLexing`（token `ruby`）
      - `TEXT_MARK_TAGS`、`type TextMarkTag`（`"span" | "mark" | "sup" | "sub"`）、`type TextMarkToken`（携带 `tag: TextMarkTag`，不带 `mark: "markdownTextColor"` 等 TipTap 名）、`textMarksLexing`（token `textMark`、`equalsHighlight`）
      - `defaultMarkdownLexing(): Lexing`（组装 `[commentLexing, alignLexing, bilingualLexing, htmlEmbedLexing, rubyLexing, textMarksLexing, coreLexing]` 的缓存单例；注释说明 `callout` 在 blockquote 读阶段经 `parseCalloutHead` 识别、`sticker` 依赖宿主表情表留在 `nb-markdown`）。
- **包内守卫与测试**：
  - `src/boundary.test.ts`：使用 `@notnotype/neuro-book-test-support/import-boundary` 校验：
    1. `.` 根入口及其引用的文件（`src/*.ts`）运行时只引 `entities`，不引 `src/marked/`；
    2. 全包只引 `marked`、`marked-cjk-friendly`、`entities`，零 `vue` / `@tiptap/*` / `node:*` / `bun:*` / `typebox` / 宿主源码。
  - `src/word-count.test.ts`：迁自 `neuro-book/src/plugins/markdown/shared/word-count.test.ts`（覆盖全部既有断言，并锁定 `BUILTIN_DIALECT_TABLE.fingerprint === "b18aaf7b"`）。
  - `src/marked/dialects.test.ts`：验证 `comment`（行内、块、`<inline-comment>`、嵌套）、`ruby`（`text` 属性、`<rt>`、空注音、含格式不认领）、`align`、`bilingual`、`callout`（`parseCalloutHead`）、`html-embed`、`text-marks`（`tag` 字段、`isColor`/`onlyColor` 合法/非法集与 `==` 侧翼）的纯 TS 分词结果；**额外固定 3 类批注不认领样例**（空/仅换行空白 `<comment body="…">`、非方言成对元素 `<kbd>`/`<div>` 内的 `<comment>`、`<html>` 块内的 `<comment>`），明确记录词法层不保证批注保密。
- **不变量与安全边界**：
  - `lexingInline` 的 `inlineText`/`inlineSerial`/`remembered` 记忆状态只有一份实例（位于 `@notnotype/nb-markdown-core/marked`），防止双份模块导致 `nextMatch` 记忆失效退化为平方级。
  - `dialectTable` 的 FNV-1a 指纹输出保持 `"b18aaf7b"` 逐字符一致（书架已有统计缓存依赖 `fingerprint`）。
  - **词法不等于发布保密**：现有词法为无损编辑设计，认不出的内容原样保留（空/仅换行空白批注、非方言成对 HTML 内嵌批注、`<html>` 块内批注均不会产出 `commentInline`/`commentBlock` token）。`README.md` 与 `src/marked/dialects.ts` 显式写明：词法树无批注单元不代表原文无批注，发布净化器（`t04`）必须另查所有原样单元与 `<html>` 内容并失败关闭。
  - **字数仍是独立按行扫描器**：抽包仅复用 `dialect.ts` 判据而不改为词法树计数（避免行为变更）；`t04` 开工前需明确公开字数是按去批注原稿还是净化后文本计算（已记入 `pending-confirmations.md`）。

### 3.2 `packages/nb-markdown/`（迁移消费者，保持公开导出不变）

- `package.json`：`dependencies` 新增 `"@notnotype/nb-markdown-core": "workspace:^"`。
- 删除重复源码：`src/markdown-dialect.ts`、`src/language/syntax/tags.ts`、`src/language/syntax/flanking.ts`、`src/marked/core.ts`、`src/marked/lexing.ts`、`src/marked/raw.ts`。
- 公开入口保持兼容 re-export（因 `@notnotype/nb-markdown` 已发 0.3.0）：
  - `src/index.ts`：`export {ATTRIBUTES_SOURCE, escapeAttribute, FOOTNOTE_REF_SOURCE, LONE_TAG, MATH_INLINE_SOURCE, OPENS_HTML_BLOCK, parseAttributes, READABLE_INLINE_HTML, VOID_HTML_TAGS} from "@notnotype/nb-markdown-core";`
  - `src/language/index.ts`：从 `@notnotype/nb-markdown-core/marked` 再导出原标签扫描函数与类型。
  - `src/marked/index.ts`：从 `@notnotype/nb-markdown-core/marked` 再导出原导出表（保持兼容，不额外扩大旧包公开面）。
- 内部文件改直接导入 `@notnotype/nb-markdown-core` 与 `@notnotype/nb-markdown-core/marked`：
  - `src/language/language.ts`、`src/language/syntax/types.ts`、`src/language/codec/render/escape.ts`、`src/language/codec/properties.test.ts`、`src/language/codec/language-options.test.ts`；
  - `src/language/syntax/{core,raw,comment,ruby,align,bilingual,callout,html-embed,text-marks}/index.ts` 与 `core/write.ts` 展开 `...xxxLexing` 复用分词规则与 `blockOpens`/`inlineTags`，并复用 `onlyColor`/`parseCalloutHead`/`HTML_EMBED_CLOSE_LINE`；`text-marks` 在 `readInline` 中完成 `tag` → `TAG_MARKS[tag]`（TipTap 标记名）映射，`align`/`bilingual` 在 `read` 中监听 `"align"` / `"bilingual"` token 产出 `markdownAlign` / `markdownBilingual` 节点。
  - 不再在 `src/language/syntax/text-marks/index.ts` 保留未公开且无调用方的 `isColor` 导出（已 grep 全仓确认零引用）。
- 更新 `src/boundary.test.ts`：允许 `core` 与 `promptTextFiles` 引 `@notnotype/nb-markdown-core`（根入口不带 `marked`），`marked` 允许引 `@notnotype/nb-markdown-core/marked`（不再检查已删掉的本地 `tags.ts`）。
- 保留并扩展 `src/marked/lexing.test.ts`：除 `core` 对照外，新增 `defaultMarkdownLexing()` 与 `defaultMarkdownLanguage()`（去 `sticker`）在全部方言样例上的词法树对照测试。

### 3.3 `packages/nb-canon/`（解除对 `nb-markdown` 依赖）

- `package.json`：`dependencies` 将 `"@notnotype/nb-markdown": "workspace:*"` 替换为 `"@notnotype/nb-markdown-core": "workspace:*"`。
- `src/grammar/check.ts`、`src/grammar/parse.ts`：导入路径改为 `"@notnotype/nb-markdown-core/marked"`；更新 `src/grammar/index.ts` / `tags.ts` 注释。
- `tests/architecture.test.ts`：`./grammar` 依赖断言更新为 `["@notnotype/nb-markdown-core/marked", "acorn"]`。

### 3.4 `packages/neuro-book/`（迁移 `word-count` 与架构白名单）

- `package.json`：`dependencies` 新增 `"@notnotype/nb-markdown-core": "workspace:*"`（保留 `entities`，已核实 `src/plugins/canon/web/components/text/EntryText.vue` 直接导入 `decodeHTMLStrict`）。
- 删除 `src/plugins/markdown/shared/word-count.ts` 与 `src/plugins/markdown/shared/word-count.test.ts`（已迁入 `packages/nb-markdown-core/src/`）。
- `src/plugins/markdown/shared/dialects.ts`：`BUILTIN_DIALECTS` 从 `BUILTIN_DIALECT_DECLARATIONS` 按裸名映射为 `"nbook.markdown.<name>"`，并加 `satisfies` 类型级断言保证 `DialectDeclaration` 与 `DialectDeclarationLike` 不漂移。
- `src/plugins/markdown/shared/contracts.ts`：从 `@notnotype/nb-markdown-core` 导出 `countWords`、`dialectTable`、`type DialectTable` 与 `BUILTIN_DIALECT_TABLE`。
- 更新 3 个测试文件导入路径（`src/plugins/editor/status-items.test.ts`、`src/plugins/projects/stats-tracker.test.ts`、`src/plugins/markdown/web/word-count.test.ts`）改为 `@notnotype/nb-markdown-core`。
  - 保留 `src/plugins/markdown/web/word-count.test.ts`（它用 `nb-markdown/language` 的真实编解码器语料逐块核对 `countWords` 与 `BUILTIN_DIALECTS` 顺序/标签名）。
- `src/architecture.test.ts`：`PACKAGE_SIDES` 新增：
  - `{specifier: "@notnotype/nb-markdown-core", side: "neutral"}`
  - `{specifier: "@notnotype/nb-markdown-core/marked", side: "neutral"}`

### 3.5 根工作区与发布清单

- 根 `package.json`：`workspaces` 在 `packages/nb-markdown` 前加入 `"packages/nb-markdown-core"`。
- `bun install` 刷新 `bun.lock`（避免 `staleLockfileVersions` 报错）。
- `scripts/release/packages.ts`：`RELEASE_PACKAGES` 在 `"nb-markdown"` 前加入 `"nb-markdown-core"`。
- `scripts/release/packages.test.ts`：更新断言 `10` → `11`，增加 `nb-markdown-core` 排在 `nb-markdown` 之前的顺序断言。
- 版本号说明（参照 ADR 0052 第 48 行先例）：本 Task 合入时不改 `nb-markdown` 的 `0.3.0` 版本号；下次正式发布必须同时提升 `nb-markdown` 版本号，避免 `release:publish` 跳过同号 `nb-markdown` 而发出没有已发布包依赖的 `nb-markdown-core` 孤包。

## 4. Spec 与文档改动

| 文件 | 改动 |
|---|---|
| `packages/nb-markdown-core/{README.md,AGENTS.md,LICENSE}` | 新建包说明（含批注保密边界与字数按行扫描限制）、作用域入口（链接 `../../AGENTS.md`）与根许可副本 |
| `packages/nb-markdown/AGENTS.md` | 更新纯 TS 入口依赖说明（`nb-markdown-core`） |
| `docs/specs/workspace/markdown-dialect.md` | 仅更新“实现合同”与“证据”中的归属描述及待删文件相对链接（不改任何行为输出与验收场景） |
| `docs/specs/workspace/markdown-syntaxes.md` | 仅更新“实现合同”与“证据”中的归属描述及待删文件相对链接（不改任何行为输出与验收场景） |
| `docs/specs/workbench/editor.md` | 仅更新“证据”中 `shared/word-count.test.ts` 相对链接（不改任何行为输出与验收场景） |
| `docs/modules/monorepo-boundaries.md` | 新增 `nb-markdown-core` 行；更新 `nb-markdown` 行与 `nb-story` 发布依赖数（9 → 10） |
| `docs/standards/releasing.md` | 更新以源码发布的工作区包数（10 → 11，依赖 9 → 10） |
| `README.md`、`README.en.md` | 包索引与已发布 npm 包表加入 `@notnotype/nb-markdown-core`（13 → 14） |

（注：不改动 `docs/specs/` 任何行为合同，不改已接受 ADR 正文。ADR 0029 决策 6 要求新增 npm 发布包另作决定，待开发者追认 `pending-confirmations.md` 后再补正式 `accepted` ADR。）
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
3. **切片 3：登记发布清单、Spec 链接与边界文档同步**（对应 3.5 后半、4）
   - 更新 `scripts/release/packages.ts`、`packages.test.ts`、`docs/specs/workspace/markdown-dialect.md`、`docs/specs/workspace/markdown-syntaxes.md`、`docs/specs/workbench/editor.md`、`docs/modules/monorepo-boundaries.md`、`docs/standards/releasing.md`、`README.md`、`README.en.md`、`packages/nb-markdown/AGENTS.md`。
   - 自跑验证：`bun run release:check && bun test scripts/release/packages.test.ts && bun run docs:check && bun run governance:check`，并对 `nb-markdown-core` 与 `nb-markdown` 执行 `bun pm pack` 打包清单检查；如环境允许一并运行 `prox bun run release:smoke`（否则在交付中如实标注未运行项）。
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
- **发布打包冒烟**：切片 3 至少验证 `bun run release:check`、`packages.test.ts` 及 `nb-markdown-core`/`nb-markdown` 的 `bun pm pack --dry-run` 清单（确保不含 `*.test.ts`/`AGENTS.md`/`tsconfig.json`）；如网络与资源允许同步跑 `prox bun run release:smoke` 验证跨包 tarball 安装与 Vite 宿主构建。

## 8. 测试分工

无子代理写 e2e；全部测试由主会话在对应切片内完成。

## 9. 不做与风险

- **不做**：不把 `sticker`（依赖宿主表情表）、`prompt-text`（依赖 `@notnotype/nb-ui/text`）、`link-syntax` / `targets` 抽进 `nb-markdown-core`；不实现小说站发布安全白名单 HTML 净化器（留给 `t04`，它将在 `nb-markdown-core/marked` 之上构建）；不发布 npm 包（不执行 `release:publish`）。
- **风险与兜底**：
  1. `nb-markdown` 与 `nb-markdown-core` 混留双份 `tags.ts` 会让 `lexingInline` 的记忆表分裂导致平方级退化 → 切片 2 直接删除 `nb-markdown/src/language/syntax/tags.ts`，并用真实 `nb-markdown` 语料与 `boundary.test.ts` 兜底。
  2. `nb-markdown-core` 尚无 npm 远端首发版本，且需补充 ADR 0029 决策 6 记录；下次正式发布前需按 `docs/standards/releasing.md` 本机首发一次并**同时提升 `nb-markdown` 版本** → 已登记至 `pending-confirmations.md`。
  3. `dialectTable` 指纹变化会让既有桌面端书架统计缓存失效 → 在 `word-count.test.ts` 中显式锁定 `BUILTIN_DIALECT_TABLE.fingerprint === "b18aaf7b"`。
  4. 无损词法不保证批注保密（空/仅换行批注、`<kbd>`/`<div>` 内嵌批注、`<html>` 块内批注均不产出 `comment*` token）→ 写入 `README.md` / `dialects.ts` 注释并以测试锁定，转交 `t04` 净化器处理。
