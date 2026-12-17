# 旧格式问答日志样本

w00047 t01 第 0 片入库。nb-story 问答迁到 nb-harness 新内核之前，用当时的引擎（`src/qa/engine.ts`）加脚本化模型在 100 章样例书上跑出的真实存盘结果：旧格式是 nb-session 的线性条目，第一行 `session_snapshot`，Profile 是 nb-profile 的 `story-qa` 版本 4。它们是 `nbstory qa migrate` 的转换器与迁移命令的测试输入；换引擎之后生成不出旧格式，所以样本入库，不手改。

- `generate.ts`：生成脚本，`bun packages/nb-story/tests/fixtures/legacy-qa-logs/generate.ts [输出目录]`。只在旧引擎上能跑，引擎迁完后会失效，样本保留；重新生成会换掉全部对话 id 与时间戳，不要重跑覆盖入库的样本。
- 每个场景一个目录：对话记录 `<对话 id>.json`（书库里的 `qa/<id>.json`）、它的 `log.file` 指向的会话日志 `*.session.jsonl`，以及 `scenario.json`。
- `scenario.json`：场景说明；`original` 是样本里的对话 id、书 id（都是 `fox`）、书的代号（`generation`）、记录与日志的文件名，迁移测试把它们改写成测试书的值；`at`、`currentAt`、`mode`、`answer`；`turns` 里每轮的问题、状态、`logFrom`（旧 seq，转换后要映射成新 seq）与阅读位置；`kinds` 是日志里出现的条目种类。
- 密钥：脚本化模型不发请求，日志里没有密钥；生成脚本结尾核对了输出里没有测试假值与常见前缀。

## 场景与出现的条目种类

“种类”按日志 `kind` 列，`agent_message` 再按角色分，`meta` 带键。所有场景都有 `session_snapshot`、`usage`、`agent_message` 的 `user`、`assistant`、`toolResult` 三种角色。

| 场景 | 轮数 | 内容 | 另有的种类 |
|---|---|---|---|
| `graph-structured` | 2 | 图当目录、结构化作答：查人物卡与两人关系、读原文、`answer` 交卷；追问一轮 | 无 |
| `markdown-recheck` | 1 | Markdown 作答，回复引用没读过的 38.56，触发出处复查，读后改写成功 | `meta`（`nb-story.reply-check`），日志里第二条用户消息是复查提示 |
| `position-change` | 2 | 问一轮后 `changePosition` 改到第 40 章，再追问一轮 | `meta`（`qa.position`），前面紧跟一条 `<system-reminder>` 用户消息 |
| `aborted` | 3 | 第一轮交卷；第二轮被 AbortSignal 中断；第三轮文字回复 | `run_end`（`aborted`） |
| `failed` | 1 | 读原文后模型报 503，这一轮失败 | `run_end`（`error`，kind `network`） |
| `full-read` | 2 | 全读：第一条用户消息带第 1 到 3 章全部原文（约 8 千字）；不查询直接交卷；追问一轮 | 无 |

观察到的写法，转换器要照它处理：正常结束的轮次日志里没有 `run_end`（只有中断与出错才写）；出错时先有一条空文字的 `assistant` 与全零的 `usage`，随后是 `run_end`；`usage` 条目紧跟着对应的 `assistant` 消息；`nb-story.reply-check` 的 `meta` 在第一次回复的 `usage` 之后、复查用户消息之前，`qa.position` 的 `meta` 紧跟在提醒用户消息之后；中断那一轮有一条 `stopReason` 为 `aborted` 的 `assistant`（无内容）与 `usage`，再接 `run_end`；第二轮的 `logFrom` 等于上一轮最后一条的 seq 加一（`aborted` 的第三轮从 `run_end` 之后开始）。
