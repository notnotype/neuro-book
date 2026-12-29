/**
 * 码表：内核用到的全部码在这里登记，按拥有者分组。程序按码分支，不按文字；界面按“拥有者 + 码”取本地化文案（ADR 0034）。
 * 码一经发布只加不改；Spec 里用到的码与这里一致。
 */

/**
 * 每个指令可能返回的业务失败码，也是远程方法 `errors` 的来源。界面里“手快会撞上”的指令（`abort`、`remove` 已被取走的）
 * 要么幂等、要么给出可以区分的码。各指令共有的 `command-id-conflict`（同一个 `commandId` 带了别的指令或参数）、
 * `session-closed`、`session-retired`、`read-only`、`log-broken` 也逐个列出，表即合同。
 */
export const commandErrors = {
    send: ["empty-input", "input-too-large", "input-rejected", "not-allowed", "input-stale", "no-model", "no-credentials", "unknown-model", "role-unbound", "profile-invalid", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    enqueue: ["empty-input", "input-too-large", "input-rejected", "no-model", "no-credentials", "unknown-model", "role-unbound", "profile-invalid", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    edit: ["empty-input", "input-too-large", "input-rejected", "not-allowed", "input-not-found", "input-consumed", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    remove: ["not-allowed", "input-not-found", "input-consumed", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    notice: ["empty-input", "not-allowed", "notice-too-large", "notice-budget", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    removeNotice: ["not-allowed", "notice-not-found", "notice-taken", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    resolve: ["unknown-interaction", "already-answered", "not-allowed", "invalid-answer", "input-rejected", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    start: ["already-running", "nothing-to-continue", "not-allowed", "no-model", "no-credentials", "unknown-model", "role-unbound", "profile-invalid", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    abort: ["not-allowed", "command-id-conflict", "session-closed", "log-broken"],
    resume: ["nothing-to-resume", "held-by-user", "not-allowed", "no-model", "no-credentials", "unknown-model", "role-unbound", "profile-invalid", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    release: ["nothing-to-release", "held-by-user", "not-allowed", "no-model", "no-credentials", "unknown-model", "role-unbound", "profile-invalid", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    rewind: ["running", "unknown-node", "invalid-target", "empty-input", "input-rejected", "not-allowed", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    switchBranch: ["running", "unknown-node", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    fork: ["running", "unknown-node", "command-id-conflict", "session-busy", "log-corrupt", "needs-migration", "session-closed", "log-broken"],
    compact: ["nothing-to-compact", "no-compaction-model", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    reload: ["running", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    clear: ["running", "read-only", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    changeSettings: ["unknown-extension", "unknown-key", "invalid-value", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    changeProfile: ["running", "unknown-profile", "extension-missing", "dependency-missing", "dependency-cycle", "profile-invalid", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    setTitle: ["empty-title", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    archive: ["command-id-conflict", "session-retired", "session-closed", "log-broken"],
    setGeneratedMeta: ["empty-meta", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    importHistory: ["running", "not-allowed", "read-only", "unknown-extension", "unknown-key", "invalid-value", "command-id-conflict", "session-retired", "session-closed", "log-broken"],
    retire: ["not-allowed", "command-id-conflict", "session-closed", "log-broken"],
} as const;

/**
 * `runSlashCommand` 的失败码（runtime.md 输出 136–138）。它不在 `commandErrors` 里：斜杠命令不是一条内核指令，没有受理记录，
 * 远程合同另写它的码表。
 */
export const slashCommandErrors = [
    "not-allowed", "args-too-large", "command-id-conflict", "unknown-slash-command", "slash-command-busy", "running",
    "slash-command-threw", "slash-command-rejected", "slash-command-invalid-output", "slash-command-timeout", "leaf-changed", "extension-revoked",
    "read-only", "session-retired", "session-closed", "log-broken",
] as const;

/**
 * 只给宿主的指令（docs/specs/harness/runtime.md 输出 72）：把 `SessionApi` 逐个方法暴露成远程服务的层要排除它们。`setGeneratedMeta`
 * 是自动生成的标题与说明，只由宿主写；`notice` 只给会话与宿主，用户的话本来就是新话（输出 112）。
 * `retire` 不能撤销，由拥有会话的宿主在删除时调（输出 145）。
 * `importHistory` 写进来的是别处已经发生过的对话，来源只有宿主能担保（输出 147）。
 */
export const hostOnlyCommands = ["setGeneratedMeta", "notice", "importHistory", "retire"] as const;
export type HostOnlyCommand = (typeof hostOnlyCommands)[number];

/** 存储与打开会话的失败码（`createSession`、`openSession`、`LogStore`）。 */
export const storageErrors = [
    /** 日志校验不过、中间有不完整的批、引用的大块内容缺失或不符。 */
    "log-corrupt",
    /** 会话头的 `format` 不认识：要先跑迁移脚本，不是损坏。 */
    "needs-migration",
    /** 会话已被另一个进程（或同进程的另一次打开）持有。 */
    "session-busy",
    /** 这个句柄写失败过；之后的写入都得这个码，重开以文件为准。 */
    "log-broken",
    "session-not-found",
    "session-exists",
    /** 日志只有会话头、没有完整的第一批（session.md 输出 30）：`detail.header` 是已有的会话头。 */
    "session-incomplete",
    "invalid-session-id",
    /** 读写文件出错（权限、磁盘满）；`detail.message` 是英文的原因。 */
    "storage-failed",
    /** 会话头里的 Profile 解析不到：会话以只读打开。 */
    "unknown-profile",
] as const;

/** 内核造的工具结果的码（`toolResult.code`）。 */
export const toolResultCodes = [
    /** 收尾工具与别的工具混在一条回复里、或一条回复里有两个收尾工具：收尾工具都不执行。 */
    "finish-not-alone",
    "unknown-tool",
    "invalid-arguments",
    /** 中止宽限期过后还没完成：`status: "unknown"`；中止时还在等审批：`status: "denied"`。 */
    "aborted",
    /** 用户在审批里拒绝：`status: "denied"`、`by: "user"`。 */
    "user-denied",
    /** 进程中断后恢复时，开始执行但没有结果：`status: "unknown"`。 */
    "interrupted",
    /** 进程中断时还在等审批，没执行：`status: "denied"`。 */
    "interrupted-before-approval",
    /** 工具被卸载。 */
    "tool-unavailable",
    /** 工具拦截出错，缺省拒绝这次调用。 */
    "intercept-failed",
    /** 工具的 `execute` 抛错。 */
    "tool-threw",
    /** 审批钩子要问用户，而这次运行没法等用户回答：`status: "denied"`。 */
    "approval-unavailable",
    /** 只读模式下的写或执行。 */
    "read-only",
    /** 代码里调了不能调的工具：收尾工具、声明了 `invokes` 或 `codeCallable: false` 的、改派到另一种 `concurrency` 的（runtime.md 输出 92、95）。 */
    "invoke-not-allowed",
    /** 模型直接调了只走代码的工具（声明带 `global`，输出 93）。 */
    "code-only",
    /** 一次父调用的嵌套调用超过上限（输出 99）。 */
    "invoke-limit",
    /** 父调用已经结束之后才调 `invoke`（输出 100）。 */
    "parent-finished",
] as const;

/** 运行以 `error` 结束时 `runEnded.error.code` 的内核码（模型失败另按 `ModelErrorKind`）。 */
export const runErrorCodes = [
    /** 必需的工具缺失：运行收口、会话进只读。 */
    "tools-missing",
    /** Profile 的 `prompt`、`system`、`turn` 出错，算不出请求。 */
    "profile-failed",
    /** 请求校验不过（工具调用与结果不成对、角色顺序）。 */
    "request-invalid",
    /** 适配器不支持请求里的内容（例如某服务商不收图片），发请求前失败。 */
    "unsupported-content",
    /** 强制结构化的运行没有交回结果。 */
    "result-missing",
    /** 运行开始后模型端口解析不到模型或凭据。 */
    "no-model",
    "no-credentials",
    "unknown-model",
    "role-unbound",
    "log-broken",
    /** 手动压缩时全部方法都失败了。 */
    "compaction-failed",
    /** 内核自己的错（原因进诊断）。 */
    "internal",
] as const;

/**
 * 运行以 `error` 收口后，“接着跑”必然再失败、或按 Spec 要换说法才有用的码（runtime.md 输出 4、106；conversation.md 输出 9）：
 * - `tool-call-loop`：接着跑的 `turnStarted.inputId` 为 null，不解除重复调用守卫，下一次请求在拦截层被拒（run-guards 输出 10）。
 * - `thinking-loop`：models.md 失败表要求不重发，换说法或换模型再试。
 * - `tools-missing`：会话进只读，接着跑得 `read-only`。
 * - `request-invalid`：同一叶子算出同一个请求。
 *
 * 内核与对话视图共用这一张表，不各写一份：用户的 `resume`、`release` 在这样的叶子上不先接着跑，用留着的话开新运行
 * （换了话才有机会解除，`start` 不受影响）；对话视图在这样的叶子上不给“继续”。新加这类码先加在这里。
 */
export const noContinueCodes = ["tool-call-loop", "thinking-loop", "tools-missing", "request-invalid"] as const;

/** 诊断码：键是码，值是缺省级别。 */
export const diagnosticCodes = {
    // 存储
    "log-tail-truncated": "warn",
    "index-write-failed": "warn",
    "event-version-unsupported": "warn",
    "index-rebuilt": "info",
    // 归约
    "reduce-threw": "error",
    "state-not-plain": "error",
    // 处理函数
    "handler-threw": "error",
    "handler-timeout": "error",
    "handler-invalid-output": "error",
    "emit-after-settle": "error",
    "reaction-depth-limit": "warn",
    "continue-limit": "warn",
    "late-result-dropped": "info",
    "compaction-failed": "warn",
    "compaction-invalid": "error",
    "tool-dispose-failed": "warn",
    // 视图
    "slot-unplaced": "warn",
    "slot-collision": "error",
    "slot-volatile-in-system": "warn",
    "turn-node-count": "error",
    "template-invalid": "error",
    "prefix-unstable": "warn",
    "commit-differs": "warn",
    "commit-threw": "error",
    "commit-invalid": "error",
    "render-threw": "error",
    // 写入时盖显示信息：文字取不到的事件照写、只是不显示（extensions.md 输出 40）
    "display-text-missing": "warn",
    "contribute-threw": "error",
    "request-invalid": "error",
    // 拦截
    "intercept-threw": "error",
    "attachment-unreadable": "warn",
    "tool-declaration-invalid": "error",
    "model-resolve-threw": "warn",
    "tools-missing": "error",
    "input-rejected": "info",
    // 装配与生命周期
    "unknown-event-handler": "error",
    "event-never-fires": "info",
    "unknown-slice": "error",
    "setting-missing-default": "error",
    "bad-extension-id": "error",
    "duplicate-extension-id": "error",
    "dependency-missing": "error",
    "referenced-extension-missing": "error",
    "reassembly-failed": "error",
    "dependency-cycle": "error",
    "event-name-reserved": "error",
    "slice-initial-not-json": "error",
    "display-label-invalid": "error",
    "render-foreign-event": "error",
    "reminder-without-trigger": "error",
    "bad-slot-name": "error",
    "mount-failed": "error",
    "mount-timeout": "error",
    "extension-revoked": "warn",
    // 斜杠命令的登记（extensions.md 输出 36、37）与执行（runtime.md 输出 136）
    "slash-command-source": "error",
    "bad-slash-command-name": "error",
    "slash-command-reserved": "error",
    "slash-command-conflict": "error",
    "slash-command-threw": "error",
    // 推迟到收口的指令没开起运行（runtime.md 输出 104）
    "deferred-start-skipped": "warn",
    "unknown-profile": "error",
    "profile-code-updated": "info",
    // 宿主面
    "outbound-filter-threw": "error",
    "subscriber-threw": "error",
} as const;

export type CommandErrorTable = typeof commandErrors;
export type StorageError = (typeof storageErrors)[number];
export type ToolResultCode = (typeof toolResultCodes)[number];
export type RunErrorCode = (typeof runErrorCodes)[number];
export type DiagnosticCode = keyof typeof diagnosticCodes;
export type DiagnosticLevel = (typeof diagnosticCodes)[DiagnosticCode];
