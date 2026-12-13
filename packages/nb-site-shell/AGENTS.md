# nb-site-shell 包入口

本包位于 `packages/nb-site-shell`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。界面工作先读根入口“动手前读什么”里前端那一行列出的文档。

`@notnotype/nb-site-shell` 是官方站三个前端（`nb-site-web` 账号与管理、`nb-site-novels-web` 小说站、`nb-site-market-web` 插件市场）共用的外壳零件。

## 子路径

| 子路径 | 内容 |
|---|---|
| `./brand`，另有 `./brand/mark.svg`、`./brand/favicon.svg` | 品牌图形、字标与两个 svg 原件 |
| `./transition` | 整页切换的过渡 |
| `./shell` | 顶栏、头像与账号菜单、全高侧栏版式与导航项、分节卡片与页标题 |
| `./discover` | 列表上方的定高摘要行：结果数、已选条件芯片与“清除筛选” |
| `./appearance` | 账号菜单里的“外观”一项（纯 TS） |
| `./tailwind.css` | `@source` 与不能 scoped 的全局规则；站点在 nb-ui 的入口之后导入 |

子路径按“落进哪个代码块”切分，互不导入：站点把品牌、过渡与外观项放进访客入口块，`./shell` 留给登录后或按需加载的块。新增东西时按这个判据放。

## 依赖边界

运行时只依赖 nb-ui；`vue`、`vue-router` 是 peer 依赖。不认识任何站点、模块与合同包，不发请求、不读存储。

没有文案目录：界面文字与读屏名称全部由调用方经属性传入（品牌名“NeuroBook”是专名，写在字标里）。

样式只消费 nb-ui 的组件与主题 token；类名前缀 `nb-site-`，定位点 `data-nb-site-*`。

`tests/boundary.test.ts` 检查导入与清单。

## 验证

`bun run test`、`bun run typecheck`。组件测试在 happy-dom 里，没有布局与过渡时长；版式、时序与手机形态在两个站点的浏览器场景里验证。
