---
标签: [state:local, state:inject, env:portal]
标题: 新建 bot 窗口
别名: ["新建 bot", "New bot dialog"]
---

# NewBotDialog

“Bot”页的新建窗口（[`bots/bots.md`](../../../../../../../docs/specs/bots/bots.md) 输出 26）：选一个预设、起个名字。写法照 Profile 页的 `NewProfileDialog`：按“新建”才核对，提交之后才知道的错写在状态行，窗口不关。预设怎么取、名字怎么核、失败码是什么都在页面模型（`settings-page.ts`），这里只呈现与发出事件。

## 布局

`FloatingWindow` 的 `md` 尺寸收窄到 440px（页脚靠右一个主按钮“新建”，左边是状态行）、带关闭按钮。正文按预设的状态换：

- **取的过程中**：转圈与“正在读取预设…”；**取失败**：警示图标、“读不到预设：<原因>”与“重试”；**没有可用的预设**：一行“没有可用的预设”。这三种正文给接近表单的最小高度（`min-height: 7.5rem`），取到之后表单换进来时窗口不先缩再长。
- **一个预设**：不画单选。左边 48px 的预设头像，右边名字字段，成对排在一行。
- **多个预设**：上面“预设”一组单选（`RadioGroup` 的选项框，一项一行，写预设名；有同名的预设时说明行写“来自 <插件 id>”），下面同一行头像与名字字段，头像跟着所选的预设换。

预设头像取不到时 `BotAvatar` 画名字的第一个字（取名字框里的字，空了取预设名）。

## 交互

- 每次打开：选中第一个预设，名字框填它的名字、清掉“改过”的标记；名字框一出现（打开时已取到，或取到之后）就得到焦点并全选。
- 换预设：名字框没改过时换成新预设的名字并全选（焦点不动）；用户改过之后不再覆盖。
- “新建”、名字框里的回车：发 `create(<预设 id>, <名字框原样的字>)`；去空白与核规则由页面模型做。`busy` 时按钮转圈、不再发。
- `status` 非空（提交之后的错）：写在状态行，焦点回到名字框；改了名字或换了预设发 `edit`，由页面清掉状态行。
- 取的过程中、取失败、没有预设时“新建”停用，`aria-describedby` 指向正文里那一句原因；取失败时“重试”发 `retry`。
- 关闭（关闭按钮、Esc）发 `update:open(false)`；名字改过或没选第一个预设（`dirty`）时先问“放弃没保存的修改？”，选“放弃”才关；点窗口外面不关；关完、焦点释放之后发 `closed`，页面这时再把焦点放到新 bot 那一行。

## 数据

```ts
type Props = {
    /** 受控，必填。 */
    open: boolean;
    /** 页面模型的预设（settings-page.ts 的 PresetsView）；必填。 */
    presets: PresetsView;
    /** 一个预设的头像地址（bots.md 输出 20 的预设头像路由）；必填。 */
    presetAvatar: (presetId: string) => string | null;
    /** 等 `create` 的回执；缺省 false。 */
    busy?: boolean;
    /** 提交之后的失败原因（已翻好）；缺省空。 */
    status?: string;
};

type Emits = {
    (event: "update:open", value: boolean): void;
    (event: "create", preset: string, name: string): void;
    (event: "retry"): void;
    (event: "edit"): void;
    (event: "closed"): void;
};
```

没有 slots、expose；不声明的属性落到 `FloatingWindow` 的面板上。可观察的属性：面板 `data-new-bot-dialog`，名字框 `data-new-bot-name`，“新建” `data-new-bot-confirm`，“重试” `data-new-bot-retry`；多个预设时单选组 `data-new-bot-presets`，每项是 `role="radio"`、可访问名称是预设名、选中 `aria-checked="true"`；失败原因读 `FloatingWindow` 的状态行。

## 状态

- 取的过程中、取失败、没有预设、取到四种正文之间淡入淡出（`opacity`，`--motion-fast`）。
- 头像随所选预设换时淡入淡出（同上）。
- 状态行的出现与消失由 `FloatingWindow` 负责。

## 不支持

- 不在窗口里核名字的规则（提交后由页面模型核，原因写在状态行），不按字数实时提示。
- 不预览人设、不改岗位：建完在页面里改。
- 单选项里不画每个预设的头像：nb-ui 的 `RadioGroup` 选项只有文字，头像画在名字框旁边、跟着所选的换。

## 隐藏通道理由

- `state:local`：所选预设、名字框里的字与“改过”的标记、名字框的引用（全选与焦点）。
- `state:inject`：经 `useBotsPageText()` 取文字。
- `env:portal`：`FloatingWindow` 传送到宿主提供的目标（缺省 `body`）。
