# t38 Spec 改动草稿

回到 [plan.md](../plan.md)。条目编号在写 Spec 时按各文件当时的最后一条顺延，下面用“新条目”表示。所有条目写成用户可观察的黑盒行为，状态先 `planned`，实现与核对后晋升。

## docs/specs/ui/agent-conversation-view.md

- 用法档表：bot 档（dock）补一行“带 partner 时头部与欢迎屏显示 partner 的头像与名字”。
- 空态：欢迎屏的出现条件改为“无消息且有欢迎视图”，不再要求能新建会话。
- 新条目 A：ctx 带 `partner` 时，欢迎屏显示头像与名字；不带时与现状一致。
- 新条目 B：封面盖住期间，头部显示 partner 替身；封面撤掉后过渡到正常标题，减弱动效时直接切换。
- 新条目 C：过程摘要与指标默认不出现技术词（工具名、轮次、token 数），详情展开里仍可见。

## docs/specs/agent/conversation.md

- 欢迎屏条件同上；起手式来源为 Profile 的 `starters`。新条目 D：owned 会话空消息时给出带 partner 的欢迎视图。

## docs/specs/bots/bots.md

- 新条目 E：内置预设包含“通用助手”，岗位为隐藏 Profile，不出现在 Profile 选择器里，提示词不自称写作助手。
- 新条目 F：从没聊过的联系人，桌面猫首屏弹一次问候气泡；关闭或点开后不再出现；悬停时切心情并出邀请语。

## docs/specs/bots/view.md

- 新条目 G：消息宿主未选联系人时的首屏有一张星璃联系人卡，点击等价于点联系人列表里的星璃；选了联系人后不出现。

## docs/specs/models/service.md

- 新条目 H：模板目录含“本地服务”，无密钥即可添加，`baseUrl` 预填，不默填窗口。
- 新条目 I：添加成功后列出的模型默认启用，结果里带已启用数量。
- 新条目 J：四个角色全未绑定时，添加成功会把第一个可用模型绑到 main，结果里带被绑的槽；任一槽已有绑定时不改动。（以待确认 Q1 的结果为准）
- 新条目 K：vLLM 与 LM Studio 返回里有上下文窗口时读入，没有则保持空，不默填。

## docs/specs/models/settings-pages.md

- 新条目 L：添加对话框的搜索匹配名字、提示语与分组名。
- 新条目 M：添加成功后供应商页显示结果反馈条，说明已启用几个模型与是否绑了 main；关闭后不再出现。

## 其他

- CHANGELOG `[Unreleased]` 补：新用户上手相关的用户可见改动一条。
- 并列文档：`DeskCompanion.md`、`AgentWelcome.md`、`AgentConversationTurn.md` 随组件改。
