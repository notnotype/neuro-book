---
标签: [state:inject]
验证入口: ConnectPanel
---

# ConnectFailureNote

接上模型面板的失败说明（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。接不上时的说明（输出 10）：一句原因（标题）、一句怎么办、旁边一个去处（看看我的密钥、去充值、去下载，按资料有没有网址决定），能展开“他们的原话”看遮盖过的原文。用户能补好或等好的标题用提醒色，密钥不对、地址不对、其它用错误色。连不上时当场给一格代理地址。不知道模型一次能读多少时当场给一格填它（`data-connect-failure-window`），好几个模型都没说时先挑用哪一个（`data-connect-failure-model`）；填的认不出来时在格子下面写怎么填。主按钮不在这里，在填密钥页上。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：failure; raw; name; regional; abroad; keyUrl; topUpUrl; local; model; proxyUrl
- 事件：update:proxyUrl(value)

## 状态

- 出现与消失由填密钥页的折叠区过渡；“他们的原话”用原生展开，不另加动效。
