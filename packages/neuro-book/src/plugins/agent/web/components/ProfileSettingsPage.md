---
标签: [state:local, state:inject, env:portal]
---

# ProfileSettingsPage

设置窗口“Bot”页里的“岗位”一组（[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md)）：一张卡片，一个岗位一行，点开后 [`ProfileDetail`](ProfileDetail.md) 与工具几节就地展开。组件只管点开的是哪一个与布局，取数、写入在包装 `profile-page.ts`。

## 布局

[`SettingsGroup`](../../../../ui/settings/SettingsGroup.md)，标题右边是“新建岗位”。每个岗位一行 [`SettingsDisclosureRow`](../../../../ui/settings/SettingsDisclosureRow.md)：图标、名字、后台的跟一个“后台”标记，名字下面写用什么模型、几件工具、几样本领（有问题时写问题），行尾在有问题时写状态。可选的在前，后台的在后。加载中与读失败是卡片里的一行（读失败 `role="alert"`，右边“重试”）。

## 交互

- 进来时都收着；同时只开一个，点开着的那行收起。点开的那个没了（删了、重载后没了）时别的不替它开。
- 打开时定位（[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md) 输出 30）：`focus` 非空且列表到了（`state` 为 `ready`）时经 `takeFocus` 取走；是某个 Profile 的 key 就点开它、滚到眼前，后台的照样；认不出的忽略。页面开着时来的 `focus` 同样生效。
- “新建岗位”打开 [`NewProfileDialog`](NewProfileDialog.md)：成功后点开新的那一行（打开文件由包装做）；失败留在对话框。
- “删除”先确认（`AlertDialog`），确认文字写明不能恢复、用它的会话变只读；删掉后焦点落在补位的那一行（下一行，没有就上一行）。
- 其余事件原样交给包装。

## 数据

```ts
defineProps<{
    state: "loading" | "ready" | {failed: string};
    profiles: readonly ProfileView[];
    writable?: boolean;      // 缺省 true
    initial?: string;        // 一开始点开的那一个，缺省都收着（Lab 用）
    focus?: string | null;   // 打开设置时要定位到的 Profile key（页面上下文的 focus），缺省 null
    takeFocus?: () => string | null;  // 取走 focus 并清空（页面上下文的 takeFocus），缺省交回 null
    addTools?: (key: string, change: ToolChange) => Promise<string | null>;                                   // 失败原因
    addAgents?: (key: string, change: ToolChange) => Promise<string | null>;                                  // “可派的子代理”的添加，同上
    addSkills?: (key: string, change: ToolChange) => Promise<string | null>;                                  // “Skill”一节的添加，同上
    addStickers?: (key: string, change: ToolChange) => Promise<string | null>;                                // “表情包”一节的添加，同上
    createProfile?: (name: string) => Promise<{readonly key: string} | {readonly reason: string}>;             // 交回时目录里已有它
    deleteProfile?: (key: string) => Promise<void>;                                                            // 交回时目录里已没有它
}>();
defineEmits<{
    (e: "retry"): void;
    (e: "model", key: string, value: string): void;
    (e: "open-file", key: string): void;
    (e: "remove-tool", key: string, id: string): void;
    (e: "restore-tools", key: string): void;
    (e: "remove-agent", key: string, id: string): void;
    (e: "restore-agents", key: string): void;
    (e: "remove-skill", key: string, id: string): void;
    (e: "add-back-skill", key: string, id: string): void;   // “已去掉”一组的“加回”
    (e: "restore-skills", key: string): void;
    (e: "remove-sticker", key: string, id: string): void;
    (e: "add-back-sticker", key: string, id: string): void; // “表情包”一节，同 Skill
    (e: "restore-stickers", key: string): void;
}>();
```

没有 slots 与 expose，attrs 落在根元素上。可观察的属性：每行的按钮 `data-profile-item="<key>"`（`aria-expanded`），“新建岗位” `data-profile-create`。

## 隐藏通道理由

- `state:local`：点开的是哪一个、两个对话框的开关与状态。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与删除确认框传送到 `body`。
