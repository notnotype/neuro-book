---
schema: nbook.adr/v1
status: accepted
decided: 2026-12-09
superseded-by: null
---

# ADR 0069：章节阅读器独立成包 nb-reader，暂不发布

- 日期：2026-12-09
- 决策者：开发者
- 关联工作：[w00062 t02](../../.agents/works/w00062-site-novels-redesign/tasks/t02-reading-pages/README.md)
- 补充：[ADR 0029](0029-workspace-packages-publish-source-to-npm.md) 决策 6 的“其它工作区包需要发布时另作决定”：`nb-reader` 暂不发布

## 背景

小说站的章节阅读器原来写在 `nb-site-novels-web` 里（分页、点击与滑动、偏好、渲染都在一个近 3000 行的页面组件里）。w00062 t02 重做它时，开发者定：阅读器以后还要进 NeuroBook 应用，供作者以读者的视角阅读作品（2026-12-09）。应用不能依赖站点前端包，所以阅读器不能留在站点包里。

## 决策

1. 阅读器放进新包 `packages/nb-reader`（`@notnotype/nb-reader`），结构照 `nb-agent-ui`：核心纯 TS，渲染层 `./vue` 建在 nb-ui 之上，界面文字走消息目录与注入的翻译端口。小说站与应用都是它的使用方；业务（评论、书架、续读位置、分享）由宿主经 props、插槽与事件给出，阅读器不发请求。
2. 内容来源用 `ReaderSource` 联合类型表达，现在只实现 `kind: "blocks"`（宿主给已净化的块 HTML）。HTML、EPUB、MDX 等来源以后再加，但要先把阅读位置与评论锚点从“块序号”泛化，不在现在预埋。
3. 阅读器负责渲染块 HTML，不负责净化：净化合同仍归后端与宿主，阅读器的样式要容忍后端已存下来的块形状，不放宽它。
4. 包 `private: true`，不加入 ADR 0029 的发布清单；它的第二个使用方是应用内的作者预览，随应用打包，没有单独发布的需求。以后要发布时另写 ADR。

## 备选方案

- **留在 `nb-site-novels-web`，应用另写一份**：两份实现分页与手势判定，一定分叉。
- **放进 `nb-ui`**：通用组件库会带上阅读业务（分页、方言块样式、续读）。
- **放进 `nb-markdown`**：那是语言与编辑组件，阅读器的主体是版面与手势，且 `nb-markdown` 在发布清单里，会连带发布阅读器。

## 后果

- 工作区多一个包；根 `package.json` 的 workspaces、[`monorepo-boundaries.md`](../modules/monorepo-boundaries.md) 与根 `AGENTS.md` 的仓库结构图同步登记。
- 小说站的 `design-guards` 可以收紧到整个站点前端包零 `v-html`：块 HTML 的渲染只在本包里。
- 应用接入时的剩余工作（把后端净化器抽成共享包，让作者预览走同一套净化）不在本 ADR 范围。
