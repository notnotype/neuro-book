---
标签: [state:local, state:inject, env:portal]
---

# OnboardingDialog

两步开箱弹窗。第一步选关注领域、信息源和每日小应用，可顺手填模型与 LLBot 接入；保存后滑到第二步，后端生成订阅与告警规则并试跑，逐步列出结果。后端没装开箱能力时说明缺什么，不提供保存。

密钥与令牌只发给后端，界面不回显已保存的值，关对话框时清掉没提交的。模型密钥已经存过时留空表示沿用，要改成无需密钥得点“端点无需密钥”。试跑途中关掉对话框，试跑照常做完。

## 数据

```ts
interface Props {
    open: boolean;
    services: CosmosServices;
}
type Emits = {
    close: [];
    /** 试跑完毕、用户点“进入今日头版”。 */
    finished: [];
    /** 对话框关掉之后试跑才做完。 */
    changed: [];
};
```

弹窗带 `data-cosmos-onboarding`；两步分别是 `data-cosmos-onboarding-step="1|2"`。

## 隐藏通道理由

- `state:local`：表单内容与当前步骤只属于这次打开。
- `state:inject`：读翻译端口。
- `env:portal`：经 `ModalDialog` 传送到 `body`。
