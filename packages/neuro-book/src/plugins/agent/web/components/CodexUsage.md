---
标签: [state:inject]
别名: ["Codex 额度", "Antigravity 额度", "用量条", "Codex Usage", "External Agent Usage"]
---

# CodexUsage

外部 Agent（Codex 或 Antigravity）套餐额度的几条进度（[`agent/external-sessions.md`](../../../../../../../docs/specs/agent/external-sessions.md) 输出 23）。设置里的引擎管理分区与输入框旁的弹层共用同一份画法，只画给它的数据，不自己取。

## 布局

一个窗口一条，上下排，间距 16px。每条三行：左边窗口的名字、右边“已用 30%”；进度条；左边还有多久重置、右边重置的时刻。窗口的名字按长短起（5 小时、每周、30 天），按模型或模型组另算的（如 Antigravity 的 `Gemini Models` 与 `Claude and GPT models`）前面加组名。宽度随父容器；窄到一行放不下时右边那一半换到下一行。

## 状态

- 还没取到且仍在查询（`overview` 为 null、`unreachable` 为空且 `loading !== false`）：一条骨架，高度同真的一条。
- 取到了：用到八成是警告色，用满是危险色，条与百分比一起变。换数值时进度条消费 `Progress` 内置过渡。
- 后端未连通（`unreachable` 非空）、引擎本身不可用或未登录（`overview.failure` 非空）、没有取到、这个账号没有套餐额度、用 API 密钥或 Google Cloud 按量计费：各写对应的一句话，不画条，也不伪装成“没有给出额度”或一直停在骨架。

重新取的时候留着旧的数值，由调用方在刷新按钮上表示在取。没有禁用与只读。

## 数据

```ts
type Props = {
    /** 引擎全貌里用到的几样；还没取到时为 null。必填、受控。 */
    overview: (Pick<CodexOverview, "usage" | "account" | "at"> & {readonly failure?: ChatFailure | null}) | null;
    /** 时刻写成月日时分。必填。 */
    formatTime: (at: number) => string;
    /** 所属外部引擎，缺省 `"codex"`。 */
    runtime?: ExternalRuntime;
    /** 是否正在查询；传 `false` 且 `overview` 为 null 时按读取失败提示，不继续画骨架。 */
    loading?: boolean;
    /** 连 NeuroBook 后端都没问到时的错误码，缺省 `null`。 */
    unreachable?: string | null;
};
```

没有事件、插槽，不外露方法；attrs 落在根上。“还有多久”从 `overview.at`（取到的那一刻）算起，不自己走表。

## 隐藏通道理由

- `state:inject`：经 `useAgentPageText()`、`useText()` 取宿主注入的翻译端口。
