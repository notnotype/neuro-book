---
标签: [state:local, state:inject, env:portal, env:global, env:timer]
---

# AlertDialog

`AlertDialog` 是收不回的操作前的确认框：一个标题、一段说明、取消与确认两颗按钮（可加第三颗）。它是建在 [`ModalDialog`](ModalDialog.md) 上的成品，固定了确认框该有的样子，调用方只给文字和要做的事。

什么时候用：确认删除、覆盖、吊销这类做了收不回的操作（[UI 开发规范](../../../docs/ui-development-spec.md)“4.2 同类零件的分工”）。会失败、要在框里等结果的，传 `run`；“不保存”旁边还要“另存一份”这种第三个出口，传 `alternateLabel`。`tone` 缺省是 `danger`，收得回的普通确认传 `neutral`；只是会花费用、并非收不回的操作（例如“检测全部模型”），用贴在按钮上的 `Popover`。成功后要在同一个框里换内容的（例如轮换密钥后显示新密钥），不归它，用 `ModalDialog`。

## 布局

- 居中、带遮罩，宽度是 `ModalDialog` 的 `default` 档（420px，按容器收窄）；`size="wide"` 是 480px，正文里有带标签的属性行或较长的提醒时用；面、标题、正文与页脚的画法与 `ModalDialog` 相同。外框圆角取 `--radius-dialog-compact`（修饰类 `.nb-ui-dialog-surface--compact`），不取 `--radius-dialog`：小确认框常叠在另一个窗口上，圆角不该大于底下的窗口；缺省等于 `--radius-dialog`，nbook 主题让它等于浮动窗口的 `--radius-window`（12px）。叠在另一个对话框或窗口里时画二级的面（规则同 `ModalDialog` 的“叠放与层级”）。
- 正文是说明（`description` 或 `#description` 插槽，可放几段），失败时下面多一段失败原因（红色，`role="alert"`），出现与消失时高度展开、收起并淡入淡出。失败原因写在正文里，不用页脚的状态行：窄框没有状态行。
- 页脚按钮平分整行（`wide` 档也一样，不随宽度退成右对齐），从左到右是取消、第三个出口（给了 `alternateLabel` 时）、确认；名字长、一行放不下时（窄屏、英文）折到下一行并铺满，不溢出框。`tone="danger"` 时确认按钮是危险样式，`neutral` 是主按钮样式。

## 交互

- **打开与关闭**：`open` 受控，组件只发 `update:open`。点取消、确认、第三个按钮与按 Escape 关闭，一律**先**发 `update:open(false)`，**再**发 `cancel`、`confirm`、`alternate`；Escape 等于取消，也发 `cancel`。宿主不要在 `update:open` 里清掉确认要用的目标（例如待删除的条目），等 `confirm` 或 `cancel` 处理完再清，否则确认分支拿到的是空目标。点遮罩不关。关闭完成、内容卸载、焦点还回打开前的元素之后发 `closed`。
- **不给 `run`**：点确认就关，然后发 `confirm`，由宿主去做。
- **给了 `run`**：点确认后在框里等结果，不发 `confirm`。
  - 进行中：确认按钮显示进行中并停用，取消与第三个按钮停用，Escape 不关；再点确认不会重复执行。
  - `run` resolve `null`：关闭（只发 `update:open(false)` 与之后的 `closed`）。
  - resolve 字符串：留着，把字符串写进正文的失败段落，按钮恢复，可以再试或取消；再试时先清掉上次的原因。
  - reject：正文写通用的失败文字（经翻译端口，中文“没有完成，可以再试一次。”），错误交给浏览器的 `reportError`（没有时 `console.error`），不吞掉。宿主应在 `run` 里自己 catch，按错误码交回给人看的原因。
  - 进行中宿主把 `open` 改成 `false`，或组件卸载：这次的结果作废，不再改界面、不发事件；reject 的错误照样上报。重新打开时没有上次的失败原因，按钮可用。
- **焦点**：打开时落在取消上；焦点锁在框里，关闭后还给打开前的元素（`ModalDialog` 的行为）。
- **从触发点展开**：与 `ModalDialog` 相同。
- **可访问性**：面板是 `role="alertdialog"`，标题是它的名字（`aria-labelledby`），说明是它的描述（`aria-describedby`），带 `aria-modal`。

## 数据

```ts
type AlertDialogTone = "danger" | "neutral";
type AlertDialogSize = "default" | "wide";

interface AlertDialogProps {
    /** 是否打开；必填、受控 */
    open: boolean;
    /** 标题；必填 */
    title: string;
    /** 说明；默认空字符串。几段内容用 description 插槽 */
    description?: string;
    /** 确认按钮写这一步做什么（“删除”“吊销”）；必填，没有缺省的“确定” */
    confirmLabel: string;
    /** 取消按钮文字；缺省经翻译端口（中文“取消”） */
    cancelLabel?: string;
    /** 确认按钮色调；默认 "danger" */
    tone?: AlertDialogTone;
    /** 第三个出口的文字；给了才画这颗按钮 */
    alternateLabel?: string;
    /** 宽度档：default 420px，wide 480px；默认 "default" */
    size?: AlertDialogSize;
    /** 给了就在框里等结果：resolve null 关闭，resolve 字符串留着并写出原因，reject 写通用失败文字并上报 */
    run?: () => Promise<string | null>;
}

interface AlertDialogEmits {
    (event: "update:open", value: boolean): void;
    /** 没给 run 时点确认，关闭之后发出 */
    (event: "confirm"): void;
    /** 点取消或按 Escape，关闭之后发出 */
    (event: "cancel"): void;
    /** 点第三个按钮，关闭之后发出 */
    (event: "alternate"): void;
    /** 关闭完成、内容卸载且焦点归还之后发出 */
    (event: "closed"): void;
}

interface AlertDialogSlots {
    /** 替换说明，可放几段 */
    description?: () => any;
}
```

没有声明为 props 的 attrs 落在面板上。组件没有 `expose`。

## 不支持

- 触发器插槽与不受控用法（`defaultOpen`）：宿主自己放按钮，`@click` 里把 `open` 设成 `true`。
- 框里放输入控件：要输入的是表单，用 `FloatingWindow`。
- 点遮罩关闭、角上的关闭按钮。

## 隐藏通道理由

与 `ModalDialog` 相同（传送、模态叠放列表、关闭交接的零延迟定时器、翻译端口），见 [`ModalDialog.md`](ModalDialog.md) 的隐藏通道理由。另外：

- `state:inject`（翻译端口）：取消按钮的缺省文字与 `run` reject 时的通用失败文字；显式传 `cancelLabel` 时以属性为准。

## 上游边界

外框、遮罩、焦点、叠放与关闭交接都由 `ModalDialog` 负责，说明经它的 `description` 插槽画（可访问描述也由它接上），本组件只决定关不关、何时发哪个事件，以及 `run` 的进行中与失败。

`ModalDialog` 与本组件互相导入：`ModalDialog` 的放弃确认是一个 `AlertDialog`。两边都只在渲染时用到对方，且放弃确认第一次要用才挂上（见 `dialog-close.ts` 的 `discardMounted`），所以不会无限递归、也没有初始化顺序问题；两个文件的顶层代码不要引用对方导出的值。
