# nb-site-novels-web 包入口

本包位于 `packages/nb-site-novels-web`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。界面工作先读根入口“动手前读什么”里前端那一行列出的文档。

`@notnotype/nb-site-novels-web` 是官方小说站（`novels.neurobook.net`）的前端：读者页面、创作中心与站点治理。行为合同是 [`../../docs/specs/site/novels.md`](../../docs/specs/site/novels.md)。

## 版式

- 站点版式（顶栏、会话状态行、页脚）在 `src/layouts/SiteLayout.vue`，换页时常驻，只有内容过渡；页面组件不自己套外壳。
- 阅读器与写作工作台在路由 `meta.immersive` 里声明不套站点版式。
- 换页时旧页组件立即卸载，只有它的 DOM 留下来淡出，监听与定时器在卸载钩子里收掉即可。卸载钩子里 `useRoute()` 读到的已经是新地址。
- 页面模板的根只能是一个元素，根外不放注释。

## 依赖边界

运行时依赖里的工作区包只有 nb-ui、`@notnotype/nb-reader`（章节阅读器）、`@notnotype/nb-markdown` 与 `@notnotype/nb-markdown-core`（作者写作台的富文本编辑器：方言语言与编解码器、写作字数口径；TipTap 的 `@tiptap/core`、`@tiptap/pm` 是第三方直接依赖）、`@notnotype/nb-site-shell` 与 `@notnotype/nb-site-novels-contract`；`src/` 只从合同包的 `./constants` 导入；`nb-markdown` 只许 `./editor`、`./language`、`./chip`、`./locales`、`./markdown.css`、`./tailwind.css`，`nb-markdown-core` 只许 `.`。`tests/boundary.test.ts` 检查导入与清单。

访客入口的静态导入闭包有体积上限（`tests/build.test.ts`）：页面一律按需加载，只给登录用户的组件也按需加载。编辑器相关文件（`src/components/studio/`）只能从写作台页面这条按需加载的链上进，编辑器块约 730 KB 是一次性的懒加载块（`vite.config.ts` 抬高了 `chunkSizeWarningLimit`，理由写在那里）。

样式只消费 nb-ui 的组件与主题 token（`tests/design-guards.test.ts`）。

## 阅读页

- `pages/ReaderPage.vue` 只装配：阅读器本体（排版、分页、手势、栏与面板）在 `@notnotype/nb-reader`，站点只给数据与插槽。章数据流在 `src/reader/use-chapter-data.ts`，评论在 `use-reader-comments.ts`，评论面板内容在 `ReaderCommentsPanel.vue`；`src/reader/` 只放站点自己的装配，不放阅读器部件。
- 块 HTML 由后端净化器输出、阅读器渲染；本包零 `v-html`（`tests/design-guards.test.ts`）。
- 阅读位置按章 id 落盘：阅读器发出的位置事件带章 id，作品 id 按章查，换章后晚到的旧章位置不会写到新章下。偏好的存储键在 `host/storage.ts`，读写由阅读器包的 `createReaderPrefs` 做。

## 验证

`bun run test`、`bun run typecheck`；版式、过渡时序与手机形态在 `bun run test:e2e`（假接口，`e2e/fake-api.ts`）。
