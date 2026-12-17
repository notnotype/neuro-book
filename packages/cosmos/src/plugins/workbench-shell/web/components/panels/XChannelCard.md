---
标签: [state:local, state:inject]
---

# XChannelCard

X (Twitter) 纯 HTTP GraphQL 渠道配置卡片：安全录入 `auth_token`、`ct0` 与可选代理（保存后立即清空输入框，界面永不回显明文）、勾选 For You / Following 采集流、展示防风控熔断提醒，以及探测、立即采集与清除凭据动作。

## 数据

```ts
interface Props {
    status: XStatusView;
    probe?: ProbeState;
    now: number;
}
type Emits = {
    saveCredentials: [input: XCredentialsInput];
    updateConfig: [patch: XConfigPatch];
    probe: [];
    collect: [];
    clear: [];
};
```

slots：无；expose：无；attrs：透传至根 `<article>`。根元素带 `data-cosmos-channel-x`。

## 状态

- 未配置：显示「未配置」胶囊与加密凭据录入表单。
- 已配置：显示脱敏配置态（含 `@screenName`）与操作按钮，可随时覆盖更新凭据。
- 风控暂停（`status.paused`）：在顶部以柔和语义提示区显示暂停原因并禁用自动重试，重新保存有效凭据即恢复。
- 动效：状态胶囊沿用 `--motion-base` 色彩过渡。

## 不支持

不回显、不持久化或缓存已保存的 `auth_token` 与 `ct0`。

## 隐藏通道理由

- `state:local`：仅持有当前输入的临时草稿并在提交后立即清空。
- `state:inject`：读取工作台翻译端口。
