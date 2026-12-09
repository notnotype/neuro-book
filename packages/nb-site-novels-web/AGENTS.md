# nb-site-novels-web 包入口

本包位于 `packages/nb-site-novels-web`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。官方站各包共用的规则在 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)，本文件只保留本包的专属规则。界面工作先读根入口“动手前读什么”里前端那一行列出的文档。

`@notnotype/nb-site-novels-web` 是官方小说站（`novels.neurobook.net`）的前端：读者页面、创作中心与站点治理。行为合同是 [`../../docs/specs/site/novels.md`](../../docs/specs/site/novels.md)。

## 版式

- 站点版式（顶栏、会话状态行、页脚）在 `src/layouts/SiteLayout.vue`，换页时常驻，只有内容过渡；页面组件不自己套外壳。
- 阅读器与写作工作台在路由 `meta.immersive` 里声明不套站点版式。
- 换页时旧页要淡出一小会儿。`src/layouts/PageHost.vue` 把路由固定在它挂上时的那一个，旧页的 `useRoute()` 不跟着变；页面在窗口上挂的快捷键要自己忽略 `inert` 里的情形。
- 页面模板的根只能是一个元素，根外不放注释。

## 依赖边界

运行时依赖里的工作区包只有 nb-ui、`@notnotype/nb-site-shell` 与 `@notnotype/nb-site-novels-contract`；`src/` 只从合同包的 `./constants` 导入。`tests/boundary.test.ts` 检查导入与清单。

访客入口的静态导入闭包有体积上限（`tests/build.test.ts`）：页面一律按需加载，只给登录用户的组件也按需加载。

样式只消费 nb-ui 的组件与主题 token（`tests/design-guards.test.ts`）。

## 验证

`bun run test`、`bun run typecheck`；版式、过渡时序与手机形态在 `bun run test:e2e`（假接口，`e2e/fake-api.ts`）。
