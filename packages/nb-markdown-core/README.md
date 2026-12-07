# `@notnotype/nb-markdown-core`

NeuroBook Markdown 方言的纯 TypeScript 底座，零 Vue / TipTap / DOM / Node / Bun 运行时依赖，供编辑器包 `@notnotype/nb-markdown`、世界引擎 `@notnotype/nb-canon`、桌面应用与官方小说站共用同一份判据、写作字数算法与 `marked` 词法规则。

以 TypeScript 源码发布（面向 Bun 1.3.14+ 与支持 TS 源码的打包器），许可证为 AGPL-3.0-only。

## 入口

- `@notnotype/nb-markdown-core`（`.`）：运行时仅依赖 `entities`，不加载 `marked`。
  - 原样 HTML 判据、行判据与属性编解码：`READABLE_INLINE_HTML`、`VOID_HTML_TAGS`、`OPENS_HTML_BLOCK`、`LONE_TAG`、`MATH_INLINE_SOURCE`、`FOOTNOTE_REF_SOURCE`、`ATTRIBUTES_SOURCE`、`HTML_EMBED_OPEN_LINE`、`HTML_EMBED_CLOSE_SOURCE`、`HTML_EMBED_CLOSE_LINE`、`CALLOUT_HEAD_SOURCE`、`CALLOUT_HEAD_PATTERN`、`parseCalloutHead`、`parseAttributes`、`escapeAttribute`。
  - CJK 友好侧翼判断：`isSpace`、`isPunctuation`、`leftFlanking`、`rightFlanking`。
  - CSS 颜色值校验：`isColor`、`onlyColor`。
  - 内置方言声明与写作字数：`BUILTIN_DIALECT_DECLARATIONS`（以裸方言名为键）、`BUILTIN_DIALECT_TABLE`、`dialectTable`、`countWords`。
- `@notnotype/nb-markdown-core/marked`（`./marked`）：运行时依赖 `marked`、`marked-cjk-friendly`、`entities`。
  - 词法组装与原子遮罩：`createLexing`、`lexAtoms`、`atomAt`、`isAtomIdentity`、`placeholderAt`、`PLACEHOLDER_SOURCE`、`ATOM_CAPACITY`、`createRawMarked`。
  - 标签扫描工具：`openTagAt`、`openTagIndex`、`lexingInline`、`nextMatch`、`lastMatch`、`skipInline`、`closeInline`、`closeBlock`、`paragraphEnd`、`blockStart`、`blockTagExtension`。
  - 核心与内置方言词法：`coreLexing`、`isBreakOnlyHtml`、`cellCount`、`commentLexing`、`alignLexing`、`bilingualLexing`、`htmlEmbedLexing`、`rubyLexing`、`textMarksLexing`、`defaultMarkdownLexing`。
  - 注：`callout` 不占独立 tokenizer，在 `blockquote` 读阶段用 `parseCalloutHead` 识别；`sticker` 依赖宿主表情表，留在 `@notnotype/nb-markdown`。

## 已知边界与安全提示

1. **词法树无批注单元 ≠ 原文无批注，有批注单元 ≠ 父字段干净（保密边界）**：本包的词法为无损编辑设计，批注原文可能保留在多种单元与字段中，包括但不限于：
   - 内容为空、仅含换行（含 `<br>`）与空白、跨空行、未闭合或自闭合的 `<comment>` / `<inline-comment>`（落入 `rawHtmlInline` / `html`）；
   - 被非方言成对 HTML 元素（如 `<kbd>`、`<div>`）或同行 `<!-- … -->` 注释包裹的批注，以及 `<html>…</html>` 嵌入块内部；
   - 链接标题 `link.title`、引用定义 `def` 与定义表 `tokens.links`、表格多出单元格的 `table.raw`；
   - 父单元的 `raw` 与 `text`（例如 `image.text`、`link.text` 即使子 `tokens` 已含 `commentInline`，仍保留带 `body` 的原文）；
   - `footnoteDef`、`mathBlock`、`mathInline`、`code`、`codespan`（代码内 `<comment>` 算正文还是拒收由上层发布净化器显式决策）。
   对外发布净化器**不得**仅靠跳过 `commentInline` / `commentBlock` 或仅查原样 HTML 与 `htmlEmbed` 防泄漏：必须按白名单逐字段取公开内容（不信任父单元 `raw` / `text` / `title` 与 `tokens.links`），未知单元与未知字段一律失败关闭，并对最终产物复扫 `<comment`。
2. **写作字数为独立按行扫描器**：`countWords` 与 `marked/dialects` 共用 `dialect.ts` 的行判据，但仍按行轻量扫描而不构建词法树；其与编辑器编解码器的已知偏差见 `docs/specs/workspace/markdown-dialect.md`。
