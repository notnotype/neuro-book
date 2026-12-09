# NovelsStudioR3

`w00059 t05` 第 3 轮静态稿：A1/A2 融合作品工作台，彻底移除条件插拔文档流的 `<Banner>`，全部状态提醒落在常驻固定高状态轨内（0px 位移）。

## 核心结构

- **固定 `52px` 三段等稳顶栏**（`grid-template-columns: 1fr auto 1fr`）：
  - 左区：`← 作品 / <书名>` + 左树折叠 `IconButton`（`⌘\` / `Ctrl+\`）；
  - 中区：`Tabs` 绝对居中切换 **写作 / 目录 / 设置**；
  - 右区：随视图原地切换等高动作组（写作态：历史 v3 / 保存草稿 / 发布 / 更多；目录态：导入 / 新分卷 / 写新章；设置态：放弃修改 / 保存设置）。
- **写作态**：默认 `280px` 左目录树 + 右暖纸稿面；折叠左树平滑进入纯专注写作态（稿面扩至 `760px`）；左树底栏固定「管理全部卷章」直达目录总表。
- **版本历史**：沿用定案 C2 独立宽 `ModalDialog`（顶部常驻 `40px` 摘要轨 + 左 `280px` 版本清单 + 右宋体全文只读预览 + 回滚二次确认）。
- **零位移固定高状态轨**：
  - 写作态 `40px`：常态（卷名/草稿状态/字数/批注数/自动保存时刻）↔ `409 draft_conflict`（危险底 + `查看线上` / `载入最新` / `覆盖线上草稿`）↔ `422 malformed-comment`（危险底 + `定位第 2 段`）；
  - 目录总表 `40px`：常态（公开徽标/章数/总字数 + `全部折叠`）↔ `409 toc_conflict`（警示底 + `刷新目录`）；
  - 作品设置 `44px`：常态（可见性徽标/章数/字数/更新时间）↔ `removed` 管理员已下架（危险底 + 原因摘要 + `查看详情` `Popover`，禁用可见性单选）；分享链接槽常驻 `38px`，切换可见性零位移。

## Props

```ts
interface NovelsStudioR3Props {
    initialTab?: "write" | "toc" | "settings";
    sidebarCollapsed?: boolean;
    editorAlert?: "none" | "draft-conflict" | "malformed-comment";
    tocConflict?: boolean;
    settingsWorkId?: string;
    initialHistoryOpen?: boolean;
    initialRemovedDetailOpen?: boolean;
}
```
