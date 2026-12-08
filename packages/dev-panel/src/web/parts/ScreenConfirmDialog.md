---
标签: ["env:portal", "env:global"]
---

# ScreenConfirmDialog

替开发者往会话里打字或按键之前的第二步（t11）：先给出会话屏幕末尾的样子与将要做的事（“将按下 Enter”、“输入框里有字，仍然发送这一行”），开发者看过再点确认。用在三处：会话页的 Enter、y、n、Esc、Ctrl+C、Shift+Tab，输入框里的文字判定不可投时，手动通知判定不可投时。屏幕是打开时读的那一份，不实时刷新（实时终端在 t12）。

确认针对打开时的目标：会话页记下打开时的 pane、终端与会话，确认那一刻选中的目标变了就关掉本窗、不发送，并提示目标变了（宿主负责，t15）。

## 布局

nb-ui 的 `AlertDialog`（确认框成品，宽度跟它的缺省档）：一句说明，下面是屏幕末尾（等宽、保留空白、最多约 20 行高，超出滚动），页脚是“取消”与确认按钮（平分整行）。往别人的终端写入收不回，所以是挡页面的确认框。

## 数据

```ts
interface ScreenConfirmDialogProps {
    /** 是否打开；必填、受控 */
    open: boolean;
    /** 标题；必填 */
    title: string;
    /** 将要做的事与原因；必填 */
    message: string;
    /** 屏幕末尾；必填，null 时写“读不到屏幕” */
    screen: string | null;
    /** 确认按钮的文字；必填 */
    confirmLabel: string;
    /** 点确认后做的事；必填：进行中框里等着（按钮转圈、取消停用、Esc 不关），resolve null 关框，resolve 字符串留着并把它写在正文里，reject 写通用失败文字 */
    run: () => Promise<string | null>;
}
interface ScreenConfirmDialogEmits {
    /** 取消按钮或按 Escape；点遮罩不关 */
    (event: "cancel"): void;
}
```

没有插槽与 expose。零件不自己翻转 `open`：`run` 成功后由宿主清掉状态关框（宿主在 `run` 里又换了一份确认时，框留着、显示新的）。内容经 nb-ui 的 `AlertDialog` 渲染到 `body`（`env:portal`），Esc 的监听是 `env:global`。
