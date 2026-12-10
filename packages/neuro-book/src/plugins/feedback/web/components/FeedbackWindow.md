---
标签: [state:local, state:inject, env:portal]
别名: ["反馈窗口", "写反馈窗口", "Feedback window"]
---

# FeedbackWindow

主动反馈的窗口（[`feedback.messages`](../../../../../../../docs/specs/feedback/messages.md) 输出 15 到 22）：一个不挡页面的浮动窗口，顶上四个页签——写反馈、草稿、已发送、Agent 遇到的问题。写反馈分编辑、发送前确认、结果三步；草稿与待发的反馈都在服务端插件里，窗口只是显示与编辑，所有动作经传进来的 [`FeedbackSession`](../session.ts) 做，窗口自己不碰远程。外观与交互以 Lab 草稿区 `w00053-t11` 的第 4 轮定稿为准。

外壳管：外框、页签与计数、页脚（状态行与按钮）、焦点、关窗前的冲刷；每个页签里的内容交给子组件：[`ComposeStep`](ComposeStep.md)（编辑）、[`PreviewStep`](PreviewStep.md)（发送前确认与结果）、[`DraftsTab`](DraftsTab.md)、[`SentTab`](SentTab.md)、[`IssuesTab`](IssuesTab.md)（“Agent 遇到的问题”，宿主给了 `issues` 数据时画；`issues` 插槽可以换掉它）。

## 布局

nb-ui `FloatingWindow`（`md`，宽 560，高 680px，`flush`），不挡页面：写反馈时常要对照页面。窗口的容器查询在 390px 处折叠（窄窗口里字号、对齐与行内布局各子组件自己收）。

- **页签条**：外框标题行下面贴边的 `Tabs`，四项：写反馈、草稿、已发送、Agent 遇到的问题；后三项带弱色等宽的计数（草稿数、已发送数、问题报告数：`issues` 给了时是它的份数，否则 `issueCount`），数字从 0 变 1 时不推动相邻页签；放不下时在条内横向滚动。正文滚离顶部时条的下沿出现分隔线。
- **正文**：页签条下面一块可滚动的区域，放当前页签的内容。切页签时旧内容淡出、新内容淡入（`nb-ui-switch`）。
- **页脚**：在“写反馈”页签、已有打开的草稿、且在编辑或发送前确认两步时画；别的页签与结果页平时没有页脚（按钮在内容里）。冲突、没能保存、内容超出能保存的字数这三种原因在每个页签都要看得到：缓冲里还留着没存下的草稿时，别的页签的页脚也出现，只有状态行（冲突时带“重新载入”），没有按钮。页脚左边是状态行，右边是按钮：

| 步骤 | 状态行 | 左侧 | 右侧 |
|---|---|---|---|
| 编辑 | 平时“保存中…”“已自动保存”（淡色）；被拦下、冲突、保存失败等换成危险色的原因 | 无 | 关闭、下一步 |
| 发送前确认 | 平时空；危险色的原因（联网前提不成立、待发满、草稿有改动等） | 上一步 | 发送（提交中为加载态） |

状态行由 `session.status` 映射成文字，见下面“状态行”。状态行换内容时按钮与正文都不移动；窄窗口里原因另占按钮行上方一行（`FloatingWindow` 的规则）。

## 交互

- **页签**：点页签先冲刷当前草稿（`session.setTab`），冲刷不成（冲突、保存失败）也照切：缓冲留在会话里不丢，页脚的状态行在每个页签都看得到。键盘：`Tabs` 自带的左右键与 Home、End。
- **关闭**：页脚的“关闭”、标题行的关闭按钮、Esc：先冲刷草稿，存下了就发 `update:open(false)`。冲刷不成（冲突、没能保存、内容超出能保存的字数）时，缓冲里没有没落盘的字（别处改了而自己没动过）直接关；有没落盘的字就弹外框自带的“放弃没保存的修改？”（`dirty` 绑 `session.unsaved`，外框的 `confirmDiscard` 经 `session.bindDiscardPrompt` 借给会话），选“放弃”才关，选“继续编辑”留着。点窗口外面不关。输入随时自动保存，平时关掉不丢字。提交中（等服务端回结局）关闭同样先冲刷，不另拦。会话换掉缓冲的别的动作（草稿页点“打开”、新建、卡片与通知的“审阅”）走同一个确认（`session.leaveBuffer`）。
- **新建反馈**：“草稿”页签与已发送空态里的按钮：`session.enter({kind: "new"})`，成功后切到“写反馈”并把焦点放到正文。用户的草稿已满 20 份时按钮停用（鼠标悬停写原因），不靠点了之后再失败。
- **下一步**：`session.next()`。有字段不合格时留在编辑页，页脚写第一处原因，焦点交给那个字段（`session.focusRequest`，外壳等字段挂上再聚焦）。
- **发送**：`session.send()`。按钮进入加载态，上一步停用；页签仍可点（切走不取消这次发送，结果由服务端的回应定下，回来时界面按会话的状态走）。
- **完成**（结果页）：`session.finish()`：回到编辑页的新空白草稿，窗口不关（Spec 输出 21）。“查看已发送”“查看正在发送”：切到“已发送”页签。
- **再次打开**：宿主（[`window-host.ts`](../window-host.ts)）按请求让会话落到对应页签与草稿之后调 `reveal()`。
- **焦点**：打开时落到正文（草稿还没读到时落到窗口面板）；换步后新的一步的第一处可聚焦的位置：编辑页的正文、发送前确认的开头、结果页的“完成”；“下一步”被拦下时到第一个不合格的字段。按 `session.focusRequest` 走，不另设状态。
- **删除草稿、从本机删除已发送记录**：弹 `AlertDialog` 确认（危险色）；确认框属于各自的页签组件（[`DraftsTab`](DraftsTab.md)、[`SentTab`](SentTab.md)），外壳不管。没编辑过的空白草稿直接删，不确认。

## 状态行

状态行的内容来自 `session.status`，外壳按语言取字；优先级就是 `session.status` 的顺序：字段不合格（带那个字段的名字与原因）、冲突（动作“重新载入”）、保存失败、内容超出能保存的字数、发送失败、预览期间草稿有改动、待发满 5 份（动作“查看正在发送”）、草稿被退回（“发送失败，可以修改后再发”“内容超出大小上限，可以修改后再发”）、与应用断开、保存中、已保存。前面几项为危险色，“保存中”“已保存”是淡色的普通状态行，带 `data-feedback-save-state="saving|saved"`。

发送前确认一步另有两条会话不知道的前提，外壳补上：联网前提不成立（`session.network` 不是 `ok`：此构建不发送反馈、已关闭（环境变量））与待发已满 5 份；这两条出现时“发送”停用。这一步不显示字段原因、退回原因与保存状态。

## 数据

```ts
defineProps<{
    /** 会话控制器；宿主建、`start`、`stop`，窗口只用。受控。 */
    session: FeedbackSession;
    /** 此刻的环境：预览里勾上“附上应用版本与环境”时显示、发送时交给服务端的是同一份。 */
    environment: () => Environment;
    /** Agent 草稿来源会话的标题；返回 null 表示会话已删除。不传时一律当作已删除。 */
    sessionTitle?: (sessionId: string) => string | null;
    /** “Agent 遇到的问题”页的数据；宿主建、`start`、`stop`。给了时页签的计数与那一页都来自它；缺省 null。 */
    issues?: IssuesStore | null;
    /** “Agent 遇到的问题”页签的计数；没给 `issues` 时用它，缺省 0。 */
    issueCount?: number;
}>();

/** 受控：开合。 */
defineModel<boolean>("open", {required: true});

defineEmits<{
    /** 关闭的过渡走完、内容卸载之后（`FloatingWindow` 的 `closed`）。 */
    (event: "closed"): void;
}>();
```

- 插槽：`issues`，“Agent 遇到的问题”页签的内容；没有插槽内容时画 `IssuesTab`（没给 `issues` 数据时画空白）。没有别的插槽；expose：`reveal()`，窗口已经开着时宿主又被要求打开（命令、卡片的“审阅”、通知）调它：窗口提到最上，焦点落在编辑页的正文，别的页落在当前页签；attrs 落在 `FloatingWindow` 的面板上。
- 外壳 `provide` 一份 [`FeedbackWindowContext`](../session-context.ts)（会话、环境、会话标题、问题报告的数据）给子组件。
- 面板带 `data-feedback-window`；页签带 `data-feedback-tab="compose|drafts|sent|issues"` 与 `aria-selected`；页脚的“下一步”“上一步”“发送”带 `data-feedback-next`、`data-feedback-back`、`data-feedback-send`，“关闭”带 `data-feedback-close`。其余属性见各子组件。与问卷对话框共用 `data-feedback-summary`、`data-feedback-raw` 等名字，所以 e2e 要限定在 `[data-feedback-window]` 里找。

## 状态

- 页签切换：`nb-ui-switch`（`out-in`，淡变加短位移，`--motion-fast`、`--ease-layout`）；写反馈里的编辑、确认、结果之间按前进与后退方向淡变并横移 10px（`--motion-base`、`--ease-layout`）；减弱动效时只留淡变。首次挂载不播入场动画。
- 页脚状态行换字：淡变（`--motion-fast`），外框预留高度，不推动正文。
- 外框高度固定，页签与步骤切换时页脚位置不变。

## 不支持

- 存窗口的位置与尺寸；多开（一个会话一个窗口）。
- 在窗口里重发或编辑已进入“正在发送”的反馈：只能取消发送（回到草稿）或放弃发送。

## 隐藏通道理由

- `state:local`：窗口的滚动位置、步骤的方向、待确认的删除目标只属于这一次打开；草稿与待发的数据在会话（`FeedbackSession`，由宿主传入）与服务端里。
- `state:inject`：文字经宿主注入的翻译端口取（`nbook.feedback` 的目录 `window.*`），时间格式按端口的 `locale`；另向子组件 `provide` 窗口上下文。
- `env:portal`：规则同 `FloatingWindow`；浮层宿主没有提供目标时落到 `body`。
