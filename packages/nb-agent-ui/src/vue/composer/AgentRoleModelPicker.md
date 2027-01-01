---
标签: [env:portal, env:global, env:timer, state:local, state:inject]
别名: ["模型与角色选择", "Role Model Picker"]
---

# AgentRoleModelPicker

输入框工具栏里选模型的按钮加浮层，宿主给了模型角色时用它（没有时用 [`AgentModelPicker`](AgentModelPicker.md)）。先按用途选角色，要具体模型再去全部模型；思考档在底部。受控零件，选中后只发事件，由输入框转成 `model.set`、`model.star`、`thinking.set`。

## 布局与交互

- 触发器：一行文字，“角色图标 选的是谁 · 服务商图标 实际用的模型”用次要色、放不下时先省略模型、角色名最多留 8 个字，一道细线之后是档位、不省略：[`AgentThinkingMark`](AgentThinkingMark.md) 加档名，与下面滑杆的主星同一颗，明确选的用星色（`--sky-text`，日冕样式用 `--sky-text-eclipse`）、跟随来的用次要色，全文在悬停。角色列表里每个角色自带的档也用这颗星。选的就是模型时不重复写模型。跟随默认时写默认那个角色。
- 浮层：380 宽、504 高，与 `anchor`（输入框）按 `align`（缺省右缘对齐）向上弹；输入框更窄时跟着收窄，不窄于 300；上下放不下 504 时按放得下的高。外框的宽高只在打开时定，切页、搜索、换模型、调思考、思考块收起都不改它。底是实底，不带背景模糊：思考的动画每帧重画，模糊会让它掉帧。
- 顶栏一行：“按角色”“全部模型”（`ViewSwitch`），右边挨着“搜索”与“管理”（`canManage` 时才有，发出 `manage` 并关浮层）；浮层窄于 340 时这两个只留图标，名字在悬停与读屏里。`canManageExternal` 为真时“管理”点开是一个两项的小菜单（“管理模型…”与“管理外部 Agent…”，后者发出 `manage-external`），上下键在两项间走，Esc 先收它；它是实底、画在列表上面，不透出下面的行。点搜索，或在浮层里直接打字，顶栏原地换成输入框；搜的是全部模型，按显示名、服务商名与 key。
- 按角色页（缺省）：“按用途选角色”与“专门用途”两组。每行是图标、名字、绑定的模型与默认档，第二行一句用途。未单独选模型的非主力角色（`followingMain: true`）在行尾以次要色写“跟主力”及主力当前模型名与思考档，不标红；与内置用途重名时按宿主给的 `tag` 标出“内置”/“自建”（`data-model-picker-role-tag`）。没有单独的“跟随默认”：默认的那个角色带“默认”，选它就是回到跟随（发出空串）。换到别处之后，第一行右边出现“用回默认”。没绑定模型的角色仍能选，绑好就能用。选角色不关浮层。
- 全部模型页：
  - 最前面是“常用与最近”，标过星的在前、最近用过的在后，最多 4 个。打开时定下来：开着的时候标星只变星，行不增减，下次打开再重排。
  - 下面按服务商分组，每行见 [`AgentModelRow`](AgentModelRow.md)。用不了的留在原位、写明原因、不能选：整家用不了的原因写在组头，单个模型的写在行里。
  - 多于 8 个的组先出 6 个（当前模型不在前面时出它附近的），下面是“展开全部 N 个”；几百行一次画完会卡。组头点了收起、展开。搜索时只画命中的，命中的组一律展开。
  - 有一组的 `origin` 是 `external` 时，按来路分两块：“自己接的服务商”与“外部 Agent · 本机程序”，各有一行段头；没有外部的组时只有一块、不写段头。
  - 大段（“常用与最近”与两种来路）的段头整条能点，点了收起、再点展开，写着段里有几个模型；底下各组自己的收起状态留着。缺省全开，下次打开浮层又是全开。搜索时命中的一律画出来、点段头与组头不改收起状态，清空后回到原样。
  - 组带 `notice` 时不列模型，改写那句话与至多一个动作（去登录、重试获取）；点动作发 `group-act`，浮层不关，宿主改了数据这里跟着变。组里没有模型时靠它留在原位，按组名也搜得到。
  - 模型带 `locked`（宿主说明换不过去的原因）时灰掉、不能选，原因用次要色写在行尾：它不是出错。全部角色都带 `locked` 时，角色页同样灰掉，浮层直接开在全部模型。
  - 选模型关浮层。
- 思考（[`AgentThinkingSky`](AgentThinkingSky.md)）在底部，两页共用：
  - 不支持思考的模型整块不画，地方让给列表；只会固定思考的写一行“当前模型固定开启深度思考”。
  - 选了立刻显示，停 200 毫秒才发一次 `select-thinking`，连着拨只发最后一档；写出去之后最多等 1.5 秒宿主回写，写失败时控件放手回到宿主的值。换角色、换模型或卸载时先把没发的发出去；点“还原”则取消它。
  - 右侧一格：跟随着时写“跟随主力”，自己改过后换成“还原”，点了发 `reset-thinking`。档位是未验证的梯级时后面有问号。
- 只管选模型：选了要先问一句的模型，照样发 `select-model` 并关上，确认由输入框上方的 [`AgentModelHandoff`](AgentModelHandoff.md) 接着做。浮层打开时发 `open`。expose 有 `openPicker(search?, at?)`、`reopen()`（回到关上时的那一页）与 `focusTrigger()`。
- 底部没有分隔线：列表的下沿化进思考的星空里。高、极高、Max 时星辉收在滑杆底座与四缘的窄边，列表的字底下几乎是素的，外框与选中行跟着染一点（`data-sky-mood`）；更低的档浮层是素的。
- 键盘：搜索框、段头、组头、行在同一条上下键序列里，Home、End 到首末；左右键在一行与它的星之间来回。当前行带 `aria-current`。Esc 先收起搜索，再关浮层、焦点回到触发器。点外面、焦点离开、`disabled` 变真时关闭。
- 钩子：`data-model-picker`（触发器）、`-panel`、`-pages`、`-page-plate`、`-view`、`-search-open`、`-search`、`-search-close`、`-search-clear`、`-role`、`-default`（用回默认）、`-handy`（常用一段）、`-model`、`-star`、`-show-all`、`-effort`（底部那一块，值是思考能力的种类）、`-thinking`、`-effort-note`、`-reset`、`-manage`、`-manage-menu`、`-manage-models`、`-manage-external`、`-realm`（来路，值是 `provider`、`external` 或 `all`）、`-realm-head`（段头，值另有 `handy`）、`-notice`、`-group-act`；组带 `data-group`，组头带 `data-group-head`。

## 状态

- **模型故障原位联动**（`faultTone` 为 `"warning"` 或 `"danger"`）：触发器左侧呈现 `6px` 语义状态小圆点（`data-model-picker-fault-dot`）并叠上极柔和的同语调淡描边与微染底（`data-fault-tone`），引导用户在当前模型不可用时直接点开切换可用模型；故障消除（`faultTone` 回到 `null`）后立即归回纯净态，触发器外框高度 `0px` 不变。
- **页签与主体切换动效**：在浮层已打开的状态下切换“按角色 ↔ 全部模型”时，顶栏浮纸选中片以 `transform` 与 `width` 沿未缩放布局盒平滑滑移（消费 `--motion-move` 与 `--ease-layout`，页签按钮自身位置与字重零挪位），列表主体以轻柔淡入配 6px 方向微移衔接（`playContentEnter`，消费 `--motion-base` 与 `--ease-layout`）；浮层外框宽高保持 0px 零跳变，首次打开不播切页滑移，系统开启 `prefers-reduced-motion: reduce` 时关闭位移直接切换。

## 数据

属性见组件头部。`models` 里 key 为空串的一项表示“能跟随默认”，有它才有“用回默认”。

- `effort`（`ComposerEffortView`）不给时按 `thinkingLevels`（含 `off` 表示能关）与 `thinking` 推出。
- `groups` 不给时按每个模型的 `group` 名分组；给了时模型行只带 `groupId`，同名的两家分得开。
- `handy` 不给时没有星，也没有“常用与最近”；标星与最近用过由宿主存。
- `thinkingStyle` 是思考背后的动画样式，缺省 `armillary`。
- `align` 是浮层相对锚点的水平对齐方式（`"start" | "center" | "end"`），缺省 `"end"`；嵌入工具栏偏左位置（如行内轻舱）时可传 `"start"`。
- `thinkingLush` 让高、极高、Max 的星辉漫过整张浮层（`data-sky-lush`），外框与选中行也染得更浓；缺省关着。
- 图标在视图里只是键（`ComposerIcon`），由宿主经 `provideAgentView` 的 `renderers.icons` 在渲染时解析。
- `openPicker(search?, page?)`：`/model 参数` 用它打开，参数填进搜索。

## 隐藏通道理由

- `env:portal`：浮层经 `AnchoredPopover` 传送到 `body`，否则被消息流与输入框的裁剪挡住。
- `env:global`：开着时在 `document` 上听按下，点外面关闭；关上就撤掉。
- `env:timer`：选档停 200 毫秒才写、写出去最多等 1.5 秒；卸载时清掉。
- `state:local`：开关、当前页、搜索词、浮层宽度是纯界面状态。
- `state:inject`：翻译端口，同视图里的其它零件。
