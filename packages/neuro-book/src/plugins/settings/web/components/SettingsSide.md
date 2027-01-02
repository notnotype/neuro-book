---
标签: [state:local, state:inject]
别名: ["设置目录", "Settings Side"]
验证入口: SettingsWindow
---

# SettingsSide

设置窗口的左栏（[`settings/settings-window.md`](../../../../../../../docs/specs/settings/settings-window.md) 输出 1、7、21）：搜索、改谁的设置、目录；搜索时目录让位给搜索结果。全部读窗口模型，操作交回模型。

## 布局

嵌在窗口里的一块，离窗口三边各 8px，圆角与窗口同心，靠底色和右边分开，没有描边也没有竖线。自上而下：

- **搜索框**，可清空。
- **改谁的设置**（窗口绑定了作品才有，搜索时收起）：使用无底槽 `ViewSwitch`（两块严格等宽），左边“所有作品”、右边书名（读不到书名时写“本作品”），各带一枚小封面（[`SettingsScopeCover`](SettingsScopeCover.md)）；选中项单独浮起为亮纸片，切换零跳动。
- **目录**：固定的几页按组分段，后面是各自占一页的分区，最底部是“关于”页（行尾带等宽数字的版本号 `v<PRODUCT_VERSION>`，打开设置即可一眼看见版本，窄窗口横排时收起版本号）；每行一个色块（[`SettingsPlaceTile`](SettingsPlaceTile.md)）加名字。目录自己滚动，上下两端淡出，不画滚动条。名字放不下时截成省略号，悬停用 `Tooltip` 写全名；是否截断在左栏尺寸或目录变化后重新量。
- **搜索结果**：每条两行，名字在上、所在的页在下，命中的字标出来；没有命中时写“没有‘…’”与“看全部设置”。

看着一本书时，没有单本书设置的页写淡一档，照样能点。

窄窗口（窗口自己窄于 600px）里左栏变成顶上一块：搜索与范围并排，右端给关闭按钮让位，下面目录横排、可以横向滚动；搜索结果竖排，最多占半个窗口。

## 交互

- 目录是一个 Tab 停靠点（当前项）。上下键切到上一页、下一页，窄窗口横排时左右键同义，Home、End 到首尾，焦点跟着走。
- 换页时当前项的底从旧的一项滑到新的一项（nb-ui `useActiveSlide`）；减弱动效时直接换。
- 鼠标在目录里移动时，一块浅底跟着从上一项滑到这一项（nb-ui `useHoverSlide`），经过当前项时让位；搜索结果各自变色，不滑。
- 边打字边落到第一处，右边跟着换成它所在的页；上下键换下一处，回车或点击去那一处。焦点一直在输入框里，搜索词一直留着。眼前的页面有没保存的改动时不自己跳，回车或点了再按平常的规矩先问。
- 框里有字时 `Esc` 只清空（先 `preventDefault`，窗口见到已处理就不关）；清除按钮、“看全部设置”之后焦点回到输入框；框是空的时向下键进目录。输入法组字时不拦键。
- 结果数经隐藏的状态行播报。

文字选择：目录与范围不可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
import type {SettingsWindow} from "../settings-window";

type Props = {
    /** 窗口模型；必填。 */
    window: SettingsWindow;
};

type Expose = {
    /** 焦点放到目录的当前项；正在搜索时放到输入框。 */
    focusCurrent(): void;
    focusSearch(): void;
    /** 焦点放到选中的范围。 */
    focusScope(): void;
};
```

没有 emits、slots。搜索框带 `data-settings-search`；范围带 `data-settings-tabs` 与稳定名 `settings.layers`；目录的一行带 `data-settings-nav`（页的 id）与稳定名 `settings.section`，当前项另带 `data-settings-nav-current`，没有单本书设置的带 `data-settings-nav-shared`，截断的带 `data-settings-nav-truncated`；命中的一条带 `data-settings-result`（设置键，整页的命中是页或分区的 id），此刻那一条另带 `data-settings-result-current`；没有命中的一块带 `data-settings-no-results`。稳定名见 [`agent/page-agent.md`](../../../../../../../docs/specs/agent/page-agent.md) 输出 6，不改名。

## 隐藏通道理由

- `state:local`：搜索时停在第几处、哪几行的名字被截断，都只管画面，不必记住。
- `state:inject`：经 `useSettingsText()` 取宿主注入的翻译端口，固定文字在 `nbook.settings` 的目录里。
