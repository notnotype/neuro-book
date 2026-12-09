# @notnotype/nb-reader

章节阅读器。核心是纯 TS（分页、点击与滑动判定、快捷键、阅读偏好），渲染层是建在 nb-ui 之上的 Vue 组件。

- `@notnotype/nb-reader`：核心，纯 TS。
- `@notnotype/nb-reader/vue`：渲染层。
- `@notnotype/nb-reader/locales`：界面文字的消息目录（命名空间 `nb-reader`，源语言 zh-CN）。
- `@notnotype/nb-reader/tailwind.css`：图标类名的扫描入口，宿主在 nb-ui 之后导入。

当前 `private`，只在本仓库内使用；是否发布另决（[ADR 0069](../../docs/adr/0069-nb-reader-shared-reader-package.md)）。接入方式与组件接口随渲染层落地后补在这里；包的约定见 [AGENTS.md](AGENTS.md)。
