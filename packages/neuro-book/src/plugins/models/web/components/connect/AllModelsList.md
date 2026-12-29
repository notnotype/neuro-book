---
标签: [state:local, state:inject]
验证入口: ConnectPanel
---

# AllModelsList

接上模型面板的全部模型页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。全部模型（输出 7）：这家能用的模型，搜索框吸顶，行尾写读 10 万字约多少钱（有单价时表头写“读 10 万字约”）；硅基流动的 `Pro/` 模型在同一行名称后并排显示克制轻提示（仅扣充值余额、不可用赠送代金券），保持 40px 等高行；选着的那行带对勾。点一行就选它并回到选模型页。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：panel: ConnectPanelState
- 事件：无（经 panel 的方法）

## 状态

- 搜索时列表直接换，不加位移动效。
