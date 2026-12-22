---
code: R8
title: Agent 权限规则三层合并、模式闸门与 Bash 解析参考
description: Agent 工具调用 6 步判定顺序、三层规则合并、Agent 模式闸门、自有目录免问规则、Bash 方言解析、审批模型与来源码完整参考。
section: reference
order: 8
stable: true
---

# Agent 权限规则、模式闸门与 Bash 解析参考

NeuroBook 权限引擎按「**规则 → 模式闸门 → 自有目录 → 审批模式**」统一判定所有内置、第三方与 MCP 工具调用，每次放行或询问均附带结构化来源 `cause`。

---

## 一、工具调用 6 步判定顺序（命中即止）

1. **规则结果为 `deny`**：直接拒绝（`rule-denied`，向模型附 `reason`）。
2. **Agent 模式闸门判定为「写」**（仅 `discuss` / `plan` 模式）：按设置 `nbook.agent/modeWriteAction` 拒绝（`deny` 缺省，码 `mode-blocked`）或询问（`ask`）。**放行规则与 `yolo` 均不能跳过此步。**
3. **规则结果为 `allow`**：放行（**写 `user://` 除外**，见下文强制询问规则）。
4. **规则结果为 `ask`**：询问用户；`yolo` 模式下放行（`cause.overrode` 记录被覆盖的询问来源）。
5. **只写会话自有目录**：在**任何 Agent 模式与任何审批模式下**直接放行（`by: "mode:scratch"`，`cause: {kind: "own"}`）。
6. **按审批模式兜底**：
   - `effect === "read"` → 放行（`cause: {kind: "read"}`）；
   - `ask` → 全部写/执行询问；
   - `allow-writes` → `write` 放行，`exec` 询问；
   - `auto` → 见「五、审批模型（`auto`）」；
   - `yolo` → 放行。

### 写 `user://` 强制询问（`confirmWrites`）

只要规则结果不是 `deny`，凡写入 `user://` 的调用（以及在存在 `confirmWrites` 根时取不到判定对象的写/执行调用）**一律强制询问**（`cause: {kind: "confirm-writes"}`），**放行规则、会话层记忆与 `allow-writes` 均无法豁免**，仅 `yolo` 可放行。

---

## 二、三层规则结构与合并优先级

### 1. 三层来源与允许动作

| 层 | 来源 | 允许动作 | 异常兜底 |
|---|---|---|---|
| **用户层** | 设置 `nbook.agent/permissionRules`（仅用户层，`<状态根>/settings.json`） | `allow` / `ask` / `deny` | — |
| **项目层** | `project://.nbook/permissions.json`（规则数组，可入 Git，每次判定现读） | 仅 **`ask` / `deny`** | 写 `allow` 被忽略并记诊断 `permission-allow-ignored`；文件损坏/校验失败时该层对所有 `write`/`exec` 按 `ask` 处理（`cause: {kind: "rules-invalid"}`）并记 `permission-rules-invalid` |
| **会话层** | 本会话点选“本会话都批准”写入的 `approvalRemembered`（不跨 `fork`） | 仅 **`allow`** | — |

### 2. 层内与跨层合并顺序

- **层内**：自上而下取**第一条命中**的规则。
- **跨层合并**（命中即止）：
  1. 任一层 **`deny`**
  2. 会话层 **`allow`**
  3. 任一层 **`ask`**
  4. 用户层 **`allow`**
  5. 未命中

### 3. 规则与匹配器 Schema

```ts
type Rule = {
    tool: string;          // 工具 ID 或模型名通配（* 匹配任意字符，如 "shell"、"nbook.agent.*"）
    when?: Matcher;
    action: "allow" | "ask" | "deny";
    reason?: string;       // 写进给模型的拒绝文字；省略时不暴露命中条件
};

type Matcher =
    | {all: Matcher[]}
    | {any: Matcher[]}
    | {not: Matcher}
    | {type: "arg"; path: string; op: "eq" | "glob" | "regex" | "contains" | "keywords"; value: string | string[]}
    | {type: "path"; glob: string; access?: "read" | "write"}
    | {type: "command"; pattern: string}
    | {type: "subject"; kind: string; glob: string};
```

- **算不出来偏向收紧**：匹配器未知、正则非法、判定对象取不到或提供方激活失败时，**`deny` 与 `ask` 规则算命中，`allow` 规则不算命中**，并记诊断 `permission-rule-unevaluable`。
- **会话不存在的根不算「算不出来」**：无作品会话遇到 `project://...` 规则、普通会话遇到 `bot://...` 规则（展开得 `no-project` / `no-owner-root`）直接判为**不匹配**，不误拦。
- **路径匹配细节**：`path` 区分大小写、不跟随符号链接；有主项目时 `project://` 与 `projects://<主项目短名>/` 均展开为 `projects://<主项目 id>/` 统一比对。带 `book: true` 标记的工具在无主项目会话中自动将 `project` 设为必填并在审批前校验（`invalid-arguments`）。

---

## 三、Agent 模式与模式闸门

模式扩展 `nbook.agent.modes` 属于按需扩展，仅在 Profile 的 `referencedExtensions` 声明后生效：

| 模式 | 给模型的提示 | 闸门行为 |
|---|---|---|
| `normal` | 无 | 无闸门 |
| `discuss` | 只讨论，不改作品 | 放行 `read` 与「只写自有目录」；其余算写 |
| `plan` | 只讨论，将计划写入 `session://plan.md`，完成后用 `switch_mode` 申请开始 | 同上 |

- **闸门细则**：无判定对象的写工具、看不懂的命令、任何 `shell` 调用（含写自有目录的重定向）、写宿主子目录（如 `session://attachments/`）一律算「写」。
- **切换方式**：工具栏模式控件、`Shift+Tab`、`/plan`、`/mode [名]`，或模型调 `switch_mode`（**任何审批模式下都须用户确认**）。
- **子会话模式收紧**：派发子代理继承父会话当前模式；父会话非 `normal` 时禁止派发无模式扩展的子 Profile（`mode-unsupported`），`agent_send`/`agent_answer` 会先收紧子会话模式（父会话放宽时不自动放宽子会话）；子会话的 `switch_mode` 只能由用户答（父 Agent 答得 `not-allowed`）。

---

## 四、只写自有目录免问矩阵

自有目录包含：`session://`（不含 `attachments/`、`artifacts/`、`jobs/`，不分大小写）、`tmp://`，以及归属插件登记的自有根（Bot 主对话多 `bot://`，不含 `persona.md`）。

必须同时满足：**有写路径且全部地址与磁盘真实位置（解析符号链接，新建看已存在父目录）均在自有目录且不在例外子目录内** + **不是 `shell` / `exec` 工具** + **没有路径以外的其他判定对象** + **不含悬空链接、Windows 8.3 短名（如 `ATTACH~1`）、尾随点/空格或含 `:` 的段**。

| 调用（普通模式，无规则命中） | `ask` | `allow-writes` | `auto` |
|---|---|---|---|
| `write session://a.md`、`write tmp://a` | 放行（`own`） | 放行（`own`） | 放行（`own`） |
| 任何 `shell` 调用（含 `ls`、`echo x > tmp://a`） | 询问 | 询问 | 问审批模型 |
| `write session://attachments/b.txt`（或 `Attachments/`） | 询问 | 放行（执行报 `permission-denied`） | 问审批模型 |
| `write` 指向根外或悬空的符号链接 | 询问 | 放行 | 放行（落点由文件服务再判） |
| 写 `session://out.png` 且额外带 `prompt` 判定对象的工具 | 询问 | 放行 | 问审批模型 |
| Bot 主对话 `write bot://memory/a.md`（`memory/` 已在） | 放行（`own`） | 放行（`own`） | 放行（`own`） |
| Bot 主对话 `write bot://memory/new/a.md`（`new/` 尚不存在） | 询问 | 放行 | 放行（`auto-writes`） |
| Bot 主对话 `write bot://persona.md`（不分大小写） | 询问 | 放行 | 问审批模型 |
| 子代理 `write bots://<bot id>/memory/a.md` | 询问 | 放行（执行报 `permission-denied`） | 问审批模型 |

---

## 五、Bash 方言解析规则

1. **按词比对**：`command.pattern` 按剥离包装与引号后的词匹配（如 `git push *` 命中 `git push`、`timeout 5 git push`、`bash -c 'git push'`、`a && git push`，**不命中** `git -c x=y push`）。
2. **复合命令拆解**：拆解 `&&`/`||`/`;`/`|`、`$(...)`、反引号、进程替换、子 shell、循环/条件/函数体、可展开 here-doc；逐条判定后合并（任一 `deny` → `deny`；任一 `ask` → `ask`；全部 `allow` → `allow`）。
3. **包装剥离与系统路径**：循环剥离 `timeout`、`time`、`nice`、`nohup`、`stdbuf`、`command`、`builtin`、`exec`、`env` 及环境变量前缀；递归解析 `bash`/`sh`/`dash`/`zsh -c '<字面量>'` 最多 **8 层**；`/bin`、`/sbin`、`/usr/bin`、`/usr/sbin`、`/usr/local/bin`、`/usr/local/sbin` 下程序取基名。
4. **变量修改禁用放行与记忆**：凡含环境变量前缀、赋值、`for`/`select` 循环变量（含小写）、算术赋值/自增、`export`/`declare`/`typeset`/`local`/`readonly`/`unset`/`set`/`alias`/`read`/`mapfile`/`readarray`/`let`/`printf -v`/`hash` 或非常量首参 `printf` 时，**本次调用放行规则不生效且不可记住**（拒绝与询问规则照常）。
5. **花括号展开**：按 shell 展开后再比对（上限 **1000 词**）；花括号内含引号/变量/通配符，或命令名/`bash -c` 脚本位置来自花括号时判为「看不懂」。
6. **「看不懂」判定**：语法错误、命令名含展开或通配符、参数含 `${x@…}` 或 `${!…}`、`eval`/`xargs`/`source`/`.`/`parallel`/`find -exec`、非字面量 `bash -c`、标准输入读脚本。此时**放行规则失效**，询问/拒绝规则按整段文本包含比对，模式闸门算写。
7. **写重定向**：非 `/dev/null`/`/dev/stdout`/`/dev/stderr`/FD 复制的写重定向目标转为 `path` 判定对象；仅命令放行规则不放行带写重定向的命令（需同时配路径规则）。若本次调用含 `cd`/`pushd`/`popd`，所有相对路径写重定向均判为「算不出来」；未引号包裹的 `~` 或通配符目标同判「算不出来」。

---

## 六、审批模型（`auto`）、来源码与“记住”按钮矩阵

### `auto` 模式逻辑

- `read` 放行；纯写入工具（非命令、无路径外其他判定对象）且所有写路径均落在自有目录或 `autoWrites`（有主项目时为 `["project://"]`）内直接放行（`cause: {kind: "auto-writes"}`）。
- 其余交审批模型（`purpose: "approval"`，默认走 `fast` 模型角色，未配则用对话模型，超时 **30 秒**）。
- **审批模型隔离视角**：只看用户亲手输入的文字、历史工具调用与本次调用；**不看助手回复文字、工具结果与附件内容**（防止提示词注入说服审批模型）。注：按发出者细分四类材料（`userAuthored`）在 Spec 中标注为**规划中**。
- 模型未合法调用判定工具、超时、报错或无可用模型时一律降级为询问用户（`cause: {kind: "reviewer", outcome: "failed"}`）并写诊断 `permission-auto-failed`。

### `ApprovalCause` 9 种来源与记住按钮可见性

| 询问来源 `cause.kind` | 本会话都批准 | 以后都允许（写用户规则末尾） | 说明 |
|---|:---:|:---:|---|
| `rule`（用户/项目规则） | 显示 | **不显示** | 末尾追加放行规则无法盖过已有规则 |
| `approval-mode`、`reviewer` | 显示 | 显示 | 仅当 `remember !== false` 时显示 |
| `gate`、`confirm-writes`、`rules-invalid` | **不显示** | **不显示** | 强制 `remember: false`，应答 `allow-session` 返回 `invalid-answer` |

- **不可记住（`remember: false`）的命令与工具**：`eval` 本身、看不懂的命令、带写重定向的命令、系统目录外路径命令（`./x.sh`、`tmp://x.sh`），以及过宽前缀（解释器、shell、`rm`、`sudo`、无子命令的 `git`、`find`、`sed`、`awk`、`tar`、`env`、`sort`、`uniq`、`jq`、`file`、`tree`、`hash`）。

---

## 七、失败码、诊断与已知限制

- **核心失败码**：`rule-denied`（规则拒绝）、`mode-blocked`（模式闸门拒绝）、`invalid-answer`（对 `remember: false` 强行应答 `allow-session`）。
- **核心诊断**：`permission-rule-unevaluable`、`permission-rules-invalid`、`permission-allow-ignored`、`permission-auto-failed`、`permission-layout-invalid`。
- **已知限制（规则不是安全沙箱）**：
  - 不防刻意绕过：如 `git -c x=y push`、`cd tmp://x && git status` / `git -C tmp://x status`（读取免问写入的 `.git/config`）、`trap`/`alias` 正文、包装命令参数内通配符、`[[ 1 -eq HOME=1 ]]` 等算术再求值、命令名花括号等。
  - “以后都允许”对非命令工具记录的是**整个工具**，对所有作品与会话永久生效。
  - 作品层规则仅读取当前会话所属作品的 `.nbook/permissions.json`，跨作品经 `projects://` 或 `project` 参数写别的作品时不加载目标作品的规则文件。
  - 规则匹配器与命令方言表目前不对第三方插件开放扩展贡献点。
