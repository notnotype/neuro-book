---
标签: [state:inject, env:portal]
验证入口: ConnectPanel
---

# ConnectMore

接上模型面板的更多（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。填密钥页的“更多”（输出 5）：代理（跟随应用设置、跟随系统、自己填、不用代理）、接口地址与“还原”、接口格式与“测一下”、密钥怎么带、请求头、模型名、一次能读多少（一直在，认 `128000`、`128K`、`1M`、`12.8 万`）、自动加入新模型。每一项只把改动交给面板状态，没改的项不写进设置。“测一下”的结果在格式旁边的状态区里写：没选错、换成了什么、或四种都不通的原因。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：draft; ownAddress; defaultUrl; api; apis; auth; autoAdd; headers; detect
- 事件：set(field, value)、detect()

## 状态

- 随状态出现的格（代理地址、窗口）直接出现，不推挤上面的项；“测一下”进行中按钮停用并写“正在测”。
