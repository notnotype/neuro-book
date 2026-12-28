---
标签: [state:local, state:inject, env:portal]
别名: ["设置窗口", "Settings", "Preferences"]
---

# SettingsWindow

设置窗口（[`settings/settings-window.md`](../../../../../../../docs/specs/settings/settings-window.md)）：非模态的浮动窗口，左边是搜索、改谁的设置与目录（[`SettingsSide`](SettingsSide.md)），右边一次显示一页，一页里叠着一个或几个分区（[`SettingsPart`](SettingsPart.md)）。它是窗口模型（`settings-window.ts` 的 `SettingsWindow`）的呈现：开着与否、当前的页与范围、尺寸、目录、这一页的视图、层的说明都从模型读，用户的操作交回模型的方法。模型由 `nbook.settings` 的窗口入口持有，组件挂在页面根上（工作台的页面浮层），每个浏览器页面一份。

## 布局

- **外框**：nb-ui `FloatingWindow`，没有标题栏与页脚（`showHeader=false`、`flush`），标题“设置”只作窗口的可访问名称；关闭按钮浮在右上角，与标题同一条中线。拖动区域是左栏顶上一块与标题区的空白和文字，按钮与输入框上不拖。尺寸逐条边取：用户调过的边取模型记住的，没调过的边按浏览器窗口取缺省：宽 min(1120, 页面宽 − 96)、高 min(804, 页面高 − 96)，不小于下限 600×400，页面大小变化时跟着重算（`settingsWindowSize`）；比容器大时宽收到容器减 32px、高收到容器减 48px。每次打开居中，切换页不改变尺寸。
- **底色**：窗口的底比卡片深一档，卡片才浮得起来。带场景的主题（书房）下另铺一层 16% 不透明度的场景，高对比度偏好下不画（[`theme/skins.md`](../../../../../../../docs/specs/theme/skins.md) 输出 15）。
- **标题区**：[`SettingsSectionHeading`](SettingsSectionHeading.md)，浮在内容上面。
- **内容**：一列，宽度封顶 760px、居中，整体滚动，分区之间隔 28px。整块的分区（`layout: "fill"` 的页面与设置文件）不封顶、外层不滚动，高度由窗口给；它和别的分区在同一页时，那一页里只放一行入口（`SettingsPageList`），点开才换成它。“服务商与模型”页不再放页顶切换条，而是经标题区通道（`chrome.subView`）提供评审期两种进入方式：方案 A（缺省，`mode: "rail"`）左栏名单常驻，“谁来做”“保护与压缩”与“全部模型”并列在左栏顶部，点击时仅将对应子视图 Teleport 到右侧工作区；方案 B（`?variant=b`，`mode: "drill"`）打开即是服务商，页内放两张展示实时现状（主力模型、花费上限与重试）的入口卡，点击钻入下一层并由标题区左侧“‹ 服务商与模型”返回原位与原滚动位置。未访问的子视图首次切到时才挂载，搜索命中或外部带 `section`/`focus` 打开时自动落到对应子视图；其余 11 页不受影响。
- **整页共用或只能给单本书设**时，内容顶上一条说明，右边一个去处：“去改所有作品的”或“去改《书名》的”。
- **窄窗口**：窗口自己（不是屏幕）窄于 600px 时左栏变成顶上一块，内容在它下面。判据是窗口根上的容器查询；关闭按钮由外框画在容器外面，容器查询管不到，另量宽度加类名。

## 交互

- 关闭：关闭按钮与 `Esc` 经 `request-close` 交给模型的 `close()`；焦点回到打开窗口之前的元素（FloatingWindow 归还）。
- `dirty` 固定传 `false`：关闭请求（也可能来自窗口外）与换页都由模型的 `leaving`、`close()` 判断并问一次，窗口自带的放弃确认再问会重复。
- 未保存保护：模型的 `leaving` 不为空时弹 nb-ui `AlertDialog`“放弃未保存的更改？”（“放弃”“继续编辑”，`neutral` 色调）。确认框里按 `Esc` 等于“继续编辑”。“继续编辑”关闭完成（`closed`）后焦点回到弹出之前的元素；“放弃”交回 `confirmLeave()`，焦点按动作去：换范围的回范围，点层警告打开设置文件的进文本框（视图已按出错位置放好光标时不动），其余到目录的当前项，正在搜索时是搜索框。
- “全部还原”：先弹确认，写出要还原的是哪几项；确认后删掉这一页在当前范围里写过的键。
- 滚到一处（模型的 `spotlight`：搜索命中、打开命令指定的分区、“《书名》用 X”）：把那一行滚到中间，亮一下再褪去（2.4 秒）。插件的页面可能晚到，先滚到它的分区，那一行画出来时再滚过去；用户自己动了滚轮或按了页面就不再等。
- 打开时焦点在目录的当前项；窗口已开着时再执行打开命令（模型的 `focusRequest` 加一），焦点回到那里。
- `Mod+F` 聚焦搜索框（监听挂在 FloatingWindow 面板上；按平台与物理键判断；输入法组字时、焦点在设置文件的文本框里时不拦）。
- 拖动调整尺寸：松开时把新的宽、高交给模型记住。
- 层的警告：当前范围那一层文件无效时，标题区右侧是按钮“设置文件格式有误 打开 →”；点它交给模型的 `openFile(layer, position)`：先过未保存确认，再切到设置文件视图并把光标放到出错处（没有位置时只打开）。在设置文件视图里警告改写成文字“第 N 行第 M 列：原因，改好后保存”；视图保存被拒时经窗口通道（`page-chrome.ts` 的 `claimNote`）登记“未保存：…”，盖过前一句，改了文本就撤掉。连不上时是不可点的文字。层恢复后自动消失。
- 标题区通道：窗口 `provide` 一份通道（`ui/settings/page-chrome.ts`，不是公开接口）：右侧操作挂载点、当前这一层能不能写、标题替换。页面登记了标题替换时（`SettingsPageList` 打开一项），标题区换成“‹ 上一级”与页面给的标题，同页别的分区收起、不卸载。页面卸载时撤销登记，换范围时页面不重建、标题替换保留。

文字选择：目录不可选，标题与说明可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
import type {SettingsWindow} from "../settings-window";

type Props = {
    /** 窗口模型；必填。 */
    window: SettingsWindow;
};
```

没有 emits、slots、expose；attrs 落在 FloatingWindow 的面板上。正文根带 `data-settings-window`，右边的区域带 `data-settings-place`（页的 id），进到页里的整块分区时另带 `data-settings-inside`；整页共用的说明带 `data-settings-place-notice`，它的按钮带 `data-settings-to-everywhere` 或 `data-settings-to-book`；两个确认框带 `data-settings-leave`、`data-settings-reset-confirm`。左栏、标题区与分区各自的标记见它们的文档。

## 状态

- 关闭：不渲染面板（Dialog 关着）；模型的尺寸记录在第一次打开时才读。
- 没有任何分区：右边一句“没有可以显示的设置”。
- 加载、失败：page 分区的交付与加载见 [`SettingsPageFrame`](SettingsPageFrame.md)；list 分区总是可用。

状态之间的过渡（[设计语言](../../../../../../nb-ui/docs/design-language.md#状态切换总表)）：

- **换页**：左栏当前项的底从旧的一项滑到新的一项；内容淡入，并从那个方向挪进来约 8px。旧内容立刻让位。按住方向键连着换时都从此刻的样子接着走。
- **换范围**：内容跟着范围左右挪进来，滚到哪里就还在哪里。
- **减弱动效**：没有位移，内容仍淡入。

## 隐藏通道理由

- `env:portal`：Dialog 把面板传送到 `body`（产品）或宿主提供的传送目标（Lab 的画布），脱离页面根的裁剪与层叠；目标找不到时 Dialog 回退到 `body`。
- `state:inject`：窗口 `provide` 标题区通道给页面里的 `SettingsPageActions` 与 `SettingsPageList`；页面不该为标题区的挂载点与“这一层能不能写”各接一条线。经 `useText()` 取宿主注入的翻译端口，窗口自己的固定文字在 `nbook.settings` 的目录里（`window.*` 键）；没有宿主注入时只显示键名，所以测试与 Lab 场景要注入登记了这份目录的宿主引擎端口（Lab 的局部宿主给 `host.text`）。
- `state:local`：焦点、滚动、窄不窄与两个确认框的开合，窗口的状态都在模型里。
