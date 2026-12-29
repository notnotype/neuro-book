---
标签: [state:local, state:inject]
别名: ["设置页里的一个分区", "Settings Part"]
验证入口: SettingsWindow
---

# SettingsPart

设置窗口里一页中的一个分区（[`settings/settings-window.md`](../../../../../../../docs/specs/settings/settings-window.md) 输出 2、3）：通用列表（[`SettingsListSection`](SettingsListSection.md)）、插件画的页面（[`SettingsPageFrame`](SettingsPageFrame.md)）或设置文件（[`SettingsFileView`](SettingsFileView.md)）。

## 布局

几个分区叠在一页（`alone` 为假）时，给插件画的页面加一行分区标题，右边是这个页面自己的操作；通用列表的小标题由它自己画。页面自己画小标题（声明了 `ownHeadings`）又没有操作时这一行不占位。一页只有它时没有这一行，页面的操作画在窗口的标题区。

看着一本书、而这个页面只有所有作品共用的一份时：照样画出来、写淡，默认整块 `inert` 拨不动（`allowBrowseWhenLocked` 为真时由页面自己按 `context.writable` 停用写控件，以保留内部滚动与切换只读查看）；`quiet` 为假时标题行里写“所有作品共用”；页面自己画小标题时，这句由页面里带标题的 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 各自写在标题右边，标题不写淡，没有这样的组才单独占一行。通用列表逐行画成拨不动，不用这一层。

## 交互

页面打开了自己的下一级、替换了窗口标题时发 `claimed(true)`，退回来发 `claimed(false)`：窗口据此收起同页别的分区，页面的操作改画到窗口的标题区。

## 数据

```ts
import type {SettingsPartView, SettingsWindow} from "../settings-window";

type Props = {
    window: SettingsWindow;
    part: Exclude<SettingsPartView, {kind: "entry"}>;
    /** 这一页只有它：页面的操作直接画在窗口的标题区。 */
    alone: boolean;
    /** 整页都是共用的：页顶已经写了，这里不再写一遍。 */
    quiet: boolean;
    /** 整块内部自行滚动的只读页：保留 `data-locked` 写淡但不套 `inert`，写控件由页面按 `context.writable` 停用。 */
    allowBrowseWhenLocked?: boolean;
};

type Emits = {
    (event: "claimed", value: boolean): void;
};
```

没有 slots、expose；attrs 落在根上。根带 `data-settings-section`（分区 id）与 `data-kind`。

## 隐藏通道理由

- `state:local`：这个分区是否打开了下一级，页面卸载就没有了。
- `state:inject`：“所有作品共用”经 `SETTINGS_SHARED_NOTE` 交给页面里的组；接住窗口给的标题区通道，另给页面一份自己的（`ui/settings/page-chrome.ts` 的 `createPartChrome`）：叠在一页的几个页面各自放操作，不抢同一个挂载点。固定文字在 `nbook.settings` 的目录里。
