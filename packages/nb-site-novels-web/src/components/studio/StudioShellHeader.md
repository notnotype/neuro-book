---
标签: [state:local, state:inject, env:responsive]
---

# StudioShellHeader

作者工作台的顶栏：桌面是一行透明的页头，手机（容器宽不超过 720 像素）是 52 像素的单行。只画状态、发事件；保存、发布、切视图的处理都在页面 `StudioWorkPage`。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26e（桌面）与 26f（手机）。

## 布局

- 桌面：左侧返回创作中心、作品名、目录开关（只在写作视图）；中间是“写作、目录、作品设置”标签；右侧是历史、保存、发布、“更多”与账号菜单。页头在页面底色上，没有分隔线。
- 桌面右侧在容器变窄时让位，标签组始终靠两侧等宽的栏居中、不随视图挪位：容器宽不超过 `HEADER_TIGHT_MAX_WIDTH`（1100）时，目录总表里主动作之外带图标的动作（新建卷、导入）只留图标，悬停有提示；不超过 `DRAWER_MAX_WIDTH`（860）时，写作视图的版本历史去掉版本号文字、保存草稿变成图标按钮。按钮的可访问名称不变。
- 手机：目录开关（只在写作视图）、作品名下拉（切视图与返回创作中心）、保存图标、“发布”、“更多”。历史、预览、账号与其余动作进“更多”。
- 目录与设置视图的主动作（新建、导入、保存设置等）由 `viewActions` 给出：桌面直接排在右侧，手机只留第一个，其余进“更多”。

## 交互

- 保存与发布的禁用原因给在 `disabledHint`，显示为提示；保存在“有未存的改动”或失败时用强调样式。
- 手机的“更多”条目 id 带前缀：`chapter:` 是章节动作，`view:` 是视图动作。

## 数据

```ts
type StudioShellHeaderProps = {
    view: StudioView; workTitle: string; chapterCount: number; compact: boolean; drawerMode: boolean; tight: boolean;
    treeCollapsed: boolean; drawerOpen: boolean; hasChapter: boolean; draftVersion: number | null;
    saveDisabled: boolean; saveLoading: boolean; saveEmphasis: boolean; saveFailed: boolean;
    publishDisabled: boolean; publishLoading: boolean; disabledHint: string;
    chapterItems: readonly DropdownMenuItemData[]; viewActions: readonly StudioHeaderAction[]; signedIn: boolean;
};
```

事件见 `defineEmits`。挂的 `data-*`：`data-studio-header`、`data-studio-back-btn`、`data-studio-toggle-tree`、`data-studio-tabs`、`data-studio-view-menu`、`data-studio-history`、`data-studio-save-draft`、`data-studio-publish`、`data-studio-more-btn`；视图动作按钮带各自的 `data-*`。

## 隐藏通道理由

- `state:local`：更多菜单与视图菜单的开合自己持有。
- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:responsive`：桌面与手机两套页头由 `compact` 切换，宽度判定在 `use-studio-layout.ts`。
