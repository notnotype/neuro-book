---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: workbench.inline-ai
owners:
  - nbook.inline-ai
  - nbook.markdown
---

# 稿纸上的 AI 改稿与续写

## 目标与非目标

**目标**：作者不离开稿纸就能让模型改一段、接着写一段或按本章的一拍起稿：要求写在选中的字旁边浮着的改写框里（常说的几句有内置预设），新稿也在框里逐字对照着收下，正文在采纳之前一行都不动，收下算一步撤销。写作助手（会话里的 Agent）已经存进作品的改稿，也能从稿纸上整轮撤回。AI 出现多少由作者选的协助程度决定。

**不承诺**：

- 在稿纸上和助手聊天：那是写作搭子（[`ui/workbench-shell.md`](../ui/workbench-shell.md) 输出 47）；“转交写作搭子”只把这一章作为引用放进输入框，不带选区原文与要求，不替作者发送；还没有模型时先接上模型，接好后再放进去（[`agent/conversation.md`](../agent/conversation.md) 输出 61）。
- 改设定、剧情数据或别的文件；给模型工具。
- 自己建、改、排序预设，或让作者选带不带本章参考。
- 一次改超过 4000 字；代码块里的改写；源码编辑器里的入口。
- 保存没收下的稿：关掉、换文档、刷新页面都丢掉它。
- 行内采纳的改动不进改动记账的“助手”一栏：它随编辑器保存，算作者的改动，由编辑器撤销退回，不由输出 15 的标记撤回。
- 撤回助手新建的整份文件：那等于删掉文件，不从稿纸上做。

## 术语与参与者

- **草稿**：画在改写框里、还没写进文档的新稿。它不是编辑，不进撤销历史，也不会被保存。
- **改写框**：浮在正文上面的一块，从写要求到采纳都在里面；与选区菜单是同一块浮层变过来的。
- **一处**：草稿与原文对照出的一段连续改动，各自能留下或拒绝。
- **协助程度**：用户设置里的 `manual`（纯手搓）、`light`（轻量协作，缺省）、`deep`（深度共创），由首次引导（[`onboarding/first-run.md`](../onboarding/first-run.md)）写入。
- **本章参考**：正在编辑的这一章的拍、在场人物还不知道的事、伏笔。
- **预设**：改稿时常说的一句要求，只有内置的几条。
- 参与者：`nbook.inline-ai`（调模型、在窗口里转接）、`nbook.markdown`（界面与草稿）、`nbook.plot`（登记本章参考）、`nbook.history`（登记撤回）、`nbook.models`（选模型）。

## 输入与前置条件

- 远程合同 `nbook.inline-ai/writer` 的 `generate({id, request})`：任务（`rewrite`、`continue`、`beat`）、要求（至多 1000 字）、选中的原文（至多 4000 字）、前文（至多 3000 字）与后文（至多 800 字）、这一拍、本章参考、上一版、是不是在上一版上接着改。
- 浏览器服务 `inlineAiKey`：协助程度、本章参考的来源、历史的撤回、`generate`。
- 改稿的入口要文档可写、协助程度不是 `manual`。文末的下一拍带子、拍标与纸顶撤回标记另外要在写作景的稿纸上（[`workbench/editor.md`](editor.md)）。

## 输出与可观察行为

### 写一次

1. **调模型**：改写先用 `fast` 角色、再用 `main`；续写与按拍起稿先用 `main`、再用 `fast`；都用不了是 `unconfigured`。服务端不建会话、不读作品文件，只用请求里带来的字。失败只交回类别，不带服务商的原文。
2. **边写边推**：新来的字按次序推给发起的那个窗口，别的窗口收不到；漏过一截时停在漏掉之前，以最后返回的全文为准。取消会停下服务端的请求。

### 草稿

3. **入口**：焦点在正文里按 Ctrl+J（macOS 上 ⌘J），或点选区菜单的“改写”；五条预设（输出 4）与“转交写作搭子”在它右边的小箭头里。有选区是改写，没有选区是在光标所在的块后面接着写。从小箭头里点预设与在改写框里点一样。纯手搓、只读、代码块里不响应，也不拦这个按键。开着时再按把焦点放回输入框，写了一半的要求还在。Ctrl+K 仍是链接（[`markdown-editing.md`](markdown-editing.md) 输出 52）。
4. **写要求**：选中的字保持选中的样子，选区菜单变形成改写框，浮在正文上面：从打开到采纳，正文一行都不动。框不盖住选中的字（带注音时连小字；没有选区时是光标所在的一段），缺省在它下面，下面太矮而上面更宽裕时在上面、往上长，打开以后不换边；上下都放不下时先把稿面滚开一点。滚动时跟着正文走。框里只有一行：要求输入框、“预设”（只在改写时有）、“生成”（接着写时是“开始写”）与取消；本章参考每次生成都全带上，界面不提、不能关，这里也不提醒“留意”。“预设”点开是一张清单，一行一条，图标、名字加那句完整的要求三列对齐，当前一条只换底色：扩写（写得更展开，补上动作、神态与感官，情节不变）、短一点（删掉多余修饰与解释，句子收短，节奏更紧）、去 AI 味（去掉书面腔、排比和总结句，换成具体动作与日常口吻）、冷一点（压低情绪温度，克制留白，不直接点破心理）、换语气（换一种语气：）。点一条只把这句话写进输入框、不生成：清单收起，光标停在末尾（“换语气”停在冒号后），作者看过、改过再回车或点“生成”。框里空着、或还是某条预设的原话时整框换掉；作者写过或改过的接在后面另起一行，不覆盖（超过要求的字数上限时不写）。写进去的能用 Ctrl+Z 退回。输入框空着时按下方向键打开清单，上下键换一条，回车同样只写字，这一下回车不生成；在框里打字清单收起。要求可以为空。回车生成，Shift+Enter 换行，Esc 先收清单、再取消，输入法组字时归输入法。选得太长时说明上限、不能生成。
5. **边写边看**：新稿在框里逐字出现，上面写着这次的要求，只有“停下”能按（Esc 也是停下）。框长到放不下时稿子在框里滚，正在写的字与“停下”一直看得见；作者往回滚以后不再跟，滚回底再接着跟。停下丢掉写了一半的稿，回到上一版；没有上一版时回到写要求，要求还在。
6. **对照**：写完后删去的字划掉、新写的字标出，画在框里，没有左边的色条。点一处改动在采纳与保留原文之间换，键盘也能走到、能按。“只看新稿”藏起划掉的字与底色，取舍不变。接着写的稿没有对照。
7. **动作**：在框的最下面，写明留着几处（接着写时是新写多少字），有“采纳”“换一版”“放弃”与一格“继续微调”。换一版照原来的要求另写，继续微调在此刻这一版上改；写过两版以上能前后翻。写到输出上限的稿照样能收下，写明“没写完，停在半截”。一处都没留下、或与原文相同时不能采纳。窄稿纸上按钮折到下面一行，不伸出稿纸。
8. **收下与不要**：采纳把留着的几处一次写进正文，写进去的几处底色亮一下再褪掉；算单独一个撤销步骤，与前后的打字不合并；原有的批注、注音与格式在没改到的字上保留。放弃、取消后正文与打开之前相同，改写时选区还在、改写框变回选区菜单；为露出改写框而滚过的稿面滚回打开之前的位置，作者自己滚过的除外。之后焦点回到正文。
9. **采纳后的撤回条**：稿纸底边出现一条，写明已采纳，能撤回或关掉，8 秒后自己收起，指针停在上面时不计时。作者又打了字时立刻收起，免得撤回退掉后来写的字；Ctrl+Z 始终能退。
10. **作废**：写要求、边写边看或对照时，原文被别处改动、换文档、文档变只读、协助程度改成 `manual`，这一次作废：草稿收掉、请求停下，迟到的稿不再出现。

### 本章参考与起稿

11. **来源**：参考跟着正在编辑的文件换，剧情数据变了就更新；不是一章或没有剧情数据时各项为空，改稿照常能用。人物知情取本章在场的人还不知道、忘了、起疑或信错的事，标了保密的在前。
12. **文末入口**：写作景的稿纸最后一段下面。只有 `deep` 且有没写的拍时有一条带子，写着下一拍，能换一拍，按“按拍续写”直接写，这一拍讲到在场人物还不知道的事时多一行“留意”；其余情况这里什么都不放，续写用 Ctrl+J（输出 3）与起稿菜单（输出 13）。改稿中、起稿菜单开着、撤回条还在时不画。整章写作管线（[`writing.pipeline`](../writing/pipeline.md)）启用后，空章起稿、文末起稿与起稿菜单的按拍成章按尺度路由至该管线，不再另摆第二套起稿按钮（planned）。
13. **起稿菜单**：协助程度不是 `manual` 时，写作景的斜杠菜单（`/` 或行首的 `、`，[`markdown-editing.md`](markdown-editing.md) 输出 10）最前面是本章还没写的拍，按先后排，后面是“续写下一段”；能按拍名筛。选一拍，触发的字被删掉，直接在原处写。没有收下时，为起稿空出来的一段一起收掉。
14. **拍标**：`deep` 时写过的拍标在稿纸左边它所在的那一段旁边，写“拍 3 · 拍名”，同一段的几拍合成一条。原句在正文里找不到的不标；左边放不下时整列不画。它不能点，不改正文。

### 已经存进作品的改稿

15. **纸顶撤回标记**：写作景里，写作助手改过这一章、那一轮还没撤回时，稿纸右上角的留白里出现“助手改过”，纯手搓时也一样。点开写明这一轮的名字、时刻、一起改了几个别的文件，与“你后来自己改的段落不受影响”，有“撤回这一轮”。撤回按 [`workspace/history.md`](../workspace/history.md) 输出 14：先存下没保存的字，再把这一轮改过的文件整轮撤回。撤回后标记写“已撤回”，同一个按钮是“重做”；换一章或助手又改了这一章时换成新的一轮。
16. **批注转入改写**：协助程度不是 `manual`、文档可写时，写了意见的批注，卡片上有“按批注改写”：选中这条批注的字，打开改写框并填好意见，由作者决定改不改要求、发不发。批注留着，采纳以后也由作者自己删。

## 状态与转换

一次改稿：没有 → 写要求 → 边写边看 → 对照 → 没有。边写边看里停下或失败，有上一版回到对照，没有就回到写要求；对照里换一版、继续微调回到边写边看。任何一步取消、放弃或作废（输出 10）回到没有；改写时取消、放弃，选区菜单回来。一个编辑器同时只有一份草稿；草稿开着时选区菜单与批注浮层不出现。

纸顶标记：没有 → 助手改过 → 已撤回 → 助手改过（重做）。撤回进行中按钮不能再按。

## 副作用与数据

- 每次生成把请求里的原文、前后文、本章参考与要求发给作者配置的模型服务，费用由那个服务计。没有按下生成（或“按拍续写”、选一拍）时不发。
- 只有采纳改文档，之后照编辑器的保存规则落盘。草稿、要求与各版稿只在内存里。
- 纸顶撤回与重做经写入接口改文件，见 [`workspace/history.md`](../workspace/history.md)。

## 失败与恢复

| 原因 | 界面 |
|---|---|
| `unconfigured` 没有能用的模型、`auth` 密钥不对、`quota` 额度用完 | 说明原因，带“去设置” |
| `rate-limit` 请求太频繁、`network` 连不上、`provider` 其它或写出来是空的 | 说明原因，再按一次就是重试 |

失败时正文不变，要求与写好的上一版都在，上一版仍能采纳。

纸顶撤回没做成时标记留着、能再按：编辑器里有存不下去的字、作者改过同一处（一个文件都不动）、其它失败，各写一句原因。没有历史插件或读不到历史时没有标记，不报错。

## 边界与兼容

- 远程合同版本 1，只对浏览器开放。
- 文字以外的东西（图片、引用小块）在原文里各算一个占位符号，原样留在原处的保留，改稿里没有它的那一处会删去它，对照里看得见。
- 起稿、保密提醒来自剧情数据，不保证模型一定照做；收不收由作者看过再定。
- 右缘的归属见 [`ui/workbench-shell.md`](../ui/workbench-shell.md) 输出 46：改写框贴着选中的字，不占右缘。
- 文末带子的“留意”靠剧情数据里标过的揭示判断，没标的拍不会提醒。

## 验收与 Smoke

1. Given 稿纸上选中一句，When 按 Ctrl+J、写要求、生成，Then 选中的字留着底色、没被盖住，新稿在改写框里逐字出现、写完有对照，正文各行的位置一直没变；When 采纳，Then 正文是新稿；When 按一次 Ctrl+Z，Then 正文回到原样。
2. Given 选中一句，When 按 Ctrl+K，Then 开的是链接卡片。
3. Given 写到一半，When 停下，Then 正文不变、要求还在；When 写好一版后换一版再停下，Then 回到写好的那一版。
4. Given 写到一半，When 原文被别处换掉，Then 草稿收掉，迟到的稿不出现。
5. Given 采纳之后又打了字，Then 撤回条收起、打的字还在。
6. Given 本章有没写的拍，When 另起一段打 `/`，Then 没写的拍排在最前；When 选一拍，Then 直接写；When 放弃，Then 正文没有多出空段。
7. Given 协助程度依次是三档，Then 只有 `deep` 的文末有写着下一拍的带子，另两档文末什么都没有；`manual` 时 Ctrl+J 不响应。
8. Given 一条批注，When 点“按批注改写”，Then 它的字被选中、意见在要求里、没有自己发出去，批注还在。
9. Given 写作助手改过这一章、作者后来改了别的段落，When 从纸顶撤回，Then 助手那段回到原样、作者的修改保留；When 重做，Then 助手的改稿回来。
10. Given 没有能用的模型，When 生成，Then 说明原因、带“去设置”、要求还在。
11. Given 选中稿面最底下的一行，When 打开改写框、生成，Then 框在它上面、往上长，正文不动；When 按 Esc，Then 变回选区菜单，选区还在。
12. Given 选中一句，When 打开改写框，Then 只有一行，没有参考与“留意”；When 空框按下方向键、再按下方向键、回车，Then 输入框里是“短一点”那句话、没有发出请求；When 再回车，Then 照这句话生成，带着本章参考。Given 框里是作者改过的要求，When 点一条预设，Then 原有的字保留、这句话接在后面；When 按 Ctrl+Z，Then 退回点之前。
13. Given 预设清单开着，When 按 Esc，Then 清单收起、改写框还在；再按才取消。Given 接着写，Then 没有“预设”。

Smoke：`e2e/inline-ai.e2e.ts`。

## 实现合同

- 公开入口：`inline-ai/shared/contracts.ts`（`inlineAiContract`、`inlineAiKey`、`InlineChapterSource`）；`@notnotype/nb-markdown/editor` 的行内草稿操作。
- 依赖方向：`nbook.markdown` 依赖 `nbook.inline-ai`；`nbook.plot` 与 `nbook.history` 向它登记本章参考与撤回，它与 `nbook.markdown` 都不依赖这两个插件的服务，少了哪一个只少对应的几样。
- 不变量：草稿不进正文的 DOM，正文里只有选中的底色（接着写时是一条竖线）两种装饰，写进文档的只有采纳那一个事务；服务商的错误原文不出服务端。

## 证据

- 批准依据：开发者 2026-12-23 拍板 [w00070](../../../.agents/works/w00070-onboarding-and-writing-loop/README.md) t02 的行内 AI 终稿作第一版试行，经协调者派发。改写框浮在正文上、与选区菜单同一块（输出 3 到 9、11、12）：开发者在 [w00076](../../../.agents/works/w00076-ui-fidelity-and-ux-overhaul/README.md) t20 的选区菜单第三轮评审里选定甲稿。
- 实现入口：[`inline-ai/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/inline-ai/backend/plugin.ts)、[`inline-ai/web/plugin.ts`](../../../packages/neuro-book/src/plugins/inline-ai/web/plugin.ts)、[`MarkdownInlineAi.vue`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/inline-ai/MarkdownInlineAi.vue)、[`MarkdownFloat.vue`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/float/MarkdownFloat.vue)、[`safety.ts`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/inline-ai/safety.ts)、[`inline-draft.ts`](../../../packages/nb-markdown/src/editor/inline-draft.ts)、[`inline-chapter.ts`](../../../packages/neuro-book/src/plugins/plot/web/beats/inline-chapter.ts)
- 合同测试：[`inline-ai.test.ts`](../../../packages/neuro-book/src/plugins/inline-ai/inline-ai.test.ts)（输出 1、2）、[`MarkdownInlineAi.dom.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/inline-ai/MarkdownInlineAi.dom.test.ts)（输出 3 到 10、12、13、15、16）、[`place.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/float/place.test.ts)（输出 4 的位置）、[`caution.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/inline-ai/caution.test.ts)（输出 12 的“留意”）、[`draft-hunks.test.ts`](../../../packages/nb-markdown/src/editor/draft-hunks.test.ts)（输出 6）、[`inline-chapter.test.ts`](../../../packages/neuro-book/src/plugins/plot/web/beats/inline-chapter.test.ts)（输出 11）、[`beat-marks.dom.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/components/menus/inline-ai/beat-marks.dom.test.ts)（输出 14）
- Smoke：[`inline-ai.e2e.ts`](../../../packages/neuro-book/e2e/inline-ai.e2e.ts)
