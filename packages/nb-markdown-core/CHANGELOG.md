# 变更记录

`@notnotype/nb-markdown-core` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 改动

- 重新发布一次，让随它发布的 `@notnotype/nb-markdown` 依赖到与验过的内容一致的版本，没有接口变化。

## [0.1.1] - 2026-12-15

### 改动

- 包内的类型检查改用 TypeScript 7 原生编译器，没有接口变化。重新发布一次，让随它发布的 `@notnotype/nb-markdown` 依赖到与验过的内容一致的版本。

## [0.1.0] - 2026-12-08

### 新增

- 首次发布。NeuroBook Markdown 方言的纯 TypeScript 底座，从 `@notnotype/nb-markdown` 里不依赖编辑器的部分下沉而来，供编辑器包、世界引擎、桌面应用与官方小说站共用同一份判据、写作字数算法与词法规则。
- 包根（`.`）：原样 HTML 与行判据、属性编解码、CJK 友好的侧翼判断、颜色白名单校验、内置方言声明与写作字数统计（`countWords`）；运行时只依赖 `entities`，不加载 `marked`。
- `./marked`：不带编辑器的 Markdown 词法（含原子遮罩与转义规则，以及内置方言的词法模块），后端也能引；编辑器语言用同一份词法，两边读法不分叉。
