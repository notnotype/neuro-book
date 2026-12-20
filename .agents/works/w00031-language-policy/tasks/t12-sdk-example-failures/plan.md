# t12 实施计划：SDK 示例的失败写法

## Context

矩阵 M16：示例里的失败写成“中文句子：码”或中文的异常，是第三方作者会照抄的写法。依据 ADR 0034 决策 1、2，[t03 计划](../t03-failure-projection/plan.md)总则 1–4、10、11，[`ui/i18n.md`](../../../../../docs/specs/ui/i18n.md) 输出 13。行为合同不变，不改 Spec。

2026-12-19 重核：w00028 t03 之后 focus、snippets、counter 都有了消息目录，失败部分没有跟着改：focus 存拼好的中文句子，snippets 的状态行是“没有保存（码）：详情”，counter 的命令原因拼了提交结果。

## 关键设计（`packages/neuro-book/plugin-sdk/`）

- **focus**：
  - `focus-store.ts` 的 `problem` 改成 `{code, detail}`：只存码与诊断原文，不拼句子；订阅结束是本地的码 `sync-ended`。
  - 新文件 `web/failure-text.ts`：一张“码 → 目录键”的表，表外的码用一句中性文案附上码。面板、状态栏条目、命令结果都从这里取文字；命令结果把原文放进 `detail`，通知里是“详情”。
  - `FocusPanel.vue`：失败文字下面用 SDK 的 `Collapsible` 放原文。
  - 状态栏条目的“专注：读不到”进目录。
- **snippets**：状态行按码取文字，原文进 `Collapsible`。`SettingsFailure` 是配置服务的闭合码表，这里只给用户在这一页会遇到的几个码写句子，其余走中性文案。
- **counter**：命令在服务端执行，原因写语言映射（服务端不翻译目录键），提交结果进 `detail`。
- **开发诊断改英文**：notes、focus、scene-clock、menu 的异常与诊断事件，`notes` 的 `detail`，README 的示例代码。proofreader 的 `message` 是给模型的文字，不动。
- **教学注释与文档**：讲解写在代码旁；作者文档 `README.md` 的“界面文字”一节补“失败的写法”一条，示例 README 的约定补一句。

## 验收映射

| 教学要点 | 覆盖 |
|---|---|
| 命令失败：原因是目录引用，原文进 `detail` | `scenarios/07-focus.test.ts` |
| 面板按码显示、随语言切换、原文在“详情”里 | `FocusPanel.dom.test.ts`、`SnippetsPage.dom.test.ts` |
| 表外的码走中性文案并附码 | `scenarios/07-focus.test.ts` |

## 不做

focus 面板其它界面文字（按钮、提示）仍写在组件里，与失败无关，记进 README。SDK 不导出宿主的路由码文案：要新增公开接口，先记进待确认。
