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

1. **词法树无批注单元 ≠ 原文无批注（保密边界）**：本包的词法为无损编辑设计，认不出的写法会原样保留到原样 HTML 或 `htmlEmbed` 单元中，包括但不限于：
   - 内容为空，或只含换行（含 `<br>`）与空白的 `<comment body="…">…</comment>`；
   - 被非方言成对 HTML 元素（例如 `<kbd>…</kbd>`、`<div>…</div>`）包裹的 `<comment>`；
   - 落在 `<html>…</html>` 嵌入块内部的 `<comment>`。
   对外发布净化器不得仅靠跳过 `commentInline` / `commentBlock` 单元来防止批注意见外泄，必须对全部原样单元与 `<html>` 块内容做失败关闭检查。
2. **写作字数为独立按行扫描器**：`countWords` 与 `marked/dialects` 共用 `dialect.ts` 的行判据，但仍按行轻量扫描而不构建词法树；其与编辑器编解码器的已知偏差见 `docs/specs/workspace/markdown-dialect.md`。
