---
标签: [state:inject, env:portal]
---

# ProfileDetail

“岗位”一组里点开的那一个（[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md) 输出 3–9）：说明与问题、模型一行，下面的默认插槽放工具几节，末尾是用户级的打开与删除。名字与状态在能点开的那一行上，这里不重复。

## 布局

自上而下：说明（没有时不画），`key` 与来源一行小字；有问题时一块带图标的原因，写全文、可选中（它往往是一条打包错误，要照着改文件）；模型一行，左边标题与说明（文字块 40px：20、2、18，同 `SettingsRow`，说明行单行截断），右边控件。模型有问题时标题后一个 14px 的警告图标，说明行换成问题并用警告色：一行本来就是两行，换字不改高度。末尾右下角是“打开文件”“删除”，只有用户级的有。卡片窄于 600px 时控件换到标题下面。

## 交互

- 改模型发 `model`，值的编码见 `profile-view.ts`；由页面写入。
- “打开文件”发 `open-file`，只读时也能点；“删除”发 `delete`，`disabled` 时停用。

## 数据

```ts
defineProps<{
    profile: ProfileView;
    disabled?: boolean;   // 这一层不能写时为真，缺省 false
}>();
defineEmits<{
    (e: "model", value: string): void;
    (e: "open-file"): void;
    (e: "delete"): void;
}>();
```

默认插槽放工具几节。没有 expose，attrs 落在根元素上。可观察的属性：根 `data-profile-detail="<key>"`，问题 `data-profile-notice`（`data-tone`），模型一行 `data-profile-model`，两个按钮 `data-profile-open-file`、`data-profile-delete`。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与提示传送到 `body`。
