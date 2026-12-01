---
标签: [state:inject]
别名: ["问卷的一道题", "Survey question"]
---

# SurveyQuestion

作答对话框里的一道题（[`feedback.surveys`](../../../../../../../docs/specs/feedback/surveys.md) 输出 7）：题号、题干与题干右端的提示，下面是按题型画的控件。由 [`SurveyDialog`](SurveyDialog.md) 在作答一步逐题排出；它只管这一题的答案与这一题的出错外观，漏答在什么时候标出由对话框决定。

## 布局

两列网格：左列是题号（等宽数字、淡色，宽 1.5em），右列是题干与控件，题干与控件对齐同一条竖线。题干一行：左边是题干文字（中粗），右边是淡色小字的提示：多选题写“最多选 n 项”，选了以后换成“已选 n / 上限”；别的选答题写“选答”；必答的单选、评分、文字题不写。漏答时这一处原地换成危险色、带图标的“必答”（淡出淡入，`--motion-fast`），漏答不只靠颜色。题干到控件 10px。

- 单选、多选：nb-ui `RadioGroup`、`CheckboxGroup` 的 `tile` 外观（整块可点的选项框）；排几列按合同包的 `choiceColumns`（至少 4 个、每个都不超过 8 个字时两列）。
- 评分：nb-ui `SegmentedControl` 的 `keys` 外观，1 到 5 五个等宽按键铺满一行；题目给了两端的说明词时，按键下面一行左右各一个淡色小字，两端都是空串时没有这一行。
- 文字：nb-ui `Textarea`（初始 3 行，随内容长高，至多 7 行；不设 `maxlength`）。下面一行左边是淡色的提醒“不要写姓名、联系方式等能认出身份的信息”，右边是计数“n / 上限”（等宽数字）。文字超出上限或含有不能发送的字符时，计数变成危险色，左边的提醒原地换成原因（危险色小字）：“超出 n 个字”或“有不能发送的控制字符”。两句叠在同一格里，格子按较高的一句撑开，原因出现、消失时下面的题不移动。

文字一律当纯文字显示（题干、选项、说明词）。

## 交互

- 选、改选、清不掉（单选与评分选了就有值）；多选选满上限后其余选项停用，取消一个后恢复。
- 文字：边打边计数。字数按 Unicode 码点算（合同包的 `codePointLength`），不按 UTF-16 单元；超出时照样能继续输入，只是不能进入下一步。
- 键盘：选项框与评分键的方向键、空格同 nb-ui 组件自己的；Tab 进出这一题。

## 数据

```ts
type Question = StoredSurvey["questions"][number];   // single | multi | rating | text，见 shared/contracts.ts
type Answer = string | readonly string[] | number;     // 合同包的 Answer

defineProps<{
    question: Question;
    /** 题号，从 1 起。 */
    index: number;
    /** 标出漏答：组上写 `aria-invalid`，题号与题干变成危险色。对话框在“下一步”被拦下之后、这题还没答时给 true。 */
    missing: boolean;
    /** 停用全部控件（提交中）；缺省 false。 */
    disabled?: boolean;
}>();

defineModel<Answer | null>("value", {required: true});   // 这一题的答案；没答为 null。多选按题里选项的先后排。
```

没有别的 emits，没有 slots 与 expose；attrs 落在根 `<li>` 上（要放在 `<ol>` 里）。

- 根带 `data-feedback-question="<题 id>"`，漏答时另带 `data-missing`。
- 文字题的计数带 `data-feedback-count`，超出或有不能发送的字符时另带 `data-over`；原因带 `data-feedback-text-problem`。

可访问性：单选、多选、评分的组用 `aria-labelledby` 指向题干；评分两端的说明词经 `aria-describedby` 接进组；文字框用 `aria-labelledby` 指向题干、`aria-describedby` 指向计数与此刻显示的那一句（提醒或原因）。必答：单选、评分、文字题经控件的 `required`（单选组与评分组写 `aria-required`，文字框是原生 `required`）；复选组是 `role="group"`，不能带 `aria-required`，组名里接一段视觉隐藏的“必答”。漏答时组（文字题是文字框）写 `aria-invalid`；题干右端的“必答”标记对读屏隐藏，不重复念。

## 状态

- 没答、答了：控件自己的选中外观（强调色只表“选中”）。
- 漏答：题号与题干变成危险色（`color` 过渡，`--motion-fast`），题干右端的提示换成“必答”标记（淡出淡入）；选项不描红。答上之后由对话框撤掉 `missing`，颜色过渡回去、提示换回。
- 文字超出、含不能发送的字符：计数变成危险色（`--motion-fast`），提醒淡出、原因在同一格淡入（`--motion-fast`）；改回上限以内时换回。
- 停用：nb-ui 控件自己的停用外观。

## 不支持

- 别的题型：服务端入口取清单时已把带不认识题型的问卷整份跳过（surveys.md 输出 4）。
- 清空单选与评分：选了就有值，要放弃选答题的答案只能关掉对话框重来。

## 隐藏通道理由

- `state:inject`：文字经宿主注入的翻译端口取（`nbook.feedback` 的目录 `dialog.*`）。
