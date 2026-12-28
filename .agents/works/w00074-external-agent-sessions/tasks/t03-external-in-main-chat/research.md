# 别家怎么做选模型和思考档（2026-12-28 查）

截图在主仓 `.local/agent/works/w00074-external-agent-sessions/tasks/t03-external-in-main-chat/refs/`。只看了公开的演示页和文档，没有核对各家的许可，只学样子，不搬代码。

| 来源 | 做法 | 对我们有用的 |
|---|---|---|
| [Neon UI ThinkingModelSelect](https://ui.neon.com/agent/thinking-model-select) | 搜索在顶上，列表按厂商分组，思考档固定在浮层最底下；按 Tab 换档；输入框按钮上写着模型和当前档；模型不能思考时，底下那一条直接消失 | 思考档固定在底部，不和列表抢地方；按钮上看得到档位；Tab 换档 |
| [Neon UI ThinkingSelect](https://ui.neon.com/agent/thinking-select) | 整条就是滑杆，填充的长短表示高低，左边写“Thinking”，右边写当前档 | 一条只占一行，不用给每一档都写字 |
| [assistant-ui Model selector](https://www.assistant-ui.com/elements/model-selector) | 模型两行：名字、窗口大小；搜索下面一排厂商小标签；没登录的留在列表里变灰，第二行写“登录后可用” | 80 个模型时按厂商筛；用不了的原因写在名字下面 |
| [assistant-ui Reasoning effort](https://www.assistant-ui.com/elements/reasoning-effort) | 分段条，下面一条细线表示这次思考用掉多少 | 分段条不用；“用掉多少”的想法可以留意 |
| [21st.dev Effort Slider](https://21st.dev/community/components/lumesec/effort-slider/default) | 滑杆两头写“更快、更聪明”，刻度下标出推荐的那一档，顶上写当前档 | 用人话写两头；标出推荐档 |
| [Kiro](https://kiro.dev/docs/models/effort/) | 滑杆在模型列表下面，只列这个模型有的档；不支持就不出现；“默认：某档”是单独的还原动作，不算一档 | 还原和档位分开；每档一句人话 |
| [Claude 帮助页](https://support.claude.com/en/articles/8664678-change-the-model-effort-and-thinking-settings) | 模型和档位写在发送按钮旁边，推荐的那档标“默认” | 同上 |

用户抱怨过的：Cursor 改版后把思考档藏进悬停才出现的“编辑”，被说“改不了了”“应该更显眼”（[帖一](https://forum.cursor.com/t/model-selection-got-nerfed/158240)、[帖二](https://forum.cursor.com/t/model-edit-button-toggle-low-medium-high-removed-from-dropdown-in-latest-update/156571)）；T3 Code 只露模型不露思考档，被提了[同样的意见](https://github.com/pingdotgg/t3code/issues/2144)。

## 用在第 5 稿

- 思考档放浮层底部，一条带刻度的线（开发者已选），两头写“更快、更细”之类的人话，推荐档做个记号，还原是单独的小动作。
- 输入框的按钮上一直看得到当前档，不藏进悬停。
- 模型不支持思考时，不再放一条灰的“该模型不支持调思考档”（开发者嫌丑）。这一条直接不出现，空出来的高度让给上面的列表，浮层外框不变；按钮上也不写档。
- 用不了的模型留在原处变淡，原因写在名字下面，点了能去修。
