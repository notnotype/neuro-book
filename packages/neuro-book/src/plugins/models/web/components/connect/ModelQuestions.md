---
标签: 静态文字，没有状态变化。|[state:inject]
验证入口: ConnectPanel
---

# ModelQuestions

接上模型面板的问答页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。“模型是什么？”的三段问答（输出 1）：模型是什么、要花多少钱、密钥是什么。价钱写出怎么估（1 美元约 7 元、一字约一个计费单位），例子取推荐那家的单价，取不到不举例；不写“充多少够用多久”。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：recommendedPrice: [number, number, number, number] \
- 事件： null

## 状态

- 无
