---
标签: [state:local]
---

# NovelsStudioHomeR2

w00059 t05 第 2 轮静态稿：官方小说站（`novels.neurobook.net`）创作中心首页（`/studio`）、作品设置与分享链接管理，以及新建作品精简弹窗。

- `works-list`：单列等高管理表，同屏呈现 `public`、`unlisted`、`draft`（仅自己可见）、`removed`（已下架）四态；下架原因原位落入第 3 行固定槽，不破坏整表等高；支持窄屏折叠保底。
- `works-empty`：作者名下无作品时的空态，居中 `EmptyState`，全页唯一 `primary` 按钮。
- `settings`：作品设置页（内容列封顶 720px），涵盖基本信息与实时素纸护封预览、发布属性与可见性（含 `unlisted` 分享链接与物理分层的「重置链接」、`removed` 冻结 Banner）、读者评论开关、固定状态位保存条与底部隔离危险区。
- `create-dialog`：点击「新建作品」后的精简模态弹窗（仅收最小必填集：书名、AI 创作声明、连载状态）。

## 状态与动效

- 列表行悬停背景与按钮状态按 `--motion-fast` + `--ease-layout` 过渡；不添加首次挂载入场动效或高频位移动效。
- 作品设置里切换可见性至/离 `仅凭链接可见` 时，分享链接块直接按状态展开/收起，下方保存条状态位固定占位不跳动。

```ts
type Props = {
    /** 页面视图："works" 作品管理表 | "settings" 作品设置页。默认 "works"。 */
    view?: "works" | "settings";
    /** 作品列表数据态："typical" 四态列表 | "empty" 无作品空态。默认 "typical"。 */
    worksState?: "typical" | "empty";
    /** 作品设置页呈现的可见性态："unlisted" | "draft" | "removed"。默认 "unlisted"。 */
    settingsMode?: "unlisted" | "draft" | "removed";
    /** 作品设置页是否已有封面图；false 时显示素纸缺省护封。默认 true。 */
    hasCover?: boolean;
    /** 作品设置页是否展示“有未保存的更改”态。默认 false。 */
    dirty?: boolean;
    /** 是否初始打开“新建作品”精简弹窗。默认 false。 */
    createDialogOpen?: boolean;
    /** 顶栏菜单是否附加管理员“站点治理”入口。默认 false。 */
    isAdmin?: boolean;
};
```
