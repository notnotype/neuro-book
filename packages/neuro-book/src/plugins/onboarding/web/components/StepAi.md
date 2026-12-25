---
标签: [state:inject, env:portal]
验证入口: OnboardingWizard
别名: ["引导第四步", "连接 AI", "Step AI"]
---

# StepAi

[`OnboardingWizard`](OnboardingWizard.md) 的第四步：连接 AI。写给不懂技术的作者，文案里没有协议、中转、本地进程这类词。三种状态共用同一块区域，尺寸不变：

- **三张方式卡片**：“登录即享免费体验额度”（即将开放）、“填写我自己的 AI 密钥”（立即可用，整张可点）、“连接电脑上已有的 AI 助手”（敬请期待）。前后两张只是状态说明，不可点；每张一幅 SVG 线稿、标题、一句说明、一行补充与徽标。下面是“什么是 AI 密钥？”链接，打开一层说明对话框。
- **填写区**：上面“换一种方式”回到三张卡片；一行六格服务商（DeepSeek、OpenAI、Claude、Gemini、本机 Ollama、自定义，`radiogroup`，方向键移动并选中）；下面按所选服务商出输入框：商家服务商一个密钥框；本机 Ollama 只有地址框（缺省 `http://localhost:11434/v1`，不要密钥）；自定义依次是名称、地址、密钥。“测试连接”按钮旁边一行常驻的结果（“已连通（N 毫秒）”，已设为默认写作帮手时带“某某已设为默认写作帮手”，原来的默认没有换时带说明并多一个“设为默认写作帮手”按钮）；最下面“第一次配密钥？3 分钟图文教程”链接，同样打开说明对话框。失败原因不在这里，在外框的状态行。
- **纯手搓的收起态**：上一步选了纯手搓时，居中一枚笔徽、“当前为纯手搓模式”、一句说明与“看看 AI 连接方式”按钮；按了才展开成上面两种状态之一。

模型服务连不上（`view.ai` 为 null）时只有一句说明，这一步照样可以跳过。

## 交互

卡片、六格、按钮发对应事件，没填密钥就测（失败码 `key-required`）时密钥框标红并拿到焦点。真正的连接流程（建服务商、设密钥、测连通、绑定主力角色）在宿主的 `createConnectAi`。说明对话框是组件内部状态：`ModalDialog` 二级对话框，可 Esc 或“知道了”关闭，关闭后焦点回到触发它的链接。测试中的输入禁用六格切换。

## 数据

```ts
type Props = {view: Omit<OnboardingView, "message">};
type Emits = {
    reveal: []; enter: []; choose: [ProviderId]; leave: [];
    set: ["secret" | "name" | "address", string]; connect: []; "bind-main": [];
};
```

## 隐藏通道理由

- `state:inject`：经 `useOnboardingText()` 取文字，同 `OnboardingWizard`。
- `env:portal`：说明对话框是 `ModalDialog`，面板传送到 `body`。
