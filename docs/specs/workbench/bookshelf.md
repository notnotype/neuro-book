---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: workbench.bookshelf
owners:
  - nbook.projects
---

# 书架页

## 目标与非目标

没有绑定项目的窗口打开 `/` 时看到书架页（书房）：上半是案头（写作统计、最近写到、看板娘），一步回到上次写到的地方；下半是全部作品，卡片与列表两种视图，能新建作品、打开已有作品、修改作品信息与封面、移出书架。作品目录在设置窗口的“作品”分区里改，这个分区也由 `nbook.projects` 贡献（输出 21）。打开着的作品，在工作台左上角点书名进“书籍信息窗口”改（输出 30 起）。数据来自 `nbook.projects` 的远程服务（[`runtime.projects`](../runtime/projects.md)），统计只读缓存与运行中项目的实时状态，不为显示统计而打开项目。

不承诺：

- 按天的写作量细条、云同步、个人资料页（头像位只做登录与退出，不做资料编辑）。
- 删除作品目录：“移出书架”只取消登记，删除文件留给文件管理器。
- 在书架或别的窗口改的书名同步到已打开的窗口：窗口打开时从引导取一次显示名（[`runtime.browser-host`](../runtime/browser-host.md) 启动序列第 2 步），下次打开书籍信息窗口或刷新才更新。在本窗口的书籍信息里改的立刻更新。
- 按统计状态筛选；封面裁剪。

## 术语与参与者

- **作品**：一个已登记的项目（[`runtime.projects`](../runtime/projects.md)）。
- **显示名**：书名，没有书名时用目录原名（[`runtime.projects`](../runtime/projects.md) 术语）；短名只用在地址栏。
- **新鲜度**：书架上一部作品的统计是不是最新的。
  - `fresh`：作品正在运行，统计完整；
  - `counting`：作品正在运行，还在统计，先显示上次的快照；
  - `stale`：作品没在运行，或在关闭后的宽限期里，显示的是某时刻的快照；宽限期里的快照最多比实际旧 30 秒；
  - `none`：从没统计过。
- **继续写作的目标**：所有作品里最近编辑时间最晚的那个文件。
- **作品目录**：新作品缺省放在哪（[`runtime.projects`](../runtime/projects.md) 第 19 条）。
- **三个去处**：提示放在哪（[`workbench.notifications`](notifications.md) 输出 1）。

## 输入与前置条件

- 页面：`nbook.projects` 的浏览器入口向工作台的 `workbench.home`（[`ui.workbench-shell`](../ui/workbench-shell.md) 外壳四之后的“无项目首页”）贡献书架页；只在没有绑定项目的窗口出现。同一个入口向设置窗口的 `settings.pages`（[`settings.window`](../settings/settings-window.md)）贡献“作品”分区。
- 数据：远程服务 `nbook.projects/projects` 的 `shelf()`，返回每部作品的登记项、作品信息、封面与统计摘要（形状见 [`runtime.projects`](../runtime/projects.md)）；`library()` 给出作品目录；`browse()` 列目录。
- 设置：作品目录 `nbook.projects/library`（user 层字符串，缺省空）；书架的视图与排序记在 user 分区的 `nbook.projects` / `shelf-preferences`（`locality: local`）。
- 通知经工作台的通知服务；命令经命令服务。
- 显示语言跟随配置（中英）。

## 输出与可观察行为

**页面**

1. 页面直接压在窗体底纹上，内容列至多 1120px 宽、居中；页面自身纵向滚动，没有横向滚动。顶部左边是品牌的标志 + 字标（跟随文字颜色）后接“· 书房”，右边先是插件经 `projects.shelf-entry` 交来的入口（扫榜的“AI 扫榜”按钮；没有贡献时不占位），再是一个齿轮按钮紧挨在一个头像位左边。交来入口的插件经 `projects` 的 `bookshelfKey` 服务让已挂载的书架重新取数、或打开一部作品。齿轮经命令服务执行 `nbook.settings.toggle`，打开或关闭本页的设置窗口（[`settings.window`](../settings/settings-window.md)）；设置窗口开着时（公开状态 `nbook.settings/windowOpen`）画成按下：灰底、图标正文色，不用强调色。头像位接入官方站账号（[`onboarding.first-run`](../onboarding/first-run.md) 输出 12，状态读自 [`runtime.account-login`](../runtime/account-login.md)）：没登录时是一个通用头像，点开小浮层给“登录”；已登录时头像是显示名的第一个字，浮层里有名字、用户名与“退出登录”；登录过期时浮层写“登录已过期，请重新登录”；账号插件不可用时回到不可点的占位，提示“个人资料尚未开放”。切换主题、明暗与界面语言在命令面板、工作台的“视图”菜单与设置窗口里，作品目录在设置窗口的“作品”分区里改（输出 18）。
2. 案头（不给面）：
   - 统计：大字是今天写的字（所有给出今天数字的作品之和，减少时带负号），没有一部作品给出今天的数字时大字是总字数；下面一行总字数（大字是今天时）、篇数、作品数；有继续写作的目标时一个“继续写作《书名》”按钮。
   - 最近写到：各作品最近编辑的那个文件按时间取前三条，每条书名、片段名、时间与一行摘录；点一条按第 10 条继续写作。都没有编辑记录时写一句提示。
   - 看板娘：品牌成品的心情组件，`idle`（眼睛跟着鼠标）；系统设了减少动画时不动。这一格可以叠一个别的插件的入口（输出 22），猫照旧由书架画。
   - 书架为空时案头左边换成问候：“书架还是空的”与一句解释作品是一个文件夹。
3. 书架：标题行“书架 N 部”，右侧视图切换（卡片、列表）、排序（最近编辑、书名、字数）、“打开已有作品…”与“新建作品”。视图与排序记住，跨刷新保留。
4. 页面宽度不足 720px 时只用列表视图，视图切换不显示。

**卡片视图**

5. 每部作品一张卡：左边封面（84px 宽，2:3；有封面图用图，没有或图加载失败时按书名与作品色排一张：作品色作底、金色细线、书名居中），右边书名、两行简介（没有写“还没有简介”）、底部字数与篇数、最近编辑时间与新鲜度说明；有窗口开着的作品一个绿点加“已打开”（窗口都关了就不标，不管它的进程退了没有）；书名至多两行、放不下省略，完整书名在悬停提示里，封面的比例不随书名变；悬停或选中时出现“更多”（在新窗口打开、编辑信息、导出作品…、从书架移除）。作品色：作者指定了主题色就用它，没有时按 id 在作品色板的八色里取一色（与新建对话框的色板是同一组八色，不随主题与配色变化）。颜色只落在封面上，卡片不带色条。
6. 网格的列数随宽度（每列至少 300px）。网格是一个列表框：左右方向键移动选中，上下按列数跳一行，Home、End 到两端，Enter 打开选中的作品，Delete 请求移出书架；点卡片选中并打开；聚焦时没有选中就选第一部。有作品时网格的最后一格是一张“新建作品”占位（样式同第 7 条的那张），最后一行没排满时补在空位里；它是列表框的最后一个选项但不是作品：方向键或 End 走到它时不改选中，Enter 或点它开始新建，Delete 不起作用。
7. 书架为空时网格里是三张严格等宽、同行等高的“待写的书”：“新建作品”（底行“打开模板建书台”）、“体验样书《星瑕》”（底行“一键装入并打开”，只在模板服务列得出示例书时有，没有时是两张）与“打开已有作品”；卡内竖排，所在列宽不足 720px 时压成单列；不论视图都显示它们。点“新建作品”呼出模板建书台（输出 23），点“体验样书”走输出 25 的一键装入。三张卡下面有一个“新手引导”，重新打开首次引导（[`onboarding.first-run`](../onboarding/first-run.md) 输出 10）。

**列表视图**

8. 每部作品一行：30px 的封面、书名、一行简介、字数与篇数、最近编辑时间与新鲜度说明（`stale` 写“统计于某时”，`counting` 写“正在统计”，`none` 写“尚未统计”，正在打开的加“已打开”）；点行打开作品，行尾“更多”同第 5 条。列表的最后一行是“新建作品”，点它开始新建。

**动作**

9. 打开：整页导航到 `/?project=<短名>`。窗口绑定了作品就记成“上次的作品”（[`runtime.projects`](../runtime/projects.md) 输出 22），桌面版启动与 `nbook` 打开浏览器时据此直接进它（同一 Spec 输出 23）；书架自己的 `/` 不经过那条路由，“回到书架”总是到书架。在新窗口打开：经宿主在新标签页打开同一地址；被浏览器拦截时发通知。
10. 继续写作：整页导航到 `/?project=<短名>&open=<地址>&at=end`，编辑器在那个文件的末尾放下光标（[`workbench.editor`](editor.md) 的“继续写作”）。
11. 快速新建作品（模板建书台页脚的“快速新建空白作品…”进入，熟练作者的出口；不带模板，主题色不写）：居中的模态对话框（应用里表单缺省不挡页面，这里与作品信息是特意保留的例外），打开时焦点在书名。左边封面位（没图时按当前书名与主题色实时排一张；“上传封面…”选 PNG、JPEG 或 WebP，至多 5 MB，本地先拒绝不合规的），封面下面是主题色（“自动”加八档色板加“自定义…”，改了封面立刻跟着变）；右边书名（必填）、简介、“保存位置”（目录输入框，初值是作品目录；由书名生成的文件夹名作为后缀实时显示；“浏览…”与输入框同高，开目录选择器）。提示都在标签旁的说明图标里。
    - 关闭：取消、Esc 与点对话框外的遮罩，没改过任何输入时直接关闭；改过之后先问“放弃没保存的修改？”，选“放弃”才关，选“继续编辑”回到表单（免得误点丢掉输入）。
    - 校验不在字段下插字（表单不重排）：书名空着或新建时没有保存位置，“新建”不可用；封面文件不合规时，原因写在对话框底部按钮左边的状态行。
    - 提交：先新建（`create`，带用户给的父目录）；成功后按对话框里的封面上传；用户改过位置时把它写进设置（写失败发通知，作品照常建成）；这两步都成功之后打开新作品（与点卡片打开相同，整页进入它的工作台）；有一步失败时留在书架上、新作品被选中，失败通知看得见。
    - 失败：服务端针对字段的拒绝（书名不合规、同名目录已存在、父目录不可用）把对应字段标红并把焦点移过去，原因写在状态行，对话框留着；别的失败（登记失败、结果未知）发通知。结果未知时按“写操作的结果未知”核对。
12. 打开已有作品：目录选择器（居中的模态对话框，打开时焦点在目录列表）从作品目录开始列子目录，标出作品（有身份文件，带书名）与已在书架上的（不能选）；输入路径（认 `~`）回车进入；路径不对时原因写在状态行，输入框、面包屑与上一次列出的目录都留着，改了再试或从“..”接着走；选中一个目录，或自己走进一个目录（双击、输入路径）后，“加入书架”登记它（刚打开、什么都没选时不可用），登记失败的原因写在选择器底部的状态行（替下“已选 …”）、输入保留；成功后出现在书架上并被选中。同一个选择器还有选目录模式（没选条目时就是当前目录；选中的目录在应用自己的数据目录里时不能选定，状态行写明那里放不了作品），给新建对话框的“浏览…”与设置窗口“作品”分区的“更改…”（输出 18）用。从新建对话框的“浏览…”打开时选择器叠在新建对话框上面（表单里叠出的子步骤，挡页面），点遮罩不关，Esc 与“取消”只关选择器，焦点回到“浏览…”。
13. 编辑信息：同一个对话框（没有保存位置），关闭规则同第 11 条，改书名、简介、主题色与封面（换、移除）；保存后书架立即显示新值。失败同第 11 条。
14. 从书架移除：先确认（说明只取消登记、不删目录）；还有窗口打开着这部作品时发通知说明原因并不移除；刚回到书架、没有窗口在用的作品可以直接移除，不用等服务端的宽限期。移除后选中下一部（没有时上一部），焦点回到书架；书架空了时焦点到“新建作品”。

**取数与刷新**

15. 第一次取数期间显示骨架，骨架所在的区域带 `aria-busy="true"`；第一次取数失败显示原因与“重试”。
16. 页面可见时每 30 秒刷新一次，窗口重新获得焦点时也刷新，两者合并；同一时间至多一个请求在途，迟到的旧响应丢弃；页面隐藏或离开时停止。
17. 刷新失败保留上次的数据，发一条常驻通知“书架没有更新”（带原因与“重试”），再失败只换内容不堆第二条，刷新成功后收回；某部作品的统计取不到时只影响那一部，按 `stale` 或 `none` 显示。

**欢迎页**（作品打开之后的那一页，贡献到编辑器的页面贡献点 `editor.pages`，[workbench.editor](editor.md) 输出 33）

18. 内容：书名（显示名）、简介（没有时写“还没有简介”）与统计（字数 · 篇数，过时的带“统计于…”，还没统计写“尚未统计”，与书卡同一写法）；“开始”里是主按钮“新建章节”、快捷入口与“回到书架”；“最近打开”是编辑器的最近打开（[workbench.editor](editor.md) 输出 31）的前 5 个，写出所在目录，没有时一句“还没有打开过文件”；“入门”是三条固定提示，第二条带命令面板的快捷键。没有绑定项目的窗口只显示“没有打开作品”与“回到书架”。
19. 动作：“新建章节”与章节目录新建走同一条路（命令 `nbook.canon.new-chapter`，[`canon.author-ui`](../canon/author-ui.md) 输出 62）：文件建在 `manuscripts.binder/`、登记进 `binder.xml`、排在章节目录末尾，并以正式标签打开；失败时按钮下写出原因（文件建好了但打不开时写“建好了 X，但打不开”与原因）；快捷入口是项目根下名字以“大纲”“设定”开头的文件与文件夹（大纲在前，同类按名字），文件点了打开，文件夹点了在资源管理器里展开并选中（`nbook.files.reveal`）；最近打开点了打开；“回到书架”执行命令 `nbook.project.back-to-shelf`（整页导航到 `/`，[workbench.commands](commands.md) 的“命令目录（项目）”）。
20. 打开：作品第一次在本窗口打开时自动打开（声明 `openOnFirstVisit`；先落在有首页的场景时让给那个首页，见 [workbench.editor](editor.md) 输出 33）；之后经“帮助 > 欢迎”（命令 `nbook.help.welcome`，命令面板里同名）打开，窗口里只有一个欢迎页；刷新后不恢复。每次成为活动标签时重新取一次作品信息与项目根的列出；取完之前（成功或失败）欢迎页根上带 `aria-busy="true"`，这时的“还没有简介”只是缺省，不是结果。

**设置窗口的“作品”分区**

21. `nbook.projects` 向设置窗口贡献 page 分区 `nbook.works`，在“作品”页最上面，column 页面，只有用户层（`layers: ["user"]`；看着一本书时显示同一个值、不能操作）。小标题“书架”。第一行“新作品放在”（作品目录，`SettingsRow`）：控件是路径文字加“更改…”；没设时路径的位置是 `library()` 给出的缺省作品目录，后面标“（缺省）”（例如 `/home/writer/Documents/NeuroBook（缺省）`），恢复默认之后同样；`library()` 失败时写一句淡色的“取不到缺省目录”，“更改…”照常可用；现在的作品目录在应用自己的数据目录里时，这一行标出错并写明要换一个。第二行“打开 NeuroBook 时”：两段的分段控件“接着写上次的作品”“先到书架”（缺省前者，设置 `nbook.projects/startupOpen`，[`runtime.projects`](../runtime/projects.md) 输出 23），点一段写进用户层；写不进去时发通知“启动时打开没有记住”，与作品目录的通知分开说。
    - “更改…”打开输出 12 的目录选择器（选目录模式），起点是现在的作品目录，没设时是缺省的作品目录。选择器是模态对话框，叠在设置窗口上面；Esc 与取消只关选择器，焦点回到“更改…”。
    - 选定后经本插件的配置服务写进用户层（`update(librarySetting, 路径, {layer: "user"})`），写入结算之前显示这次选的目录；写不进去时发通知（标题同“作品目录没写进设置”），路径回到设置里的实际值。
    - 已修改、“恢复默认”、设置文件有错误或连不上时停用，同设置窗口的其它项（[`settings.window`](../settings/settings-window.md) 输出 10、13、18）。

**案头的贡献位**

22. 贡献点 `projects.desk`：（planned）只收浏览器入口的贡献，贡献 id 以贡献方插件 id 开头，声明不用；实现是 `{load(): Promise<Component>}`，交回叠在看板娘那一格上的组件。恰好一条贡献时采用；没有或多于一条时都不采用（多于一条记诊断），`load` 失败记诊断、不采用。书架画出来时才调 `load`，（planned）绑定了项目的窗口不加载。
    - 猫始终由书架画，贡献的组件放在同一格上（不重挂猫：贡献晚到或撤回时猫的动画不从头播，（planned）换掉时也不）；组件发 `update:mood` 改猫的心情（`NeuroBookMood` 的取值），没有贡献时 `idle`。
    - （planned）组件不收属性，有单个根元素，铺满那一格（150px，案头窄于 720px 时 96px），圆角跟格子。宽窄按案头的容器查询，不另设容器；（planned）超出格子的部分（例如气泡）自己定位、不推动案头的布局。
    - 现在的贡献方是 `nbook.agent`（[agent.conversation](../agent/conversation.md) 输出 54）。

**模板建书台**（w00070 t05；后端合同见 [`runtime.projects`](../runtime/projects.md) 输出 30 到 34）

23. 呼出：书架顶部的“新建作品”、网格末尾的占位卡、列表末行、空书架的“新建作品”卡与键盘（End 加 Enter）都打开同一个模板建书台：居中的模态对话框（例外同输出 11），外框尺寸在三步里恒定（宽 `min(1040px, 容器宽 - 32px)`，高 `min(640px, 容器高 - 32px)`），切步不改变框的宽高；左栏常驻立体书封、模板气质与“开箱预置”清单，右栏是三步，内容多了在右栏里滚动。窄于 700px 时只留右栏，书封预览让位（缩到几十像素宽的书封排不下书名，裁掉半截字不如不画）。模板列表在建书台打开时取一次（`templates()`），取不到时第一步写原因与“重试”，不影响“快速新建空白作品…”。
24. 择书格（第一步）：分类标签“全部 / 题材模板 / 示例样书 / 插件扩展”（只列有模板的分类）加模板单选列表；选中的模板驱动左栏的书封（主题色取模板预设）与预置清单。页脚左边是“快速新建空白作品…”（关掉建书台，改开输出 11 的对话框）。
25. 一键装入：选中示例书（分组 `sample`）时页脚多一个“一键装入书架并打开”；空书架的“体验样书”卡走同一条。零表单：书名取模板标题里括起来的部分（《星瑕》得“星瑕”），简介取模板的 `description`，建在作品目录下，成功后按模板的 `initialScene` 直接进入作品。同名目录已存在时：它已经是一部作品（装过一次）就打开它，不在书架上的先登记；只是个普通目录就换成“书名 2”这样的下一个名字新建。别的失败同输出 28。进行中卡片停用并写“正在装入…”。
26. 题书名（第二步）：书名（必填）、一句话简介（选填）、主题色（模板预设色加五档作品色板，外加“自定义…”；缺省沿用预设色）、封面（上传、换、移除，类型与大小规则同输出 11）、模板声明的选项（`text` 输入框、`boolean` 开关、`choice` 下拉；没有声明选项的模板没有这一区），保存位置默认折叠成一行路径，展开后是路径输入框与“浏览…”（目录选择器叠在建书台上，规则同输出 12）。左栏书封随书名、主题色与封面实时更新。书名空着时不能往下走，不在字段下插字。不提供横排与竖排书脊的切换：封面版式没有进身份文件，只在预览里生效建完即丢。
27. 启程方式（第三步）：直接落笔（写作景）、先逛设定（设定景）、和 AI 一起开书（Agent 景）；缺省取模板的 `initialScene`（`world` 为设定景，其余为写作景）。主按钮“创建并进入”：先带模板新建（选项只带与缺省不同的键；主题色只在用户改成别的颜色时才在建好后写一次，缺省沿用服务端已写的预设色），再按输出 11 的次序传封面、记作品目录，两步都成功后整页进入 `/?project=<短名>&scene=<writing|world|agent>`，工作台据此先落在对应场景（[`ui.workbench-shell`](../ui/workbench-shell.md) 输出 49）；有一步失败时留在书架上、新作品被选中。
28. 关闭与失败：改过输入或走过第一步之后，取消、Esc 与点遮罩先问“放弃没保存的修改？”，什么都没动时直接关；创建中停用输入与关闭。服务端的失败原因写在建书台页脚的状态行，建书台留着，并发通知的失败有：`unknown-template`、`template-unavailable`（模板现在用不了）、`invalid-template-options`、`template-failed`（初始化失败、什么也没建出来，可直接再试）与登记失败、结果未知（核对规则同“写操作的结果未知”）。针对字段的拒绝（同名目录、书名不合规、父目录不可用，同输出 11）不发通知：人在第三步时建书台退回第二步，把那个字段标红并移焦点（保存位置被拒时先展开它），用户改了书名、简介或位置后红字与状态行当场收掉。

**“一起开书”的贡献位**

29. 贡献点 `projects.opening`：声明与采用规则同 `projects.desk`（输出 22）。有贡献时书架顶部“新建作品”旁多一个“一起开书”，没有时没有这个入口，建书台照旧。打开后贡献的组件铺满窗口，书架不可交互（`inert`）；组件收到当前可选的模板与一个建书的动作（书名、简介、模板、附加的初始化段，[`runtime.projects`](../runtime/projects.md) 输出 35），建书用的还是书架自己的新建流程。组件发 `close` 时回到书架，焦点回到“一起开书”；发 `open` 时进入那部作品的写作景。同名目录、书名不合规的失败带回给组件，指到书名。现在的贡献方是 [`writing.book-opening`](../writing/book-opening.md)。

**书籍信息窗口**（开发者 2026-12-30 选定的版面与动画）

30. 打开：点标题栏的书名（命令 `nbook.project.book-info`，[`ui.workbench-shell`](../ui/workbench-shell.md) 输出 28、46），场景模式与 IDE 模式一样；再执行一次命令是请求关闭。居中的模态窗口（例外同输出 11），宽 `min(860px, 页面宽 - 40px)`，高 `min(636px, 页面高 - 32px)`。左栏是这本书、目录与两个出口（打开其他作品…、回到书架），右边是标题与眼前这一页，要点保存的页底部有操作栏。再打开时停在上次那一页的第一级。窄于 520px 时目录横排在顶上，横着滚动。
31. 动画：打开时书从标题栏的书名处飞到中间、放大、翻开封面露出窗口，有封面图用封面图；关闭不倒放，整扇窗缩向书名处。减弱动效时，或标题栏上找不到书名时，直接出现与消失。关上后焦点回到书名按钮。
32. 目录：书籍信息、开书契约、故事时间、单独设置、作品文件；“作品操作”下面是导出作品、用模板开新书。选中块滑到新的一项，内容从同一方向进来，悬停块跟着指针。名字右边可以有一小段尾注：开书契约写“已立”或“未立”，单独设置写“N 项”。用模板开新书现在做不了：照样列出、不能点，悬停与读屏给出原因。
33. “书籍信息”页：封面、书名、统计、简介、主题色。书名与简介离开输入框就存（书名按回车也算），主题色与封面选了就存；统计写成“2 卷，5 章，共 836 字”，没有分卷时不写卷，没有活页夹的书写篇数；存好时标题右边写“已保存”。书名清空后离开就恢复原来的。没存上时原因写在书名下面那一行，改过的字留着。封面规则同输出 11；没有封面图时按书名与作品色画一本。书名放不下就折行，最多三行。改完，标题栏与欢迎页跟着变。主题色有八个，选中的一颗外面是一圈同色；这本书现在的颜色不在八个里时补在末尾。下面两组是开书契约的预览（[`writing.book-opening`](../writing/book-opening.md) 的“已有作品的契约”）与“设定与文件”，后者每行写出现状，点一行进到那一页。
34. “作品文件”页：作品目录的路径（家目录写成 `~`）与“复制路径”，复制的是完整路径；这本书的设置文件（`.nbook/settings.json`）可以展开看内容，也可以关掉窗口、在设置窗口的“设置文件”里打开。“显示位置”现在做不了，停用并写明原因。
35. 没保存的改动：换页、进出二级页、点出口与关窗之前都先问，问话从窗口底部滑出，不另开一层窗口；可选继续编辑、放弃改动、保存并离开（存不了的改动没有这一项）。离开输入框就存的那几格由窗口先替用户存，存不上才问。有没保存的改动时关闭或刷新页面，浏览器会问。
36. Esc 一次退一层：问话、二级页、窗口。点遮罩与右上角的叉都是请求关闭。要打开别的窗口的动作（打开其他作品、软件设置）先关上这扇窗再做。
37. 贡献点 `projects.book-pages`：别的插件把自己管的一页放进目录。只收浏览器入口的贡献，贡献 id 以贡献方插件 id 开头；声明是标题、图标、分组（`book` 或 `actions`）、次序与要不要在“设定与文件”里列一行。实现给出组件、可选的现状（尾注与一句话，没打开过也要给得出）与可选的一块预览（画在“书籍信息”页上，只收书名、简介与“打开这一页”）；组件只在自己那一页开着时挂载，只收一个宿主对象，用它进出二级页、登记没保存的改动、在换到别处之前先处理没保存的改动、画底部操作、关窗后再做一件事。组件第一次显示时才加载，加载失败写在原处、能重试。现在的贡献方：开书契约（`nbook.book-opening`）、故事时间（`nbook.canon`）、单独设置（`nbook.settings`，[`settings.window`](../settings/settings-window.md) 的“单独设置页”）、导出作品（`nbook.export`，[`export.book`](../export/export.md) 输出 8）。
38. “故事时间”页：历法、故事起始日与正文时间词，写进这本书的设置，与设置窗口里的“故事时间”是同一份。起始日离开输入框或按回车就存，读不懂时写明怎么填、字留着；换历法模板与改时间词的跨度在二级页里，点保存才写；换历法会让几处剧情时间失效时，操作栏写出几处。写的时候别处先改过，就写明并不覆盖。

## 状态与转换

| 当前 | 事件 | 下一状态 |
|---|---|---|
| 首次加载 | 取到 | 显示书架 |
| 首次加载 | 失败 | 整页出错，带重试 |
| 显示书架 | 刷新失败 | 保留数据，常驻通知“书架没有更新” |
| 显示书架 | 刷新成功 | 更新数据，通知收回 |
| 显示书架 | 选中的作品被移出或不在了 | 选中相邻的一部；没有作品时不选中 |

时序与寿命：

- 页面卸载或隐藏后不再发出刷新；卸载前在途的响应回来时不改变任何状态；卸载时收回自己发的常驻通知。
- 新建、修改信息、封面、移出书架、打开已有作品成功后立刻刷新一次；它们的结果以服务端为准，界面不先行修改数据。
- 写操作的结果未知（请求发出后连接中断或超时）时不盲目重试：重新取书架，按本次的目标核对——新建看本次父目录下由书名生成的目录（别的目录下的同名作品不算），修改信息看这部作品是否已是提交的值，移出看它是否已不在，打开已有作品看给的目录是否已在书架上；核对上按成功处理（移出仍选中相邻的一部），核对不上才提示结果未知。

## 副作用与数据

- 视图与排序写在 `shelf-preferences`（`{view, sort}`），每个客户端一份。`view` 的取值是 `cards`、`list`。
- 作品目录写在用户层配置 `nbook.projects/library`。
- 页面本身不写作品目录里的文件；新建、修改信息、封面、移出书架由服务端执行（[`runtime.projects`](../runtime/projects.md)）。

## 失败与恢复

| 情形 | 去处 |
|---|---|
| 首次取数失败 | 原位：整页显示原因与重试；服务端的说明只记诊断 |
| 刷新失败 | 通知（常驻，带重试） |
| 新建、修改信息：字段不合规、同名目录、父目录不可用 | 字段标红，原因在对话框底部的状态行 |
| 新建、修改信息：登记失败、结果未知 | 通知，对话框留着 |
| 封面上传或移除失败 | 通知（作品本身已建成或已保存） |
| 作品目录没写进设置（新建时，或设置窗口“作品”分区里） | 通知 |
| 打开已有作品：登记失败 | 选择器底部的状态行，输入保留 |
| 移出书架被拒（`project-running`） | 通知 |
| 新标签被拦截 | 通知 |
| 齿轮的命令执行失败 | 通知 |

上表的原因都按失败码取界面语言的文字，不认识的码写“收到了无法识别的结果”并附上码。服务端的说明是诊断原文：通知放进“详情”，原位与状态行不显示、只记诊断。
| 继续写作的文件不在 | 项目照常打开，编辑器提示（[`workbench.editor`](editor.md)） |

## 边界与兼容

- 书架页只经 `nbook.projects/projects` 的远程服务取数与操作（封面经它的 HTTP 路由）；合同升级时旧页面得到 `version-changed`，按浏览器宿主的规则提示刷新。
- `/workbench` 与 `workbench.home` 由工作台定义（[`ui.workbench-shell`](../ui/workbench-shell.md)）；本页不放进入工作台的入口。

## 验收与 Smoke

1. Given 两部登记的作品，其中一部打开过并写过字，When 关闭全部窗口、等那部作品停止后打开 `/`，Then 书架显示两部作品，写过的那部有字数、片段与“统计于某时”，没打开过的写“尚未统计”；案头显示那部的最近写到与总字数。
2. Given 书架，When 点“继续写作”，Then 打开那部作品并在那个文件的末尾可以接着输入；刷新页面不再重新定位。
3. Given 作品目录没设，When 经模板建书台页脚的“快速新建空白作品…”新建作品（不改位置）并上传封面，Then 封面传好后打开新作品（整页进入它的工作台），目录建在缺省作品目录下，回到书架时它的卡片显示封面；封面没传上时留在书架上、作品被选中、失败通知可见；同名目录已存在时书名字段标红、对话框底部提示改书名或打开已有作品，表单不重排。
4. Given 一部正在打开的作品，When 从书架移除，Then 被拒并发通知；关掉它的窗口后立即移除成功，选中相邻的作品，目录还在。
5. Given 390 × 844 的窗口，When 打开书架，Then 只有列表视图，新鲜度说明可见，没有横向滚动。
6. Given 书架已显示，When 服务端暂时不可用导致刷新失败，Then 数据保留、右下角常驻通知并可重试，恢复后通知收回。
7. Given 一个已有的作品文件夹，When 经“打开已有作品”的选择器选中它并加入，Then 它出现在书架上并被选中；不存在的路径在选择器里提示原因。
8. Given 书架上有作品，When 点网格末尾或列表末行的“新建作品”，Then 打开模板建书台；键盘在网格里按 End 再按 Enter 同样打开，选中的作品不变。
9. Given 快速新建作品的对话框（经建书台页脚进入），When 什么都没改就点遮罩，Then 对话框关闭；When 填了书名再点遮罩，Then 先问“放弃没保存的修改？”，选“继续编辑”回到表单、书名还在；When 点“浏览…”，Then 目录选择器叠在新建对话框上面，点遮罩不关，按 Esc 只关选择器、焦点回到“浏览…”；When 打开主题色的“自定义…”，Then 取色面板显示在对话框之上、色相条可以拖动。

10. Given 带书名与简介、根下有 `大纲.md` 与 `设定/` 的作品，When 新客户端打开它，Then 欢迎页自动打开、是唯一的标签，书名、简介、统计行、“打开大纲”“打开设定”与入门都在，最近打开写“还没有打开过文件”；When 刷新，Then 欢迎页不恢复。
11. Given 欢迎页，When 点“新建章节”两次（中间切回欢迎页），Then 章节目录先后多出两章，文件都在 `manuscripts.binder/` 里，都以正式标签打开，项目根没有多出文件。
12. Given 欢迎页，When 点“打开大纲”，Then 大纲以标签打开、之后出现在最近打开里；When 点“打开设定”，Then 资源管理器里 `设定` 展开并选中；When 从“帮助”菜单点“欢迎”，Then 切回同一个欢迎页、标签不多出一个；When 点“回到书架”，Then 整页导航到书架页。
13. Given 书架，When 点右上角的齿轮，Then 打开设置窗口、齿轮按下；When 在“作品”分区点“更改…”，Then 目录选择器叠在设置窗口上面，按 Esc 只关选择器、焦点回到“更改…”；When 选定一个目录，Then 它写进用户层设置、分区显示这个路径；When 恢复默认，Then 键从设置里删掉、回到显示缺省作品目录并标“（缺省）”。
14. Given 空书架（模板服务列得出示例书），When 在 1440 宽打开书架，Then 三张卡等宽（宽度差不超过 1px）、同行等高，卡内文字不被裁；When 窗口宽度不足 720px，Then 三张卡单列排开、没有横向滚动；When 点“新建作品”，Then 呼出模板建书台而不是快速新建对话框。
15. Given 模板建书台，When 依次走过三步（择书格、题书名、启程），Then 外框的宽高在三步里不变（0 像素跳动）；When 筛“示例样书”，Then 列表里只有示例书且被选中、左栏显示它的书封与预置清单；When 在第二步改书名，Then 左栏书封上的字实时变化。
16. Given 空书架，When 点“体验样书”，Then 零表单建出《星瑕》并整页进入它的工作台（地址里不留 `scene`）；When 第二次从建书台装入，Then 打开已有的那一部，书架上仍只有一部《星瑕》。
17. Given 模板建书台，When 在第三步创建时书名与已有目录同名，Then 建书台退回第二步、书名标红并得到焦点、原因在页脚，不发通知；When 改了书名，Then 红字收掉。Given 模板建书台，When 选“东方仙侠”、题名并选“和 AI 一起开书”后“创建并进入”，Then 作品目录里有项目层的历法设置与示例条目、进入后处在 Agent 景；When 点页脚的“快速新建空白作品…”，Then 建书台关闭、打开输出 11 的对话框。
18. Given 打开了作品的窗口，When 点标题栏的书名，Then 直接打开书籍信息窗口、不出菜单；When 改书名按回车、改简介后不离开输入框就按 Esc，Then 两样都写进作品的身份文件，标题栏显示新书名，窗口关上、焦点回到书名按钮；刷新后仍是新书名。
19. Given 书籍信息窗口的“故事时间”，When 选了别的历法模板没保存就按 Esc 或点遮罩，Then 窗口底部问怎么处理；When 继续编辑，Then 选择还在；When 放弃改动，Then 窗口关上、作品设置没有变。
20. Given 场景模式的六个场景与 IDE 模式，When 在每一处点书名，Then 打开的都是同一扇窗。
21. Given 有活页夹、没立过契约的作品，When 打开书籍信息窗口，Then 统计写出卷数与章数，契约写着还没立；When 点“现在立契约”、写一句话并保存，Then 目录尾注变成“已立”，预览写着那句话，刷新后仍在。

Smoke：`e2e/bookshelf.e2e.ts`（生产构建、真实服务端与项目子进程、本机 Chrome）；模板建书台与空书架（验收 14 到 17）为 `e2e/bookshelf-templates.e2e.ts`；Lab 场景 `BookshelfPage`、`ShelfDesk`、`ShelfCards`、`BookCard`、`BookCover`、`ShelfList`、`ProjectInfoDialog`、`PathPickerDialog`、`WelcomePage`、`WorksSettingsPage`、`BookInfoDialog`；欢迎页 `e2e/welcome.e2e.ts`；书籍信息窗口（验收 18 到 21）`e2e/book-info.e2e.ts`。

## 实现合同

- **公开入口**：`nbook/plugins/projects/shared/contracts`（远程合同与 `ShelfItemSchema`、`librarySetting`）、`nbook/plugins/projects/shared/cover`（封面规则与地址）、`nbook/plugins/projects/shared/shelf`（界面类型与 `projectDisplayName`）、`nbook/plugins/projects/shared/project-url`（打开某个项目的地址 `projectUrl`，开发模式的样例作品也用它）；页面模型 `createShelfPage`（`web/shelf-page.ts`）与组件是 `nbook.projects` 的内部实现。
- **owner 与依赖方向**：书架页只经 `nbook.projects/projects` 的远程服务与封面路由取数与写入（[`runtime.projects`](../runtime/projects.md) 输出 17 到 21），用工作台的通知服务、首页贡献点 `workbench.home`、命令服务、公开状态（齿轮的按下态）与宿主的整页导航、新标签页、设置与 Storage（偏好记录）；“作品”分区经设置的贡献点 `settings.pages` 交给设置窗口，写作品目录用本插件自己的配置服务；书架页不引用编辑器，继续写作只经地址参数（[`workbench.editor`](editor.md) 输出 29）；欢迎页贡献到编辑器的页面贡献点 `editor.pages`，经命令打开文件（`nbook.editor.open`）、揭示文件夹（`nbook.files.reveal`）与打开页面（`nbook.editor.open-page`），只引用编辑器的共享合同。目录选择器用本插件的 `FileBrowser`（`web/components/FileBrowser.vue`），数据来源只有 `browse`（书架与“作品”分区共用 `web/browse.ts`）。
- **关键不变量**：
  - 同一时间至多一个书架请求在途，页面隐藏时不刷新，卸载后迟到的响应不改状态（验收 6 与状态表）。
  - 新建、修改信息、移出成功后以服务端的结果刷新，界面不先行改数据；移出后选中相邻的一部、焦点回到书架（验收 4）。
  - 首页贡献的组件不取布局 store；没有贡献或贡献多于一个时回到空工作台（[`ui.workbench-shell`](../ui/workbench-shell.md) 输出 36）。

## 证据

- 批准依据：齿轮代替设置菜单与“作品”分区（输出 1、12、21，验收 13）为 t80 计划（记录在主工作区 master 的 `.agents/works/w00017-application-runtime-architecture/tasks/t80-settings-ui/plan.md`）第 6 节，开发者 2026-10-12 批准；欢迎页（输出 18–20、验收 10–12）为 [t79 计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t79-workbench-polish/plan.md) 第 6 节，开发者 2026-10-12 确认；提案 [书架页](../../proposals/bookshelf.md)（开发者 2026-10-10 同意全部推荐；2026-10-11 改为卡片与列表、加封面与案头，见决策记录）；取舍见 [w00017 待确认清单](../../../.agents/works/w00017-application-runtime-architecture/pending-confirmations.md) 2026-10-10 的 t75 条目（按推荐先做，开发者 2026-10-14 整体追认）；书籍信息窗口（输出 30 到 38、验收 18 到 20）为开发者 2026-12-30 在 w00076 t20 选定（左边目录、右边内容，打开用“抽书”、关闭往左上角缩小、带封面）。
- 模板建书台（输出 23 到 28）：实现 [`web/components/TemplateStudioDialog.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/TemplateStudioDialog.vue) 与 [`web/studio-model.ts`](../../../packages/neuro-book/src/plugins/projects/web/studio-model.ts)，宿主接线在 `BookshelfHost.vue`；真机截图（浅色与暗色的空书架三卡、建书台三步、窄屏、一键装入成功）在 [t05 的证据目录](../../../.agents/works/w00070-onboarding-and-writing-loop/tasks/t05-templates-studio-ui/evidences/)；启动场景参数见 [`ui.workbench-shell`](../ui/workbench-shell.md) 输出 49。
- 实现入口：[`web/shelf-page.ts`](../../../packages/neuro-book/src/plugins/projects/web/shelf-page.ts)（取数、刷新与动作）、[`web/bookshelf-home.ts`](../../../packages/neuro-book/src/plugins/projects/web/bookshelf-home.ts)、[`web/components/BookshelfHost.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/BookshelfHost.vue)、[`web/components/BookshelfPage.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/BookshelfPage.vue) 及同目录的案头、卡片、封面、列表、作品信息对话框与目录选择器组件、[`web/shelf-preferences.ts`](../../../packages/neuro-book/src/plugins/projects/web/shelf-preferences.ts)；“作品”分区 [`web/works-section.ts`](../../../packages/neuro-book/src/plugins/projects/web/works-section.ts)、[`web/components/WorksSettingsPage.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/WorksSettingsPage.vue)、共用的列目录 [`web/browse.ts`](../../../packages/neuro-book/src/plugins/projects/web/browse.ts)；首页贡献点在工作台（[ui.workbench-shell](../ui/workbench-shell.md) 输出 36）；案头的贡献位（输出 22）：[`projects/web/desk.ts`](../../../packages/neuro-book/src/plugins/projects/web/desk.ts)、[`web/components/ShelfDesk.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/ShelfDesk.vue)；书籍信息窗口（输出 30 到 38）：状态与“先问再走”在 [`web/book-info.ts`](../../../packages/neuro-book/src/plugins/projects/web/book-info.ts)，贡献点在 [`shared/book-pages.ts`](../../../packages/neuro-book/src/plugins/projects/shared/book-pages.ts)，窗口是 [`BookInfoDialog.vue`](../../../packages/neuro-book/src/plugins/projects/web/components/BookInfoDialog.vue)；组件测试 [`BookInfoDialog.dom.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/components/BookInfoDialog.dom.test.ts)、[`BookTimePage.dom.test.ts`](../../../packages/neuro-book/src/plugins/canon/web/components/settings/BookTimePage.dom.test.ts)、[`welcome.dom.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/welcome.dom.test.ts)（欢迎页跟着新书名），真实浏览器 [`book-info.e2e.ts`](../../../packages/neuro-book/e2e/book-info.e2e.ts)。
- 合同测试：欢迎页（输出 18–20）为 [`welcome.e2e.ts`](../../../packages/neuro-book/e2e/welcome.e2e.ts)（新建章节，场景 11）、[`web/welcome.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/welcome.test.ts)（快捷入口的筛选与次序）、组件测试 `WelcomePage.dom.test.ts`、[`projects.test.ts`](../../../packages/neuro-book/src/plugins/projects/projects.test.ts) 的命令登记（`nbook.help.welcome`）；[`shelf-page.test.ts`](../../../packages/neuro-book/src/plugins/projects/shelf-page.test.ts)（输出 9 到 17 与状态表：真实服务端与浏览器实例、真实通知队列、注入时钟）、[`shelf-format.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/shelf-format.test.ts)、组件测试 `BookshelfPage.dom.test.ts`（焦点交回书架）、`ShelfCards.dom.test.ts`、`ShelfDesk.dom.test.ts`、`ShelfList.dom.test.ts`、`ProjectInfoDialog.dom.test.ts`、`PathPickerDialog.dom.test.ts`、`TemplateStudioDialog.dom.test.ts`（输出 23 到 28：真实模板声明列表、分类筛选、示例书一键装入、选项按种类渲染、启程方式缺省与提交、关闭先问放弃）、`BookshelfHost.dom.test.ts`（建书台提交的次序与失败留在建书台、样书卡零表单与重复装入）、[`studio-model.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/studio-model.test.ts)（分类、六档色板、选项缺省值、启程方式映射、示例书书名）、`WorksSettingsPage.dom.test.ts`（输出 21：没设时的缺省目录与取不到时的说明、选定后写进用户层、写不进去发通知并回到实际值、层不可写时停用）；案头的贡献位（输出 22）：[`projects/web/desk.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/desk.test.ts)、[`ShelfDesk.dom.test.ts`](../../../packages/neuro-book/src/plugins/projects/web/components/ShelfDesk.dom.test.ts)、[`bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)（书房）
- Smoke：欢迎页为 [`welcome.e2e.ts`](../../../packages/neuro-book/e2e/welcome.e2e.ts)（验收 10–12）；[`bookshelf.e2e.ts`](../../../packages/neuro-book/e2e/bookshelf.e2e.ts)（验收 1 的无统计部分、3、4、5、7、8、9、13；3、9 经建书台页脚的“快速新建空白作品…”进入）、[`bookshelf-templates.e2e.ts`](../../../packages/neuro-book/e2e/bookshelf-templates.e2e.ts)（验收 14 到 17：空书架三卡等宽等高与窄屏单列、建书台三步外框恒定与分类筛选、示例书一键装入与重复装入、按题材模板建书并落在所选场景）、[`bookshelf-stats.e2e.ts`](../../../packages/neuro-book/e2e/bookshelf-stats.e2e.ts)（验收 1、2）；验收 6 由 `shelf-page.test.ts` 的刷新失败一组覆盖；Lab 场景 `BookshelfPage` 等（[`lab:shot` 截图](../../../.agents/works/w00017-application-runtime-architecture/tasks/t76-bookshelf-polish/evidences/)）
