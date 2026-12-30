---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: export.book
owners:
  - nbook.export
---

# 作品导出与格式扩展

## 目标与非目标

给作者一套把作品按真实书稿顺序导出为标准交付文件的能力，并给内置与第三方插件开放统一的导出格式扩展点 `export.formats`：任何插件都可声明格式元数据、声明式选项 Schema 与后端生成函数，导出对话框完全由已注册格式列表动态渲染，新增导出格式无需修改界面代码。`nbook.export` 自身经同一通道自举注册三种内置格式：EPUB 3（`.epub`）、Markdown（`.md` / `.zip`）与纯文本 TXT（`.txt` / `.zip`）。

明确不承诺：

- 不导出 `.nbook/` 内部元数据、未列入 `manuscripts.binder/binder.xml` 的草稿文件、设定库目录（`.content/`）、会话记录或隐藏文件。
- 不把创作批注（`<comment>`、`<inline-comment>`）的私密意见属性（`body`、`id`）、章节级 YAML frontmatter 或 HTML 注释（`<!-- … -->`）写入任何导出产物。
- 不依赖 Pandoc、Calibre 等外部命令行程序；打包与转码在服务端进程内完成。
- 不提供向第三方网文平台或云存储的在线直传；只产出下载到本地的文件流。

## 术语与参与者

- **导出格式（Export Format）**：向贡献点 `export.formats` 提交的一条声明与服务端生成实现，规定格式身份、名称、扩展名、默认 MIME、排序、声明式选项与字节生成逻辑。
- **书稿目录（Manuscript Outline）**：由作品 `manuscripts.binder/binder.xml` 决定的真实分卷与章节顺序（[`workspace.folder-kinds`](../workspace/folder-kinds.md)）。不属于任何 `<group>` 的顶层章节归入无名顶层组，嵌套的 `<group>` 以 ` / ` 连接卷名形成分卷标题。
- **净化正文**：章节 `.md` 源文件剥离 UTF-8 BOM、头部 YAML frontmatter、HTML 注释，并将批注标签解包为纯正文（丢弃批注属性）后的书稿内容。
- **导出范围**：一次导出选中的章节集合，分“全书”“选定章节”“当前章节”三种选法。

## 输入与前置条件

- **目标作品**：已在服务端项目登记表中的作品（[`runtime.projects`](../runtime/projects.md)）。作品可以正在窗口中打开，也可以处于停止状态（例如从书架卡片直接导出）。
- **贡献点 `export.formats`**：由 `nbook.export` 定义在服务端（`implementation: "required"`，`idPrefix: "plugin"`），并登记在宿主特性表 `HOST_FEATURES`。声明形状：

  ```ts
  type ExportOptionCondition = {
      readonly key: string;
      readonly equals: string | boolean;
  };

  type ExportFormatOption =
      | {
          readonly key: string;
          readonly kind: "boolean";
          readonly title: LocalizedText;
          readonly default: boolean;
          readonly requires?: "cover";
          readonly when?: ExportOptionCondition;
      }
      | {
          readonly key: string;
          readonly kind: "choice";
          readonly title: LocalizedText;
          readonly choices: ReadonlyArray<{readonly value: string; readonly title: LocalizedText}>;
          readonly default: string;
          readonly when?: ExportOptionCondition;
      }
      | {
          readonly key: string;
          readonly kind: "text";
          readonly title: LocalizedText;
          readonly placeholder?: LocalizedText;
          readonly maxLength?: number;
          readonly default: string;
          readonly when?: ExportOptionCondition;
      };

  interface ExportFormatDeclaration {
      readonly title: LocalizedText;
      readonly summary: LocalizedText;
      /** 主扩展名，不含前导点，小写字母数字，例如 "epub"、"md"、"txt"。 */
      readonly extension: string;
      readonly mime: string;
      readonly icon?: string;
      /** 对话框排序权重，缺省 100；同权重按格式 id 码元顺序。 */
      readonly order?: number;
      readonly options?: ReadonlyArray<ExportFormatOption>;
  }
  ```

- **贡献声明校验规则**：

  | 规则 | 不满足时 |
  |---|---|
  | 只能在 `server` 入口声明并交出实现 | `rejected`（`invalid-declaration` 或 `implementation-required`） |
  | 格式 id 以贡献方插件 id（或保留发布者）加 `.` 开头；同一 id 重复登记 | 前缀不合单条 `invalid-declaration`；重复 id 双方 `duplicate-contribution` |
  | `extension` 匹配 `^[a-z0-9]+(?:\.[a-z0-9]+)*$`，`mime` 非空，`options` 至多 16 项且 `key` 互不重复 | `rejected`（`invalid-declaration`） |
  | `choice` 的 `default` 必须出现在 `choices` 中；`when.key` 必须指向同一格式已声明的其它选项 | `rejected`（`invalid-declaration`） |

- **激活事件前缀**：`nbook.export` 拥有前缀 `onExportFormats`。列出可用格式与执行导出前触发 `onExportFormats:use`，使按需激活的第三方格式插件不必随服务端启动常驻。

## 输出与可观察行为

### 格式扩展与书稿读取

1. **格式目录与动态渲染**：远程服务 `nbook.export/export` 的 `prepare({projectId})` 返回作品信息、书稿目录与当前全部已交付的导出格式（按 `order` 升序、再按 `id` 码元序排列）。导出对话框的格式列表与选项表单全部由该返回列表动态生成，不硬编码具体格式 id。
2. **书稿顺序与范围**：书稿章节严格按 `manuscripts.binder/binder.xml` 的出现顺序读取：
   - 章节标题优先取 `binder.xml` 中 `<chapter title>` 的非空值，其次取章节文件名 `<五位编号>-<章名>.md` 中的章名段，均为空时按导出语言回退为“第 N 章”或 `Chapter N`。
   - 登记在 `binder.xml` 中但磁盘尚无对应 `.md` 文件的空章保留在目录中，字数为 0、正文为空；磁盘上存在但未列入 `binder.xml` 的文件、以 `.` 开头的隐藏路径、`.nbook/` 目录及作品其它文件夹一律不进入目录与导出产物。
   - 作品尚无 `manuscripts.binder/binder.xml` 时目录为空（0 章），对话框提示作品尚无章节并禁用导出按钮；`binder.xml` 存在但 XML 结构损坏时返回 `binder-invalid`。
3. **私密内容零泄漏净化**：每章源文在交给任何格式生成器前统一完成净化：
   - 剥离 UTF-8 BOM 与合法头部 YAML frontmatter；
   - 基于 `@notnotype/nb-markdown-core` 词法树解包行内与块级批注（`<comment>`、`<inline-comment>`），只保留批注包裹的正文内容，彻底丢弃 `body`、`id` 等批注属性；若存在无法闭合或畸形的批注标签残片，一并剥离标签壳或按失败关闭拦截，确保输出字节中零 `<comment` / `<inline-comment` 残留；
   - 剥离 HTML 注释 `<!-- … -->` 与未引用的链接定义块；
   - 每章字数按 `countWords(源文, BUILTIN_DIALECT_TABLE)` 计算，与章节目录和书架统计口径一致。
4. **选项校验与默认值补齐**：执行导出时按目标格式声明的 `options` 逐键校验请求传入的 `options`：未知键或值类型、候选不符返回 `invalid-options`；未传入的键补齐声明的 `default`；声明了 `requires: "cover"` 而作品当前无可用封面时，生成上下文中的 `book.cover` 为 `null`。

### 三种内置格式

5. **EPUB 3（`nbook.export.epub`，`.epub`，`application/epub+zip`）**：
   - 选项：`paragraphIndent`（正文首行缩进两格，默认 `true`）、`includeCover`（包含作品封面，默认 `true`，`requires: "cover"`）、`includeTitlePage`（包含书名与简介扉页，默认 `true`）、`volumePages`（独立分卷扉页，默认 `true`）。
   - ZIP 容器满足 OCF 3.3：`mimetype` 为归档首个条目（偏移 0），采用 Store 无压缩方式（压缩方法 0），本地文件头不含扩展字段（extra length 为 0），内容精确为 20 字节 `application/epub+zip`。
   - 归档结构包含 `META-INF/container.xml`、`OEBPS/content.opf`（EPUB 3.0 package，`dc:identifier`、`dc:title`、`dc:language`、可选 `dc:creator` 与 `dc:description`、`dcterms:modified` UTC 时间戳）、`OEBPS/nav.xhtml`（`properties="nav"`，反映分卷与章节层级）、`OEBPS/toc.ncx`（EPUB 2 兼容目录）、`OEBPS/styles/book.css`、可选封面图与 `cover.xhtml`、可选 `titlepage.xhtml`、可选分卷页与按章独立的 `OEBPS/text/ch-NNNN.xhtml`。
   - 全部 XML 与 XHTML 文件严格剔除 XML 1.0 非法控制字符，并对正文与属性中的 `&`、`<`、`>`、`"`、`'` 执行严格 XML 转义，所有空元素按 XHTML 自闭合（`<br/>`、`<hr/>`、`<img …/>`），不输出未声明的 HTML 命名实体（如 `&nbsp;`），确保包含 `<script>`、`&`、`<` 或特殊符号的章节在标准 EPUB 阅读器中正常解析打开。
6. **Markdown（`nbook.export.markdown`，`.md` 或 `.zip`）**：
   - 选项：`packaging`（`"single"` 单文件合并 `.md` ｜ `"split-zip"` 按卷章结构化目录打包 `.zip`，默认 `"single"`）、`headerStyle`（`"frontmatter-toc"` YAML Frontmatter 加目录 ｜ `"frontmatter"` 仅 YAML Frontmatter ｜ `"toc"` 仅书名与目录 ｜ `"none"` 仅章节正文，默认 `"frontmatter-toc"`）。
   - 单文件模式（`text/markdown; charset=utf-8`）：按 `headerStyle` 输出 YAML Frontmatter（含安全转义的 `title`、可选 `author`、`description`、`chapters`、`words`）与书名及章节锚点目录；有分卷时卷标题为 `## `、章标题为 `### `，无分卷时章标题为 `## `，章内原有标题层级自动下移以避免与卷章标题冲突。
   - 目录打包模式（`application/zip`）：根下生成 `README.md` 索引页（含书籍信息与指向各章相对路径的 Markdown 链接），有分卷时按 `<两位卷序>-<安全卷名>/<三位章序>-<安全章名>.md` 组织目录，无分卷时置于根下 `<三位章序>-<安全章名>.md`，每章以 `# <章名>` 开头。
7. **纯文本 TXT（`nbook.export.txt`，`.txt` 或 `.zip`）**：
   - 选项：`packaging`（`"single"` 整本合并 `.txt` ｜ `"split-zip"` 按卷章拆分打包 `.zip`，默认 `"single"`）、`indent`（段首全角双空格 `　　` 缩进，默认 `true`）、`blankLine`（段间保留空行，默认 `true`）、`headingFormat`（`"numbered"` 标准卷章序号 ｜ `"plain"` 原标题直出，默认 `"numbered"`）、`titlePage`（附书名、作者与简介扉页，默认 `true`）。
   - 开启 `indent` 时，每段非空文本先去除原有行首空白再统一冠以两个全角空格 `\u3000\u3000`，避免重复缩进；`"numbered"` 模式下若原卷名或章名已以“第…卷/部/章/节/回/话”或 `Volume` / `Chapter` 序号开头，则保持原题不重复叠加序号。
   - 拆分打包模式（`application/zip`）按卷建立子文件夹（无分卷时平铺），每章输出独立 UTF-8 `.txt` 文件；开启 `titlePage` 时另附 `00-书籍信息.txt`（英文界面为 `00-book-info.txt`）。

### 入口、导出对话框与下载保存

8. **触发入口**：
   - 命令 `nbook.export.book`（标题“导出作品…” / `Export Book…`，参数 `{projectId?: string, chapterId?: string}`）：在绑定作品的窗口中省略 `projectId` 时导出当前窗口绑定的作品，若当前活动编辑器正打开 `manuscripts.binder/` 下的章节则将其记为“当前章节”候选；在未绑定作品的书架窗口中省略 `projectId` 时先经工作台选择面板列出书架作品供选择，带 `projectId` 时直接打开该作品的导出对话框。
   - “文件”菜单（`workbench.titlebar-menu` 的 `file` 组 `1_open` 节；场景模式在 ☰ 里）提供“导出作品…”。
   - 书籍信息窗口（[`workbench.bookshelf`](../workbench/bookshelf.md) 输出 37）有“导出作品”一页：格式、范围、署名、版式的选择规则与导出对话框相同，没有成书试样；直接在这一页导出，不再打开对话框，进度与结果写在窗口底部。
   - 目录视图（`nbook.canon.chapters`）的“更多”菜单提供导出作品入口。
   - 书架页卡片视图与列表视图每部作品的“更多”操作菜单提供“导出作品…”，点击直接为该作品打开导出对话框，无需先进入工作台。
9. **编辑器未保存正文先行落盘**：在绑定了该作品的工作台窗口中打开导出或点击“导出”前，若编辑器文档协调服务（`nbook.editor/documents`）中存在 `project://manuscripts.binder/` 下的未保存修改，先请求保存；保存失败被阻断时在对话框状态行给出原因，不导出过期的旧磁盘版本。
10. **导出对话框（`ExportDialog`）交互与布局**：
    - 外框采用两栏无通栏头尾横条的“精装成书台”浮窗（宽度恒定 `736px`，中轴竖线上下内缩不触边、不与右栏底栏横线交成“工”字）：左栏陈列随所选格式、作者署名与版式开关实时联动的实体成书试样（EPUB 布纹/素宣封面、扉页夹层、书口分卷签与露边正文内页；Markdown / TXT / 扩展插件格式单卷或 ZIP 叠页稿笺）与产物铭牌；右栏顶部以 3 列自适应浅槽瓷砖展示 `export.formats` 已注册的全部导出格式；窄于 680px（含 `390 × 844`）时自动收敛为顶部紧凑成书横幅与单列纵向布局，无页面级横向溢出。
    - 范围选择支持“全书”“选定章节”“当前章节”三档（无当前活动章节时“当前章节”禁用并标明原因）；切换到“选定章节”时展开分卷章节勾选树，支持“全选”“反选”与按卷整组勾选（部分勾选时卷复选框显示半选态）；摘要栏以等宽数字（`tabular-nums`）实时预览当前选中的章数与总字数。
    - 作者署名输入框允许选填笔名，非空时按客户端记住（`nbook.storage` 用户分区本地记录），下次打开自动预填。
    - 选中章数为 0 或无可用导出格式时，“导出”主按钮禁用并在状态槽写明原因。
11. **HTTP 下载流与完成反馈**：
    - 点击“导出”后向服务端 `POST /api/nbook.export/download` 发送 `{projectId, formatId, chapterIds, author, locale, options}`；服务端校验通过后直接流式返回二进制响应体，附 `Content-Type`、`Content-Length`、遵循 RFC 5987 的 `Content-Disposition: attachment` 与 `X-Export-Filename`。
    - 浏览器接收字节流并触发标准 Blob 文件下载，按钮在导出期间显示进行中状态；完成后对话框不强制关闭（方便作者顺手再导出一份其它格式），底部 `role="status"` 状态槽不抢焦点地播报输出文件名与格式化后的文件大小（如 `已导出 星瑕.epub · 10.0 KB`）。

## 状态与转换

| 当前状态 | 事件 | 下一状态 | 可观察结果 |
|---|---|---|---|
| 关闭 | 执行 `nbook.export.book` 选定作品 | 读取准备中 | 对话框打开，显示加载态（`aria-busy="true"`），请求 `prepare` |
| 读取准备中 | `prepare` 成功 | 就绪 | 默认选中首个格式与“全书”范围（指定了 `chapterId` 时为“当前章节”），显示章数与总字数 |
| 读取准备中 | `prepare` 失败 | 读取失败 | 显示失败原因与“重试”按钮 |
| 就绪 | 切换格式 / 范围 / 勾选章节 / 修改选项 | 就绪 | 实时重算选中章数、总字数与可见选项；切换后清除上一次的完成或错误提示 |
| 就绪（选中 ≥ 1 章） | 点击“导出” | 导出中 | 主按钮进入忙碌态，输入控件锁定；发起下载流请求 |
| 导出中 | 下载流完成并触发保存 | 就绪（带完成摘要） | 页脚 `role="status"` 显示已导出文件名与字节大小，焦点保持原位 |
| 导出中 | 服务端拒绝或网络中断 | 就绪（带错误状态） | 页脚状态行以危险色显示具体失败原因，保留用户已选范围与选项供重试 |
| 任意打开态（非导出中） | 点击“取消”、按 `Escape` 或点遮罩 | 关闭 | 对话框收起，焦点归还触发前元素；在途的准备请求作废 |

时序与寿命：

- 同一窗口同一时间至多打开一个导出对话框；再次触发导出命令时切换到目标作品并重新读取最新目录。
- 格式提供方插件在运行期停止或撤回贡献后，下一次 `prepare` 不再列出该格式，对该格式的下载请求立即返回 `unknown-format`。
- 对话框关闭后，迟到的 `prepare` 响应直接丢弃，不改写下一次打开的状态。

## 副作用与数据

- **只读作品目录**：导出过程只读取作品目录中的 `.nbook/project.json`、封面图片与 `manuscripts.binder/` 下的清单及章节文件，不在作品目录内创建、修改或留下任何临时文件。
- **客户端偏好记忆**：在 `nbook.storage` 的 `user` 分区（`locality: "local"`）保存记录 `export-preferences`（版本 1：`{formatId, author}`），记住作者上次选用的格式 id 与作者署名；上次的格式已不可用时自动回退到当前列表首项。
- **诊断记录**：格式生成器抛出未预期异常时，服务端以 `export.format-failed` 记入诊断（含格式 id 与脱敏原因），不使服务端或 `nbook.export` 入口停止。

## 失败与恢复

| 编号 | 失败码 | 触发条件 | 恢复与呈现 |
|---|---|---|---|
| 1 | `unknown-project` | `projectId` 不在服务端项目登记表中，或作品目录已不可访问 | 对话框显示作品不存在或无法访问，提示返回书架刷新 |
| 2 | `identity-invalid` | 作品 `.nbook/project.json` 缺失或损坏 | 显示作品身份文件损坏原因，不执行导出 |
| 3 | `binder-invalid` | `manuscripts.binder/binder.xml` 存在但 XML 无法解析或结构非法 | 显示章节清单损坏原因，不猜测文件顺序 |
| 4 | `unknown-format` | 请求的 `formatId` 未注册或提供方插件已停用 | 状态行提示所选格式不可用，重新刷新可用格式列表 |
| 5 | `invalid-options` | 请求的 `options` 含未知键或值不合该格式的选项声明 | 状态行提示选项无效并重置为格式默认选项 |
| 6 | `empty-selection` | `chapterIds` 为空，或筛选后没有任何属于该书目录的章节 | 前端事先禁用导出按钮；直接请求接口时返回 400 `empty-selection` |
| 7 | `private-note-leak` | 净化后复扫仍检出残留的批注标签残片 | 失败关闭（422），拒绝产出可能泄漏私密批注的文件并在状态行提示检查该章批注语法 |
| 8 | `format-failed` | 格式生成器执行抛错或返回非法产物（空文件名、非字节内容） | 服务端记诊断并返回 500 `format-failed`，对话框保留全部选择供重试或切换其它格式 |

## 边界与兼容

- **公开合同**：`nbook/plugins/export/shared/contracts` 导出贡献点常量 `EXPORT_FORMATS_POINT`（`"export.formats"`）、激活事件 `ON_EXPORT_FORMATS`（`"onExportFormats:use"`）、命令常量 `EXPORT_BOOK_COMMAND`（`"nbook.export.book"`）、远程合同 `exportRemoteContract`（`nbook.export/export` 版本 1）以及格式声明与生成上下文的 TypeScript 类型。
- **宿主特性**：`export.formats` 登记于 `HOST_FEATURES`；第三方插件在服务端入口向 `export.formats` 提交贡献时，`nbooke build` 自动将其写入插件清单的 `hostFeatures`。
- **SDK 规划**：第三方插件现阶段可直接通过 `plugin.entry({location: "server", activationEvents: ["onExportFormats:use"], rawContributions: ...})` 向 `export.formats` 注册自定义导出格式；后续在 `@notnotype/nb-plugin-sdk/export`（仅服务端可用，`browser: false`）提供绑定插件 id 的类型化助手 `exportFormat(plugin, {name, ...declaration})` 与 `ExportGenerateContext` 类型再导出（planned）。
- **文件名安全**：服务端对生成器给出的 `fileName` 统一剔除路径分隔符、控制字符与 Windows 保留非法字符（`\ / : * ? " < > |`），空白或仅剩点的名称回退为 `book.<extension>`，防止路径穿越或下载命名失败。

## 验收与 Smoke

1. **格式扩展与动态渲染**：测试插件通过 `export.formats` 注册第 4 种带自定义布尔与下拉选项的导出格式后，`prepare` 与导出对话框自动渲染该格式及其选项，调用下载端点产出该格式的自定义字节；两个插件注册同一格式 id 时双双被拒（`duplicate-contribution`），不影响内置三种格式。
2. **书稿顺序、范围筛选与零泄漏**：对含多卷多章、空卷、未列入 `binder.xml` 的草稿 `.md`、`.nbook/project.json`、章节 YAML frontmatter、HTML 注释及 `<comment body="私密便签">正文</comment>` 的作品，分别按“全书”“选定卷/章”“当前章节”导出 TXT、Markdown（单文件与 ZIP）和 EPUB：输出章节顺序与 `binder.xml` 完全一致，全部产物解压后均不含 `.nbook`、未列入草稿、frontmatter 内部字段及 `"私密便签"`。
3. **EPUB 3 深度合规**：解包导出的 `.epub` 二进制字节，验证首条目精确为无压缩且无扩展头的 `mimetype`（`application/epub+zip`），`META-INF/container.xml`、`OEBPS/content.opf`、`OEBPS/nav.xhtml`、`OEBPS/toc.ncx` 与全部章节 `.xhtml` 均通过严格 XML 语法校验；当章节正文含 `<script>alert(1)&</script>`、`a < b & c > d`、中文书名/章名与封面图片时，所有 XML/XHTML 合法解析且封面正确嵌入 manifest 与 spine。
4. **双入口与双主题实机闭环**：在真实构建的浏览器页面中，从书架卡片操作菜单与写作工作台菜单/目录栏均可打开导出对话框，亮色与暗色主题及 `390 × 844` 窄屏下切换三种格式、勾选章节并触发导出下载，0 控制台报错、0 横向溢出。

Smoke：导出插件契约与深度归档测试 `packages/neuro-book/src/plugins/export/export.test.ts`、组件测试 `packages/neuro-book/src/plugins/export/web/components/ExportDialog.dom.test.ts` 及真实浏览器截图验收。

## 实现合同

- 公开入口：`nbook/plugins/export/shared/contracts`（`EXPORT_FORMATS_POINT`、`ON_EXPORT_FORMATS`、`EXPORT_BOOK_COMMAND`、`EXPORT_DOWNLOAD_PATH`、`exportRemoteContract`、`ExportFormatDeclarationSchema`、`resolveExportOptions`、`isOptionVisible`、`sanitizeExportFileName`）。
- owner 与依赖方向：owner 为 `nbook.export`；服务端只读 `nbook/shared/projects`、`nbook/plugins/canon/shared/contracts` 与 `@notnotype/nb-markdown-core`，浏览器端只经 `shared/contracts` 与命令、存储、工作台协作，不跨插件导入内部实现。
- 内部不变量：
  1. 每章正文在交给任何 `export.formats` 生成实现前统一经词法级批注解包净化并复扫 `<comment` / `<inline-comment`，检出残留时失败关闭（`private-note-leak`）。
  2. EPUB 3 打包保证 `mimetype` 为 ZIP 归档偏移 0 的首个条目、压缩方法为 0（Store）、本地文件头与中央目录扩展字段长度均为 0，全部 XML 与 XHTML 剔除 XML 1.0 非法控制字符并执行严格实体转义。
  3. 章节筛选与下载流始终按 `manuscripts.binder/binder.xml` 权威顺序排列输出，不信任客户端传入的 `chapterIds` 顺序。

## 证据

- 批准依据：[书架页](../workbench/bookshelf.md)（导出入口登记）与开发者任务书（2026-12-26）
- 实现入口：[`packages/neuro-book/src/plugins/export/plugin.ts`](../../../packages/neuro-book/src/plugins/export/plugin.ts)、[`packages/neuro-book/src/plugins/export/backend/plugin.ts`](../../../packages/neuro-book/src/plugins/export/backend/plugin.ts)、[`packages/neuro-book/src/plugins/export/web/plugin.ts`](../../../packages/neuro-book/src/plugins/export/web/plugin.ts)
- 合同测试：[`packages/neuro-book/src/plugins/export/export.test.ts`](../../../packages/neuro-book/src/plugins/export/export.test.ts)、[`packages/neuro-book/src/plugins/export/locales.test.ts`](../../../packages/neuro-book/src/plugins/export/locales.test.ts)、[`packages/neuro-book/src/plugins/export/web/components/ExportDialog.dom.test.ts`](../../../packages/neuro-book/src/plugins/export/web/components/ExportDialog.dom.test.ts)
- Smoke：[`packages/neuro-book/src/plugins/export/export.test.ts`](../../../packages/neuro-book/src/plugins/export/export.test.ts)
