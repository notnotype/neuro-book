import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type ExternalAccessPage from "nbook/plugins/agent/web/components/ExternalAccessPage.vue";
import type ExternalUsagePage from "nbook/plugins/agent/web/components/ExternalUsagePage.vue";
import type RequestTracePage from "nbook/plugins/agent/web/components/RequestTracePage.vue";
import type StatusLinePage from "nbook/plugins/agent/web/components/StatusLinePage.vue";
import {agentSettings} from "nbook/plugins/agent/shared/settings";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {withAgentPageText} from "./agent-page-text";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type ProfileSettingsPage from "nbook/plugins/agent/web/components/ProfileSettingsPage.vue";
import type ApprovalModeControl from "nbook/plugins/agent/web/components/ApprovalModeControl.vue";
import {SAMPLE_PROFILES, SAMPLE_WRITER_TOOLS, SAMPLE_TOOL_CANDIDATES} from "./profile-samples";
import type SubagentCard from "nbook/plugins/agent/web/components/SubagentCard.vue";
import {sampleProps, CARD_SAMPLES, ENTRY_PROFILES, COMMAND_SAMPLES} from "./subagent-samples";
import type SubagentsEntry from "nbook/plugins/agent/web/components/SubagentsEntry.vue";
import type ContactCover from "nbook/plugins/agent/web/components/ContactCover.vue";
import type ModelDoor from "nbook/plugins/agent/web/components/ModelDoor.vue";
import type LessonBar from "nbook/plugins/agent/web/components/LessonBar.vue";
import type DeskCompanion from "nbook/plugins/agent/web/components/DeskCompanion.vue";
import type WritingCompanion from "nbook/plugins/agent/web/components/WritingCompanion.vue";
import type BackgroundCommandCard from "nbook/plugins/agent/web/components/BackgroundCommandCard.vue";
import type ProfileDetail from "nbook/plugins/agent/web/components/ProfileDetail.vue";
import type ProfileToolsSection from "nbook/plugins/agent/web/components/ProfileToolsSection.vue";
import type AddToolsDialog from "nbook/plugins/agent/web/components/AddToolsDialog.vue";
import type NewProfileDialog from "nbook/plugins/agent/web/components/NewProfileDialog.vue";
import type SkillsSettingsPage from "nbook/plugins/agent/web/components/SkillsSettingsPage.vue";
import type {SkillEntry} from "nbook/plugins/agent/shared/skills";
import type SkillInitDialog from "nbook/plugins/agent/web/components/SkillInitDialog.vue";
import type CodexPageFixture from "./CodexPageFixture.vue";
import type CodexUsage from "nbook/plugins/agent/web/components/CodexUsage.vue";
import type CodexUsagePopover from "nbook/plugins/agent/web/components/CodexUsagePopover.vue";
import {codexOverviewSample, sampleMoment} from "./codex-samples";
import {externalApprovalSamples} from "./external-approval-samples";
import type ExternalApprovals from "nbook/plugins/agent/web/components/ExternalApprovals.vue";
import type BotPanelShowcase from "nbook/plugins/agent/web/components/BotPanelShowcase.vue";
import type BotMultibotShowcase from "nbook/plugins/agent/web/components/BotMultibotShowcase.vue";
import type BotQuickSwitch from "nbook/plugins/agent/web/components/BotQuickSwitch.vue";
import type BotFloatShell from "nbook/plugins/agent/web/components/BotFloatShell.vue";
import {AVATAR_AYAN, AVATAR_LYRA, AVATAR_NOVA, AVATAR_XIAOMAN} from "nbook/plugins/agent/web/components/showcase-samples";

/**
 * 场景登记。这不是第二份组件清单——组件清单由 component-index 扫文档得到，
 * 这里只补文档里没有的东西：一个组件可以摆出哪几个场景。两者按组件名对上。
 */

/** Skill 页的场景数据：长短不一的名字放在一起，看徽标与按钮是否落在同一列。 */
const SKILL_PAGE_ENTRIES: readonly SkillEntry[] = [
    {id: "user.style-guide", name: "style-guide", description: "按本书的文风规则改写一段：人称、时态、对白格式与禁用词。", source: "user", location: "skills://user.style-guide/SKILL.md", status: "ready", license: "MIT"},
    {id: "user.epub-export", name: "epub-export", description: "把选中的章节导成 EPUB，带目录、封面与脚注。", source: "user", location: "skills://user.epub-export/SKILL.md", status: "needs-init"},
    {id: "user.lore-check", name: "lore-check", description: "对照人物卡与设定集，找出正文里前后矛盾的地方。", source: "user", location: "skills://user.lore-check/SKILL.md", status: "needs-init", problem: {code: "install-failed", detail: "error: GET https://registry.npmjs.org/epub-gen-memory - ETIMEDOUT"}},
    {id: "user.tts-preview", name: "tts-preview", description: "用本机的语音合成朗读选中的一段，听对白的节奏。", source: "user", location: "skills://user.tts-preview/SKILL.md", status: "initializing"},
    {id: "user.outline", name: "outline", description: "", source: "user", location: "skills://user.outline/SKILL.md", status: "invalid", problem: {code: "name-mismatch", name: "outline-helper"}},
    {id: "user.voice-check-with-a-much-longer-name", name: "voice-check-with-a-much-longer-name", description: "逐段检查叙述视角有没有串，标出越界的句子。", source: "user", location: "skills://user.voice-check-with-a-much-longer-name/SKILL.md", status: "ready", external: {python: true, uvMissing: true, compatibility: "需要 Python 3.11 以上与 uv；朗读用的 espeak-ng 要自己装"}, metadata: {author: "林默", version: "0.3"}},
    {id: "acme.docs.pdf-extract", name: "pdf-extract", description: "从扫描的 PDF 里抽出正文与页码，按章分段。", source: "plugin", plugin: {id: "acme.docs", title: "文档工具"}, location: "skills://acme.docs.pdf-extract/SKILL.md", status: "ready"},
    {id: "acme.docs.raw-notes", name: "raw-notes", description: "把采访录音的转写整理成按人物分的笔记。", source: "plugin", plugin: {id: "acme.docs", title: "文档工具"}, location: "skills://acme.docs.raw-notes/SKILL.md", status: "invalid", problem: {code: "plugin-skill-unbuilt"}},
    // 没有显示名的插件，组头写插件 id；id 很长时组头要折行，不撑出页面。
    {id: "someverylongpublishername.averyveryverylongpluginnamewithoutbreaks.lint", name: "lint", description: "按本书的禁用词表检查选中的章节。", source: "plugin", plugin: {id: "someverylongpublishername.averyveryverylongpluginnamewithoutbreaks", title: null}, location: "skills://someverylongpublishername.averyveryverylongpluginnamewithoutbreaks.lint/SKILL.md", status: "ready"},
    {id: "builtin.chapter-summary", name: "chapter-summary", description: "给一章写三五句提要，写进章节的元数据。", source: "builtin", location: "skills://builtin.chapter-summary/SKILL.md", status: "ready"},
];


export const fixtures: LabFixture[] = [
    defineLabFixture<typeof ExternalUsagePage>({
        component: "ExternalUsagePage",
        noInput: "挂载完整 SettingsWindow 驱动「外部 Agent」5 个常驻左栏子页与「服务商与模型」对称互跳",
        defaultHeight: 780,
        scenes: [
            {id: "usage-ready", label: "共用 · 用量：Codex 双环仪盘（86% 偏紧告警）+ Antigravity 双模型组 + 底部备用可换模型"},
            {id: "usage-exhausted", label: "共用 · 用量：Codex 100% 满额红 + 一眼结论满额提示"},
            {id: "usage-payg-failed", label: "共用 · 用量：API 密钥按量计费 + 另一家拉取失败可重试"},
            {id: "access-desktop", label: "共用 · 读写作品：两档审批 + 已记住规则 + 桌面常驻 + 下半卡单行安静本地服务"},
            {id: "access-service-expanded", label: "共用 · 读写作品：下半卡展开本地服务详情（端口顺延与多实例排障）"},
            {id: "mcp-enabled", label: "共用 · 接入配置：无底槽连接方式切换 + 选作品 + 三张品牌配置卡"},
            {id: "mcp-disabled", label: "共用 · 接入配置：外部总开关关闭提示与一键开启读写权限"},
            {id: "codex-ready", label: "本机程序 · Codex：正常可用 + 启用开关 + 折叠程序位置 + 零横线模型清单"},
            {id: "codex-not-installed", label: "本机程序 · Codex：未安装官方引导、复制命令与手动填路径"},
            {id: "antigravity-ready", label: "本机程序 · Antigravity：Google AI Ultra + Gemini/Claude/Orchestrator 清单"},
            {id: "antigravity-logged-out", label: "本机程序 · Antigravity：未登录唤起官方登录与终端命令参考"},
            {id: "english", label: "英文界面（en-US，740px/390px 窄窗自动折成顶栏下拉）"},
        ],
        load: async () => (await import("./ExternalUsagePageFixture.vue")).default,
    }),
    defineLabFixture<SettingsPageSubject<typeof ExternalAccessPage>>({
        component: "ExternalAccessPage",
        scenes: [
            {id: "default", label: "缺省（浏览器）：能读写，写入都放手", input: {props: {showTerminalCommand: false}}},
            {id: "with-rules", label: "带 3 条已记住规则：展开查看人话翻译与逐条撤回", input: {props: {showTerminalCommand: false}}},
            {id: "desktop", label: "桌面版：含关窗留系统托盘、终端 nbook 命令与已记住规则", input: {props: {showTerminalCommand: true}}},
            {id: "off", label: "总开关关着：写入的审批方式停用", input: {props: {showTerminalCommand: false}}},
            {id: "off-english", label: "英文界面：总开关关着", input: {props: {showTerminalCommand: false}}},
        ],
        load: async () => (await import("./ExternalAccessPageFixture.vue")).default,
    }),
    defineLabFixture<SettingsPageSubject<typeof RequestTracePage>>({
        component: "RequestTracePage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "缺省：记着，存原文，留 14 天"},
            {id: "off", label: "记录关着：下面三项停用"},
            {id: "off-english", label: "英文界面：记录关着"},
        ],
        load: async () => (await import("nbook/plugins/settings/web/lab/page-fixture")).createSettingsPageFixture((await import("nbook/plugins/agent/web/components/RequestTracePage.vue")).default, {
            plugin: "nbook.agent",
            catalogs: agentCatalogs,
            settings: Object.values(agentSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
            layers: {
                off: {user: {values: {[agentSettings.settings.requestTrace.key]: false}}},
                "off-english": {user: {values: {[agentSettings.settings.requestTrace.key]: false}}},
            },
            events: ["onOpen"],
        }),
    }),
    defineLabFixture<SettingsPageSubject<typeof CodexPageFixture>>({
        component: "CodexPage",
        scenes: [
            {id: "ready", label: "Codex 能用：两个额度窗口，一个快用完", input: {props: {sample: "ready"}}},
            {id: "antigravity-ready", label: "Antigravity 能用：Google AI Ultra 与双模型组额度", input: {props: {sample: "antigravity-ready", runtime: "antigravity"}}},
            {id: "antigravity-no-effort", label: "Antigravity：Orchestrator 模型不能调思考等级", input: {props: {sample: "antigravity-ready", runtime: "antigravity"}}},
            {id: "antigravity-logged-out", label: "Antigravity 没有登录：提示 agy login", input: {props: {sample: "antigravity-logged-out", runtime: "antigravity"}}},
            {id: "antigravity-gcp", label: "Antigravity Google Cloud：按量计费无套餐额度", input: {props: {sample: "antigravity-gcp", runtime: "antigravity"}}},
            {id: "antigravity-english", label: "Antigravity 英文界面（按 390 宽看双组换行）", input: {props: {sample: "antigravity-ready", runtime: "antigravity"}}},
            {id: "full", label: "5 小时的额度用满了", input: {props: {sample: "full"}}},
            {id: "several", label: "30 天的窗口，另有一个模型单独算", input: {props: {sample: "several"}}},
            {id: "chosen", label: "默认模型用不了了，说明实际用哪个", input: {props: {sample: "ready"}}},
            {id: "no-effort", label: "默认模型不能调思考等级", input: {props: {sample: "ready"}}},
            {id: "checking", label: "正在检查", input: {props: {sample: "checking"}}},
            {id: "logged-out", label: "没有登录", input: {props: {sample: "logged-out"}}},
            {id: "not-installed", label: "没找到程序", input: {props: {sample: "not-installed"}}},
            {id: "invalid-path", label: "自己填的程序位置无效", input: {props: {sample: "invalid-path"}}},
            {id: "usage-failed", label: "额度没有取到", input: {props: {sample: "usage-failed"}}},
            {id: "api-key", label: "API 密钥账号：没有套餐额度", input: {props: {sample: "api-key"}}},
            {id: "english", label: "英文界面（按 390 宽看换行）", input: {props: {sample: "several"}}},
            {id: "logged-out-english", label: "英文界面：没有登录", input: {props: {sample: "logged-out"}}},
        ],
        load: async () => (await import("nbook/plugins/settings/web/lab/page-fixture")).createSettingsPageFixture((await import("./CodexPageFixture.vue")).default, {
            plugin: "nbook.agent",
            catalogs: agentCatalogs,
            settings: Object.values(agentSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
            layers: {
                chosen: {user: {values: {[agentSettings.settings.codexModel.key]: "gpt-5-codex"}}},
                "no-effort": {user: {values: {[agentSettings.settings.codexModel.key]: "gpt-6-mini", [agentSettings.settings.codexEffort.key]: "high"}}},
                "antigravity-no-effort": {user: {values: {[agentSettings.settings.antigravityModel.key]: "gemini-pro-orchestrator-neon", [agentSettings.settings.antigravityEffort.key]: "high"}}},
            },
            events: ["onGuide"],
        }),
    }),
    defineLabFixture<typeof CodexUsage>({
        component: "CodexUsage",
        scenes: [
            {id: "ready", label: "两个窗口，一个用到八成变警告色", input: {props: {overview: codexOverviewSample("ready")}}},
            {id: "antigravity-groups", label: "Antigravity 双模型组：Gemini 与 Claude/GPT 各两条窗口", input: {props: {overview: codexOverviewSample("antigravity-ready"), runtime: "antigravity"}}},
            {id: "full", label: "用满了：危险色", input: {props: {overview: codexOverviewSample("full")}}},
            {id: "several", label: "个别模型另算：前面加模型名，有一条没有重置时刻", input: {props: {overview: codexOverviewSample("several")}}},
            {id: "loading", label: "还没取到：骨架", input: {props: {overview: null}}},
            {id: "failed", label: "没有取到：一句话，不画条", input: {props: {overview: codexOverviewSample("usage-failed")}}},
            {id: "english", label: "英文界面（按 390 宽看换行）", input: {props: {overview: codexOverviewSample("several")}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof CodexUsage>((await import("nbook/plugins/agent/web/components/CodexUsage.vue")).default, {class: "w-full", runtimeProps: {formatTime: sampleMoment}})),
    }),
    defineLabFixture<typeof CodexUsagePopover>({
        component: "CodexUsagePopover",
        scenes: [
            {id: "ready", label: "取到了：标题、刷新与两条额度", input: {props: {overview: codexOverviewSample("ready"), loading: false}}},
            {id: "antigravity-ready", label: "Antigravity 额度弹层：双模型组", input: {props: {overview: codexOverviewSample("antigravity-ready"), loading: false, runtime: "antigravity"}}},
            {id: "loading", label: "头一次打开：刷新转圈，下面是骨架", input: {props: {overview: null, loading: true}}},
            {id: "logged-out", label: "没有登录：说明登录做法，不说无套餐额度", input: {props: {overview: codexOverviewSample("logged-out"), loading: false}}},
            {id: "unreachable", label: "没有查到状态：说明原因，不再一直画骨架", input: {props: {overview: null, loading: false, unreachable: "rpc-disconnected"}}},
            {id: "refreshing", label: "重新取：转圈，旧的数值留着", input: {props: {overview: codexOverviewSample("ready"), loading: true}}},
            {id: "english", label: "英文界面：模型名很长", input: {props: {overview: codexOverviewSample("several"), loading: false}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof CodexUsagePopover>((await import("nbook/plugins/agent/web/components/CodexUsagePopover.vue")).default, {events: ["refresh", "close"], runtimeProps: {formatTime: sampleMoment}})),
    }),
    defineLabFixture<typeof StatusLinePage>({
        component: "StatusLinePage",
        scenes: [
            {id: "default", label: "缺省：左边上下文，右边用量与费用，模型默认关", input: {props: {setting: {}}}},
            {id: "customized", label: "改过：用量排到费用后面，开了模型与插件的字数", input: {props: {setting: {order: ["cost", "usage"], visible: {model: true, "x.words": true}}, pluginItems: [{id: "x.words", side: "left", title: "本会话改的字数", description: "来自插件“字数统计”", defaultVisible: false, source: "x"}]}}},
            {id: "readonly", label: "配置写不了：勾选与按钮都停用", input: {props: {setting: {}, writable: false}}},
            {id: "crossed", label: "换过边：用量在左边第一位，上下文在右边最后", input: {props: {setting: {order: ["usage", "cost", "model", "context"], side: {usage: "left", context: "right"}}}}},
            {id: "write-fails", label: "写入失败：拖动放下后回到原样", input: {props: {setting: {}}}},
        ],
        load: async () => withAgentPageText((await import("./StatusLineFixture.vue")).default),
    }),
    defineLabFixture<typeof ProfileSettingsPage>({
        component: "ProfileSettingsPage",
        scenes: [
            {id: "builtin", label: "内置 Profile", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "nbook.agent.main"}}},
            {id: "user", label: "用户级：打开、删除，模型不满足要求", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "user.lore-check"}}},
            {id: "broken", label: "用户级：打包失败", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "user.draft-review"}}},
            {id: "unavailable", label: "插件 Profile：缺必需工具", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "plot.qa"}}},
            {id: "background", label: "后台 Profile：只有模型", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "nbook.agent.session-title"}}},
            {id: "closed", label: "都收着：有问题的写问题，后台的排最后", input: {props: {state: "ready", profiles: SAMPLE_PROFILES}}},
            {id: "narrow", label: "480px 宽", input: {props: {state: "ready", profiles: SAMPLE_PROFILES}}},
            {id: "readonly", label: "这一层不能写", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, writable: false, initial: "user.lore-check"}}},
            {id: "loading", label: "读取中", input: {props: {state: "loading", profiles: []}}},
            {id: "failed", label: "读失败", input: {props: {state: {failed: "unavailable"}, profiles: []}}},
            {id: "narrow-broken", label: "480px 宽，有问题块", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "user.draft-review"}}},
            {id: "english", label: "英文界面：有必需工具", input: {props: {state: "ready", profiles: SAMPLE_PROFILES, initial: "nbook.agent.main"}}},
        ],
        load: async () => withAgentPageText((await import("./ProfileSettingsFixture.vue")).default),
    }),
    defineLabFixture<typeof ApprovalModeControl>({
        component: "ApprovalModeControl",
        // 宿主的读写不进场景输入：夹具照宿主的做法本地模拟写入，两档由夹具按当前语言翻好（`options` 是组件的必填项，这里给空的占位，
        // 夹具不读它），`reason` 写会话交来的码、由夹具按场景语言翻成文字（见 ApprovalModeControlFixture.vue），这里只给起点。
        scenes: [
            {id: "ready", label: "就绪：点开是两档，每档两行", input: {props: {options: [], value: "yolo"}}},
            {id: "writing", label: "写入中：选了之后一直不定，1 秒后出现转圈", input: {props: {options: [], value: "ask", writing: true}}},
            {id: "failed", label: "失败还原：选一档，过一会儿回到原值、发通知", input: {props: {options: [], value: "ask"}}},
            {id: "readonly", label: "会话只读：停用，下面写原因", input: {props: {options: [], value: "ask", reason: "unknown-profile"}}},
            {id: "loading", label: "读取中", input: {props: {options: [], value: null, loading: true}}},
            {id: "yolo-english", label: "英文界面：都放手", input: {props: {options: [], value: "yolo"}}},
            {id: "readonly-english", label: "英文界面：会话只读，最长的原因", input: {props: {options: [], value: "yolo", reason: "reassembly-failed"}}},
            {id: "narrow", label: "390px 宽：控件列变窄，名字截断", input: {props: {options: [], value: "ask", reason: "log-corrupt"}}},
            {id: "narrow-english", label: "390px 宽、英文界面：最长的原因换行", input: {props: {options: [], value: "ask", reason: "reassembly-failed"}}},
        ],
        load: async () => withAgentPageText((await import("./ApprovalModeControlFixture.vue")).default),
    }),
    defineLabFixture<typeof SubagentCard>({
        component: "SubagentCard",
        scenes: ([["running", "运行中：最近一步、次数与用时"], ["question", "在问父 Agent"], ["waiting", "等你批准"], ["done", "完成：点开看结果全文"], ["failed", "出错"], ["dispatch-failed", "没派出去"], ["background", "后台、名字很长"], ["unknown", "进程崩溃后：状态未知"], ["running-narrow", "390px 宽"], ["background-narrow", "390px 宽、名字很长"]] as const).map(([id, label]) => ({id, label, input: {props: sampleProps(CARD_SAMPLES[id.replace(/-narrow$/u, "")]!)}})),
        load: async () => withAgentPageText((await import("./SubagentCardFixture.vue")).default),
    }),
    defineLabFixture<typeof SubagentsEntry>({
        component: "SubagentsEntry",
        scenes: [
            {id: "list", label: "浮层开着：等你批准、在跑（带孙代理）、完成、出错", input: {props: {profiles: ENTRY_PROFILES}, model: {open: true}}},
            {id: "dot", label: "关着：有没看过的出错，入口亮红点", input: {props: {profiles: ENTRY_PROFILES}, model: {open: false}}},
            {id: "empty", label: "没有后代：入口不画", input: {props: {profiles: ENTRY_PROFILES}, model: {open: false}}},
        ],
        load: async () => withAgentPageText((await import("./SubagentsEntryFixture.vue")).default),
    }),
    defineLabFixture<typeof ModelDoor>({
        component: "ModelDoor",
        scenes: [
            {id: "default", label: "还没有模型：插图、一句话与“接上模型”", input: {props: {name: "星璃"}}},
            {id: "full-page", label: "编辑区整页对话：统一极简第一屏（单“接上模型”入口）", input: {props: {name: "星璃"}}},
            {id: "other-bot", label: "非星璃 Bot：用该 Bot 自己的头像", input: {props: {name: "织女", avatar: `data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='32' fill='#dce7f5'/><circle cx='32' cy='26' r='11' fill='#4b6b94'/><path d='M14 56c3-11 11-16 18-16s15 5 18 16' fill='#4b6b94'/></svg>")}`}}},
            {id: "english", label: "英文界面", input: {props: {name: "Lyra"}}},
            {id: "default-narrow", label: "390px 宽", input: {props: {name: "星璃"}}},
        ],
        load: async () => withAgentPageText((await import("./ModelDoorFixture.vue")).default),
    }),
    defineLabFixture<typeof LessonBar>({
        component: "LessonBar",
        scenes: [
            {id: "send", label: "第 1 步：替你写了一句，点发送", input: {props: {state: {kind: "on", step: "send", index: 1, total: 3}}}},
            {id: "approve", label: "第 2 步：点“批准”", input: {props: {state: {kind: "on", step: "approve", index: 2, total: 3}}}},
            {id: "next", label: "最后一步：三句开场白与关掉", input: {props: {state: {kind: "on", step: "next", index: 3, total: 3}}}},
            {id: "skipped", label: "跳过之后：在帮助里", input: {props: {state: {kind: "skipped"}}}},
            {id: "approve-english", label: "第 2 步、英文界面", input: {props: {state: {kind: "on", step: "approve", index: 2, total: 3}}}},
            {id: "next-narrow", label: "最后一步、390px 宽", input: {props: {state: {kind: "on", step: "next", index: 3, total: 3}}}},
        ],
        load: async () => withAgentPageText((await import("./LessonBarFixture.vue")).default),
    }),
    defineLabFixture<typeof ContactCover>({
        component: "ContactCover",
        scenes: [
            {id: "no-model", label: "还没有模型：第一屏", input: {props: {cover: {kind: "no-model", name: "星璃"}}}},
            {id: "no-model-page", label: "编辑区整页对话：统一第一屏盖层（底层对话淡出、无双按钮）", input: {props: {cover: {kind: "no-model", name: "星璃"}}}},
            {id: "no-model-narrow", label: "还没有模型、390px 宽", input: {props: {cover: {kind: "no-model", name: "星璃"}}}},
            {id: "no-model-pending", label: "点了联系人才发现没有模型", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "no-model"}}}}},
            {id: "opening", label: "正在打开", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "opening"}}}}},
            {id: "failed", label: "打不开：原因与重试", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "failed", code: "session-busy"}}}}},
            {id: "pick-bot", label: "还没选 bot", input: {props: {cover: {kind: "pick-bot"}}}},
            {id: "missing", label: "书房面板里找不到 bot：只留关闭", input: {props: {cover: {kind: "missing"}, closable: true}}},
            {id: "missing-view", label: "消息视图里找不到 bot（已删除）：带“全部 bot”", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra-2", name: "lyra-2", step: "missing"}}}}},
            {id: "missing-view-english", label: "消息视图里找不到 bot、英文界面", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra-2", name: "lyra-2", step: "missing"}}}}},
            {id: "missing-view-narrow", label: "消息视图里找不到 bot、390px 宽", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra-2", name: "lyra-2", step: "missing"}}}}},
            // 原因文字由 `nbook.bots` 按界面语言写好交来（bots/view.md 输出 7），场景里直接给那一句。
            {id: "unavailable", label: "联系人不能用：原因与重试", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "unavailable", reason: "找不到岗位 Profile user.helper"}}}}},
            {id: "unavailable-english", label: "联系人不能用、英文界面", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "Lyra", step: "unavailable", reason: "The role Profile user.helper isn't usable: missing tools read_file, edit_file, web_search"}}}}},
            {id: "unavailable-narrow", label: "联系人不能用、390px 宽：长原因换行", input: {props: {cover: {kind: "pending", pending: {key: "nbook.bots/lyra", name: "星璃", step: "unavailable", reason: "岗位 Profile user.helper 不可用：缺少工具 read_file、edit_file、web_search、shell_command"}}}}},
        ],
        load: async () => withAgentPageText((await import("./ContactCoverFixture.vue")).default),
    }),
    defineLabFixture<typeof DeskCompanion>({
        component: "DeskCompanion",
        // 联系人、宿主与面板里的对话是运行时对象，不进场景输入：夹具按场景 id 自己造（见 DeskCompanionFixture.vue），这里只占位。
        scenes: [
            {id: "unread", label: "有未读：右上角计数，气泡写最后一句", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
            {id: "waiting", label: "等你处理：黄色感叹号，猫换提问的表情", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
            {id: "none", label: "没有联系人：不能点的猫", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
            {id: "failed", label: "读不到：悬停提示原因", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
            {id: "unread-english", label: "英文界面：长句截断", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
            {id: "unavailable", label: "联系人不能用：点开是原因与重试", input: {props: {providers: [], activity: [], hasModel: true, conversation: {}}}},
        ],
        load: async () => withAgentPageText((await import("./DeskCompanionFixture.vue")).default),
    }),
    defineLabFixture<typeof WritingCompanion>({
        component: "WritingCompanion",
        // 宿主、联系人打开流程与面板里的对话是运行时对象，不进场景输入：夹具按场景 id 自己造（见 WritingCompanionFixture.vue），这里只占位。
        scenes: [
            {id: "float", label: "轻浮窗：两个 bot，织女有未读", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
            {id: "waiting", label: "等你处理：织女头像上警示色的“!”", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
            {id: "dock", label: "停靠到右缘", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "dock", position: null}}},
            {id: "collapsed", label: "收起：右下角的呼吸胶囊，带未读", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "collapsed", position: null}}},
            {id: "none", label: "没有联系人又没有模型：添加模型", input: {props: {hasModel: false, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
            {id: "failed", label: "联系人读不到：原因与重试", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
            {id: "english", label: "英文界面：名字很长、三个 bot（用 390 宽看溢出）", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
            {id: "narrow", label: "390px 宽：外壳收窄、头像横向滚动", input: {props: {hasModel: true, topInset: 0, conversation: {} as never, providers: [] as never}, model: {mode: "float", position: null}}},
        ],
        load: async () => withAgentPageText((await import("./WritingCompanionFixture.vue")).default),
    }),
    defineLabFixture<typeof BackgroundCommandCard>({
        component: "BackgroundCommandCard",
        scenes: ([["command-running", "运行中：最后一行、停止"], ["command-done", "完成：退出码与行数"], ["command-failed", "失败"], ["command-restarted", "任务已移出：从 status.json 读"], ["command-running-narrow", "390px 宽"]] as const).map(([id, label]) => ({id, label, input: {props: sampleProps(COMMAND_SAMPLES[id.replace(/^command-/u, "").replace(/-narrow$/u, "")]!)}})),
        load: async () => withAgentPageText((await import("./SubagentCardFixture.vue")).default),
    }),
    defineLabFixture<typeof ProfileDetail>({
        component: "ProfileDetail",
        scenes: [
            {id: "builtin", label: "内置 Profile", input: {props: {profile: SAMPLE_PROFILES[0]!}}},
            {id: "user", label: "用户级：打开、删除，模型不满足要求", input: {props: {profile: SAMPLE_PROFILES[1]!}}},
            {id: "broken", label: "打包失败", input: {props: {profile: SAMPLE_PROFILES[2]!}}},
            {id: "unavailable", label: "缺必需工具", input: {props: {profile: SAMPLE_PROFILES[3]!}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof ProfileDetail>((await import("nbook/plugins/agent/web/components/ProfileDetail.vue")).default)),
    }),
    defineLabFixture<typeof ProfileToolsSection>({
        component: "ProfileToolsSection",
        scenes: [
            {id: "tools", label: "按提供者分组，有已卸载的，能恢复默认", input: {props: {tools: SAMPLE_WRITER_TOOLS}}},
            {id: "readonly", label: "不能写", input: {props: {tools: SAMPLE_WRITER_TOOLS, disabled: true}}},
            {id: "adding", label: "添加工具对话框", input: {props: {tools: SAMPLE_WRITER_TOOLS, initialAdd: true}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof ProfileToolsSection>((await import("nbook/plugins/agent/web/components/ProfileToolsSection.vue")).default)),
    }),
    defineLabFixture<typeof AddToolsDialog>({
        component: "AddToolsDialog",
        scenes: [
            {id: "candidates", label: "按提供者分组，同名的写明会换掉", input: {props: {candidates: SAMPLE_TOOL_CANDIDATES}, model: {open: true}}},
            {id: "empty", label: "没有可以添加的", input: {props: {candidates: []}, model: {open: true}}},
            {id: "failed", label: "写入失败留在对话框", input: {props: {candidates: SAMPLE_TOOL_CANDIDATES, status: "设置文件无法写入"}, model: {open: true}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof AddToolsDialog>((await import("nbook/plugins/agent/web/components/AddToolsDialog.vue")).default)),
    }),
    defineLabFixture<typeof NewProfileDialog>({
        component: "NewProfileDialog",
        scenes: [
            {id: "new", label: "新建：只问名字", input: {props: {}, model: {open: true}}},
            {id: "exists", label: "已有同名", input: {props: {status: "已经有同名的 Profile 了。"}, model: {open: true}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof NewProfileDialog>((await import("nbook/plugins/agent/web/components/NewProfileDialog.vue")).default)),
    }),
    defineLabFixture<typeof SkillsSettingsPage>({
        component: "SkillsSettingsPage",
        scenes: [
            {id: "full", label: "我的、插件与内置：可用、未初始化、上次没装好、正在初始化、无效、插件没打包", input: {props: {entries: SKILL_PAGE_ENTRIES}}},
            {id: "empty", label: "还没有 Skill", input: {props: {entries: []}}},
            {id: "loading", label: "读取中", input: {props: {entries: null}}},
            {id: "full-english", label: "英文界面", input: {props: {entries: SKILL_PAGE_ENTRIES}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof SkillsSettingsPage>((await import("nbook/plugins/agent/web/components/SkillsSettingsPage.vue")).default, {class: "w-full max-w-[720px] p-6"})),
    }),
    defineLabFixture<typeof SkillInitDialog>({
        component: "SkillInitDialog",
        scenes: [
            {id: "confirm", label: "确认：有锁，列直接依赖", input: {props: {name: "epub-export", phase: "confirm", plan: {lock: true, packages: 23, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "no-lock", label: "确认：没有 bun.lock（说明行写会生成锁文件）", input: {props: {name: "epub-export", phase: "confirm", plan: {lock: false, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "installing", label: "正在安装（能关掉，在后台继续）", input: {props: {name: "epub-export", phase: "installing", plan: {lock: true, packages: 23, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "confirm-english", label: "英文界面：确认", input: {props: {name: "epub-export", phase: "confirm", plan: {lock: true, packages: 23, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "no-lock-english", label: "英文界面：没有 bun.lock", input: {props: {name: "epub-export", phase: "confirm", plan: {lock: false, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "installing-english", label: "英文界面：正在安装", input: {props: {name: "epub-export", phase: "installing", plan: {lock: true, packages: 23, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: null}, model: {open: true}}},
            {id: "failed", label: "失败：中间换成安装输出", input: {props: {name: "epub-export", phase: "failed", plan: {lock: true, packages: 23, dependencies: ["epub-gen-memory", "jszip", "turndown", "yaml"]}, failure: {code: "install-failed", output: "bun install v1.4.4\nResolving dependencies\nResolved, downloaded and extracted [12]\nerror: GET https://registry.npmjs.org/epub-gen-memory - ETIMEDOUT\nerror: epub-gen-memory@^1.1.2 failed to resolve"}}, model: {open: true}}},
        ],
        load: async () => withAgentPageText(createSubjectFixture<typeof SkillInitDialog>((await import("nbook/plugins/agent/web/components/SkillInitDialog.vue")).default)),
    }),    defineLabFixture<typeof ExternalApprovals>({
        component: "ExternalApprovals",
        scenes: [
            {id: "one", label: "一个事项：改前改后与三个放行选项", input: {props: {items: externalApprovalSamples("one")}}},
            {id: "several", label: "三个事项：两个客户端、两本作品，能翻页、收成一条", input: {props: {items: externalApprovalSamples("several")}}},
            {id: "long", label: "改动很长：卡里滚动，最高到窗口的 60%", input: {props: {items: externalApprovalSamples("long")}}},
            {id: "english", label: "英文界面（按 390 宽看按钮换行）", input: {props: {items: externalApprovalSamples("english")}}},
        ],
        load: async () => withAgentPageText((await import("./ExternalApprovalsFixture.vue")).default),
    }),
    defineLabFixture<typeof BotPanelShowcase>({
        component: "BotPanelShowcase",
        defaultHeight: 800,
        scenes: [
            {id: "approval", label: "批准卡（长段改稿）：完整三层名单 + 对话流 + 展开态多段清样对比", input: {props: {scene: "approval"}}},
            {id: "approval-third-party", label: "批准卡（第三方插件）：常显完整工具 ID 与不折叠参数", input: {props: {scene: "approval-third-party"}}},
            {id: "question", label: "提问卡：完整面板 + 展开态 4 选项大块与数字键", input: {props: {scene: "question"}}},
            {id: "running", label: "进行中：3 路派活批活条 + 底部“2 件在做”汇总条", input: {props: {scene: "running"}}},
            {id: "files", label: "记忆与文件：检索目录、抽页精读、就地编辑与保存", input: {props: {scene: "files"}}},
            {id: "files-empty", label: "记忆与文件：还没有共享记忆", input: {props: {scene: "files-empty"}}},
            {id: "subchat", label: "副聊天：35px 极轻标题流、就地改名与回主聊天", input: {props: {scene: "subchat"}}},
        ],
        load: async () => withAgentPageText((await import("./BotPanelShowcaseFixture.vue")).default),
    }),
    defineLabFixture<typeof BotMultibotShowcase>({
        component: "BotMultibotShowcase",
        defaultHeight: 780,
        scenes: [
            {id: "quick-switch", label: "右栏高频 Bot 小头像快切：当前名牌 + 其余搭子 24px 头像与等待提示点 + 名单展开", input: {props: {scene: "quick-switch"}}},
            {id: "quick-switch-320", label: "窄右栏 320px 自动收起：仅留当前名牌与未读点，+ / … 零挤压", input: {props: {scene: "quick-switch-320"}}},
            {id: "rich", label: "420px 右栏长短混排：回复气泡里的表格与代码、出错行、完整模型名", input: {props: {scene: "rich"}}},
            {id: "rich-360", label: "同一段对话 360px 窄右栏", input: {props: {scene: "rich-360"}}},
            {id: "rich-wide", label: "同一段对话 920px 宽屏（最大化）", input: {props: {scene: "rich-wide"}}},
            {id: "fault", label: "模型故障纸签与输入框同屏：间距、圆角与投影", input: {props: {scene: "fault"}}},
            {id: "qq-float-wide", label: "QQ 式双栏独立沟通浮窗（840×620 宽双栏：左 236px 常驻名单 + 右完整对话）", input: {props: {scene: "qq-float-wide"}}},
            {id: "qq-float-narrow", label: "QQ 式独立沟通浮窗（560px 窄窗自动单栏 + 滑出名单抽屉 + 停靠回右栏）", input: {props: {scene: "qq-float-narrow"}}},
            {id: "quick-switch-english", label: "英文界面：高频快切与右栏两层头验证", input: {props: {scene: "quick-switch-english"}}},
        ],
        load: async () => withAgentPageText((await import("./BotMultibotShowcaseFixture.vue")).default),
    }),
    defineLabFixture<typeof BotQuickSwitch>({
        component: "BotQuickSwitch",
        scenes: [
            {
                id: "four-bots",
                label: "4 位高频搭子：当前 Bot 温润微抬高亮 + 等待橙点 + 未读淡点",
                input: {
                    props: {
                        label: "高频搭子快切",
                        currentKey: "nbook.bots/lyra",
                        containerWidth: 460,
                        contacts: [
                            {key: "nbook.bots/lyra", name: "星璃", avatar: AVATAR_LYRA, activity: "idle", unread: 0},
                            {key: "nbook.bots/ayan", name: "阿砚", avatar: AVATAR_AYAN, activity: "waiting", unread: 1, status: {kind: "waiting", text: "等你确认改稿"}},
                            {key: "nbook.bots/xiaoman", name: "小满", avatar: AVATAR_XIAOMAN, activity: "idle", unread: 2},
                            {key: "nbook.bots/nova", name: "新星", avatar: AVATAR_NOVA, activity: "running", unread: 0, status: {kind: "running", text: "在做 1 件事"}},
                        ],
                    },
                },
            },
            {
                id: "narrow-collapsed",
                label: "窄栏 320px 自动收起（窄于 380px 不渲染快切头像）",
                input: {
                    props: {
                        label: "高频搭子快切",
                        currentKey: "nbook.bots/lyra",
                        containerWidth: 320,
                        contacts: [
                            {key: "nbook.bots/lyra", name: "星璃", avatar: AVATAR_LYRA, activity: "idle", unread: 0},
                            {key: "nbook.bots/ayan", name: "阿砚", avatar: AVATAR_AYAN, activity: "waiting", unread: 1},
                        ],
                    },
                },
            },
        ],
        load: async () => createSubjectFixture<typeof BotQuickSwitch>((await import("nbook/plugins/agent/web/components/BotQuickSwitch.vue")).default, {
            events: ["select", "update:collapsed"],
            writeBack: {select: {layer: "props", key: "currentKey"}},
        }),
    }),
    defineLabFixture<typeof BotFloatShell>({
        component: "BotFloatShell",
        noInput: "外壳承载真实名单与对话插槽，整机实景见 BotMultibotShowcase 的 qq-float-wide 与 qq-float-narrow 场景",
        defaultHeight: 640,
        scenes: [
            {id: "wide", label: "840px 宽双栏（整机见 BotMultibotShowcase）"},
            {id: "narrow", label: "560px 窄单栏抽屉（整机见 BotMultibotShowcase）"},
        ],
        load: async () => withAgentPageText((await import("./BotMultibotShowcaseFixture.vue")).default),
    }),
];
