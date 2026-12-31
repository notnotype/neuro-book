---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: workbench.prose-marks
owners:
  - nbook.markdown
  - nbook.canon
  - nbook.plot
---

# 正文标记

## 目标与非目标

作者在富文本里写正文时，编辑器自动把一些字标出来：设定里的名字垫一层淡底，引号里的对话换一种字色，碰到在场的人还不知道的事、碰到伏笔时在那一行下面写一句小字。标记只是显示，不进文件。鼠标停在名字上，出一张小卡片说这是谁。编辑器只会“在一段文字的一截上画标记”，哪一截、哪一类由插件经贡献点 `markdown.annotations` 交来；内置的几类和第三方的走同一条路。

不承诺：

- 重复用词、疑似写错的名字。
- 没有标过的伏笔与揭示：行下的小字只认作者或记账标过的原句，不猜。
- 源码编辑器、只读预览与导出里的标记。
- 认出对话是谁说的；跨段才闭合的引号；书名号。
- 小卡片里的读音、上次出场，以及把穿着、伤、伪装合成一句“此刻的样子”；用键盘打开小卡片。
- 章内才登场或改名的人在登场、改名的那一处起就换过来：名字按这一章开头算。

## 术语与参与者

- **一类标记**：一条 `markdown.annotations` 贡献，例如“设定名词”“对话”。
- **命中**：一段文字里要画的一截。
- **行下的小字**：写在一行正文下面的一句短话，对应的字下面有细线。
- **小卡片**：停在一处命中上出的浮层，内容由贡献方给。
- **随手开关**：编辑组标签条右侧的按钮与弹层，只管一个标签页。
- **马甲**：条目写了 `sameAs`，是另一个条目的另一重身份（[`canon.model`](../canon/model.md)）。

## 输入与前置条件

### 贡献点 `markdown.annotations`

拥有者 `nbook.markdown`，只接受浏览器入口的贡献，要有实现，id 以插件 id 为前缀。声明：

| 字段 | 规则 |
|---|---|
| `title` | 随手开关里的名字；省略时按约定键 `annotations.<本地 id>.title` 取 |
| `channel` | `wash`（字下面的淡底）、`ink`（只换字色）或 `note`（字下面的细线，行下面一句小字）；几种可以叠在同一截字上 |
| `level` | 只对 `note` 有用：`warning` 是写错了会出岔子的，画虚线；省略是 `notice`，画实线 |
| `setting` | 控制它开不开的设置项的键，是这个插件自己声明的布尔项 |
| `order` | 随手开关里的先后，小的在前 |
| `described` | 可选。带说明的开关里怎么写（禅模式的“标记”弹层）：一个名字与一句“标在哪、有什么用”；省略时只写 `title` |
| `sample` | 随手开关里的样例：`text` 画成标出来的样子，可带 `before`、`after` 与颜色 `tone` |
| `empty` | 可选。还没有可标的东西时写的一句，可带一个去处（文字与命令 id） |

颜色是一组固定的名字（`rose`、`green`、`indigo`、`amber`、`clay`、`neutral`、`teal`、`pine`、`rust`、`blue`），亮暗两套数值归编辑器。`defineAnnotationKind` 从一份定义同时得出设置项与贡献。

实现（类型在 `markdown/web/contracts.ts` 的 `AnnotationProvider`）只收发纯数据，拿不到编辑器与页面元素：

- `scan({binding, address, blocks})` 收到要重算的几段，交回每一处命中：段的 `key`、起止（那一段 `text` 的 UTF-16 下标，半开区间）与颜色，可带 `detail`（这一处指什么，由贡献方自己定）。`note` 的命中必须带 `note`：一句小字，可另给放不下时换上的几个字；可带 `topics`，写明小字说的是哪几件事。没有命中的段就是清空。
- `open` 可选，标一份文档之前与每次失效之后调一次，取好依据；交回 `ready` 或 `empty`。
- `describe` 可选，作者停在一处带 `detail` 的命中上时调一次，交回小卡片的内容：一项，或同名的几项；每项有名字、颜色，可带种类、一句话、几行补充与打开它的命令；补充的一行可带 `topic`，和小字的 `topics` 是同一套名字。不给就不出小卡片。
- `enable`、`disable` 可选，把自己的开关打开、关掉，写在哪一层由贡献方定（`turnOnAnnotation`、`turnOffAnnotation` 按这本书有没有单独设过来选），交回写没写成。没有 `disable` 时，禅模式弹层里关掉它只在这个标签页里藏起来。
- `onDidInvalidate` 可选，依据变了时叫一声。

段的 `text` 与正文一样长。链接、行内代码、图片与换行的位置是 U+FFFC，不认也不跨过去。代码块、公式不交出。

### 设置

设置窗口“写作与编辑”下的“正文标记”分区（`nbook.markdown.marks`）。各类标记的开关指到这个分区，装上新插件就多出它的行。

| 键 | 缺省 | 层 |
|---|---|---|
| `nbook.markdown/marks.enabled` 显示正文标记 | 开 | 用户 |
| `nbook.markdown/marks.wash` 名字底色深浅 | 轻 | 用户 |
| `nbook.markdown/marks.cardPlace` 小卡片出现的位置：稿纸右侧、名字旁边、稿纸左侧 | 稿纸右侧 | 用户 |
| `nbook.markdown/marks.comments` 在正文里显示批注 | 开 | 用户 |
| `nbook.canon/names.enabled` 标出设定名词 | 开 | 用户、作品 |
| `nbook.canon/names.aliases` 别名也标 | 开 | 用户、作品 |
| `nbook.canon/names.kinds` 标哪些种类 | 人物、地点、组织、物品、物种、其他全选 | 用户、作品 |
| `nbook.canon/names.skipCommon` 不标常用称呼 | 开 | 用户、作品 |
| `nbook.canon/names.always` 始终标出的名字 | 空 | 作品 |
| `nbook.canon/names.never` 不标的词 | 空 | 作品 |
| `nbook.markdown/marks.dialogue` 给引号里的对话着色 | 开 | 用户、作品 |
| `nbook.markdown/marks.ink` 对话颜色深浅 | 轻 | 用户 |
| `nbook.markdown/marks.straightQuotes` 直引号也算对话 | 开 | 用户、作品 |
| `nbook.plot/notes.knowing` 行下写谁还不知道、谁信错了 | 开 | 用户、作品 |
| `nbook.plot/notes.foreshadow` 行下写伏笔 | 开 | 用户、作品 |

## 输出与可观察行为

### 画法

1. **只是显示**：标记不改文档，不进撤销历史，不让文件变脏，不影响字数、复制、查找与导出。开关标记时字不挪位，行高不变。
2. **跨格式**：命中跨过粗体、注音等格式时整个标出来，圆角只在两头。
3. **注音**：命中里有一个字带注音，整个命中的底色都从读音下沿画起，不盖住读音。
4. **给手写的让位**：作者手写了底色的字不再垫底，手写了字色的字不再换色。选区碰到的命中收起底色，选区离开又回来。查找命中、改稿与保持的选区的样式盖过标记。
5. **深浅**：光标所在的段底色浓一档。新标出来的淡入 260 毫秒；同一处加长或缩短不再淡入。减弱动态效果时没有过渡；强制配色下不画底色。
6. **不合格的命中**：越界、空的、切开一个字、段对不上或颜色不认识的只丢那一处，记一条诊断。同一类里重叠的留先开始的，同一处开始的留长的；`note` 的可以重叠，只去掉同一处开始、说得一样的。

### 什么时候算、什么时候撤

7. **打字**：停手 60 毫秒后重算改过的段；一直在打字时每 200 毫秒也算一次。没改过的段不重算。重算之前，旧标记跟着文字走。
8. **输入法**：选字中途不重画、不重算，选完再算。
9. **整章**：先算看得见的部分，再分批算其余的，每批至多 8000 字。
10. **撤下**：设置里关掉、随手开关藏起、插件停用、文档转成只读、标签看不见、换成别的文档、禅模式里收起标记时，当场撤掉对应的标记。选字中途推迟到选完。只读与看不见的文档不把文字交给贡献方。
11. **依据变了**：失效通知之后重新取依据、重标，新结果到之前留着旧的，不闪。
12. **出错与太慢**：`scan` 超过 250 毫秒、`open` 超过 2 秒或抛错算一次失败，失败的几段清掉，稍后重试。连着三次就清掉这一类并停下，记一条诊断；失效通知、开关或换文档之后重新开始。
13. **分屏**：同一份文件开在两个组里各算各的，关掉一边不影响另一边。

### 设定名词

14. **来源**：正在写的文件是活页夹里的一章时，用这一章开头有效、已经出场的条目的名字与别名，按这一章所在的世界线读。别的文件不标。写到一半换了世界线的章不标。剧情自己用的条目（设定树里不列的种类）不算名字。
15. **颜色**：人物 `rose`、地点 `green`、组织 `indigo`、物品 `amber`、物种 `clay`，别的种类 `neutral`。
16. **长名优先**：从左往右认，同一处取最长的名字，“星瑕城”里不标“星瑕”。“不标的词”照样占位：不标“星瑕城”时，也不标出其中的“星瑕”。
17. **保守**：单个字的名字一律不标。“先生”“妹妹”“今天”一类常用词缺省不标。写进“始终标出的名字”的不受这两条、种类与别名开关限制，但只对条目真有的名字有效。同时写进两张表时听“不标的词”。拉丁字母与数字的名字要是完整的词，区分大小写。
18. **同名**：几个条目叫同一个名字时只标一次，不替作者选；它们的颜色不同时用 `neutral`。
19. **马甲**：马甲只认它自己的名字，不认它的别名。本体的别名里写着马甲名时，这个名字只算马甲的。
20. **刷新**：设定改了、章表或条目种类变了、断线重连之后，在后台重取名字；和手上的不一样才重标。只保存正文不重取。
21. **还没有条目**：作品一个条目都没有时是 `empty`，随手开关写“这本书建了条目，名字才会标出来”，带“去建条目”。

### 对话

22. 成对引号里的字换色，引号本身不换。认引号的规则同[全书查找](../search/search.md)的“引号里”：一段一算，嵌套的算在外层里，漏了半边只影响这一段后面的字。关掉“直引号也算对话”后只认弯引号与直角引号。

### 随手开关

23. **按钮**：正文能标时，编辑组标签条右侧有“正文标记”按钮，全都不看时变淡。只读的文档没有它。沉浸写作时照样在。禅模式没有标签条，弹层见输出 38。
24. **弹层**：每类一行，右端写有几处、“已隐藏”、“没有打开”、“还没有”或“暂时标不出来”。点一行藏起或显示；“只看”藏起别的，再点一次全部显示；顶上的总开关管全部。这些只影响这个标签页，关掉标签就恢复，藏了东西时有“恢复”。批注不在这里，它有自己的设置。
25. **没打开的**：点设置里没有打开的一类，就在设置里打开它。这本书单独关着的，写在这本书上。贡献方没有 `enable` 时改为打开设置窗口的“正文标记”。写不进时弹层里写明。

### 小卡片

26. **时机**：鼠标停在命中或它的读音上 500 毫秒后出。移开稍等再收，移进卡片不收。一打字、点正文、按 Escape、换文档或这一类被撤下时当场收；打字之后鼠标动过才重新计时。按着鼠标选字、选着字、开着改写框与触屏不出；卡片出着时选上了字就收，不和选中菜单叠着。
27. **位置**：缺省在稿纸右侧的空白里，不盖正文。选的那一侧放不下时退到名字旁边，先下后上。不盖住正在写的那一行，放在上面时从这一行最高的读音顶上让开；没有合适的地方就不出。正文滚动时跟着走，名字滚出视野就收。
28. **大小**：宽 276，高至多 160，不展开。一句话至多两行，补充至多三行、每行写不下就截断。
29. **名字的卡片**：最醒目的是条目的一句话简介，没写就不出现这一行，也不拿别的顶上。头一行是名字，人物再写身份，别的写种类。人物没填身份时，取简介第一个逗号前的短说明（十二个字以内）当身份，简介那一行只写剩下的；取不出就不写，也不写“人物”。下面依次是：怎么称呼别人（至多两人，只写已经出场的）、一条提醒、此刻的样子。提醒来自剧情：先是信错了的，写他以为的，再是他不知道的。此刻的样子人物取状态、穿着、外貌里第一个有值的，地点与组织取现状，物品取在谁手里或放在哪、再加状态。还有空位时写别名。都取这一章开头的样子。“打开条目”打开条目页。
30. **同名与马甲**：同名的几个一项一行，点哪项打开哪项。马甲的卡片只写它自己的，不写别名与提醒；本体的卡片不提它的马甲。
31. **读取**：120 毫秒内读到的直接出内容，否则先出骨架。5 秒没读到、出错或内容不合格时写“没读到”，可以重试。提醒读不到时只少那一行。

### 行下的小字

32. **一直显示**：`note` 的命中在字下面画细线，在这句话最后一行的下面写小字，绝不写在上方；不等光标或鼠标走到。正文的行高、折行与字的位置不因为有没有小字而变。线 1 像素，`notice` 实线、`warning` 虚线，光标所在的段更深；同一截字上几条线叠着时只看得见一条，既有 `rust` 又有别的颜色时是 `rust` 的。
33. **排位**：小字 11.5 像素，和那一行里的字左对齐，不出正文栏；同一段里下面紧跟着一行时再往上贴 1.5 像素，不挨着下一行。同一行有几条时从左到右隔 8 像素；放不下时从后往前换成短的，再放不下从后往前只留线，至少留一条，写不下用省略号。下一行有注音时横着让开读音。行距紧时（缺省 1.8 倍即是）小字先往上抬到细线下面，还放不下才缩小，小到 9 像素还放不下就只留线（缺省行距下 13 像素及更小的正文即如此）。
34. **重摆**：正文、标记、栏宽、字号或字体变了就重摆。用输入法选字时不摆，除非正文的高度变了。
35. **小字的卡片**：鼠标停在小字上 320 毫秒或点一下，出这件事的小卡片，挨着小字、不盖住它，不照名字的小卡片那样放到稿纸一侧；点小字不动光标。正拖着选字时小字不接指针。
36. **不说两遍**：名字的小卡片里带 `topic` 的一行，看得见的小字正写全着同一件事时不画。小字藏起、滚出视野或被截断时照画。
37. **只亮当前段**：禅模式里别段的小字跟着它那一段变淡，仍看得见；收起标记时一起撤掉。

### 禅模式的“标记”弹层

38. **两层开关**：从顶条的“标记”打开。最上面“暂时隐藏全部标记”只管这一次禅模式，与 `Alt+M` 是同一个：开着时正文标记、行下的小字与批注都不画，字不挪，不改设置，退出禅模式时恢复。下面“随平时设置显示”，每类一行带说明的开关，写的就是平时的设置；`note` 的几类并成一行“行下提醒”，有一类开着就算开着，拨动时一起写；最后一行是批注（`marks.comments`），写出这一章有几条。拨开一类时，这个标签页里藏着它的也一并放出来。暂时隐藏开着时下面几行变淡，仍能拨。没写进设置时写一句原因。底下“打开写作与标记设置…”打开设置窗口的“正文标记”。

小字写什么见[剧情的作者界面](../plot/author-ui.md)的“正文里的提醒”。

## 状态与转换

一类标记在一份文档上有四种状态：等第一批结果、`ready`、`empty`、停下（连着失败）。

时序与寿命：

- 同一类在一个标签页上同时至多一个请求；`open` 完成之前不调 `scan`。
- 失效、关掉或换文档之后，之前发出的请求作废，迟到的结果不画。
- `binding` 在这份文档接上期间不变，换文档、分屏各不相同；`open` 收到的 `signal` 在这份文档不再标时触发。
- 插件停用后不再调它的实现，它迟到的失效通知也不算。

## 副作用与数据

随手开关只在内存里，跟着标签页，不存盘。设置写进配置文件（[`settings.configuration`](../settings/configuration.md)）。

## 失败与恢复

诊断事件 `markdown.annotations.failed`，`data` 是 `{kind, code}`：

| 码 | 含义 | 之后 |
|---|---|---|
| `setting-missing` | `setting` 不是这个插件声明的布尔设置项 | 这一类不生效 |
| `unavailable` | 取不到实现 | 这一类停下 |
| `invalid-hit` | 交来的命中不合格 | 丢掉那几处 |
| `bad-card`、`card-timeout` | 小卡片的内容不合格，或 5 秒没读到 | 卡片写“没读到” |
| `timeout`、`threw` 或贡献方给的码 | 连着失败三次，停下；抛错另外当场记一条。小卡片的失败每次记一条 | 见输出 12、31 |

## 边界与兼容

公开接口是贡献点 `markdown.annotations`、它的声明与 `AnnotationProvider`、分区 id `nbook.markdown.marks`、`defineAnnotationKind`、`turnOnAnnotation`、`turnOffAnnotation` 与 `annotationShown`（按设置看这一类会不会画）。以后加画法只增加 `channel` 的值。标签条上的按钮经控件合同的 `titleTool` 交给编辑区（[`workbench.editor`](editor.md) 输出 34），编辑区不认识标记。

## 验收与 Smoke

1. Given 一本有“星瑕”“星瑕城”两个条目的书，When 打开写着“**星**瑕到了星瑕城”的一章，Then 标出“星瑕”与“星瑕城”两处，When 在条目页把“星瑕”改名“沈星”，Then 正文里“星瑕”的底色撤掉。
2. Given 一段“他说：“她喊‘快走’”没说完的“话”，When 打开这一章，Then 只有前一对引号里的字换色，下一段照常。
3. Given 一段有注音的正文，When 开关正文标记，Then 每一行的位置、高度与读音的位置都不变。
4. Given 同一章开在两个分屏里，When 在左边藏起“设定名词”，Then 右边照旧；When 关掉左边再打开，Then 又都标出来。
5. Given 光标在第二段，When 鼠标停在第三段的“星瑕”上半秒，Then 出现写着它一句话简介的小卡片，光标所在的那一行没有被盖住；When 接着打字，Then 卡片收起。
6. Given 没改过小卡片的位置，When 右侧放得下，Then 卡片在正文右边；When 窗口变窄放不下，Then 卡片出在名字旁边。

7. Given 禅模式里的一章，When 从顶条的“标记”打开弹层、打开“暂时隐藏全部标记”，Then 名字、对话、行下的小字与批注的线都不画，字不挪，顶条写“已收起标记”；When 按 `Alt+M`，Then 都回来；When 在弹层里关掉“行下提醒”，Then 小字撤掉，设置里写谁还不知道与写伏笔的两项都关了，退出禅模式后仍关着。
8. Given 停在“星瑕”上出着小卡片，When 选中一段字，Then 小卡片收起、选中菜单出来；禅模式里也一样，按 Escape 先收菜单，不退出禅模式。
9. Given 一章里写着“星瑾没去碰那张卡”、第 3 章打算回收“那张卡”，When 打开这一章，Then 这句话下面有蓝色细线，行下写着“提到，第 3 章回收”；When 开关这一类，Then 每一行的位置与高度都不变。
10. Given 带注音、折成两行、段首空两格的段落，与窄到 360 像素的分屏，Then 小字都在自己那一行下面，不出栏、不互相盖住、不压在读音上。
11. Given 星瑾在上一章就信错了，这一章的行下写着“星瑾以为哥哥那几年不想回家”，When 鼠标停在“星瑾”上，Then 小卡片里没有“误以为”那一行；When 在随手开关里藏起这一类，Then 有。

Smoke：`packages/neuro-book/e2e/prose-marks.e2e.ts`；禅模式在 `workbench-zen.e2e.ts` 与 `inline-ai.e2e.ts`。

## 实现合同

- 公开入口：`nbook/plugins/markdown/shared/contracts`（贡献点 id、分区 id、`defineAnnotationKind`、`turnOnAnnotation`、`turnOffAnnotation`、`annotationShown`）与 `nbook/plugins/markdown/web/contracts` 的类型。
- owner 与依赖方向：贡献点、画法、调度与随手开关归 `nbook.markdown`；设定名词归 `nbook.canon`，知情与伏笔归 `nbook.plot`，都只引前者的公开入口；编辑区只认 `titleTool`。
- 不变量：标记只有 ProseMirror 装饰，派发的事务没有改动文档的步骤（`session.dom.test.ts`）。
- 不变量：行下的小字画在可编辑区域外面的一层里，高度为 0；细线是文字装饰，不占位（`prose-marks.e2e.ts`）。
- 不变量：结果按段落节点记，节点不可变，所以改过的段一定重算，迟到的结果不会画错（`session.dom.test.ts`）。
- 不变量：设置只由声明它的插件写，编辑器不代写（`annotations.dom.test.ts`）。
- 不变量：提醒经 `entryCautionsKey` 由 `nbook.plot` 登记，`nbook.canon` 不认识知情，没有剧情插件时少一行（`name-provider.dom.test.ts`）。
- 不变量：名字的全部分页属于同一个世界版本才一起替换（`name-provider.dom.test.ts`）。

## 证据

- 批准依据：开发者 2026-12 的决定，记在主工作区 master 的 `.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t21-prose-marks/`。
- 实现入口：[`markdown/web/parts/annotations/`](../../../packages/neuro-book/src/plugins/markdown/web/parts/annotations/session.ts)、[`markdown/shared/annotations.ts`](../../../packages/neuro-book/src/plugins/markdown/shared/annotations.ts)、[`canon/web/names/`](../../../packages/neuro-book/src/plugins/canon/web/names/name-provider.ts)
- 合同测试：[`session.dom.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/parts/annotations/session.dom.test.ts)、[`annotations.dom.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/annotations.dom.test.ts)、[`hover-card.dom.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/parts/annotations/hover-card.dom.test.ts)、[`note-layout.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/parts/annotations/note-layout.test.ts)、[`card-place.test.ts`](../../../packages/neuro-book/src/plugins/markdown/web/parts/annotations/card-place.test.ts)、[`name-card.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/names/name-card.test.ts)、[`entry-caution.test.ts`](../../../packages/neuro-book/src/plugins/plot/web/entry-caution.test.ts)、[`name-index.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/names/name-index.test.ts)、[`name-provider.dom.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/names/name-provider.dom.test.ts)
- Smoke：[`prose-marks.e2e.ts`](../../../packages/neuro-book/e2e/prose-marks.e2e.ts)
