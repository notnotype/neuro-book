# t10 实施计划：nb-story 网页与两个命令行的失败投影

## Context

矩阵 M9：服务端的 `{code, message}` 变成 `StoryCallError`，网页约 46 处直接显示 `message`；`nbstory`、`nbook` 的 `--json` 里 `message` 是中文。依据 ADR 0034，Work README 第 9 条（网页保持单语中文，按码取文案）、第 13 条（`--json` 的 `code` 稳定、`message` 改英文诊断、不加版本字段；`nbstory` 给人看的输出仍是中文）。

2026-12-19 重核：约 150 处构造失败，码约 35 个，但一个码下有很多种具体情形（`invalid_params` 有 26 处、`book_not_found` 有 20 处）。只按码写一句会让用户看不到“第几章没有第几段”“哪个模型不在候选里”这类要照着改的内容（t03 总则 1 要求这类作主文案，带参数）。

## 关键设计（`packages/nb-story/`）

- **`src/contract/problems.ts`（新）**：一张“问题 → `{code, zh, en}`”的表，`zh`、`en` 是收参数的函数。问题名是比码细一级的英文标识符。纯数据，网页与核心都能导入。中文沿用现在的文字，不改措辞。
- **错误类**：`StoryError`、`QaError`、`SkillInstallError`、`ConfigEditError` 改成由问题名加参数构造；`message` 是英文，`problem`、`params` 随对象带出。
- **出口**：
  - 命令行给人看的输出与网页显示 `problemText(问题, 参数)`（中文）；
  - `--json` 与 HTTP 的 `message` 是英文；HTTP 错误体另带 `problem` 与 `params`（新增可选字段，旧页面不受影响）；
  - 网页的 `StoryCallError`：认识问题名就取它的中文；不认识时按码取一句通用中文；码也不认识时用中性文案并附码。英文 `message` 只放进 `detail`。
- **网页显示点**：统一从 `StoryCallError.text` 取，不再读 `message`。
- **给模型的文字不变**：问答工具把失败交给模型时用中文那一份（t03 总则 7）。
- **`nbook` 命令行**：实施时先列出它的 `--json` 出口，同样 `code` 不变、`message` 改英文。

## 持久载体

| 载体 | 处理 |
|---|---|
| `usage.jsonl`（`error` 是字符串） | 保持原样，只给排查用 |
| `activity.jsonl`、`state.json` 的 `stopReason` | 先核对写入的是码还是文字；已有的中文文字照原样显示，不按文案猜码 |
| 问答记录里失败的一轮 | 归 t09 |

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 每个码都有通用中文，每个问题的码合法 | `problems.test.ts` |
| `--json` 的码不变、`message` 不含中文，给人看的仍是中文 | `cli.test.ts`、`ask.test.ts`、`config.test.ts`、`ingest.test.ts`（真实子进程） |
| 网页三级取文案 | `client` 的测试 |

## 不做

网页的语言选择（Work README 第 9 条）；抽取提示词与“已有记录”的写法（逐字不变）。
