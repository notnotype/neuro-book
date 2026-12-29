/**
 * nb-agent-ui 自带的目录（docs/specs/ui/i18n.md 的“目录与键”）。
 *
 * 防止迁移改错文字：`LEGACY` 是迁移前（提交 5343894f2 的 `src/messages.ts`）两张表的原样，占位符还是旧的 `{name}` 写法，
 * 英文带数量的是 `{one, other}`（`by` 指按哪个参数选）。表里每个键都要在目录里，值换成 `{{name}}` 后逐字相同；以后有意改
 * 这些键的文字时，同一次改动里同步改这张表。表冻结在 t30 之前的那些键：之后新加的键不进表，只核对中英两份的键与占位符一致。
 *
 * 仓库的目录检查（`scripts/ci/message-catalogs.ts`）只查 JSON 目录，这份 `.ts` 目录的键与占位符一致性由这里核对。
 */

import {describe, expect, it} from "bun:test";

import {flattenCatalog, textRef} from "@notnotype/nb-ui/text";
import {createMinimalTranslator} from "@notnotype/nb-ui/text/minimal";

import {CAUSE_NAMES, CODE_LINE_NAMES} from "./cause";
import {NB_AGENT_UI_CATALOGS, NB_AGENT_UI_NAMESPACE, NB_AGENT_UI_SOURCE_LOCALE} from "./locales";
import {agentRef} from "./text";

type LegacyEnglish = string | {readonly by?: string; readonly one: string; readonly other: string};

const LEGACY: Readonly<Record<string, {readonly "zh-CN": string; readonly "en-US": LegacyEnglish}>> = {
    "header.untitled": {"zh-CN": "未命名会话", "en-US": "Untitled conversation"},
    "header.more": {"zh-CN": "更多操作", "en-US": "More actions"},
    "header.rawView": {"zh-CN": "原始视图", "en-US": "Raw view"},
    "header.turnsView": {"zh-CN": "分轮视图", "en-US": "Turn view"},
    "header.viewMode": {"zh-CN": "怎么看这段对话", "en-US": "How to view this conversation"},
    "stream.empty": {"zh-CN": "还没有消息", "en-US": "No messages yet"},
    "stream.loading": {"zh-CN": "正在加载会话", "en-US": "Loading the conversation"},
    "stream.phraseSeparator": {"zh-CN": "，", "en-US": ", "},
    "stream.jumpToLatest": {"zh-CN": "回到最新", "en-US": "Jump to latest"},
    "history.more": {"zh-CN": "更早的内容", "en-US": "Earlier content"},
    "history.loading": {"zh-CN": "正在加载更早的内容", "en-US": "Loading earlier content"},
    "history.retry": {"zh-CN": "重试", "en-US": "Retry"},
    "sessions.title": {"zh-CN": "会话", "en-US": "Conversations"},
    "sessions.create": {"zh-CN": "新建会话", "en-US": "New conversation"},
    "sessions.loading": {"zh-CN": "正在加载会话", "en-US": "Loading conversations"},
    "sessions.empty": {"zh-CN": "还没有会话", "en-US": "No conversations yet"},
    "sessions.error": {"zh-CN": "会话列表没取到", "en-US": "Couldn't load conversations"},
    "sessions.retry": {"zh-CN": "重试", "en-US": "Retry"},
    "sessions.running": {"zh-CN": "运行中", "en-US": "Running"},
    "sessions.interrupted": {"zh-CN": "已中断", "en-US": "Interrupted"},
    "sessions.failed": {"zh-CN": "出错", "en-US": "Failed"},
    "role.user": {"zh-CN": "我", "en-US": "You"},
    "role.assistant": {"zh-CN": "助手", "en-US": "Assistant"},
    "turn.running": {"zh-CN": "运行中", "en-US": "Running"},
    "turn.waiting": {"zh-CN": "等你处理", "en-US": "Needs you"},
    "turn.error": {"zh-CN": "出错", "en-US": "Failed"},
    "turn.stopped": {"zh-CN": "已停止", "en-US": "Stopped"},
    "metrics.tokens": {"zh-CN": "{value} tokens", "en-US": "{value} tokens"},
    "process.fallback": {"zh-CN": "过程", "en-US": "Process"},
    "process.thinking": {"zh-CN": "思考", "en-US": "Thinking"},
    "process.actions": {"zh-CN": "{count} 次操作", "en-US": {"one":"{count} action","other":"{count} actions"}},
    "process.requests": {"zh-CN": "{count} 次模型调用", "en-US": {"one":"{count} model call","other":"{count} model calls"}},
    "process.children.called": {"zh-CN": "{count} 次操作", "en-US": {"one":"{count} action","other":"{count} actions"}},
    "process.children.calling": {"zh-CN": "已做 {count} 次操作", "en-US": {"one":"{count} action so far","other":"{count} actions so far"}},
    "process.others": {"zh-CN": "另有 {count} 次操作", "en-US": {"one":"{count} other action","other":"{count} other actions"}},
    "process.failed": {"zh-CN": "{count} 次失败", "en-US": "{count} failed"},
    "process.files.read": {"zh-CN": "读了 {count} 个文件", "en-US": {"one":"Read {count} file","other":"Read {count} files"}},
    "process.files.changed": {"zh-CN": "改了 {count} 个文件", "en-US": {"one":"Changed {count} file","other":"Changed {count} files"}},
    "process.files.readChanged": {"zh-CN": "读了 {read} 个文件，改了 {changed} 个", "en-US": {"by":"read","one":"Read {read} file, changed {changed}","other":"Read {read} files, changed {changed}"}},
    "usage.detail": {"zh-CN": "输入 {input} · 输出 {output} · 缓存读取 {cacheRead} · 缓存写入 {cacheWrite}", "en-US": "Input {input} · Output {output} · Cache read {cacheRead} · Cache write {cacheWrite}"},
    "task.created": {"zh-CN": "新建任务清单", "en-US": "New task list"},
    "task.updated": {"zh-CN": "更新任务清单", "en-US": "Task list updated"},
    "task.progress": {"zh-CN": "已完成 {done} / {total}", "en-US": "{done} of {total} done"},
    "task.showAll": {"zh-CN": "查看完整清单", "en-US": "Show full list"},
    "task.hideAll": {"zh-CN": "收起完整清单", "en-US": "Hide full list"},
    "task.status.pending": {"zh-CN": "待办", "en-US": "To do"},
    "task.status.in_progress": {"zh-CN": "进行中", "en-US": "In progress"},
    "task.status.completed": {"zh-CN": "已完成", "en-US": "Done"},
    "fileChanges.title": {"zh-CN": "改动了 {count} 个文件", "en-US": {"one":"Changed {count} file","other":"Changed {count} files"}},
    "fileChanges.showRest": {"zh-CN": "展开其余 {count} 个", "en-US": "Show {count} more"},
    "fileChanges.collapse": {"zh-CN": "收起", "en-US": "Show less"},
    "messageAction.copy": {"zh-CN": "复制", "en-US": "Copy"},
    "messageAction.edit": {"zh-CN": "编辑", "en-US": "Edit"},
    "messageAction.retry": {"zh-CN": "重新生成", "en-US": "Regenerate"},
    "messageAction.branchFrom": {"zh-CN": "从此处新开分支", "en-US": "Branch from here"},
    "messageAction.previousBranch": {"zh-CN": "上一个分支", "en-US": "Previous branch"},
    "messageAction.nextBranch": {"zh-CN": "下一个分支", "en-US": "Next branch"},
    "step.thinking": {"zh-CN": "思考", "en-US": "Thinking"},
    "step.steer": {"zh-CN": "补充说明", "en-US": "Note"},
    "step.steerBy": {"zh-CN": "{author}补充", "en-US": "Note from {author}"},
    "dock.label": {"zh-CN": "{count} 个不阻塞的待处理事项", "en-US": "Non-blocking items waiting: {count}"},
    "dock.pending": {"zh-CN": "{count} 个待处理", "en-US": "{count} waiting"},
    "dock.fromSubagent": {"zh-CN": "子代理「{name}」：{what}", "en-US": "Sub-agent “{name}”: {what}"},
    "dock.fromExternal": {"zh-CN": "「{name}」：{what}", "en-US": "“{name}”: {what}"},
    "dock.fromExternalIn": {"zh-CN": "「{name}」在《{place}》：{what}", "en-US": "“{name}” in {place}: {what}"},
    "dock.openSession": {"zh-CN": "打开子会话", "en-US": "Open sub-session"},
    "dock.what.approval": {"zh-CN": "要你批准 {tool}", "en-US": "approve {tool}"},
    "dock.what.modeSwitch": {"zh-CN": "申请切换到{mode}", "en-US": "switch to {mode}"},
    "dock.announce": {"zh-CN": "{what}（共 {count} 个待处理）", "en-US": "{what} ({count} waiting in total)"},
    "tool.generic": {"zh-CN": "工具", "en-US": "Tool"},
    "tool.read": {"zh-CN": "读取", "en-US": "Read"},
    "tool.webSearch": {"zh-CN": "搜索", "en-US": "Search"},
    "tool.webFetch": {"zh-CN": "抓取网页", "en-US": "Fetch page"},
    "tool.list": {"zh-CN": "列出", "en-US": "List"},
    "tool.write": {"zh-CN": "写入", "en-US": "Write"},
    "tool.edit": {"zh-CN": "修改", "en-US": "Edit"},
    "tool.applyPatch": {"zh-CN": "应用补丁", "en-US": "Apply patch"},
    "tool.requestUserInput": {"zh-CN": "提问", "en-US": "Ask"},
    "tool.switchMode": {"zh-CN": "切换模式", "en-US": "Switch mode"},
    "tool.task": {"zh-CN": "任务清单", "en-US": "Task list"},
    "tool.runWorkflow": {"zh-CN": "运行工作流", "en-US": "Run workflow"},
    "tool.bash": {"zh-CN": "运行命令", "en-US": "Run command"},
    "tool.sql": {"zh-CN": "查询数据", "en-US": "Run SQL"},
    "tool.agentCollaboration": {"zh-CN": "协作任务", "en-US": "Agent collaboration"},
    "toolGroup.generic": {"zh-CN": "{count} 次操作", "en-US": {"one":"{count} action","other":"{count} actions"}},
    "toolGroup.read": {"zh-CN": "读了 {count} 个文件", "en-US": {"one":"Read {count} file","other":"Read {count} files"}},
    "toolGroup.search": {"zh-CN": "搜索了 {count} 次", "en-US": {"one":"{count} search","other":"{count} searches"}},
    "toolGroup.fetch": {"zh-CN": "看了 {count} 个网页", "en-US": {"one":"Fetched {count} page","other":"Fetched {count} pages"}},
    "toolGroup.lookup": {"zh-CN": "查了 {count} 次", "en-US": {"one":"{count} lookup","other":"{count} lookups"}},
    "toolDetail.args": {"zh-CN": "参数 · {name}", "en-US": "Arguments · {name}"},
    "toolDetail.result": {"zh-CN": "结果", "en-US": "Result"},
    "toolDetail.details": {"zh-CN": "结构化结果", "en-US": "Structured result"},
    "toolDetail.command": {"zh-CN": "命令", "en-US": "Command"},
    "toolDetail.output": {"zh-CN": "输出", "en-US": "Output"},
    "toolDetail.pending": {"zh-CN": "还没有结果", "en-US": "No result yet"},
    "toolDetail.empty": {"zh-CN": "无内容", "en-US": "Empty"},
    "toolDetail.truncated": {"zh-CN": "只公开了部分内容", "en-US": "Only part of the content is available"},
    "user.sending": {"zh-CN": "发送中", "en-US": "Sending"},
    "user.previewOnly": {"zh-CN": "仅显示预览", "en-US": "Preview only"},
    "user.deliveryUnknown": {"zh-CN": "可能已发送，重新发送可能产生重复", "en-US": "May have been sent; sending again may create a duplicate"},
    "user.resend": {"zh-CN": "重新发送", "en-US": "Send again"},
    "user.dismiss": {"zh-CN": "移除", "en-US": "Remove"},
    "user.attachmentUnavailable": {"zh-CN": "不可用", "en-US": "Unavailable"},
    "raw.showJson": {"zh-CN": "查看 JSON", "en-US": "Show JSON"},
    "raw.hideJson": {"zh-CN": "收起 JSON", "en-US": "Hide JSON"},
    "composer.label": {"zh-CN": "消息输入框", "en-US": "Message input"},
    "composer.placeholder": {"zh-CN": "输入消息，回车发送", "en-US": "Type a message, Enter to send"},
    "composer.placeholderRunning": {"zh-CN": "回车补充说明，Ctrl+回车稍后发送", "en-US": "Enter to add a note, Ctrl+Enter to send later"},
    "composer.placeholderRunningSteer": {"zh-CN": "回车补充说明", "en-US": "Enter to add a note"},
    "composer.placeholderRunningQueue": {"zh-CN": "回车稍后发送，运行结束后发出", "en-US": "Enter to send later, after the run ends"},
    "composer.placeholderRunningNone": {"zh-CN": "运行结束后才能发送消息", "en-US": "You can send messages once the run ends"},
    "composer.send": {"zh-CN": "发送", "en-US": "Send"},
    "composer.sendRunning": {"zh-CN": "补充说明", "en-US": "Add note"},
    "composer.sendQueued": {"zh-CN": "稍后发送", "en-US": "Send later"},
    "composer.sendAfterRun": {"zh-CN": "运行结束后发送", "en-US": "Send after the run ends"},
    "composer.blockedUploading": {"zh-CN": "附件还在上传，上传完再发送", "en-US": "Attachments are still uploading"},
    "composer.blockedFailed": {"zh-CN": "有附件上传失败，重试或移除后再发送", "en-US": "An attachment failed to upload; retry or remove it first"},
    "composer.stop": {"zh-CN": "停止", "en-US": "Stop"},
    "composer.attach": {"zh-CN": "添加附件", "en-US": "Add attachment"},
    "composer.expand": {"zh-CN": "展开输入框", "en-US": "Expand input"},
    "composer.collapse": {"zh-CN": "收起输入框", "en-US": "Collapse input"},
    "composer.mode": {"zh-CN": "模式：{mode}（Shift+Tab 切换）", "en-US": "Mode: {mode} (Shift+Tab to switch)"},
    "composer.model.none": {"zh-CN": "未选择模型", "en-US": "No model selected"},
    "composer.model.unavailable": {"zh-CN": "模型不可用", "en-US": "Models unavailable"},
    "composer.model.noImages": {"zh-CN": "不支持图片", "en-US": "No image support"},
    "composer.model.thinking": {"zh-CN": "思考", "en-US": "Thinking"},
    "catalog.title": {"zh-CN": "添加模型", "en-US": "Add models"},
    "catalog.search": {"zh-CN": "搜模型：服务商/模型名，例如 deepseek、sonnet", "en-US": "Search provider/model, e.g. deepseek, sonnet"},
    "catalog.all": {"zh-CN": "全部", "en-US": "All"},
    "catalog.custom": {"zh-CN": "自定义", "en-US": "Custom"},
    "catalog.addProvider": {"zh-CN": "添加自定义服务商…", "en-US": "Add custom provider…"},
    "catalog.provider": {"zh-CN": "服务商", "en-US": "Provider"},
    "catalog.col.model": {"zh-CN": "模型", "en-US": "Model"},
    "catalog.col.api": {"zh-CN": "接口", "en-US": "API"},
    "catalog.col.context": {"zh-CN": "上下文", "en-US": "Context"},
    "catalog.col.reasoning": {"zh-CN": "推理", "en-US": "Reasoning"},
    "catalog.col.images": {"zh-CN": "图片", "en-US": "Images"},
    "catalog.col.price": {"zh-CN": "单价（每百万，入 / 出）", "en-US": "Price (per 1M, in / out)"},
    "catalog.priceUnknown": {"zh-CN": "未知", "en-US": "Unknown"},
    "catalog.added": {"zh-CN": "已添加", "en-US": "Added"},
    "catalog.more": {"zh-CN": "还有 {count} 个，继续输入缩小范围", "en-US": "{count} more — keep typing to narrow down"},
    "catalog.empty": {"zh-CN": "没有匹配的模型", "en-US": "No matching models"},
    "catalog.selected": {"zh-CN": "选中 {count} 个", "en-US": "{count} selected"},
    "catalog.confirm": {"zh-CN": "加入候选（{count}）", "en-US": "Add ({count})"},
    "catalog.cancel": {"zh-CN": "取消", "en-US": "Cancel"},
    "catalog.models": {"zh-CN": "{count} 个模型", "en-US": "{count} models"},
    "catalog.key.set": {"zh-CN": "{envs} 已设置", "en-US": "{envs} is set"},
    "catalog.key.missing": {"zh-CN": "{envs} 没有值，设好后可用", "en-US": "{envs} is not set; set it to use these models"},
    "catalog.key.none": {"zh-CN": "不用密钥", "en-US": "No key needed"},
    "catalog.locked.login": {"zh-CN": "要登录才能用；这里只认环境变量，用不了", "en-US": "Needs a login; only environment variables are used here"},
    "catalog.locked.loginEnv": {"zh-CN": "要登录才能用；也可以设 {envs}", "en-US": "Needs a login; or set {envs}"},
    "catalog.locked.unsupported": {"zh-CN": "用云厂商凭据链或目录里没有认证说明，这里用不了", "en-US": "Uses a cloud credential chain or has no auth info; not usable here"},
    "catalog.locked.count": {"zh-CN": "目录里有 {count} 个模型", "en-US": "{count} models in the catalog"},
    "catalog.envJoin": {"zh-CN": " 或 ", "en-US": " or "},
    "composer.model.manage": {"zh-CN": "管理模型…", "en-US": "Manage models…"},
    "composer.context": {"zh-CN": "上下文 {used} / {limit}（{percent}）", "en-US": "Context {used} / {limit} ({percent})"},
    "composer.thinking.off": {"zh-CN": "关闭", "en-US": "Off"},
    "composer.thinking.minimal": {"zh-CN": "极低", "en-US": "Minimal"},
    "composer.thinking.low": {"zh-CN": "低", "en-US": "Low"},
    "composer.thinking.medium": {"zh-CN": "中", "en-US": "Medium"},
    "composer.thinking.high": {"zh-CN": "高", "en-US": "High"},
    "composer.thinking.xhigh": {"zh-CN": "极高", "en-US": "Extra high"},
    "composer.thinking.max": {"zh-CN": "Max", "en-US": "Max"},
    "composer.reject.imageSession": {"zh-CN": "当前会话不能添加图片，已忽略 {count} 张", "en-US": "This session cannot take images; ignored {count}"},
    "composer.reject.file": {"zh-CN": "当前会话不能添加文件，已忽略 {count} 个", "en-US": "This session cannot take files; ignored {count}"},
    "composer.reject.dismiss": {"zh-CN": "关闭提示", "en-US": "Dismiss"},
    "composer.queued.label": {"zh-CN": "待发消息", "en-US": "Pending messages"},
    "composer.queued.steer": {"zh-CN": "补充说明", "en-US": "Note"},
    "composer.queued.followup": {"zh-CN": "稍后发送", "en-US": "Send later"},
    "composer.queued.more": {"zh-CN": "还有 {count} 条", "en-US": "{count} more"},
    "composer.commandMenu.title": {"zh-CN": "命令", "en-US": "Commands"},
    "composer.commandMenu.empty": {"zh-CN": "没有匹配的命令", "en-US": "No matching command"},
    "composer.commandMenu.notAtStart": {"zh-CN": "命令只能写在正文开头", "en-US": "Commands go at the start of the message"},
    "command.new": {"zh-CN": "新建会话", "en-US": "Start a new session"},
    "command.plan": {"zh-CN": "切到规划模式", "en-US": "Switch to plan mode"},
    "command.mode": {"zh-CN": "切换 Agent 模式", "en-US": "Switch Agent mode"},
    "command.modeArgs": {"zh-CN": "模式名，省略时切到下一种", "en-US": "mode name; omit to cycle"},
    "command.model": {"zh-CN": "切换模型", "en-US": "Switch model"},
    "command.modelArgs": {"zh-CN": "模型", "en-US": "model"},
    "command.compact": {"zh-CN": "压缩当前会话的上下文", "en-US": "Compact this session's context"},
    "command.compactArgs": {"zh-CN": "补充要求，可省略", "en-US": "extra instructions, optional"},
    "command.rename": {"zh-CN": "重命名会话，之后自动摘要不再改标题", "en-US": "Rename the session; auto summary stops changing the title"},
    "command.renameArgs": {"zh-CN": "新标题", "en-US": "new title"},
    "command.summarize": {"zh-CN": "把标题交还给自动摘要，并立即重新生成", "en-US": "Hand the title back to auto summary and regenerate now"},
    "command.fork": {"zh-CN": "以同一个 Profile 另开一条会话", "en-US": "Start another session with the same Profile"},
    "command.clear": {"zh-CN": "清空模型看到的上下文，旧消息留在这里", "en-US": "Clear the context the model sees; earlier messages stay here"},
    "stickerPreview.title": {"zh-CN": "{name} · {pack}", "en-US": "{name} · {pack}"},
    "stickerPreview.copy": {"zh-CN": "复制写法", "en-US": "Copy code"},
    "imagePreview.image": {"zh-CN": "图片 #{number}", "en-US": "Image #{number}"},
    "harness.error.network": {"zh-CN": "网络连接出错，请稍后重试。", "en-US": "Network error. Try again later."},
    "harness.error.rateLimit": {"zh-CN": "模型服务请求太频繁，请稍后重试。", "en-US": "Too many requests to the model service. Try again later."},
    "harness.error.auth": {"zh-CN": "模型服务的密钥缺失或无效，请检查设置。", "en-US": "The model service key is missing or invalid. Check the settings."},
    "harness.error.quota": {"zh-CN": "模型服务的额度已用完。", "en-US": "The model service quota is used up."},
    "harness.error.contextOverflow": {"zh-CN": "对话太长，超出了模型能读的长度。", "en-US": "The conversation is longer than the model can read."},
    "harness.error.provider": {"zh-CN": "模型服务出错，请稍后重试。", "en-US": "The model service failed. Try again later."},
    "harness.error.local": {"zh-CN": "这次运行出错了。", "en-US": "This run failed."},
    "harness.compaction": {"zh-CN": "上下文已压缩", "en-US": "Context compacted"},
    "render.failed": {"zh-CN": "此内容无法显示", "en-US": "This content can't be shown"},
    "kernel.error.costLimit": {"zh-CN": "会话费用已达上限，运行已停止。", "en-US": "This session reached its cost limit and the run stopped."},
    "kernel.error.toolCallLoop": {"zh-CN": "模型反复发起相同的工具调用，运行已停止。", "en-US": "The model kept making the same tool call, and the run stopped."},
    "kernel.error.emptyReply": {"zh-CN": "模型连续多次未返回内容，运行已停止。", "en-US": "The model returned nothing several times in a row, and the run stopped."},
    "kernel.error.thinkingLoop": {"zh-CN": "模型的思考内容不断重复，运行已停止。", "en-US": "The model's thinking kept repeating, and the run stopped."},
    "kernel.error.firstEventTimeout": {"zh-CN": "模型服务一直没有开始回复。需要更长时间时，可在设置里调大等待第一个事件的时限。", "en-US": "The model service did not start responding. If it needs longer, raise the first-event timeout in settings."},
    "kernel.error.compactionFailed": {"zh-CN": "压缩没有成功，对话没有改动。可以换一个压缩模型，或者开一个新会话。", "en-US": "Compaction did not succeed and the conversation is unchanged. You can switch the compaction model or start a new session."},
    "kernel.compactionStopped": {"zh-CN": "已停止压缩", "en-US": "Compaction stopped"},
    "compactionDetail.method": {"zh-CN": "方法", "en-US": "Method"},
    "compactionDetail.methods.shake": {"zh-CN": "精简工具结果", "en-US": "Trim tool results"},
    "compactionDetail.methods.inplace": {"zh-CN": "沿用对话模型摘要", "en-US": "Summary by the chat model"},
    "compactionDetail.methods.summary": {"zh-CN": "用压缩模型摘要", "en-US": "Summary by the compaction model"},
    "compactionDetail.model": {"zh-CN": "模型", "en-US": "Model"},
    "compactionDetail.noModel": {"zh-CN": "没有调用模型", "en-US": "No model call"},
    "compactionDetail.context": {"zh-CN": "上下文（估算）", "en-US": "Context (estimate)"},
    "compactionDetail.contextValue": {"zh-CN": "{before} → {after} tokens", "en-US": "{before} → {after} tokens"},
    "compactionDetail.usage": {"zh-CN": "用量", "en-US": "Usage"},
    "compactionDetail.usageValue": {"zh-CN": "输入 {input}（缓存读 {cacheRead}），输出 {output}", "en-US": "{input} in ({cacheRead} cached), {output} out"},
    "compactionDetail.costUnknown": {"zh-CN": "单价未知", "en-US": "Price unknown"},
    "compactionDetail.require": {"zh-CN": "要求", "en-US": "Requirements"},
    "compactionDetail.kept": {"zh-CN": "保留", "en-US": "Kept"},
    "compactionDetail.keptTurns": {"zh-CN": "最近 {count} 轮的原文", "en-US": {one: "The last turn, as written", other: "The last {count} turns, as written"}},
    "compactionDetail.omitted": {"zh-CN": "省略了 {count} 条工具结果，需要时重新读取", "en-US": {one: "1 tool result omitted; read it again when needed", other: "{count} tool results omitted; read them again when needed"}},
    "compactionDetail.restored": {"zh-CN": "放回", "en-US": "Restored"},
    "compactionDetail.kinds.file": {"zh-CN": "文件", "en-US": "File"},
    "compactionDetail.kinds.plan": {"zh-CN": "计划", "en-US": "Plan"},
    "compactionDetail.kinds.skill": {"zh-CN": "Skill", "en-US": "Skill"},
    "compactionDetail.kinds.log": {"zh-CN": "对话记录", "en-US": "Conversation log"},
    "compactionDetail.truncated": {"zh-CN": "只放回了前一部分", "en-US": "only the first part"},
    "kernel.tool.deniedByUser": {"zh-CN": "已被你拒绝", "en-US": "Denied by you"},
    "kernel.tool.deniedByRule": {"zh-CN": "已被规则拒绝", "en-US": "Denied by a rule"},
    "kernel.tool.readOnly": {"zh-CN": "只读模式下不可修改", "en-US": "Not allowed in read-only mode"},
    "kernel.tool.notStarted": {"zh-CN": "未执行：运行已停止", "en-US": "Not run: the run was stopped"},
    "kernel.tool.unknown": {"zh-CN": "无法确认是否执行完成，请核对", "en-US": "Couldn't confirm that this finished. Please check."},
    "kernel.continued": {"zh-CN": "已请模型继续", "en-US": "Asked the model to continue"},
    "kernel.resultRequested": {"zh-CN": "已提醒模型提交结果", "en-US": "Reminded the model to submit the result"},
    "tool.grep": {"zh-CN": "搜索正文", "en-US": "Search contents"},
    "tool.glob": {"zh-CN": "查找文件", "en-US": "Find files"},
    "header.newSession": {"zh-CN": "新建会话", "en-US": "New session"},
    "composer.placeholderResume": {"zh-CN": "上次运行已中断。按回车继续，或输入内容后继续", "en-US": "The last run was interrupted. Press Enter to continue, or type a message first"},
    "composer.resume": {"zh-CN": "继续", "en-US": "Continue"},
    "composer.approvalMode": {"zh-CN": "审批模式：{mode}", "en-US": "Approval mode: {mode}"},
    "composer.queued.edit": {"zh-CN": "取出来改", "en-US": "Take out and edit"},
    "composer.queued.remove": {"zh-CN": "删除", "en-US": "Remove"},
    "wizard.collapse": {"zh-CN": "收起", "en-US": "Collapse"},
    "wizard.expand": {"zh-CN": "展开", "en-US": "Expand"},
    "wizard.count": {"zh-CN": "第 {index} / {total} 个", "en-US": "{index} of {total}"},
    "wizard.questionCount": {"zh-CN": "第 {index} / {total} 题", "en-US": "Question {index} of {total}"},
    "wizard.previousItem": {"zh-CN": "上一个", "en-US": "Previous"},
    "wizard.nextItem": {"zh-CN": "下一个", "en-US": "Next"},
    "wizard.submit": {"zh-CN": "提交", "en-US": "Submit"},
    "wizard.waitingApproval": {"zh-CN": "等你批准", "en-US": "Waiting for your approval"},
    "wizard.waitingAnswer": {"zh-CN": "等你回答", "en-US": "Waiting for your answer"},
    "wizard.announce.approval": {"zh-CN": "有 {count} 个操作等你批准", "en-US": "{count} actions are waiting for your approval"},
    "wizard.announce.question": {"zh-CN": "Agent 有问题需要你回答", "en-US": "The agent has a question for you"},
    "wizard.announce.modeSwitch": {"zh-CN": "Agent 申请切换模式", "en-US": "The agent is asking to switch modes"},
    "wizard.approval.edit": {"zh-CN": "修改文件", "en-US": "Edit file"},
    "wizard.approval.shell": {"zh-CN": "允许运行这条命令？", "en-US": "Allow this command?"},
    "wizard.approval.tool": {"zh-CN": "调用工具 {tool}", "en-US": "Call tool {tool}"},
    "wizard.approval.timeout": {"zh-CN": "最多 {seconds} 秒", "en-US": "Up to {seconds} s"},
    "wizard.approval.previewLoading": {"zh-CN": "正在生成预览…", "en-US": "Generating preview…"},
    "wizard.approval.previewFailed": {"zh-CN": "预览不可用", "en-US": "Preview unavailable"},
    "wizard.approval.tooLarge": {"zh-CN": "文件过大，不显示预览", "en-US": "File too large to preview"},
    "wizard.approval.fileFailed": {"zh-CN": "无法预览：文件可能会被前面的调用修改，或无法读取", "en-US": "Can't preview: an earlier call may change this file, or it can't be read"},
    "wizard.approval.notePlaceholder": {"zh-CN": "说明拒绝原因或希望怎么改（选填）", "en-US": "Reason for denying or what to change (optional)"},
    "wizard.approval.noteHint": {"zh-CN": "已填写拒绝原因，只能拒绝", "en-US": "A reason was entered, so this call can only be denied"},
    "wizard.approval.allow": {"zh-CN": "批准", "en-US": "Approve"},
    "wizard.approval.allowSession": {"zh-CN": "本会话都批准", "en-US": "Approve for this session"},
    "wizard.modeSwitch.planTitle": {"zh-CN": "计划写好了，开始实现？", "en-US": "The plan is ready. Start implementing?"},
    "wizard.modeSwitch.title": {"zh-CN": "切到{to}模式？", "en-US": "Switch to {to} mode?"},
    "wizard.modeSwitch.line": {"zh-CN": "模型想从{from}模式切到{to}模式。", "en-US": "The model wants to switch from {from} mode to {to} mode."},
    "wizard.modeSwitch.approvalLabel": {"zh-CN": "之后的审批", "en-US": "Approvals after this"},
    "wizard.modeSwitch.notePlaceholderPlan": {"zh-CN": "要改什么（选填），会发送给模型", "en-US": "What to change (optional); sent to the model"},
    "wizard.modeSwitch.notePlaceholder": {"zh-CN": "不同意的原因（选填），会发送给模型", "en-US": "Why not (optional); sent to the model"},
    "wizard.modeSwitch.approvePlan": {"zh-CN": "批准并开始", "en-US": "Approve and start"},
    "wizard.modeSwitch.keepEditing": {"zh-CN": "继续改", "en-US": "Keep editing"},
    "wizard.modeSwitch.approve": {"zh-CN": "同意", "en-US": "Switch"},
    "wizard.modeSwitch.decline": {"zh-CN": "不同意", "en-US": "Don't switch"},
    "composer.plus": {"zh-CN": "添加", "en-US": "Add"},
    "composer.plusReference": {"zh-CN": "引用文件", "en-US": "Reference a file"},
    "composer.plusSkill": {"zh-CN": "使用 Skill", "en-US": "Use a Skill"},
    "composer.plusCommand": {"zh-CN": "运行命令", "en-US": "Run a command"},
    "composer.approvalModeWhileGated": {"zh-CN": "审批模式：{mode}（{current}模式下只改会话自己的目录，切回普通模式后按它走）", "en-US": "Approval mode: {mode} (in {current} mode, changes are limited to the session's own folder; this approval mode applies after switching back to Normal)"},
    "composer.modeChanged": {"zh-CN": "已切到{mode}模式", "en-US": "Switched to {mode} mode"},
    "kernel.tool.modeBlocked": {"zh-CN": "当前模式下不能修改，切换模式后再试", "en-US": "Not allowed in the current mode; switch modes and try again"},
    "wizard.approval.allowAlways": {"zh-CN": "以后都允许", "en-US": "Always allow"},
    "wizard.approval.allowAlwaysHint": {"zh-CN": "写进“我的规则”，所有作品都生效；可以在设置里改", "en-US": "Added to My rules, for every book; you can change it in Settings"},
    "wizard.approval.allowSessionRule": {"zh-CN": "本会话都批准 {rule}", "en-US": "Approve {rule} for this session"},
    "wizard.approval.allowRun": {"zh-CN": "本次运行期间都批准", "en-US": "Approve until restart"},
    "wizard.approval.allowRunRule": {"zh-CN": "本次运行期间都批准 {rule}", "en-US": "Approve {rule} until restart"},
    "wizard.approval.deny": {"zh-CN": "拒绝", "en-US": "Deny"},
    "wizard.approval.denyAll": {"zh-CN": "全部拒绝", "en-US": "Deny all"},
    "wizard.question.otherPlaceholder": {"zh-CN": "其他（可直接填写）", "en-US": "Other (type your answer)"},
    "wizard.question.otherLabel": {"zh-CN": "其他：", "en-US": "Other: "},
    "wizard.question.formLabel": {"zh-CN": "表单：", "en-US": "Form: "},
    "wizard.question.previous": {"zh-CN": "上一题", "en-US": "Previous"},
    "wizard.question.next": {"zh-CN": "下一题", "en-US": "Next"},
    "wizard.question.stop": {"zh-CN": "停止这一轮", "en-US": "Stop this run"},
    "status.stopping": {"zh-CN": "正在停止", "en-US": "Stopping"},
    "status.stopSlow": {"zh-CN": "工具未响应，正在等待", "en-US": "A tool isn't responding; still waiting"},
    "status.retry": {"zh-CN": "重发 {attempt}/{max}，{seconds} 秒后", "en-US": "Retry {attempt}/{max} in {seconds} s"},
    "status.costWarned": {"zh-CN": "超过告警线", "en-US": "Over the warning line"},
    "status.connecting": {"zh-CN": "正在重连", "en-US": "Reconnecting"},
    "status.disconnected": {"zh-CN": "连接断开", "en-US": "Disconnected"},
    "status.free": {"zh-CN": "免费", "en-US": "Free"},
    "status.unpriced": {"zh-CN": "此模型没有单价，费用上限对它无效", "en-US": "This model has no price, so the cost limit doesn't apply to it"},
    "status.detail": {"zh-CN": "输入 {input}，输出 {output}，缓存读 {cacheRead}，缓存写 {cacheWrite}", "en-US": "Input {input}, output {output}, cache read {cacheRead}, cache write {cacheWrite}"},
    "panel.search": {"zh-CN": "搜索标题和说明", "en-US": "Search titles and descriptions"},
    "panel.scopeProject": {"zh-CN": "当前作品", "en-US": "This work"},
    "panel.scopeAll": {"zh-CN": "全部作品", "en-US": "All works"},
    "panel.filter": {"zh-CN": "过滤", "en-US": "Filter"},
    "panel.create": {"zh-CN": "新建会话", "en-US": "New session"},
    "panel.showArchived": {"zh-CN": "显示已归档的", "en-US": "Show archived"},
    "panel.archivedTag": {"zh-CN": "已归档", "en-US": "Archived"},
    "panel.clearFilters": {"zh-CN": "清除过滤条件", "en-US": "Clear filters"},
    "panel.children": {"zh-CN": "{count} 个子代理", "en-US": {"one": "{count} sub-agent", "other": "{count} sub-agents"}},
    "panel.childWaiting": {"zh-CN": "子代理等你处理", "en-US": "A sub-agent needs you"},
    "panel.childrenOf": {"zh-CN": "{title} 的子代理", "en-US": "Sub-agents of {title}"},
    "panel.ancestor": {"zh-CN": "上级会话：它的子会话符合筛选", "en-US": "Parent conversation: one of its sub-sessions matches"},
    "panel.removeFilter": {"zh-CN": "去掉过滤条件：{name}", "en-US": "Remove filter: {name}"},
    "panel.empty": {"zh-CN": "没有会话", "en-US": "No sessions"},
    "panel.loading": {"zh-CN": "正在加载…", "en-US": "Loading…"},
    "panel.rename": {"zh-CN": "改名", "en-US": "Rename"},
    "panel.unread": {"zh-CN": "有没看过的回复", "en-US": "Unread reply"},
    "panel.delete": {"zh-CN": "删除…", "en-US": "Delete…"},
    "panel.archive": {"zh-CN": "归档", "en-US": "Archive"},
    "panel.restore": {"zh-CN": "恢复", "en-US": "Restore"},
    "panel.more": {"zh-CN": "更多", "en-US": "More"},
    "panel.state.running": {"zh-CN": "运行中", "en-US": "Running"},
    "panel.state.waiting": {"zh-CN": "等你处理", "en-US": "Needs you"},
    "panel.state.interrupted": {"zh-CN": "已中断", "en-US": "Interrupted"},
    "panel.state.error": {"zh-CN": "出错", "en-US": "Error"},
    "composer.model.roles": {"zh-CN": "按角色", "en-US": "By role"},
    "composer.model.models": {"zh-CN": "全部模型", "en-US": "All models"},
    "composer.model.title": {"zh-CN": "选择模型", "en-US": "Choose a model"},
    "composer.model.sessionOnly": {"zh-CN": "只对这个会话生效", "en-US": "Applies to this session only"},
    "composer.model.unbound": {"zh-CN": "还没选模型", "en-US": "No model chosen"},
    "composer.model.specialist": {"zh-CN": "专门用途", "en-US": "Specialized tasks"},
    "composer.model.search": {"zh-CN": "搜索模型、服务商或特点", "en-US": "Search models, providers or traits"},
    "composer.model.noMatch": {"zh-CN": "没有匹配的模型", "en-US": "No matching models"},
    "composer.model.reasoning": {"zh-CN": "支持推理", "en-US": "Supports reasoning"},
    "messageEditor.label": {"zh-CN": "编辑这条消息", "en-US": "Edit this message"},
    "messageEditor.hint": {"zh-CN": "发送后从这里开一条新分支，原来的还在", "en-US": "Sending starts a new branch here; the original stays"},
    "messageEditor.cancel": {"zh-CN": "取消", "en-US": "Cancel"},
    "messageEditor.submit": {"zh-CN": "发送", "en-US": "Send"},
    "panel.tree.title": {"zh-CN": "分支树", "en-US": "Branch tree"},
    "panel.tree.open": {"zh-CN": "分支树", "en-US": "Branch tree"},
    "panel.tree.list": {"zh-CN": "列表", "en-US": "List"},
    "panel.tree.graph": {"zh-CN": "图", "en-US": "Graph"},
    "panel.tree.down": {"zh-CN": "从上往下", "en-US": "Top to bottom"},
    "panel.tree.right": {"zh-CN": "从左往右", "en-US": "Left to right"},
    "panel.tree.loading": {"zh-CN": "正在读取（{count} 个节点）…", "en-US": "Reading ({count} nodes)…"},
    "panel.tree.count": {"zh-CN": "{nodes} 个节点 · {forks} 处分叉", "en-US": "{nodes} nodes · {forks} forks"},
    "panel.tree.search": {"zh-CN": "搜索", "en-US": "Search"},
    "panel.tree.filter.default": {"zh-CN": "默认", "en-US": "Default"},
    "panel.tree.filter.no-tools": {"zh-CN": "不含工具", "en-US": "No tools"},
    "panel.tree.filter.user": {"zh-CN": "只看用户", "en-US": "User only"},
    "panel.tree.filter.all": {"zh-CN": "全部", "en-US": "All"},
    "panel.tree.empty": {"zh-CN": "没有匹配的节点", "en-US": "No matching nodes"},
    "panel.tree.fork": {"zh-CN": "分叉 · {count} 条", "en-US": "Fork · {count}"},
    "panel.tree.hidden": {"zh-CN": "已收起 {count}", "en-US": "{count} hidden"},
    "panel.tree.current": {"zh-CN": "当前", "en-US": "Current"},
    "panel.tree.expand": {"zh-CN": "展开这条分支", "en-US": "Expand this branch"},
    "panel.tree.collapse": {"zh-CN": "收起这条分支", "en-US": "Collapse this branch"},
    "panel.tree.previous": {"zh-CN": "上一条分支", "en-US": "Previous branch"},
    "panel.tree.next": {"zh-CN": "下一条分支", "en-US": "Next branch"},
    "panel.tree.tooLarge": {"zh-CN": "节点太多（超过 {limit} 个），图画不下，请用列表。", "en-US": "Too many nodes (over {limit}) to draw. Use the list."},
    "panel.tree.deeper": {"zh-CN": "第 {count} 层分叉", "en-US": "Fork depth {count}"},
    "panel.tree.hint": {"zh-CN": "选中一个节点", "en-US": "Select a node"},
    "panel.tree.copyId": {"zh-CN": "复制节点 id", "en-US": "Copy node id"},
    "panel.tree.activate": {"zh-CN": "切换到这条分支", "en-US": "Switch to this branch"},
    "panel.context.title": {"zh-CN": "上下文详情", "en-US": "Context details"},
    "panel.context.open": {"zh-CN": "查看上下文详情", "en-US": "Show context details"},
    "panel.context.refresh": {"zh-CN": "刷新", "en-US": "Refresh"},
    "panel.context.loading": {"zh-CN": "正在计算…", "en-US": "Calculating…"},
    "panel.context.estimated": {"zh-CN": "下一次请求约 {tokens}", "en-US": "Next request is about {tokens}"},
    "panel.context.limits": {"zh-CN": "窗口 {window} · 压缩线 {threshold}", "en-US": "Window {window} · compacts at {threshold}"},
    "panel.context.area.system": {"zh-CN": "系统提示词", "en-US": "System prompt"},
    "panel.context.area.tools": {"zh-CN": "工具声明", "en-US": "Tool declarations"},
    "panel.context.area.opening": {"zh-CN": "开场（规则文件）", "en-US": "Opening (rule files)"},
    "panel.context.area.history": {"zh-CN": "对话历史", "en-US": "Conversation history"},
    "panel.context.area.turn": {"zh-CN": "这一轮", "en-US": "This turn"},
    "panel.context.estimateNote": {"zh-CN": "这是估算，下一次回复后状态栏显示真实用量。", "en-US": "This is an estimate. The status bar shows actual usage after the next reply."},
    "panel.context.cache": {"zh-CN": "缓存", "en-US": "Cache"},
    "panel.context.cacheTotal": {"zh-CN": "本会话命中率", "en-US": "Session hit rate"},
    "panel.context.cacheLast": {"zh-CN": "最近一次请求", "en-US": "Last request"},
    "panel.context.noCache": {"zh-CN": "这家服务商没有报告缓存用量。", "en-US": "This provider does not report cache usage."},
    "panel.context.input": {"zh-CN": "累计输入", "en-US": "Total input"},
    "panel.context.output": {"zh-CN": "累计输出", "en-US": "Total output"},
    "panel.context.cacheRead": {"zh-CN": "缓存读取", "en-US": "Cache read"},
    "panel.context.cacheWrite": {"zh-CN": "缓存写入", "en-US": "Cache write"},
    "panel.context.systemPrompt": {"zh-CN": "系统提示词", "en-US": "System prompt"},
    "panel.context.slots": {"zh-CN": "扩展的槽", "en-US": "Extension slots"},
    "panel.context.notPlaced": {"zh-CN": "没放进去", "en-US": "Not placed"},
    "panel.context.diagnostics": {"zh-CN": "诊断", "en-US": "Diagnostics"},
};

const PLURAL = /_(?:zero|one|two|few|many|other)$/u;
const newPlaceholders = (text: string) => text.replace(/\{(\w+)\}/gu, "{{$1}}");

/** 展开后的目录按不带复数后缀的键分组：键 → {后缀或空串 → 文字}。 */
function grouped(locale: string): Map<string, Map<string, string>> {
    const result = new Map<string, Map<string, string>>();
    for (const [key, value] of Object.entries(flattenCatalog(NB_AGENT_UI_CATALOGS[locale]!))) {
        const suffix = PLURAL.exec(key)?.[0] ?? "";
        const base = key.slice(0, key.length - suffix.length);
        let forms = result.get(base);
        if (forms === undefined) result.set(base, (forms = new Map()));
        forms.set(suffix, value);
    }
    return result;
}

describe("nb-agent-ui 的目录", () => {
    it("中文：旧表里每个键的文字与迁移前逐字相同（占位符换成 {{name}}），带数量的写成 _other", () => {
        const zh = grouped("zh-CN");
        expect(Object.keys(LEGACY).filter((key) => !zh.has(key))).toEqual([]);
        for (const [key, legacy] of Object.entries(LEGACY)) {
            const expected = typeof legacy["en-US"] === "string" ? new Map([["", newPlaceholders(legacy["zh-CN"])]]) : new Map([["_other", newPlaceholders(legacy["zh-CN"])]]);
            expect({key, forms: zh.get(key)}).toEqual({key, forms: expected});
        }
    });

    it("英文：旧表里每个键的文字与迁移前逐字相同，旧表分单复数的写成 _one 与 _other，其余不分", () => {
        const en = grouped("en-US");
        expect(Object.keys(LEGACY).filter((key) => !en.has(key))).toEqual([]);
        for (const [key, {"en-US": legacy}] of Object.entries(LEGACY)) {
            const expected = typeof legacy === "string" ? new Map([["", newPlaceholders(legacy)]]) : new Map([["_one", newPlaceholders(legacy.one)], ["_other", newPlaceholders(legacy.other)]]);
            expect({key, forms: en.get(key)}).toEqual({key, forms: expected});
        }
    });

    it("旧表之外的键：中英两份的键相同，中文带数量的只写 _other、英文写 _one 与 _other，两种语言的占位符相同，没有写成旧的单花括号", () => {
        const zh = grouped("zh-CN");
        const en = grouped("en-US");
        const added = [...zh.keys()].filter((key) => !(key in LEGACY)).sort();
        expect([...en.keys()].filter((key) => !(key in LEGACY)).sort()).toEqual(added);
        const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/gu)].map((match) => match[1]).sort();
        // 单花括号不会被代入，界面上原样露出 `{name}`；两种语言写错成同一样时上面的占位符比对查不出来。
        const singleBrace = (text: string) => text.replace(/\{\{\w+\}\}/gu, "").match(/\{\w+\}/u)?.[0] ?? null;
        for (const key of added) {
            const zhForms = zh.get(key)!;
            const enForms = en.get(key)!;
            const plural = zhForms.has("_other");
            expect({key, zh: [...zhForms.keys()]}).toEqual({key, zh: [plural ? "_other" : ""]});
            expect({key, en: [...enForms.keys()].sort()}).toEqual({key, en: plural ? ["_one", "_other"] : [""]});
            for (const form of enForms.values()) expect({key, placeholders: placeholders(form)}).toEqual({key, placeholders: placeholders([...zhForms.values()][0]!)});
            for (const form of [...zhForms.values(), ...enForms.values()]) expect({key, singleBrace: singleBrace(form)}).toEqual({key, singleBrace: null});
        }
    });

    it("原因的短语与整句两套键一一对应：整句是短语加句号，状态码占位只出现在带码的名字里（t35，输出 18）", () => {
        for (const locale of ["zh-CN", "en-US"]) {
            const catalog = flattenCatalog(NB_AGENT_UI_CATALOGS[locale]!);
            const stop = locale === "zh-CN" ? "。" : ".";
            const phrases = Object.keys(catalog).filter((key) => key.startsWith("harness.cause."));
            expect(phrases.map((key) => key.slice("harness.cause.".length)).sort()).toEqual([...CAUSE_NAMES].sort());
            // 空回复与首事件超时的整句在 `kernel.error.*`（码比类别说得更具体，错误块总先走码表），整句表里没有它们。
            const lineNames = CAUSE_NAMES.filter((name) => !CODE_LINE_NAMES.includes(name));
            expect(Object.keys(catalog).filter((key) => key.startsWith("harness.causeLine.")).map((key) => key.slice("harness.causeLine.".length)).sort()).toEqual([...lineNames].sort());
            for (const name of lineNames) {
                expect({name, line: catalog[`harness.causeLine.${name}`]}).toEqual({name, line: `${catalog[`harness.cause.${name}`]}${stop}`});
            }
        }
    });

    it("命名空间是包名，源语言是中文；引用构造带上命名空间", () => {
        expect(NB_AGENT_UI_NAMESPACE).toBe("nb-agent-ui");
        expect(NB_AGENT_UI_SOURCE_LOCALE).toBe("zh-CN");
        expect(agentRef("process.actions", {count: 2})).toEqual(textRef("process.actions", {count: 2}, "nb-agent-ui"));
    });

    // ui/agent-conversation-view 验收 55：补充说明、稍后发送、待发消息三个叫法（开发者 2026-12-14 定）。
    describe("待发消息的叫法", () => {
        const translator = createMinimalTranslator({catalogs: {[NB_AGENT_UI_NAMESPACE]: NB_AGENT_UI_CATALOGS}, strict: true});
        const say = (key: Parameters<typeof agentRef>[0], locale: string, params: Record<string, string | number> = {}) => translator.translate(agentRef(key, params as never), locale);

        it("占位、发送键、列表标签、停止菜单、暂停头行都用同一套叫法", () => {
            expect(say("composer.placeholderHeld", "zh-CN")).toBe("按回车发出暂停的待发消息，或输入新消息一起发");
            expect(say("composer.placeholderHeld", "en-US")).toBe("Enter sends the pending messages; or add one");
            expect(say("composer.placeholderResumeHeld", "zh-CN")).toBe("上次运行已中断，待发消息已暂停。按回车继续");
            expect(say("composer.placeholderResumeHeld", "en-US")).toBe("Interrupted, pending messages paused. Enter to continue");
            expect(say("composer.placeholderResumeHeldError", "zh-CN")).toBe("上一轮出错了，待发消息已暂停。按回车继续");
            expect(say("composer.placeholderResumeHeldError", "en-US")).toBe("The last turn failed and your pending messages are paused. Press Enter to continue");
            expect(say("composer.stopClearing", "zh-CN", {count: 2})).toBe("停止并清空待发消息（2 条）");
            expect(say("composer.stopClearing", "en-US", {count: 2})).toBe("Stop and clear pending messages (2)");
            expect(say("composer.queued.steer", "zh-CN")).toBe("补充说明");
            expect(say("composer.queued.steer", "en-US")).toBe("Note");
        });

        it("暂停头行：中文写“待发消息”，英文按单复数分写；带数量时中文不会取到英文的复数形", () => {
            expect(say("composer.queued.held", "zh-CN", {count: 1})).toBe("已暂停 1 条待发消息");
            expect(say("composer.queued.held", "zh-CN", {count: 3})).toBe("已暂停 3 条待发消息");
            expect(say("composer.queued.held", "en-US", {count: 1})).toBe("1 pending message paused");
            expect(say("composer.queued.held", "en-US", {count: 3})).toBe("3 pending messages paused");
        });

        it("两种语言的用户可见目录里不再出现旧叫法“排队”“排着”“留着的话”“插话”“排的”与 queue（键名除外）", () => {
            for (const locale of ["zh-CN", "en-US"]) {
                const stale = Object.entries(flattenCatalog(NB_AGENT_UI_CATALOGS[locale]!)).filter(([, text]) => /排队|排着|留着的话|插话|排的|queue/iu.test(text));
                expect({locale, stale}).toEqual({locale, stale: []});
            }
        });
    });

    describe("经最小实现翻译", () => {
        const translator = createMinimalTranslator({catalogs: {[NB_AGENT_UI_NAMESPACE]: NB_AGENT_UI_CATALOGS}, strict: true});
        const shape = (key: "process.files.read" | "toolGroup.search", count: number, locale: string) => translator.translate(agentRef(key, {count}), locale).replace(String(count), "N");

        it("英文带数量的文字按单复数换写法；中文不随数量变，也不会取到英文的复数形", () => {
            for (const key of ["process.files.read", "toolGroup.search"] as const) {
                expect(shape(key, 1, "en-US")).not.toBe(shape(key, 2, "en-US"));
                expect(shape(key, 1, "zh-CN")).toBe(shape(key, 2, "zh-CN"));
            }
            expect(translator.translate(agentRef("process.actions", {count: 2}), "zh-CN")).toBe("2 次操作");
            expect(translator.translate(agentRef("process.actions", {count: 2}), "en-US")).toBe("2 actions");
        });

        it("两种语言都代入全部参数，不留占位", () => {
            for (const locale of ["zh-CN", "en-US"]) {
                const text = translator.translate(agentRef("process.files.readChanged", {read: 37, changed: 41, count: 37}), locale);
                expect(text).toContain("37");
                expect(text).toContain("41");
                expect(text).not.toContain("{");
            }
        });
    });
});
