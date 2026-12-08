---
标签: [state:local, state:inject, env:portal]
---

# AddToolsDialog

“添加工具”窗口（`FloatingWindow`，[`agent/profile-settings.md`](../../../../../../../docs/specs/agent/profile-settings.md) 输出 14、15），做法同 `ManageModelsDialog`：搜索，按提供者分组，每行“+”，点过变“−”。改动留在窗口里，“完成”时只交一次差，没有改动直接关；选了没提交就关（Esc、关闭按钮），窗口先问“放弃没保存的修改？”（`dirty`）。

## 布局

上面搜索框，下面可滚动的列表（上限 420px，两侧留内边距让焦点环不被裁）。组头同 `ProviderDetail` 的系列，不折叠。每行两行文字：名字与等级；说明，单行截断，有同名工具时说明后面接“加入后换掉已开的同名工具”。行等高。

## 交互

- 候选在打开时定下：打开期间目录变了不刷新，完成时的改动由页面对当时的设置值求值。
- 同名的只能选一个：选了另一个，先选的自动取消。
- 同名工具是 Profile 必需的：“+”停用，说明换成原因。
- `busy` 时按钮停用；失败原因由 `status` 写在页脚左侧，窗口不关。
- 按钮的可访问名称带工具名与 id。

## 数据

```ts
defineProps<{
    open: boolean;                                     // 受控；每次打开从 candidates 重来
    candidates: readonly ProfileToolCandidateGroup[];
    busy?: boolean;                                    // 缺省 false
    status?: string;                                   // 写入失败的原因，缺省空
}>();
defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "done", change: ToolChange): void;             // 有改动才发；父组件写入成功后关掉
}>();
```

没有 slots 与 expose；attrs 落在 `FloatingWindow` 的面板上。

## 隐藏通道理由

- `state:local`：搜索词、选中的工具。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：nb-ui `FloatingWindow` 传送到 `body`。

`kind` 为 `agents` 时是“添加可派的子代理”：候选是不在白名单里、可用的 Profile，文字取 `profiles.agents.add.*`（profile-settings.md 输出 25）。`kind` 为 `skills` 时是“添加 Skill”：候选是 Skill 目录里不在白名单、不是无效的 Skill，按来源分组（我的、各插件、内置，同 Skill 一节），文字取 `profiles.skills.add.*`（输出 26）。`kind` 为 `stickers` 时是“添加表情包”：候选是不在白名单、不是无效的表情包，分组同表情包一节，文字取 `profiles.stickers.add.*`（输出 27）。
