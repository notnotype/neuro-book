# nb-site-market-web 包入口

本包位于 `packages/nb-site-market-web`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。界面工作先读根入口“动手前读什么”里前端那一行列出的文档。

`@notnotype/nb-site-market-web` 是官方插件市场（`market.neurobook.net`）的网页：公开目录、作者控制台与管理区。行为合同是 [`../../docs/specs/site/market-web.md`](../../docs/specs/site/market-web.md)，后端接口合同是 [`../../docs/specs/site/market.md`](../../docs/specs/site/market.md)。

## 版式

- 站点版式（顶栏、会话状态行、页脚）在 `src/layouts/SiteLayout.vue`，换页时常驻，只有内容过渡；页面组件不自己套外壳。
- 换页时旧页组件立即卸载，只有它的 DOM 留下来淡出，监听与定时器在卸载钩子里收掉即可。卸载钩子里 `useRoute()` 读到的已经是新地址。
- 页面模板的根只能是一个元素，根外不放注释。
- 插件 id 含点（`publisher.name`），详情页的路由用 `:publisher/:name` 两段：服务端对末段带扩展名的缺失路径回 404（`nb-site-server/src/web.ts`），一段写法的深链会被它拦下。

## 依赖边界

运行时依赖里的工作区包只有 `nb-ui`、`nb-layout`（只取 `./vue`、`./style.css`、`./text`，精选板的可排序列表用）、`nb-site-shell` 与 `nb-site-market-contract`（只取 `./constants`）；`tests/boundary.test.ts` 列着全部许可的包与子路径。

访客入口的静态导入闭包有体积上限（`tests/build.test.ts`）：页面一律按需加载，控制台、管理区与 `nb-layout` 都只从各自按需加载的链上进。

样式只消费 nb-ui 的组件与主题 token（`tests/design-guards.test.ts`）。全包零 `v-html`，插件的名字、说明与关键词一律按纯文本显示；不写外站地址，图片与字体只来自本站（服务端的内容安全策略只放行本站）。

## 会话

会话有六个状态（`src/app-context.ts` 的 `SessionState`）。公开页不等会话：首帧之后才读一次 `/me`，顶栏里有固定宽度的位置放结果；控制台与管理区要等它不再是 `loading` 才决定画什么。`consent_required` 保留已登录的会话态，不当匿名处理；`unavailable` 不等于已登出。

## 验证

`bun run test`、`bun run typecheck`；版式、过渡时序与手机形态在 `bun run test:e2e`（假接口，`e2e/fake-api.ts`）。
