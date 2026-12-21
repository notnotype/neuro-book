---
标签: 推荐卡与行的悬停底色、阴影在 `--motion-fast` 内过渡。|[state:inject]
验证入口: ConnectPanel
---

# PickProvider

接上模型面板的选一家页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。选一家（输出 1）：最上面是推荐的 DeepSeek，标“推荐”，下面一行写“国内直连”与读 10 万字约多少钱（取不到单价就只写“国内直连”）；然后是 Kimi、智谱 GLM、OpenAI、Gemini 四行，要开代理的在行尾写“要开代理”；底部“别的接法”。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：templates: readonly Template[]; recommendedPrice: [number, number, number, number] \
- 事件： null

## 状态

- choose(target)、others()
