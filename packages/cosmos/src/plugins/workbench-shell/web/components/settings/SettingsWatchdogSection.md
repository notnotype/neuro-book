---
标签: [state:local, state:inject]
---

# SettingsWatchdogSection

设置中心「值守与邮件告警」分组视图：左卡展示 Watchdog 实时状态、已有值守规则（支持启停与删除）、立即巡检及行内新增规则表单；右卡配置 SMTP 邮件告警通道（主机、端口、加密方式、发件人、收件人、可选认证用户名与加密口令），支持保存、连接探测与发送测试告警邮件。口令提交后立即清空且永不回显。

## 数据

```ts
interface Props {
    workbench: Workbench;
    now: number;
}
```

slots：无；expose：无；attrs：透传至根 `<section>`。根元素带 `data-cosmos-settings-section="watchdog"`。

## 状态与动效

- 规则列表与按钮状态使用 `--motion-fast` 过渡；SMTP 探测与发信按钮在请求期间展示加载状态，结果写入 `role="status"` 回执区。

## 隐藏通道理由

- `state:local`：新增规则表单、SMTP 编辑草稿与测试回执状态仅属本视图。
- `state:inject`：读翻译端口。
