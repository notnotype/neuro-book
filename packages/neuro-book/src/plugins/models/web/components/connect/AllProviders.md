---
标签: [state:local, state:inject]
验证入口: ConnectPanel
---

# AllProviders

接上模型面板的别的接法页（[`models/connect.md`](../../../../../../../../docs/specs/models/connect.md)）。别的接法（输出 3、18）：给了 `external` 时最上面是“外部 Agent”一组，下面的归在“接进 NeuroBook”下。接进 NeuroBook 的先是“这台电脑上的模型”“中转站或别的地址”“ChatGPT 账号”三行，最后一行在没给 `chatgpt` 时停用、写“还没做好”；下面是其余模板，按国内、国外、一把密钥用多家、其他分组，能用的在前，不能添加的停用并在行尾写原因。搜索框吸顶，按显示名、别名、模板名与 id 匹配；没有命中时写没有这一家，并给出“中转站或别的地址”。 只在 [`ConnectPanel`](ConnectPanel.md) 里用，在它的 Lab 场景里看。

## 数据

- 属性：templates: readonly Template[]；chatgpt?: {readonly added: boolean} | null（缺省 null；给了就能点，`added` 时行尾写“已添加”，否则写“登录就能用，花套餐额度”）
- 属性：external?: readonly ExternalAgentRow[]（缺省空，不分组）
- 事件：choose(target)；外部 Agent 的目标是 `external:<id>`

## 状态

- 搜索时列表直接换成命中的行，不加位移动效（高频操作）；行的悬停底色在 `--motion-fast` 内过渡。
