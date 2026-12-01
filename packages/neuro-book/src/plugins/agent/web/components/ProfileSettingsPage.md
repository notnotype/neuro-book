---
标签: [state:local, state:inject, env:portal]
---

# ProfileSettingsPage

设置窗口的“Profile”分区（[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md)）：左边 [`ProfileRail`](ProfileRail.md)，右边 [`ProfileDetail`](ProfileDetail.md)。组件只管选中与布局，取数、写入在包装 `profile-page.ts`。

## 布局

撑满分区。加载中与读失败占满内容区居中（转动的指示加一句说明；图标、原因加“重试”，`role="alert"`）。页面窄于 600px 时左栏收成顶上的下拉加“新建”（同 `ProvidersPage`），下拉选项的说明写状态，后台的排最后。右边自己滚动，两侧留内边距让焦点环不被裁。

## 交互

- 选中项消失（删了、重载后没了）时回到第一项。
- 打开时定位（[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md) 输出 30）：`focus` 非空且列表到了（`state` 为 `ready`）时经 `takeFocus` 取走；是某个 Profile 的 key 就选中它，并把左栏那一项滚进视野（`block: nearest`），“后台”一组里的照样；认不出的忽略，选中不变。页面开着时来的 `focus` 同样生效。窄布局里左栏隐藏，顶上的下拉写着选中的那个。
- “新建”打开 [`NewProfileDialog`](NewProfileDialog.md)：成功后选中新的 Profile（打开文件由包装做）；失败留在对话框。
- “删除”先确认（`AlertDialog`），确认文字写明不能恢复、用它的会话变只读；删掉后焦点落在新的当前项，窄布局里落在下拉上。
- 其余事件原样交给包装。

## 数据

```ts
defineProps<{
    state: "loading" | "ready" | {failed: string};
    profiles: readonly ProfileView[];
    writable?: boolean;      // 缺省 true
    initial?: string;        // 起始选中，缺省第一项（Lab 用）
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
    (e: "approval", key: string, value: string): void;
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

没有 slots 与 expose，attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：选中项、两个对话框的开关与状态。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与删除确认框传送到 `body`。
