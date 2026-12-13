# t38 验收映射与验证

回到 [plan.md](../plan.md)。条目字母见 [spec-draft.md](spec-draft.md)。用例都测可观察结果；写法规则见 testing README 的“测试写法”。

## 验收映射

| 条目 | 用例（层） | 关键断言 | 变异检查 |
|---|---|---|---|
| A | nb-agent-ui dom：欢迎屏带与不带 partner | 带时出现头像与名字；不带时与基线截图的 DOM 一致 | 去掉 partner 分支，带 partner 用例应失败 |
| B | nb-agent-ui dom：封面期间头部 | 封面存在时头部有替身，撤掉后是标题 | 去掉替身，用例失败 |
| C | nb-agent-ui 单测：`process-summary` 输出 | 摘要文字不含“工具调用”“Turn”“token”等词；详情里含 | 把文案改回旧词，用例失败 |
| D | agent 插件 dom：owned 会话空消息 | 出欢迎屏且起手式来自 Profile | 把 `showWelcome` 改回依赖 `canCreate`，用例失败 |
| E | bots 后端测试加 e2e：新建对话框 | 预设列表含通用助手；Profile 选择器不含 `nbook.bots.general`；提示词不含“写作助手” | 在提示词里加回“写作助手”，用例失败 |
| F | bots dom：DeskCompanion | `sessionId === null` 时出气泡；点关后重挂载不再出；有会话时不出；悬停切心情 | 去掉“已关闭”记录，重挂载用例失败 |
| G | bots dom：MessagesHost | 无选中时有联系人卡，点击后选中星璃；选中后卡消失 | 去掉条件，选中后用例失败 |
| H、K | nb-models 单测：模板与 listing | 本地服务模板无密钥可添加；vLLM、LM Studio 的窗口读入；无窗口时仍为空 | 让缺窗口时填默认值，用例失败 |
| I、J | nb-models 单测：addProvider | 模型默认启用；四槽全空时绑 main；任一槽有绑定时不动 | 去掉“全空”判断，已有绑定用例失败 |
| L | models dom：AddProviderDialog | 搜提示语与分组名能命中 | 把 `matches()` 改回只搜名字，用例失败 |
| M | models dom 加 e2e：添加流程 | 添加后顶部出反馈条，数字与实际启用数一致，关闭后消失 | 条数写死，用例失败 |

否定断言（不出现、不改动）必须先变异再信，见各行最后一列；e2e 里“没被拦”这类断言易空过。

## Lab 场景

三张静态稿对应三个草稿场景，实现后升为正式场景：bot 首屏、桌面猫悬停与问候、添加结果反馈条。每个场景有中文与英文 390 宽两个变体。登记场景后，新建组件文件时要碰一下组件索引再开服务。

## e2e 清单（收口，不超过 8 个文件）

具体文件名待实现时按改动面确认，范围：bots 的新建与首屏、桌面猫、模型添加流程、会话档空态（防回归）、工作台冷启动。先在 master 上对这几个文件跑基线，已知原有失败按既有清单对行号。负载低于 14 并稳定再跑；停掉别的开发服务。跑 e2e 前要先构建三份产物。

## 其他验证

- `bun run test:affected`；typecheck 分三段，vue-tsc 加内存上限。
- 新内置 Profile 与预设：跑 bots 插件测试与 `server.test.ts`（写死插件名单）。
- 打包：核对产物里有 `general` 的 persona 与头像。
- 每个界面切片在开发服务上点一遍真实页面（过渡卡住只有开发构建看得到），截图用亮色。
- 合入前 `governance:check`。

## 测试分工

本任务不大，主会话自己写；不派 e2e 子代理。
