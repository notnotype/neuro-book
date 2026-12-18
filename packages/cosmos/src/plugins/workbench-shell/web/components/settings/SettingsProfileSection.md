---
标签: [state:local, state:inject]
---

# SettingsProfileSection

设置中心「记忆文档与画像」分组视图：主卡按需异步加载基于 `@notnotype/nb-markdown` 的 `MemoryRichEditor`，支持顶部无缝切换编辑 `memory/PROFILE.md`、`memory/notes.md` 与 `memory/vocab.md`（所见即所得与 Markdown 源码双模、脏态徽章、字数/行数统计、冲突提示、重新加载、`Ctrl+S`/`Cmd+S` 保存与一键追加提示）；下方两卡展示已同步关注领域、每日背单词微应用入口与重跑两阶段开箱引导入口。

## 数据

```ts
interface Props {
    workbench: Workbench;
}
type Emits = {
    openVocab: [event: Event];
    openOnboarding: [];
};
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="profile"`。

## 状态与动效

- 编辑器内核通过 `defineAsyncComponent` 按需加载，加载期间显示纸墨骨架占位；读取错误与并发冲突均有内联提示。

## 隐藏通道理由

- `state:local`：持有当前选中文件名与读取错误提示等局部 UI 状态。
- `state:inject`：读翻译端口。
