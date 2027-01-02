# 设定场景分屏卡顿与切换闪动查因报告

> **范围与口径**：只量测、只查因，未修改任何产品源码，未运行测试或构建。实机环境为当前工作区 `w76-scenes-audit` 独立开发服务（`127.0.0.1:5314` / RPC `5315` / 后端 `5316`），视口 `1440×900`，样本书《星瑕》，不接真实模型。闪动逐帧截图存放在 [`artifacts/perf-canon/`](artifacts/perf-canon/)（共 10 张 WebP，单张 7.9–55 KB）。

---

## 给不看代码的作者：卡在哪、闪的是什么、为什么

你在设定里感觉“分屏很卡、切换会闪”，不是电脑慢，也不是你的错觉——是界面底下有五件非常具体的事在拖后腿：

1. **每次切条目或切场景，页面其实都被“拆了重盖”**：你以为切去「星瑾」再切回「星瑕」、或者切去「写作」再切回「设定」，只是把原来的页面藏在后面；实际上软件把刚才那整页设定**彻底销毁**了。切回来时要从零重新搭一遍整页（包括星瑕的 8 张模块卡），主线程直接卡住半秒多。
2. **切场景看到的近一秒纯白屏，有两层原因**：第一次进设定时，软件现去加载页面代码，等待期间没画骨架屏，只留了一整块白纸；第二次以后本来已经加载过了，但切景动画先把整块画面设成完全透明并暂停在第一帧，正好撞上页面“拆了重盖”卡死半秒，结果半秒卡顿直接变成半秒纯白屏。
3. **打开新条目时标签先闪成「条目」、正文连闪两次「读取中…」**：点开「星瑾」时，软件在拿到详细数据之前不知道她叫什么，就先把标签临时写成通用的「条目」；等拿到名字以后，页头先弹出来，底下 4 张卡片才各自开始去要数据，于是又闪一轮「读取中…」。
4. **星瑕里切「全部 / 关系 / 数值 / 文字」会闪出大片空白**：切换动画规定必须等旧内容彻底淡出、把下半屏清空以后，才开始画新内容；切回「全部模块」时要现搭 8 张卡，下半屏就会白白空出半秒。
5. **分屏卡顿和拖宽掉帧，是“470 毫秒慢慢挤 + 每一像素全页重排”**：开、关分屏时左侧星瑕其实**没有**重挂，但布局引擎花将近半秒逐帧改变它的宽度，拖分隔线时也是一像素一像素把左右两页的页头、模块栏、两栏/单栏网格和「更多 N」菜单反复折来折去，导致拖宽时画面跌到每秒只剩 **7 帧**（对照组简单页面是 31 帧）。另外，右侧抽屉改完一个数字点保存时，软件把全书几十份数据全部重读了一遍，所以存一个年龄都要卡住近两秒。

---

## 一、测量环境、对照页与开发态 vs 正式版说明

### 1.1 宿主机负载与对照组（为什么只看差值和比例）

实测期间宿主机同时运行着多路并行任务，系统负载偏高（`loadavg` 1 分钟均值在 `11.5–31.9` 之间波动）。因此**不以绝对毫秒作为独立结论**，而是记录每组前后负载，并与同机、更高负载下的**轻量对照页**（写作场景「欢迎页」拖分隔线、设定场景「图鉴墙」热切与拖分隔线）按**差值与比例**下结论：

| 对照项（1440×900） | 测前 / 测后 loadavg (1m,5m,15m) | 稳定耗时 中位 / 最差 | 最长单帧 中位 / 最差 | 拖宽 FPS 中位（最差） | Trace 关键项（单次代表采样） |
|---|---:|---:|---:|---:|---|
| **对照 A：写作 → 设定（停在图鉴墙，无条目页）×5** | `29.52` → `29.85` | `870ms` / `2,567ms` | `483.4ms` / `716.7ms` | — | Script `402ms` / Style `361ms` / Layout `40ms`(11 次) |
| **对照 B：欢迎页拖侧栏分隔线 3 秒**（`rep 0` 实移 `1163→1090→1231`） | `29.85` → `31.88` | — | `216.8ms`（5 轮中位 `166.7ms`） | **`31.0 FPS`**（5 轮中位 `31.0`） | Script `661ms` / Style `233ms`(128 次) / Layout `0ms` |
| **对照 C：图鉴墙拖侧栏分隔线 3 秒 ×5** | `31.81` → `30.38` | — | `199.9ms` / `416.7ms` | **`30.7 FPS`**（最差 `16.2`） | Script `833ms` / Style `367ms`(152 次) / Layout `0ms` |
| **实验：星瑕 + 星瑾左右分屏拖宽 3 秒 ×5** | **`18.03` → `19.99`（负载更低！）** | — | **`500.0ms` / `1,249.9ms`** | **`7.0 FPS`**（最差 **`5.4`**） | Script **`2,281ms`** / Style **`1,746ms`**(129 次) / Layout **`264ms`(283 次)** |
| **实验：星瑕 + 第 1 章左右分屏拖宽 3 秒 ×5** | **`11.53` → `16.28`（负载低一半！）** | — | **`633.3ms` / `983.3ms`** | **`7.6 FPS`**（最差 **`4.8`**） | — |

**比例结论（消除机器负载后）**：
- 即使实验组机器负载**比对照组低 40%–60%**，双条目分屏拖宽帧率仍跌至对照页的 **22.6%**（`7.0` vs `31.0 FPS`，慢 **4.4 倍**），主线程 Style Recalc 耗时暴涨 **7.5 倍**（`1,746ms` vs `233ms`），Layout 从几乎 0 次暴涨到 **283 次**。
- 这证明卡顿与闪动是**产品架构与渲染热路径的确定性问题**，不是宿主机负载偶发。

### 1.2 开发服务（Vite Dev）与正式构建的差异判断

- **仅开发服务显著放大的部分**：首次打开页面需拉取约 `1,847` 个未打包 ESM 模块；首次冷开星瑕耗时 `10,323ms`、首次冷切设定耗时 `1,506ms`，其中大部分是 Vite 按需转译 `EntryPageHost.vue`、16 个内置标签视图与 TipTap/ProseMirror 模块。正式构建打包成 chunk 后，网络与转译耗时将大幅下降（预计缩至几十到数百毫秒）。
- **正式构建依然 100% 存在的核心问题**（因为发生在模块已热缓存之后，纯属 Vue 组件挂载、样式重算、布局回流与 RPC 瀑布）：
  1. 分屏拖宽 `7 FPS`、每帧全页 StyleRecalc + 283 次 Layout + `@container` 频繁折行；
  2. 开/关分屏的 470ms CSS `width` 过渡与逐帧重排；
  3. 换条目与热切场景时 `EditorGroup` 卸载重挂 `EntryPageHost`（单帧冻结 350–883ms）与 `useSceneTransition` 暂停首帧导致的半秒白屏；
  4. 首次打开任意新条目时标签名先闪「条目」、画布先闪「读取中…」再二段闪模块卡「读取中…」；
  5. 条目内切分页 `mode="out-in"` 造成的整块空白空洞与 `alignPanel` 强制同步回流；
  6. 抽屉改完一个字段后 300ms 预览防抖锁死保存 + 保存触发 32 次全量世界重读。

---

## 二、全量实测数据汇总（5 组动作，均重复 5 次）

| 组别 | 动作（1440×900，《星瑕》） | 负载 (1m 前→后) | 稳定耗时 中位 / 最差 | 最长单帧 中位 / 最差 | >50ms 帧数 中位 / 最差 | 主线程主要消耗（代表轮 CDP Trace） | 视觉异常 / 挂载观测 |
|---|---|---:|---:|---:|---:|---|---|
| **组 1** | 图鉴墙点开星瑕（含第 1 次冷开）×5 | `17.6→16.8` | `899ms` / `10,323ms`（热 4 轮中位 `846ms`） | `750.0ms` / `883.3ms` | `1` / `47`（热 `1–2`） | 冷开：Script `1831` / GC `1837` / Paint `1106` / Style `929` | 冷开闪「条目」+ 纯白 + 读取中；每次均 `1/0` 全量挂载 |
| **组 1** | 图鉴墙首次点开星瑾（组件已热，数据冷）×1 | `17.6→16.8` | `1,378ms` | `350.0ms` | `6` | Script `651` / Style `475`(66 次) / Paint `224` / GC `151` | **闪「条目」标签** + 「读取中…」+ 4 卡二段「读取中…」 |
| **组 1** | 星瑕 → 星瑾（标签切换）×5 | `17.6→16.8` | `492ms` / `514ms` | `350.0ms` / `400.0ms` | `1` / `2` | Script `416` / Style `126`(43 次) / Paint `92` / Layout `35`(20 次) | 每次均 **`1/1` 销毁重挂** `EntryPageHost` |
| **组 1** | 星瑾 → 星瑕（标签切换，8 模块）×5 | `17.6→16.8` | `882ms` / `1,141ms` | `666.7ms` / `883.4ms` | `1` / `2` | Script `554` / GC `191` / Style `169`(46 次) / Layout `75`(24 次) | 每次均 **`1/1` 销毁重挂** `EntryPageHost` + 8 张 `ModuleCard` |
| **组 2** | 星瑕内切分页：全部 → 关系 ×5 | `16.8→15.9` | `427ms` / `772ms` | `116.7ms` / `216.7ms` | `1` / `4` | Script `539` / GC `392` / Paint `202` / Style `176`(44 次) | `mode="out-in"` 闪出空阅读白卡（~100ms） |
| **组 2** | 星瑕内切分页：关系 → 数值 ×5 | `16.8→15.9` | `332ms` / `394ms` | `66.7ms` / `116.7ms` | `1` / `2` | Script `161` / Paint `98` / Style `50`(41 次) | `mode="out-in"` 先清空再进场 |
| **组 2** | 星瑕内切分页：数值 → 文字 ×5 | `16.8→15.9` | `362ms` / `561ms` | `50.0ms` / `150.0ms` | `0` / `3` | Script `212` / Style `75`(44 次) / Paint `66` | `mode="out-in"` 先清空再进场 |
| **组 2** | 星瑕内切分页：文字 → 全部 ×5 | `16.8→15.9` | **`601ms` / `1,180ms`** | **`200.0ms` / `600.0ms`** | `1` / `7` | Script **`595`** / Paint `117` / Style `68`(51 次) / Layout `60`(13 次) | **下半屏整块空白 ~540ms**（淡出后同步重挂 8 张 `ModuleCard`） |
| **组 3** | 开右分屏（星瑕 \| 星瑾）×5 | `18.0→20.0` | **`5,290ms` / `7,546ms`** | **`1,300.0ms` / `1,666.6ms`** | **`12` / `28`** | Script **`4,840`** / Style **`2,671`**(162 次) / GC `1,596` / Paint `1,262` / Layout `190`(165 次) | **左星瑕未重挂**（`leftPreserved=true` 5/5，`mounts=1/0`）；拖拽激活星瑾时底面闪白；470ms 过渡逐帧挤压左页 |
| **组 3** | 拖分屏宽度 3 秒（星瑕 \| 星瑾）×5 | `18.0→20.0` | **中位 `7.0 FPS`**（最差 `5.4`） | **`500.0ms` / `1,249.9ms`** | **`15` / `17`** | Script **`2,281`** / Style **`1,746`**(129 次) / Paint `993`(269 次) / GC `477` / Layout **`264`(283 次)** | **拖宽中 0 次写布局存储**（仅松手写 1 次）；两侧 `@container` 反复翻折 |
| **组 3** | 关右分屏（星瑕 \| 星瑾）×5 | `18.0→20.0` | `930ms` / `2,043ms` | `450.0ms` / `1,187.7ms` | `3` / `5` | Script `1,572` / Paint `666` / Style `304`(36 次) / Layout `100`(48 次) | 左星瑕未重挂（`0/1`）；470ms 过渡中途右侧露 ~400px 空白带并逐帧重排 |
| **组 3** | 开右分屏（星瑕 \| 第 1 章正文）×5 | `11.5→16.3` | **`10,602ms` / `13,141ms`** | **`2,016.5ms` / `2,549.9ms`** | **`27` / `39`** | 同上叠加 TipTap 编辑器重排与实时拖拽预览 | 左星瑕未重挂（`leftPreserved=true` 5/5）；首帧卡死 >2 秒 |
| **组 3** | 拖分屏宽度 3 秒（星瑕 \| 第 1 章）×5 | `11.5→16.3` | **中位 `7.6 FPS`**（最差 `4.8`） | **`633.3ms` / `983.3ms`** | **`16` / `19`** | 左页 `@container` + 右页 ProseMirror 逐帧折行 | **拖宽中 0 次写布局存储**（松手写 1 次）；左宽实测在 `448–720px` 间阶梯跳动 |
| **组 3** | 关右分屏（星瑕 \| 第 1 章）×5 | `11.5→16.3` | `849ms` / `1,168ms` | `466.6ms` / `649.9ms` | `3` / `3` | 470ms `width` 过渡逐帧重排左星瑕 | 左星瑕未重挂（`leftPreserved=true` 5/5） |
| **组 4** | 开右侧编辑抽屉（年龄）×5 | `20.0→17.4` | `584ms` / `1,176ms` | `150.0ms` / `183.4ms` | `1` / `6` | Script `185` / Paint `147`(61 次) / Style `51`(35 次) | 抽屉浮层滑出 + 发起 `origins` 读取 |
| **组 4** | 关右侧编辑抽屉 ×5 | `20.0→17.4` | `560ms` / `839ms` | `83.2ms` / `133.3ms` | `2` / `10` | Paint `111`(69 次) / Script `82` / Style `54`(41 次) | 相对轻，偶发超 50ms 帧 |
| **组 4** | 编辑抽屉改值并保存一次 ×5 | `20.0→17.4` | 预览解锁 **`896ms`**；点击保存 **`1,994ms` / `2,707ms`** | **`816.7ms` / `1,366.6ms`** | **`7` / `11`** | GC **`4,771`**(337 次) / Style **`1,168`**(72 次) / Script `321` / Paint `168` | 仅改 1 个短字段却触发 **32–33 次 WebSocket RPC** 全量重读 |
| **组 5** | 写作 → 设定（第 1 次冷切）×1 | `18.7→17.6` | **`1,506ms`** | `500.0ms` | `8` | Style `598`(56 次) / Script `375` / GC `265` / Layout `238`(61 次) | **主画布纯白 ~960ms** + 左栏「正在加载视图」 |
| **组 5** | 写作 → 设定（第 2 次起热切，停在星瑕）×5 | `15.9→14.7` | **`691ms` / `1,049ms`** | **`533.3ms` / `833.4ms`** | `1` / `3` | Script `381` / Style `179`(66 次) / Paint `105`(103 次) / GC `98` | 每次均 `1/0` 重挂星瑕，**叠加 `opacity:0` 锁屏，闪纯白 ~500ms** |

---

## 三、逐项根因分析（按影响从大到小）

### 根因 1（最严重）：分屏拖宽 7 FPS 与开/关分屏 470ms 逐帧重排风暴【已确认】

- **症状与帧证据**：
  - 拖分屏分隔线 3 秒：星瑕 \| 星瑾仅 **7.0 FPS**（最差 5.4 FPS，单帧最长 1,250ms），星瑕 \| 第 1 章仅 **7.6 FPS**（最差 4.8 FPS），相比欢迎页对照组 `31.0 FPS` 慢 **4.4 倍**；3 秒内触发 **283 次 Layout、129 次 StyleRecalc（1,746ms）**。
  - 开右分屏：星瑕 \| 星瑾中位 `5,290ms`（单帧 `1,300ms`），星瑕 \| 第 1 章中位 `10,602ms`（单帧 `2,017ms`）；关分屏中位 `849–930ms`（单帧 `450–467ms`）。
  - 帧图：[`09-split-drag-reflow-breakpoints.webp`](artifacts/perf-canon/09-split-drag-reflow-breakpoints.webp)（拖宽中两侧页头、模块栏、双栏卡片同时折行）、[`10-split-close-halfwidth-470ms.webp`](artifacts/perf-canon/10-split-close-halfwidth-470ms.webp)（关分屏 470ms 过渡中途右侧露 ~400px 空白）、[`08-split-open-blank-during-drag.webp`](artifacts/perf-canon/08-split-open-blank-during-drag.webp)（拖非活动标签分屏时底面闪白）。
- **逐条核查结论**：
  1. **左侧另一半有没有重新挂载？→ 已排除**。5/5 轮 `leftPreserved = true`，`entryPageMounts/Unmounts` 分别为 `1/0`（开）与 `0/1`（关）。新增的那 1 次挂载是被拖到右边的星瑾（见根因 2：非活动页此前被卸载了）。
  2. **拖宽时有没有每一下都写布局存储？→ 已排除**。WebSocket 拦截实证：5 轮星瑾拖宽与 5 轮第 1 章拖宽，拖动期间 `layout` 存储写入均为 **0 次**，仅松手 `pointerup` 后经 `onGestureCommit` 写 **1 次**。
  3. **为什么拖宽和开/关分屏还是这么卡？→ 代码链路已确认**：
     - **链路 A（拖宽每帧全链路响应 + 整页重排）**：`useSashGesture.ts` 每帧 `flush()` 调 `NestedGrid.vue:536` `onPreview` → 更新 `preview.value` 并 emit `gesture-update` → `WorkbenchSurface.vue:179` `onGesturePreview` 更新 `preview.value` 并重算全树 `cards`（`layoutCardEdges`，`WorkbenchSurface.vue:397`）→ emit `preview` → `WorkbenchShell.vue:2334` 调 `layout.actions.acceptPreview(sizes)` → `layout-doc-store.ts:392` 重算 `visibleTabs`。与此同时，`NestedGrid` 直接把新 `left/width` 写进 DOM，导致**两侧 `EntryPageHost` 在每一帧都被真实改宽**：
       - 反复跨越 3 组 CSS `@container` 断点：`EntryPage.vue:627`（`max-width: 760px` 页头重组）、`EntryPage.vue:649`（`max-width: 560px` 藏书票缩小）、`EntryRail.vue:105`（`max-width: 560px` 轻轨换两行）、`EntryPageHost.vue:2203`（`@min-[50rem]` 全部模块 2 栏 ↔ 1 栏整页重构）；
       - 触发 4 组 `ResizeObserver` 级联：`EntryPage.vue:237` `measure()`、`EntryRail.vue:67` 内 `Tabs` 的 `useTabsAdapt.ts:39-47`（**同步遍历每个 `[data-measure-tab]` 调 `getComputedStyle()` + `getBoundingClientRect()` 强制同步回流！**）、`EditorGroupHead.vue:166` / `use-tab-row.ts:132`、`OverlayScrollbar.vue:32-33`（当前分支尚未合入事项 235 `SG3` 的相等性守卫，每次回调都新建 `metrics`/`box` 对象触发重画）。
     - **链路 B（开/关分屏 470ms CSS `width` 过渡逐帧挤压）**：`packages/nb-layout/src/grid-motion.ts:85-94` `followingLeaves()` 将开/关分屏前后都有尺寸的左侧编辑组放进 `following` 集合；`useContentLayer.ts:189` 据此给内层写 `width: 100%; height: 100%`；同时 `NestedGrid.vue:936-939` 对 `.nb-grid-frame[data-moving]` 和 `.nb-grid-content[data-moving]` 施加 **`470ms` 的 `left / top / width / height` CSS 过渡**（且 `useGridMotion.ts:260` 强制读 `offsetWidth` 启动过渡）。结果开/关分屏后整整 470ms 内，浏览器每帧都在给 1,000+ 节点的 `EntryPageHost` 做宽度补间和 `@container` 重排。
- **改的方向、影响面与风险**：
  - **方向 1（高收益、低风险）**：合并事项 235 `perf-b` 中的 `OverlayScrollbar` 修复（`9445554a61`）；同时让 `useTabsAdapt.ts` 在拖动期间/宽度未跨阈值时缓存各标签自然宽（标签文案没变时不需要每帧重扫所有 `[data-measure-tab]` 调 `getComputedStyle` + `getBoundingClientRect`）。
  - **方向 2（最高收益、中风险）**：审视分屏开/关与拖宽的呈现策略——① 开/关分屏（涉及重内容编辑组）是否像切景一样走 `keptSize`/裁切或缩短/取消 470ms 逐帧改宽过渡（避免左页 470ms 内逐帧重排 20+ 次）；② 拖分屏分隔线时，对 `WorkbenchSurface` 的 `preview` 下发做降频或将重内容容器（`EntryPage`）加 `contain: layout style` / 拆分 `@container` 频率，或提供分隔线跟手幽灵线（仅松手一次重排，或低帧重排阈值）。
  - **影响面**：改 `nb-layout`（`NestedGrid`/`followingLeaves`）与 `nb-ui`（`useTabsAdapt`/`OverlayScrollbar`）会**同时惠及写作场景与 IDE 模式**的所有分屏与面板拖宽；若仅在 `EntryPage` 内部加样式隔离/减少断点抖动则只影响设定页。
  - **风险**：`useTabsAdapt` 缓存自然宽与 `OverlayScrollbar` 去重为**低风险**；改动 `NestedGrid` 的 `followingLeaves` 动画合同会改变布局测试期望（`nb-layout` 有较严的 motion 合同测试），属**中风险**，需先对齐 `docs/specs/ui/nested-grid.md`。

---

### 根因 2（极严重）：非活动页面标签被彻底卸载重挂 + `useSceneTransition` 暂停首帧放大成半秒白屏【已确认】

- **症状与帧证据**：
  - 星瑾 ↔ 星瑕每次标签切换均触发 `1/1` 完整卸载与重挂，切回星瑕中位 **`882ms`**（最差 `1,141ms`）、**单帧冻结 `666.7ms`**（最差 `883.4ms`），其中 JS 同步挂载 `554ms` + StyleRecalc `169ms`。
  - 写作 → 设定**热切**（第 2 次起）：每次依然 `1/0` 重挂星瑕，中位 **`691ms`**（最差 `1,049ms`）、**单帧冻结 `533.3ms`**（最差 `833.4ms`），且整块左侧栏与主画布呈现 **~500ms 纯白屏**（[`02-scene-switch-warm-opacity0-blank.webp`](artifacts/perf-canon/02-scene-switch-warm-opacity0-blank.webp)）。
  - 拖动非活动标签（星瑾）向右分屏时，因星瑾此前已卸载，落位瞬间同步挂载 `EntryPageHost`，与 live-drag 动画撞在一起导致 `1,300ms` 单帧卡死。
- **代码位置与机理**：
  1. **`packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue:82-84, 211, 362`**：
     - 文件标签（`controls`，L264）读的是 `tab.value` + `mounted.value`，切换标签或切场景时由 `NestedGrid` 的 `PARKED_STYLE`（`content-visibility: hidden` + `inert`）停放保活，**绝不卸载**；
     - 但页面标签（`pageId`，L211）读的是 `activeTab.value`（`current.value ? tab.value : null`），模板 L362 写死 `<div v-if="pageId !== null">`。
     - 只要标签不是所在组的当前活动标签（换条目、切去写作场景、甚至拖拽途中切换活动态），`current` 立即变 `false` → `pageId` 变 `null` → **Vue 直接销毁整棵 `EntryPageHost.vue`（2,578 行、20+ watcher、10+ `useWorldRead`/`useWorldList`、8 张 `ModuleCard`）**！切回来时全部从零重建。
     - 注：`packages/neuro-book/src/plugins/canon/web/entry-page.ts:5` 与 `world.ts:7` 的注释明确提到当初是故意靠“组件卸载释放读取”来实现“只重读前台可见的”，这正是历史架构债。
  2. **`packages/neuro-book/src/plugins/workbench/web/components/use-scene-transition.ts:273-286, 332-360`**：
     - 切景时，在 `nextTick` 里对侧栏与主区创建 `opacity: 0 → 1` 的 WAAPI 动画并**立刻 `pause()` 锁定在第 0 帧（完全透明）**，等下一帧 `requestAnimationFrame(beginPlayback)` 再 `play()`。
     - 当目标场景是页面标签（设定图鉴墙、星瑕条目页、编排、因果）时，同一次切景正好触发 `EditorGroup.vue:362` 的同步全量重挂，主线程被卡死 `480–833ms`，`rAF` 被推迟半秒才运行——**这段期间屏幕被动画强行锁死在 `opacity: 0`，用户看到的不是“渐显”，而是硬生生半秒纯白屏**！
- **改的方向、影响面与风险**：
  - **方向 1（治本）**：给页面标签引入与文件标签类似的**停放保活策略**（如最近活跃的 K 个页面标签，例如 4–6 个，改 `v-if` 为 `v-show` / 交给外层 `NestedGrid` 已有的 `PARKED_STYLE` `content-visibility: hidden` + `inert` 停放），同时把 `visible: boolean`（即 `current`）传给 `EditorPageContext`，让 `CanonWorld` 的读取层按 `visible` 暂停/恢复后台重读（`useKeptRead` 已在 `canon/web/use-reads.ts:117-129` 现成存在！）。
  - **方向 2（止血白屏）**：`useSceneTransition` 在目标主区未完成挂载或主线程预期重挂载时，不要把已绘制的旧画面立刻清成 `opacity: 0` 死等 `rAF`；结合方向 1 保活后，热切主线程耗时将从 `533ms` 骤降至接近纯合成切换（`<30ms`）。
  - **影响面**：改动 `EditorGroup.vue` 与 `EditorPageContext` 会影响**设定、因果、编排、图鉴墙及 IDE 模式里所有页面标签**（文件标签与写作正文不受影响，反而写作 ↔ 设定来回切都更快）。
  - **风险**：**中风险**。需要核对依赖“挂载即通知前台”的副作用（例如 `canon/web/entry-page.ts:185` 的 `onMounted(() => options.shown?.(arg))` 和 `onCommitReady` 登记，需改为监听 `context.visible`）；同时限制保活上限（LRU 4–6 个页面）以控制内存。

---

### 根因 3（高影响）：首次切场景与首次开条目的三段闪动（白屏 → 「条目」+「读取中…」 → 卡片「读取中…」）【已确认】

- **症状与帧证据**：
  1. **首次切「写作 → 设定」白屏 ~960ms**（总耗时 `1,506ms`）：[`01-scene-switch-cold-blank.webp`](artifacts/perf-canon/01-scene-switch-cold-blank.webp)（628ms 时左栏「正在加载视图」、右画布纯白）。
  2. **首次点开星瑕**：标签闪成 `[🔖 条目 ×]` + 主画布纯白（[`03-gallery-open-xingxia-cold-tiaomu-blank.webp`](artifacts/perf-canon/03-gallery-open-xingxia-cold-tiaomu-blank.webp)）。
  3. **首次点开星瑾**（`EntryPageHost` 已热缓存）：先闪 `[🔖 条目 ×]` + 纯文字「读取中…」（[`04-gallery-open-xingjin-tiaomu-loading.webp`](artifacts/perf-canon/04-gallery-open-xingjin-tiaomu-loading.webp)，488ms），随后页头弹出，但底下 4 张模块卡同时再闪一轮「读取中…」（[`05-gallery-open-xingjin-waterfall-cards.webp`](artifacts/perf-canon/05-gallery-open-xingjin-waterfall-cards.webp)，762ms）。
- **代码位置与机理**：
  1. **白屏为什么毫无反馈**：`packages/neuro-book/src/plugins/editor/web/pages.ts:28-36, 250` 的 `EditorPageLoading` 只渲染 `<span class="sr-only">正在加载页面</span>`（`delay: 0` 立即替换），视觉上是 **100% 纯空白**；而且首次开星瑕时 `canon/web/entry-page.ts:169` 的 `load()` 不仅 `import("./components/entry-page/EntryPageHost.vue")`，还 `Promise.all([..., options.prepare?.()])` 串行阻塞等待 16 个内置标签视图全部加载完才允许挂载。
  2. **标签名为什么先闪成「条目」**：
     - `packages/neuro-book/src/plugins/editor/web/tab-label.ts:29` → `editor/web/pages.ts:227-233` 按 `liveTitle → tab.title → declaration.title` 依次取值；
     - `canon/web/entry-page.ts:199` 的 `title(arg)` 读取内存表 `heads.get(arg)?.name ?? null`；
     - 而 `heads.set(id, head)` **只在 `EntryPageHost.vue:217-221` 挂载后、且 `chapters` + `entry` 两轮 RPC 全部返回时才调用 `props.onHead(...)`**；
     - 点开图鉴墙/目录树里的条目时（`canon/web/gallery-page.ts:72`、`OPEN_ENTRY_COMMAND`），图鉴与目录树**手里明明已经有条目的 `name` 和 `kind`**，却没有预先写入 `heads` 或作为初始 `tab.title` 传入，导致打开瞬间必然回退到 `canon/locales/zh-CN.json:249` 的静态宣言标题 **`"条目"`**（图标也先闪通用书签 `i-lucide-bookmark`）。
  3. **正文为什么连闪两轮「读取中…」**（三段 RPC 瀑布）：
     - 第 1 阶段：`EntryPageHost.vue:160` 读 `chapters`，在 `chaptersKnown` 为真之前，`entryRead`（L198）返回 `null` 不发请求；此时 `status`（L202-206）为 `"loading"`，`EntryPage.vue:305` 把整页画成一句 `<p>读取中…</p>`；
     - 第 2 阶段：`entry` 返回后页头与 4–8 张 `ModuleCard` 挂载，但每张 `ModuleCard.vue:63` **直到挂载后才各自发起 `useWorldRead("layout")`**，因此每张卡片又齐刷刷显示一遍 `读取中…`（`ModuleCard.vue:92`）。
- **改的方向、影响面与风险**：
  - **方向 1（极低成本消掉「条目」闪烁）**：`createEntryPage` 提供 `seedHead(id, head)` 或从目录缓存（`useEntryCatalog` / `EntriesPanel`）同步查已有条目名与种类；图鉴墙、目录树、搜索点开条目时预先写入，标签第一帧直接显示「星瑕 / 星瑾」与正确人物图标。
  - **方向 2（消除二段卡片闪）**：后台提供批量读/随 `entry` 一起下发概览 `layouts`（或前端在收到点击事件时立即并行预取 `entry` + 默认版式）；同时给 `EditorPageLoading` 增加延迟淡入的轻骨架（避免 150ms 内的闪烁，超过 150ms 给柔和纸感骨架）。
  - **影响面**：方向 1–2 主要在 `canon` 插件内部，**不动写作场景与 IDE 布局骨架**；`EditorPageLoading` 改进会统一惠及所有页面标签。
  - **风险**：**低风险**。

---

### 根因 4（中高影响）：星瑕内切换分页的 `mode="out-in"` 空白空洞与同步 8 卡重挂【已确认】

- **症状与帧证据**：
  - 从「文字」切回「全部模块」：中位 **`601ms`**（最差 `1,180ms`），最长单帧 **`200.0ms`**（最差 `600.0ms`），Scripting `595ms`，期间下半屏整块空白约 **540ms**（[`06-inner-tab-text-to-all-outin-blank.webp`](artifacts/perf-canon/06-inner-tab-text-to-all-outin-blank.webp)）。
  - 从「全部模块」切到「关系」：中位 `427ms`（最差 `772ms`），切页瞬间外层白卡已画出但内容全空（[`07-inner-tab-all-to-rel-outin-empty-card.webp`](artifacts/perf-canon/07-inner-tab-all-to-rel-outin-empty-card.webp)）。
- **代码位置与机理**：
  - `packages/neuro-book/src/plugins/canon/web/components/entry-page/EntryPage.vue:441-445`：
    ```html
    <Transition name="entry-page-tab" mode="out-in" @before-enter="alignPanel">
        <div :key="panelKey" data-tab-content>
            <slot />
        </div>
    </Transition>
    ```
  - 四个问题叠加：
    1. **`mode="out-in"` 强制清空期**：必须等旧分页播完退场动画并从 DOM 移除，才会开始挂载新分页——期间面板区域必然出现一段完全空白的帧；
    2. **`@before-enter="alignPanel"` 强制同步布局**（`EntryPage.vue:286-291`）：在清空后、进场前同步调用 `panel.getBoundingClientRect()` 和 `scroller.getBoundingClientRect()`，强迫浏览器在空面板状态下多排一次版；
    3. **`:key="panelKey"` 每次切出都销毁全部 8 张 `ModuleCard`**：切回「全部模块」时，Vue 必须在一帧内同步重建 8 个 `ModuleCard` + 8 个 `EntryText` + 全部内置视图标签（人物、技能、物品栏、关系、数值、知情、形象等），造成 200–600ms 单帧阻塞，直接把空白空洞拉长到半秒；
    4. **多层内嵌 `Transition` 叠撞**：`EntryPageHost.vue:2235, 2281, 2306` 内部还有 3 层 `<Transition name="nb-ui-switch" mode="out-in">`，外层换页与内层 `layout` 数据到达时动画串行叠加。
- **改的方向、影响面与风险**：
  - 去掉 `EntryPage.vue:441` 的 `mode="out-in"`（改为轻量原地淡入或直接切换，不清空占位）；对「全部模块」分支（`tab === ALL`）使用 `v-show` / `<KeepAlive>` 保留已挂载的 8 张 `ModuleCard`，切回时毫秒级恢复；`alignPanel` 仅在 `scroller.scrollTop > 0` 时执行，避免顶部未滚动时白做 `getBoundingClientRect()` 强制回流。
  - **影响面**：仅限 `EntryPage.vue` / `EntryPageHost.vue`，**零影响写作场景与 IDE 模式**。
  - **风险**：**低风险**。

---

### 根因 5（中高影响）：右侧编辑抽屉“300ms 预览锁 + 保存触发 32 次全量世界重读”【已确认】

- **症状与数据**：
  - 开抽屉中位 `584ms`（最长帧 `150ms`），关抽屉中位 `560ms`（最长帧 `83.2ms`）。
  - **改一个短字段（年龄 `17 → 18`）**：
    - 敲完字到保存按钮解锁：中位 **`896ms`**（最差 `925ms`）；
    - 点保存至抽屉关闭且页面更新：中位 **`1,994ms`**（最差 `2,707ms`），**最长单帧 `816.7ms`**（最差 `1,366.6ms`），`>50ms` 帧数 `7–11` 帧，主线程 `StyleRecalc: 1,168ms`（72 次）+ `GC: 4,771ms`（337 次）！
    - WebSocket 拦截实测：5 次保存每次发出 **`32–33` 条 WebSocket RPC 请求**！
- **代码位置与机理**：
  1. **为什么保存键要等 ~900ms 才亮**：`packages/neuro-book/src/plugins/canon/web/in-place-edit.ts:118, 298-308` 写死 `PREVIEW_DELAY_MS = 300` 防抖；300ms 后发 `previewEdit` RPC，若路由是 `patch` 还要再串行发一次 `object` RPC（L231）；返回后再经 `ConfirmBar.vue:179` 的 `<Transition name="nb-ui-switch" mode="out-in">` 切换槽位。虽然 `ConfirmBar.vue:132` 允许在预览期按快捷键触发 `saveWhenPreviewed`，但鼠标点按钮被 `:disabled="!canSave"` 锁死。
  2. **为什么保存一个字段会发 32 条 RPC 并卡死 817ms**：`packages/neuro-book/src/plugins/canon/web/world.ts:522-528`：
     ```ts
     if (version > known) {
         known = version;
         nextGeneration();
     }
     await run();
     ```
     `nextGeneration()`（L167-170）**无差别地把全窗口所有活跃读取槽全部标为过期**，且 `world.write()` 要 **`await run()` 等全部 31 个活跃读取重读完成并一次性同步提交**后才返回、才关闭抽屉！打开星瑕「全部模块」时，仅前台活跃读取就有：`status`、`pending`、`lines`、`chapters`、`components`、`entry`、`plans`、`anyChanges`、`plot`、`bandChanges`、`citedEntry`、`entries`（左侧树）、外加 **8 张 `ModuleCard` 各自的 `layout` 读取**与反查列表，合计 31–32 个并行 RPC 在同一帧全部回包、触发整棵设定树 + 整页 8 张卡全量响应式刷新与 72 次 StyleRecalc。
- **改的方向、影响面与风险**：
  - **方向 1（解耦关闭反馈）**：写入成功确认后立即乐观/局部关闭抽屉并更新被改字段，不必在关抽屉前阻塞等待无关槽位（如 `plans`、`components`、`chapters`、未改动的另外 7 个模块的 `layout`）全部重读完。
  - **方向 2（按作用域/版本域失效）**：`CanonWorld` 的失效粒度细分（例如改普通字段值不失效 `chapters`/`components`/`lines`；单条目写入只失效涉及该条目与目录摘要的槽位，而非整页 8 个模块与全局列表无差别重读）。
  - **方向 3（配合中间编辑区重做）**：普通短字段改为原地行内直改（如页头名字/简介那样），取消 300ms 强制预览门禁，仅在涉及剧情变更或跨条目连带影响时按需提示。
  - **影响面**：方向 1–2 在 `canon/web/world.ts` 与 `in-place-edit.ts`，影响设定与依赖 `CanonWorld` 的剧情视图刷新策略，**不影响写作正文编辑器与 IDE 布局**。
  - **风险**：失效粒度细化属**中风险**（必须确保不会漏刷关联条目，例如改“现在在哪”需刷新地点的“在这里的人”反查；最稳妥是服务端 `changed` 事件或 `editInPlace` 返回受影响条目/命名空间集合，前端按集合精准失效）。

---

### 根因 6（动画叠撞清单）：界面里实际存在几套进出场动画？【已确认】

按代码逐处盘点，设定场景中共有 **4 套独立动画机制**，且在多条路径上互相打架：

| 动画套数 | 代码位置 | 行为与时长 | 冲突表现 |
|---|---|---|---|
| **第 1 套：网格几何过渡** | `packages/nb-layout/src/vue/NestedGrid.vue:936-939`、`useGridMotion.ts` | `left / top / width / height` CSS 过渡 **`470ms`** | 切景时已被 `useSceneTransition.suppressGridMotion` 屏蔽；但**开/关分屏未被屏蔽**，驱动左侧整页 470ms 内逐帧重排 |
| **第 2 套：切景合成层动画** | `packages/neuro-book/src/plugins/workbench/web/components/use-scene-transition.ts:273-360` | WAAPI `opacity: 0 → 1`（`200ms`，先 `pause()` 在第 0 帧，下一 `rAF` 再 `play()`） | 撞上 `EditorGroup` 卸载重挂 `EntryPageHost`（533ms 卡帧），导致 `rAF` 延迟半秒，**把卡顿放大成半秒纯白屏** |
| **第 3 套：编辑区内容淡入** | `packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue:250-255` | `playContentEnter(content)`（`140ms` 原地淡入） | 切景时有 `isSceneSwitching` 避让；但**切换条目标签、开分屏**时照常触发，与页面挂载/「读取中…」叠在一起，出现“空白淡入一次 → 数据到了又硬跳出来” |
| **第 4 套：条目内 `mode="out-in"` 过渡** | `EntryPage.vue:441`（`entry-page-tab`）、`EntryPageHost.vue:2235, 2281, 2306`、`ConfirmBar.vue:179`（`nb-ui-switch`） | 先淡出移除旧 DOM，再进场 12px 滑入 + 淡入 | 强制制造空白空洞，并在空洞中同步执行 `alignPanel()` 强制布局与 8 卡重挂 |

**统一收敛建议**：
- 切景与切标签前先让页面标签保活（消除重挂卡帧），保留单一清晰的淡入，不再出现“先锁 `opacity: 0` 等 500ms 重挂”；
- 分屏开/关时对重内容面板不要做 470ms 逐帧改宽过渡；
- 条目内切分页移除 `mode="out-in"` 与多层嵌套 `Transition`。

---

## 四、与事项 235（剧情视图加载性能）的重合核查

已检索同仓库历史分支 `notnotype/w76-item235-perf-a`（6 提交）与 `notnotype/w76-item235-perf-b`（11 提交），确认**两支分支当前均未合入本分支 `HEAD`**。逐提交比对结果如下：

| 事项 235 分支 / 提交 | 改动内容 | 与本次设定场景卡/闪是否重叠 |
|---|---|---|
| `perf-b` **`9445554a61`**（SG3） | `packages/nb-ui/src/components/layout/OverlayScrollbar.vue`：量到的滚动几何没变时不换对象、不重画滑块 | **直接重叠（未合入本分支）**。本分支 `OverlayScrollbar.vue:32-33` 仍是每次 `ResizeObserver` 无条件新建 `metrics`/`box`，分屏拖宽时每个编辑组滚动条都在白白触发重画。合入即可直接消除这一处热点。 |
| `perf-a` **`04aa5c146e`** | `packages/neuro-book/vite.config.ts`：预构建 `tiptap`、`i18next`、`fflate`、`marked-cjk-friendly` | **部分重叠（仅开发态冷加载）**。会明显加速开发态首次加载与首次分屏开第 1 章（TipTap），但**不解决**运行期 7 FPS 拖宽、重挂、闪白和闪「条目」。 |
| `perf-a` 其余 5 提交（`radar`/`roleplay`/`search` 拆包与懒加载） | 缩减首屏模块图与剥离 `re2js` | 不直接重叠设定场景编辑区，仅改善整站冷启。 |
| `perf-b` 其余 10 提交（`plot` 演员视角/目标表/保密表/本章剧情/编排伏笔珠子） | 减少剧情视图内部重复查询与横滚重取 | **不重叠**。设定场景的 6 大根因（`EditorGroup` 卸载页面、470ms 分屏过渡、分屏拖宽重排、`heads` 滞后闪「条目」、`mode="out-in"` 空洞、保存 32 次 RPC 广播）在事项 235 中均未触及。 |

---

## 五、优先级修复路线总览（仅建议，未改代码）

| 优先级 | 改动项 | 预期收益 | 影响面（是否动 IDE / 写作） | 风险 |
|---|---|---|---|---|
| **P0** | 页面标签停放保活（`EditorGroup.vue:211,362` + `EditorPageContext.visible`）并按 `visible` 暂停后台重读 | 消除星瑕↔星瑾 `667ms` 单帧卡顿、消除热切场景 `500ms` 纯白屏、消除分屏开右侧重挂阻塞 | 动编辑器壳层，**同时加速设定/因果/编排与 IDE 模式所有页面标签**；不影响写作正文 | 中 |
| **P0** | 分屏拖宽与开/关降负载：合入 `OverlayScrollbar` SG3 + 缓存 `useTabsAdapt` 自然宽 + 评估取消/优化重内容编辑组的 470ms `followingLeaves` 逐帧改宽 | 拖宽帧率从 `7 FPS` 拉回接近对照页 `30+ FPS`，开/关分屏消除 470ms 逐帧重排与半宽白带 | 改 `nb-ui`/`nb-layout` 会**同时惠及写作与 IDE 模式**；若加在 `EntryPage` 容器隔离则仅限设定 | 低→中 |
| **P1** | 预置条目页头 `heads`（图鉴/目录树点击即带 `name`/`kind`）+ `EditorPageLoading` 轻骨架 + 消除 `entry → N×layout` 串行瀑布 | 彻底消灭标签闪「条目」与新条目三段闪「读取中…」 | 仅 `canon` 插件（轻骨架惠及全部页面标签），不动写作/IDE | 低 |
| **P1** | 去掉 `EntryPage.vue:441` `mode="out-in"` 并保活「全部模块」8 卡 + 顶部未滚跳过 `alignPanel` | 星瑕内切分页消除 540ms 下半屏空白空洞，切回全部模块从 `601ms` 降至 `<50ms` | 仅 `EntryPage`，零影响写作/IDE | 低 |
| **P1** | 优化保存后失效与反馈：`world.write` 精准失效 + 非阻塞关闭抽屉（配合新编辑区去掉 300ms 强锁预览） | 改一个短字段从 `0.9s 预览 + 2.0s 保存（32 次 RPC）` 降至百毫秒内即时反馈 | 仅 `canon` 读取层与编辑流，不影响写作/IDE | 中 |

---

## 六、闪动帧证据索引（`artifacts/perf-canon/`）

| 文件 | 对应时刻 | 画面所见（闪的是什么） |
|---|---|---|
| [`01-scene-switch-cold-blank.webp`](artifacts/perf-canon/01-scene-switch-cold-blank.webp) | 首次「写作 → 设定」`+628ms` | 左栏「正在加载视图」，右主画布整块纯白（持续 ~960ms） |
| [`02-scene-switch-warm-opacity0-blank.webp`](artifacts/perf-canon/02-scene-switch-warm-opacity0-blank.webp) | 热切「写作 → 设定」`+652ms` | 左右双栏整块纯白（`useSceneTransition` 锁 `opacity: 0` + 星瑕重挂卡帧 ~533ms） |
| [`03-gallery-open-xingxia-cold-tiaomu-blank.webp`](artifacts/perf-canon/03-gallery-open-xingxia-cold-tiaomu-blank.webp) | 首次点开星瑕 `+637ms` | 标签页名闪成 `[🔖 条目 ×]`，主画布纯白等待动态模块 |
| [`04-gallery-open-xingjin-tiaomu-loading.webp`](artifacts/perf-canon/04-gallery-open-xingjin-tiaomu-loading.webp) | 热态首次点开星瑾 `+488ms` | 标签名仍先闪 `[🔖 条目 ×]`，主画布清成纯文字「读取中…」 |
| [`05-gallery-open-xingjin-waterfall-cards.webp`](artifacts/perf-canon/05-gallery-open-xingjin-waterfall-cards.webp) | 首次点开星瑾 `+762ms` | 页头出来后 4 张模块卡同步二段闪「读取中…」（`entry → layout` 瀑布） |
| [`06-inner-tab-text-to-all-outin-blank.webp`](artifacts/perf-canon/06-inner-tab-text-to-all-outin-blank.webp) | 星瑕内「文字 → 全部」`+601ms` | 模块栏下方整块空白 ~540ms（`mode="out-in"` 清空 + 同步重挂 8 卡） |
| [`07-inner-tab-all-to-rel-outin-empty-card.webp`](artifacts/perf-canon/07-inner-tab-all-to-rel-outin-empty-card.webp) | 星瑕内「全部 → 关系」`+452ms` | 「关系」已高亮、外层白卡已绘出，但卡内被 `mode="out-in"` 清空 |
| [`08-split-open-blank-during-drag.webp`](artifacts/perf-canon/08-split-open-blank-during-drag.webp) | 拖星瑾向右分屏中途 | 拖拽先激活星瑾卸载星瑕，抬起卡片后底下面板闪整块空白 |
| [`09-split-drag-reflow-breakpoints.webp`](artifacts/perf-canon/09-split-drag-reflow-breakpoints.webp) | 星瑕 \| 星瑾拖宽中 | 两侧同时触发 `@container` 窄版折行（轻轨换两行 + `更多 9/5`、单栏重组），仅 7 FPS |
| [`10-split-close-halfwidth-470ms.webp`](artifacts/perf-canon/10-split-close-halfwidth-470ms.webp) | 关闭右分屏中途 | 470ms `width` 过渡中途左侧星瑕半宽逐帧拉伸，右侧露 ~400px 空白带 |
