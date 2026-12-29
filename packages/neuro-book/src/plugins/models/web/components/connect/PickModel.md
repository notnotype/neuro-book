---
标签: [state:local, state:inject, env:portal]
验证入口: ConnectPanel
---

# PickModel

接上模型面板的选模型页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。选模型（输出 7）：标题在面板头上。只显示替用户选好的一个：名字、一次约能读多少字、读 10 万字与写 1 万字约多少钱（本机写不花钱，套餐写算在套餐里，没有单价不写）；硅基流动的 `Pro/` 模型在卡片内多一行轻提示说明仅扣充值余额、不可用赠送代金券；点它出菜单，列这家常用的几个与“全部 N 个”。“开始用”把它绑给主力，写入期间停用；没绑成时在下面写一句。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：panel: ConnectPanelState
- 事件：无（经 panel 的方法）

## 状态

- 卡片悬停描边在 `--motion-fast` 内过渡；菜单的进出由 DropdownMenu 负责。
