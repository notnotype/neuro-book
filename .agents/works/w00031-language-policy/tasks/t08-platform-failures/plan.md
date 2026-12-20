# t08 实施计划：设置、存储、项目与插件平台的失败投影

## Context

t03 计划矩阵 M3（除文件部分）、M6、M14。2026-12-19 重核现状：

- 视图外框、设置页外框、选项源各有一份 `entryReason`，把受阻码或异常原文拼进主文案（“视图所属的插件启动失败：<异常原文>”）；组件加载与渲染失败同样拼原文。
- 设置写入失败的 `settingsFailureText` 把服务端说明拼进句子，12 个码只有 6 个有句子，其余写成“码：说明”；用它的还有 Agent、遥测、反馈、网页工具的设置页。
- 设置文件的解析错误由 `layer-text.ts` 给中文句子，跨进程传到窗口，英文界面里照样是中文。
- 状态栏的存储码表只有 7 个码，Storage 有 14 个，外加三种记录状态；不认识的码照原样显示。
- 项目插件的 `failureReason` 对不认识的码拼“码：说明”；插件页把激活错误、目录与贡献的详情拼进原因，列表加载失败用“ · ”拼接并存成字符串。
- 模型、网页工具、网络三个设置页从目录的键集合判断码认不认识、再拼键，`invalid-value` 把说明拼进主文案。

## 决定

1. **入口失败合一**：新文件 `src/web/entry-failure.ts` 的 `entryFailure(state)` 给 `{reason: Text, detail: string | null}`。受阻按六种受阻原因取宿主目录的 `entryBlocked.<原因>`（闭合表）；激活失败的原因是宿主目录的一句“启动时出错”，异常原文进 `detail`。插件页的受阻原因改用同一张表，自己目录里的那份删掉。
2. **原位失败的详情**：新组件 `src/ui/failure/FailureDetail.vue`，用 nb-ui 的 `Collapsible`（原文可以选中复制），给视图外框、设置页外框、插件页共用。没有详情时不画。不改各处的版式，只在原来的文字下面多这一行。
3. **停止与不能按需激活**：主文案不再带原因码，原因码进详情。
4. **设置写入失败**：`settingsFailureText` 换成 `settingsFailureText(code, text)`，12 个码一张闭合表，不认识的码用宿主的中性文案；服务端说明经 `reportWriteFailure` 新增的可选 `detail` 进通知详情。`SettingsPageWriteFailure` 是 SDK 公开类型，只加可选字段。
5. **设置文件的解析错误**：`layer-text.ts` 的 `reason` 从中文句子改成码 `problem: {code, key?}`（闭合表，16 种 JSON 错误加“最外层不是对象”“键重复”两种），文案在 `nbook.settings` 的目录里，窗口取；`detail` 改英文。层快照与整份读写的失败详情跨进程，形状变了，升设置远程合同的版本。这是用户要照着改的校验原因，仍作主文案并带位置。
6. **存储**：状态栏用一张覆盖 14 个码与三种记录状态的闭合表，类型保证不漏；不认识的码用中性文案。
7. **项目**：`failureReason`、`registerFailureReason` 不认识的码用中性文案；通知带 `detail`，原位显示的错误把说明写进诊断。
8. **插件页**：激活失败的原因固定一句，原文进 `FailureDetail`；清单与贡献被拒的详情是插件作者要照着改的校验原因，单独一行直接显示，不再拼进原因；列表加载失败存失败对象，显示时再取文字。
9. **模型、网页工具、网络**：码表写成闭合表，不再从目录的键集合判断；说明进通知详情。

## 不做

- **开放域的目录存在性查询**：提案第 7 节说插件声明的业务码按“目录里有 `errors.<码>` 才显示”。重核后，宿主与内置插件没有一处显示第三方插件声明的业务码：第三方的码由它自己的界面显示，命令的失败原因是它自己目录里的文字值。没有使用方，不加接口。以后出现这样的显示点时再加。
- 插件平台与插件格式包里约 170 处中文诊断改英文：属于 t04（开发诊断改英文），不在本次范围。`nbook` 的 `--json` 因此仍会带到它们的中文说明。
- 编辑器、资源管理器、文件客户端的失败：t06。主题编辑器里的失败原因：`package-io.ts` 的中文句子是要照着改的校验原因，与主题编辑器的文案一起处理，本次不动。

## 持久载体

| 载体 | 处理 |
|---|---|
| 设置文件 | 内容不变；解析错误只在读取时算出，不落盘 |
| 布局记录（Storage） | 不变；状态栏只改展示 |

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 六种受阻与激活失败各取到文字，原文只在 `detail` | `src/web/entry-failure.test.ts`（新） |
| 视图激活失败、加载失败、渲染失败：主文案不含原文，详情里有 | `WorkbenchViewFrame` 的 dom 测试、`e2e/workbench-views.e2e.ts` |
| 设置页外框、选项源同样 | `SettingsWindow.dom.test.ts`、`settings/window.test.ts` |
| 设置写入失败 12 个码都有文字，通知带详情 | `settings/window.test.ts`、`settings/locales.test.ts` |
| 设置文件解析错误按码取文字，位置不变，中英文界面各是各的语言 | `layer-text.test.ts`、`settings` 的文件视图测试、`e2e/settings-window.e2e.ts` |
| 状态栏 17 种都有文字，不认识的码用中性文案 | 状态栏的 dom 测试 |
| 书架刷新失败的通知带详情 | `projects/web/shelf-page.test.ts` |
| 插件页列表加载失败切换语言后文字跟着变；激活失败原文在详情里 | `plugins` 的 dom 测试 |

## Spec

`workbench/views.md` 输出 2、5，`settings/settings-window.md` 输出 4、5、13、14、20、23，`settings/configuration.md` 输出 5、24，`runtime/plugin-install.md` 的插件页失败呈现，`workbench/bookshelf.md` 的失败与恢复；新句子标“（planned）”。
