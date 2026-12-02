---
schema: nbook.task/v2
taskId: t50-entry-tree-shared
status: active
updated: 2026-12-01
---

# 设定树：滚动、与资源管理器共用树组件、拖动排序

## 目标与范围

修好设定树不能滚；把资源管理器树的通用部分抽成 nb-ui 共用树组件，资源管理器与设定树都用它；设定树支持拖动排序、换上级与分组

来源：开发者 2026-12-01 的反馈（设定树不能滚；能不能复用资源管理器的树，拖动排序这类逻辑不维护两份），同日选“抽共用树组件”。

合同：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md) 输出 2、3、5；共用树组件与拖动另写进 Spec（待计划）。

## 决定

1. 共用树组件放新包 `nb-tree`（核心纯 TS，Vue 层依赖 nb-ui 与 nb-layout），不改“nb-ui 不依赖 nb-layout”的规则（开发者 2026-12-01）。
2. 计划见 [`plan.md`](plan.md)；设定树换成资源管理器的行外观、“落在哪就放到哪”的拖动规则随计划一起交开发者看过要点（2026-12-01）。

## 当前状态

- 滚动已修好并合入 master（`37b02c8c6`）：设定视图声明 `layout: "fill"`（自己负责滚动），却从 11-10 第一版起没有滚动层，内容比侧栏高时下面的项被裁掉。现在 `EntryTree` 自己带滚动层与叠加滚动条，断开的横幅不跟着滚。
  - 先把滚动层写在视图宿主 `entries-view.ts` 里，后端 `tsc` 报 75 个找不到 DOM 类型：宿主在后端类型检查范围里，导入 `@notnotype/nb-ui/components` 会把整个组件库拉进来。挪进 `EntryTree.vue`。
  - 验证：`canon-author.e2e.ts` 新增“设定树（输出 2、3）”一条（滚轮滚得动、最后一项用 `elementFromPoint` 判断露在侧栏里；不用 click，它会先把裁切的祖先滚过去）；去掉滚动层时这条失败（两处位置各变异一次）。整个文件 15 过 1 挂，挂的是已知原有失败（原 663 行，插入后在 688 行）。`entries-view`、`EntryTree` 的 dom 测试 20 条过，`typecheck` 过。开发服务 4317 上滚轮能滚。
- 共用树组件第 1、2 片已合入 master（`330518245`）：新包 `packages/nb-tree`（核心纯 TS 与 `./vue` 的 `VirtualTree`），资源管理器的 `ExplorerTree` 改成 `VirtualTree` 外面一层文件的行与落点规则（894 行降到约 270 行），共用的属性改名 `data-tree-*`（e2e、perf 脚本跟着改）。Spec `ui/virtual-tree.md`（planned，master `54a994032`、`b22705d4a`）；包边界登记进 `monorepo-boundaries.md` 与 `packages/AGENTS.md`。
  - 迁移时找出并修了一个缺陷：落点存进 `ref` 被包成响应式代理，交给工作台的 `show` 不认，拖到编辑区不出落点（e2e 5 条）；改 `shallowRef`。
  - 前端审查（Sonnet）10 条：重要 2（焦点停在“能聚焦不能选中”的行上被刷新挪走；同一套逻辑两份），处理见 `evidences/impl-review-s2-triage.txt`；选择与按键的合并单列为计划的切片 3b。
  - 验证：`typecheck` 全过；`nb-tree` 单测 16、组件测试 8；资源管理器 dom 测试 25；`files-explorer.e2e.ts`、`lab-explorer.e2e.ts` 27 过 5 挂，挂的 245、634、155、695、lab-explorer:51 在 master 基线 worktree 上原因相同（245、634、155、lab 原有或负载，695 是 Chrome 渲染进程崩溃、单独重跑过）；变异：单选修饰、右键的门、焦点的去留各被抓到。`layout-frames` 的 `tree-scroll` 两边每次滚动的重算 10.30 对 10.27、改动 19.77 对 19.63；`perf:files` D3 分支 p50 15.6ms（基线那份在场景准备时就失败，没有对照）。

- 第 3 片已合入 master（`87a896d50`、`8a297a142`）：设定树 `EntryTree` 改用 `VirtualTree`（不含拖动），行照资源管理器的样子画（缩进、行高、圆角底色，分组行是分节标题）；焦点归树、方向键只移焦点、Enter 与 Space 打开、打字跳转；拍平规则在 `entry-tree.ts` 的 `entryRows`。行上仍带 `data-tree-id`、`aria-expanded`、`aria-selected`、`data-tree-toggle`，canon 的 e2e 定位不用改。Spec 输出 2、5（master `3b337de50`）。
  - 前端审查（Sonnet，`evidences/impl-review-s3-sonnet.txt`）8 条，重要 4、建议 4。改了：选中行上次级色文字随行的颜色（失焦选中底上 4.09:1）；焦点跟着宿主的选中走（Tab 进树从当前选中的条目开始，并滚进视口）；行带 `aria-posinset`、`aria-setsize`；读取中与空状态放进自己的滚动层；读完最后一页焦点落到新读出的第一项；Space 同 Enter；不能新建时行上右键照浏览器的；补了对应 dom 用例。不改：展开箭头 20 像素同资源管理器；截断的名字不加 title（资源管理器也没有，以后两边一起定）。
  - 验证：`typecheck` 全过；canon 条目与 entries-view dom 测试 40 条、Lab 场景挂载检查过；变异四处（焦点跟选中、读完落新项、右键的门、Space）各被抓到。e2e 9 个文件：失败的 canon-author 688/732、canon-character 90、canon-modules 320、canon-tags 221/244/266、plot-author 105/124/220 都是原有（在 master `894bb4268` 的对照 worktree 上同样失败或已在已知名单），其余单独补跑都过。开发服务上（亮色、1440×520）28 行时滚轮能滚，键盘移焦点、Enter 打开条目页，控制台没有报错。

- 第 4 片已合入 master（`f32fbe6c7` 起到 `f4a1be6bc`，变基后的号以 master 为准）：设定树能拖（author-ui 输出 61，master `8fa9c9c58`、`002efc75b`）。落点规则在 `entry-drop.ts` 的 `entryDrop`：条目行中段放进它、分组行中段移到这个分组、两行之间按指针横向位置选层；“排在谁之后”按各层读到的原始顺序算（根这一层按分组归拢后看到的顺序与内核顺序不同）。宿主写一次 `place`（拖走一组的第一个条目时同一次写入里先让下一个成员接替它的位置），成功给保存后的提示，被拒时一条错误通知。
  - 前端审查（Sonnet，`evidences/impl-review-s4-sonnet.txt`）8 条，重要 4、建议 4。改了：拖走一组的第一个条目整组会跳（审查者用内核 `orderAfter` 的等价实现随机放下 4000 次，约 5% 对不上）——加接替的那一条，排位置按接替以后的顺序算，同一份模拟 5 个种子各约 3000 次放下全部对上；一层没列完时排到读到的末尾会掉出页外——这几种放法没有落点；“新上级收起时亮它的上级”不成立——删掉；组内原地按组里的先后判；拖动的门补 dom 测试。不改：已删除的条目（树里因有子孙才显示的）与相邻放下的条目先后偶尔颠倒（模拟约 3%，内核 `orderAfter` 不把已删除的算作同级、顺序撞号），被拒时内核的英文说明与没有下一步（只在别处同时改了这一层时出现）。
  - 开发服务上实拖时发现：星瑕样本的同层顺序大量重号（原型按分组各自从 0 编号、剧情样本写 0），内核在重号的两项之间放不下（`order-exhausted`），拖动在样本上几乎都被拒。产品的写入不会重号。改了样本生成（`server/dev/sample-orders.ts`：写入前改成同层不重号，新建的按写入先后排），样本测试加了“同一层不重号”（变异抓到）；树上看到的先后有变化（星瑕下面“哥哥”“魔法少女”排到前面，“物品与概念”排到“剧情线”前面：原来同号时靠 id 定先后）。旧的开发样本要重新生成：主工作区的挪到 `packages/neuro-book/.dev-sample.old-ties-20261202`（没删），4317 用新样本重启。
  - 内核“落不进两者之间时拒收、不整层重编号”（canon/revisions.md 的 `place`）没有查到理由记录；同一处反复插入约 50 次后小数分到头同样被拒。开发者 2026-12-02 定：保持现状，记成已知限制（author-ui 的“不承诺”）；整层重编号会让一次拖动在修订里牵连整层，等真有人碰到再改成只在排不下的那一次重编号。
  - 验证：`typecheck` 全过；`entry-drop` 单测 13、条目树与 entries-view dom 测试 54（含 Lab 场景挂载）、样本测试过；变异：接替、没列完、组内原地、以自己为锚点、放进自己下层各被抓到。e2e 10 个文件（9 个 canon 与剧情加新的 `canon-entry-tree-drag.e2e.ts` 5 条）：失败的 canon-author 688、canon-character 90、canon-modules 320、canon-tags 221、plot-author 105 都在原有名单，canon-write 176 是负载超时（整个文件单独重跑 14 条全过），被跳过的单独补跑都过。开发服务上（亮色、新样本）拖“刻薄的亲戚”到星瑾一组之后：浅底、插入线、拖影“移到 星瑾 下面”“放在 星瑾 后面”，停留展开，放下后位置对、给“移动“刻薄的亲戚””的保存提示，控制台没有报错。

- 第 3b 片已合入 master（`eac9def26`、`5d5a73f5c`）：资源管理器的选择与按键改用 nb-tree 核心（`click`、`contextSelect`、`prune`、`navigate`），自己只留 Enter 打开、具名动作的键（F2、Delete、复制剪切粘贴、Escape、Alt 加上下）与改名删除时跟着地址走（`tree/follow-paths.ts`）；`Row` 直接带结构字段（根、资源行能聚焦，输入行与空的虚拟根下那一行不能），去掉 `ExplorerTree` 的包装层；核心的 `navigate`、`selectAll` 改成按宿主的行类型泛型。界面上没有变化。
  - 前端审查（Sonnet，`evidences/impl-review-s3b-sonnet.txt`）建议 6 条，没有阻断、重要。审查者拿旧的 `keys.ts`、`selection.ts` 与新组合逐键对比 46512 种组合，只在一行可选的行都没有时不同（资源管理器的根行总在，不改）；选择 10948 种组合没有差异。改了：行的展开与否只读 `expandable`（`ExplorerRow`、控制器原来各自判未绑定的根）；核心补 `pending` 的用例（原来删掉它核心单测全过）；`navigate` 头注释写明带 Alt 的键交回宿主；只剩 `followPaths` 的文件改名。不改：Spec `ui/virtual-tree.md` 不另写选择与按键（它写明选择与展开归宿主，规则在 files-explorer、author-ui 各自的 Spec 里，核心是两边共用的实现）。
  - 验证：`typecheck` 全过；nb-tree 单测 19、组件测试 8；资源管理器 bun 测试 130、dom 测试与 Lab 场景挂载 38；canon dom 测试过。变异：输入行改成能聚焦、Ctrl+A 不排除根、控制器的 `prune` 不给上级关系、核心 `prune` 不认 `pending`，各被抓到。e2e `files-explorer.e2e.ts`、`lab-explorer.e2e.ts` 30 过 2 挂，挂的 245（大目录键盘走到末尾再上移，12-01 master 上同样挂在这一步）、634（标签右键菜单被盖住）都在原有名单。

- 收尾（2026-12-02）：`ui/virtual-tree.md` 晋升为 implemented，author-ui 输出 5、61 去掉“（planned）”，实现合同改成设定树用 nb-tree。代码与测试合入 master（`8f87f78cc`、`8b1f4fcee`、`03c8ae337`）。
  - 逐句核对（Opus，`evidences/promotion-check-opus.txt`）：virtual-tree 51 句有断言、43 句没有、6 句与字面不一致，author-ui 三条 42、13、2，没有没实现的。不一致的都改 Spec 贴实现：参考线的 `guideFrom` 只管不加深；停留展开按“要展开的那一行换了”重计；收起的上级亮一下只对换了 id 的移动（设定树的移动 id 不变，不亮）；宿主函数抛错在拖动手势里走浏览器的全局错误报告；`data-tree*` 标记补全并写明哪些归宿主；验收 2 改引真正断言行数与锚点的用例；输出 61“落在再显示、读取中上没有落点”补上下沿的缝按上一层算（加了单测）。
  - 资源管理器的“大目录”e2e 以前被认作原有失败：挂在中段（挂载方案的根多了，往上 10 步走不回去），后面的滚动锚点、行高换算、视口下的行双击从来没跑过，Spec 输出 2 等于没有测试。修通走法后后面一段在迁移后的代码上挂了：用例滚到顶后只等两帧就找“视口下面的行”，新实现那一刻窗口还没跟上（旧实现快一帧），拿到的是马上卸载的旧行；在迁移前的提交上同一用例过。用户滚动时晚一帧看不出（上下各多渲染 10 行），改成等窗口跟上再找；变异（去掉“用滚动位置前先从元素读一次”）被这一句抓到。
  - 补测：再显示、读取中行的落点；世界断开时不能拖（变异抓到）；设定树的 Home、End 只移焦点；滚动位置夹到合法范围。没补、记下的（能写没写）：内联输入行滚入视口、滚动请求不动焦点、停放后滚动位置不变、插入线与浅底的位置、拖影偏移、预告的新增与删除动画、`data-tree-dragging`、设定树一侧的飞回与边缘滚动（在资源管理器上测了同一个组件）。
  - 验证：nb-tree 单测 20；`entry-drop` 14；条目树与 entries-view dom 测试 27；e2e `files-explorer.e2e.ts`、`lab-explorer.e2e.ts`、`canon-entry-tree-drag.e2e.ts` 36 过 1 挂，挂的是原有的标签右键菜单（第 635 行）。这次查清了原因：菜单外框只有 274 像素高，末尾两项被菜单自己裁掉，是 nb-ui 右键菜单定高的问题，与树无关；把那一句绕过后同一用例后面的参考线与隐藏 .md 设置段落都过。

## 下一步

t50 完成。后续（不在本 Task）：标签右键菜单末尾两项被裁掉（nb-ui 菜单定高）；截断的名字没有 title、展开箭头 20 像素（资源管理器与设定树一起定）；拖动被拒时内核的英文说明；上面记下的没补的测试。
