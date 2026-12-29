---
标签: [state:inject]
别名: ["设置标题区", "Settings Section Heading"]
验证入口: SettingsWindow
---

# SettingsSectionHeading

设置窗口右边的标题区（[`settings/settings-window.md`](../../../../../../../docs/specs/settings/settings-window.md) 输出 3、13、19）：左边是这一页的标题，右边是层的警告、“改过几项 · 全部还原”与页面级操作。它浮在内容上面，内容从它底下滚过去。

## 布局

高 72px（560px 窄窗口 52px），右端留出关闭按钮的位置。标题用界面字体加粗，放不下时以省略号结尾（被替换的标题是用户给的名字，可能很长）；没有进到下一级且传入 `subtitle` 时，标题下方紧跟一行简短的浅色副标题（760px 窄窗口下收起）。看着一本书、而这一页有单本书的设置时，标题后跟一枚“只改《书名》”。右边从左往右是层的警告、“改过几项 · 全部还原”、可选的关联设置页互跳按钮（`jump`，带右上箭头，560px 窄窗口下收起）、页面级操作的挂载点，它们不缩；没有页面级操作时挂载点不占位。

`scrolled` 为真时标题区后面垫一层窗口底色，往下淡出，没有分隔线。整块标了 `data-dialog-drag`：按住空白处或文字拖动窗口，按钮上不拖。

进到下一级（`replacement`）时，标题左边多一个“‹ 上一级的名字”，标题换成下一级的。

层的警告（`notice`）三种：

- `invalid`：一个按钮，左边警告图标与“设置文件格式有误”，右边“打开 →”；悬停（`Tooltip`）逐行写“第 N 行第 M 列：原因”（快照没有位置时只写原因）、“修复前，这一层的设置无法保存”与文件路径（有路径时）。
- `unavailable`：不可点的文字“暂时无法连接，无法保存”，同样的外观。
- `fixing`：设置文件视图里要用户照着改的文字，不可点：层无效时的“第 N 行第 M 列：原因，改好后保存”；保存被拒后视图经通道登记的“未保存：第 N 行第 M 列：原因”（后者盖过前者，改了文本就撤掉）。

## 交互

- 点 `invalid` 的按钮发 `open-file`，由窗口切到“设置文件”并定位。
- 点“‹ …”发 `back`；点“全部还原”发 `reset-all`，确认框由窗口弹；点关联页互跳按钮（`jump`）发 `jump`，由窗口切到目标设置页。
- “改过几项”出现与消失时淡入淡出（`--motion-base`）。
- `unavailable`、`fixing` 是 `role="status"` 的文字。

## 数据

```ts
type SettingsSectionNotice =
    | {kind: "invalid"; text: string; action: string; lines: ReadonlyArray<string>}
    | {kind: "unavailable" | "fixing"; text: string};

interface SettingsSectionReplacement {
    title: string;
    /** “‹”后面的字：上一级的名字。 */
    backLabel: string;
    /** 返回按钮的可访问名称：“返回 {上一级的名字}”。 */
    backName: string;
}

interface SettingsSectionChanged {
    text: string;
    action: string;
    /** 这一层写不了：按钮停用。 */
    disabled: boolean;
}

interface SettingsSectionJump {
    label: string;
}

type Props = {
    title: string;
    /** 页头简短副标题；进到下一级（`replacement !== null`）或未提供时不显示。 */
    subtitle?: string | null;
    /** “只改《书名》”；看着所有作品、或这一页没有单本书的设置时为 null。 */
    badge: string | null;
    changed: SettingsSectionChanged | null;
    notice: SettingsSectionNotice | null;
    replacement: SettingsSectionReplacement | null;
    /** 页头右侧关联设置页快捷互跳按钮（如“服务商与模型 ↗”↔“外部 Agent ↗”）。 */
    jump?: SettingsSectionJump | null;
    /** 内容滚过了标题区下沿。 */
    scrolled: boolean;
};

type Emits = {
    (event: "open-file"): void;
    (event: "back"): void;
    (event: "reset-all"): void;
    (event: "jump"): void;
};
```

没有 slots 与 expose；attrs 落在根上。根带 `data-settings-heading`，书名那一枚带 `data-settings-only-book`，“改过几项”带 `data-settings-changed`、按钮带 `data-settings-reset-all`，返回按钮带 `data-settings-heading-back`。右侧有一个空的挂载点（`data-settings-heading-actions`），挂载后经窗口通道（`ui/settings/page-chrome.ts`）登记给页面级操作（`SettingsPageActions`）Teleport，卸载时注销。所有文字由窗口按显示语言算好传入。

## 隐藏通道理由

- `state:inject`：把右侧挂载点登记到窗口的通道里；标题区不知道页面在哪，页面也不该为此接线。
