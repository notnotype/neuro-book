# nb-reader 包入口

本包位于 `packages/nb-reader`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)；本文件只写本包的约定。

`@notnotype/nb-reader` 是章节阅读器：把一章的块序列排成滚动或分页（单页、双页）的阅读界面，管点击与滑动判定、快捷键、阅读偏好、目录与进度面板、听书栏的占位。小说站（`nb-site-novels-web`）与以后 NeuroBook 应用里“作者以读者视角阅读作品”共用它；设计与取舍见 [w00062 t02 计划](../../.agents/works/w00062-site-novels-redesign/tasks/t02-reading-pages/plan.md)，包为什么独立见 [ADR 0069](../../docs/adr/0069-nb-reader-shared-reader-package.md)。行为合同见 [`site.novels`](../../docs/specs/site/novels.md) 输出 14。

## 边界

- 核心（`.` 入口，`src/` 下除 `vue/` 以外的文件）是纯 TS：不引 Vue（只许 `import type`）、不碰 DOM 与 `window`；存储、时钟由调用方注入。`src/boundary.test.ts` 读源码核对导入，新增文件同样受约束。
- Vue 渲染层（`./vue` 入口，`src/vue/`）只依赖 `vue`、`@notnotype/nb-ui` 与核心。不引用宿主的源码（小说站、应用）：块内容、评论、书架这些业务都由宿主经 props、插槽与事件给出，阅读器不发请求。
- 块内容来源是 `ReaderSource` 联合类型，现在只实现 `blocks`（宿主给已净化的块 HTML）；其它来源要先把定位从块序号泛化，见 ADR。
- 阅读器自己渲染块 HTML（`v-html`）：宿主保证传入的 HTML 已按后端净化合同净化，本包不再净化，也不放宽方言块的样式假设。
- 样式写在组件的 scoped CSS 里、用 nb-ui 的 token，不用原子类。图标是 `i-lucide-*` 类名，宿主导入本包的 `tailwind.css` 才会生成；类名不能拼接。
- 界面文字在本包的消息目录里（`src/locales/`，命名空间 `nb-reader`，经 `./locales` 子路径导出），组件经注入的翻译端口取；宿主给中英两份。
- 点击热区比例（`leftZoneRatio`、`rightZoneRatio`）是可调常量，只有 `balanced` 一档进产品；真机手感再调。

## 验证

```text
bun run typecheck   # 核心 tsc，渲染层 vue-tsc
bun run test        # 核心 bun test，渲染层 Vitest（*.dom.test.ts，happy-dom）
```

真实浏览器里的布局、滚动与触摸在应用 Component Lab 的阅读器场景与它的 Playwright 用例里。
