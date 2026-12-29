# 定稿还原：从评审稿到真机（NeuroBook 本地适配）

> **全机通用剧本与卡口真相源**：
> - Stage 2 还原、融合与薄组件库演进剧本：`~/.agents/skills/ui-design-workflow/fusion-and-fidelity.md`
> - Gate 2（差距与融合核实）与 Gate 3（视觉还原度优先 + 10 项工程清单）：`~/.agents/skills/ui-design-workflow/checklist.md`
> - 实装与审查选模：`~/.agents/MODELS.md`
>
> [design-review](SKILL.md) 第 7 步“定稿之后”使用。本文件只保留 NeuroBook 本地工具链（Fast-Track 直迁、`gap-board/build.mjs`、`nbdev` 验收板）与实战硬规。

## 核心分工与实战硬规

- **评审稿管什么**：分区、层级、间距、颜色、控件外观、状态与动效以定稿为准；数据、权限、术语与既有能力以本体为准。两边对不上时记入清单交开发者裁决，不私自删功能，也不降级画面。
- **多稿视觉融合与美化选模（2026-12-29 教训）**：承接多稿融合或高质感 R2 稿落真机时，优先按 `~/.agents/MODELS.md` 选型（如 Antigravity Gemini 保住纸墨分层、卡片浮起与投影质感，避免做成惨白僵硬表单）；纯逻辑或主人点名复杂动效再按表选模。
- **总管亲眼并排核质感**：实装交回后，总管**必须亲眼并排核对定稿与真机的纸墨层次、圆角、阴影与呼吸感**，再请独立非实装审查者跑 Gate 3；测试与类型检查通过绝不等于视觉还原通过（`w00066 t18/t19` 教训）。
- **低负载验证纪律**：返修与审查期仅跑 1–3 个秒级定向单测，重型 `vue-tsc` / 全量构建 / E2E 留给收口阶段单任务错峰执行。

## 零、Vue 草稿定稿直迁路径（Fast-Track）

当定稿已经是 Lab 草稿区（`packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/`）的 Vue 真机原型时，跳过 `gap-board` 还原稿，按四步直迁：

1. **视图直迁（`git mv`）**：将纯受控 `*View.vue` 直接 `git mv` 至目标插件 `packages/neuro-book/src/plugins/<domain>/web/components/`，补齐正式组件同名 `.md` 与能力标签。草稿中沉淀出的高分通用小控件与 Visual Recipes 同步反哺回 `nb-ui`。
2. **接线替换**：保持 `*View.vue` 纯受控，把 `mock.ts` 替换为真实 store / service / contract 外层薄容器；确定性场景迁入插件 `web/lab/fixtures.ts`，由 `defineDraftFixture` 升级为 `defineLabFixture` 或 `defineSubjectFixture`。
3. **实装分支真机复核（Gate 3）**：在 `nbdev` 评审板用 `<div data-nbdev-lab="<正式组件名>" data-scene="<场景>" data-checkout="<实装 checkout>">` 整页/整容器大画布直嵌验收（对比旧版可左放 `data-checkout="main"`、右放实装分支；业务真实 RPC 路径另配正式界面验收）。
4. **合入前清退草稿**：开发者点头确认后、合入 `master` 前执行 `git rm -rf` 删除 `drafts/<work>-<task>/`，不留历史草稿滞留主干。

> 下文用于**路径 A 纯 HTML 自由设计定稿**、历史存量 HTML 定稿（如 `w00066`）或非 Vue 外部原型的落真机还原。

## 一、自由设计选定之后：还原稿（Gate 2）

全页面、整面板或多画面流程必走 **自由设计 → 还原稿 → 融合清单 → 分批实装**；仅画一两个表单时走[自由设计对照](SKILL.md#自由设计对照)产出组件清单即可。开发者对蓝/红项点头后才开工。

### 差距三分类（核实代码与 Spec，不凭印象猜）

| 类 | 含义 | 写什么 |
| --- | --- | --- |
| 绿 | 应用已支持，待按稿实现 | 照稿子做 |
| 蓝 | 后端或能力缺失，需补齐 | 缺什么、建议第几批加 |
| 红 | 稿子与已定规则冲突、功能不对或漏画必有状态 | 哪里不对、建议改法 |

未标出的部分按“答应照稿做”计算。

### 怎么画与生成（`gap-board/build.mjs`）

- 直接在定稿大图上画框编号加短标签，旁写一句原因与建议，下方附当前真机对照；绝不交纯文字大表（`w00076 t07` 教训：100 行表加 82 组并排图“太难阅读”）。文字面向开发者，不写文件名与内部接口名。
- 真机已有旧版时，第一节先回答“为什么不如稿子好看”，只挑最影响观感的几处同号对照。
- 标注写在 Task 目录的 `gap-board.marks.mjs`（样板见 [w00076 t07](../../works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/gap-board.marks.mjs)），用脚本自动画框并检查选择器命中、坏图与横溢：

```bash
bun .agents/skills/design-review/gap-board/build.mjs <Task 目录>/gap-board.marks.mjs <Task 目录>/artifacts/gap-board <检查图目录>
nbdev artifact publish <work> <task> gap-board --kind review --title '<面板名>还原稿'
```

## 二、还原稿点头之后：融合清单（Gate 2）

写进本 Task 的 `fusion.md`（样板见 [w00076 t07](../../works/w00076-ui-fidelity-and-ux-overhaul/tasks/t07-fidelity-bot-chat-delegates/fusion.md)），由总管统筹全局交互并消除重复入口，不把整份长文丢给开发者审：

- 先定唯一主线与各区职责，再盘点真机已有交互（排队、草稿、断线、焦点、窄屏）与定稿逐项择优合并；
- 盘点同一功能的入口总数，先合并冗余入口再新增；
- 仅把大改习惯、推翻既有决定或与已定提案冲突的少数取舍做成 `nbdev` 视觉对比题交开发者定，其余写进 Task README 后直接开工。

## 三、动手之前：还原清单与数值锚定

按整块**第一眼可见画面**分批（列表、头部、主舞台、输入框同批落地，先接已有数据，不交缺半边栏的半成品；依据 `w00076 t07` 教训），并在 `fidelity.md` 中先完成两件事：

1. **数值锚定表**：从定稿 HTML/CSS 抄出各层圆角、控件高、内边距、间距、字号、底色与投影，与 `nb-ui` 令牌并排列出差值（局部更圆仅在本页面作用域设，不改全局 `--radius-control`）。
2. **逐项还原表**：一次只装一个面板/页面，逐状态（空、加载、出错、选中、悬停、收起、窄屏）登记：

| 编号 | 定稿里的东西 | 类别 | 真机现状 | 后端 | 处理 | 验收 |
| --- | --- | --- | --- | --- | --- | --- |

处理只写「照做 / 改画法 / 不做」（后两者需开发者点头）。开工中途发现做不到，停下汇报，不私自降级换画法。

## 四、交回与验收（Gate 3 双重审查）

1. **同内容横屏对照（硬规）**：真机灌入与定稿**相同条数、状态与长短文案**，优先提供真机可交互预览并放进 `nbdev` 实装验收板——**全宽横屏 `0ms` 瞬切对照（配可选横屏等比缩放并排），严禁强拆成窄竖屏半栏**；明暗双态与清单全部状态逐个覆核。
2. **逐行诚实记账**：验收列只填「一致 / 不一致 / 没做」，严禁写“基本一致”。
3. **独立 Gate 3 双重审查**：由**未参与实装的独立审查者**（按 `~/.agents/MODELS.md` 选模，走 Orca 原生 Chat）执行：
   - **视觉还原度优先**：拿定稿 HTML、真机横屏对照与还原清单逐行核对，主动排查清单漏列项与纸墨层次/阴影/圆角/裁边/位移退化；
   - **10 项工程清单**：逐条核对 `~/.agents/skills/ui-design-workflow/checklist.md#part-b-10-point-engineering-ui-checklist`（含本仓 `check-ui-layout.mjs` 机检）。
4. **交开发者裁决**：总管先亲眼并排复核，再发布 `nbdev` 验收板；汇报**先原样置顶全部「不一致 / 没做」项**（没有也写明“没有”），再写已完成项。开发者点头前不写“还原完成”，不合入，不结项；延期项当场建 Task 并在清单注明编号。
