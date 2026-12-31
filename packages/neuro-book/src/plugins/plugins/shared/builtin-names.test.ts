/** 插件页的内置插件名称与产品清单对得上：新加的内置插件有名称，改名、删掉的不留在表里；文字与迁到目录之前逐字相同。 */

import {describe, expect, it} from "bun:test";

import {productPlugins} from "nbook/manifest";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {BUILTIN_PLUGIN_IDS, builtinPluginTextKey} from "./builtin-names";

const CATALOGS = {"zh-CN": zhCN, "en-US": enUS} as const;

/** 迁到目录之前（`BUILTIN_PLUGIN_NAMES` 表）的中英文字，原样抄下；之后新加的内置插件（`nbook.desktop`、`nbook.bots`、`nbook.stickers`、`nbook.page-agent`、`nbook.stats`、`nbook.telemetry`、`nbook.feedback`、`nbook.account`、`nbook.mcp-server`、`nbook.roleplay`）也在这里写一份，与目录对照。 */
const LEGACY: Readonly<Record<string, {readonly name: Record<string, string>; readonly description: Record<string, string>}>> = {
    "nbook.bots": {name: {"zh-CN": "bot", "en-US": "Bots"}, description: {"zh-CN": "常驻的 bot：按插件交出的预设建出来，有自己的目录与一条长期的主对话。", "en-US": "Resident bots: created from presets that plugins provide, each with its own folder and one long-running main conversation."}},
    "nbook.roleplay": {name: {"zh-CN": "扮演（实验性）", "en-US": "Roleplay (experimental)"}, description: {"zh-CN": "导入酒馆的文字角色卡，和主持一回合一回合地演，再把喜欢的回合收进当前作品。", "en-US": "Import text-only character cards, play scene by scene with a host, then turn the best rounds into chapters or lore in the current book."}},
    "nbook.stickers": {name: {"zh-CN": "表情包", "en-US": "Stickers"}, description: {"zh-CN": "表情包的目录与管理：你自己的、插件带来的与内置的表情包；Agent 回复里的表情按它找图。", "en-US": "Sticker packs: your own, those from plugins and the built-in ones; stickers in Agent replies are looked up here."}},
    "nbook.stats": {name: {"zh-CN": "统计", "en-US": "Statistics"}, description: {"zh-CN": "在本机按天记下的使用统计：各插件声明的指标与它们每天的数；只存在本机，可以清除。", "en-US": "Usage statistics kept on this computer by day: the metrics plugins declare and their daily counts; stored only locally and can be cleared."}},
    "nbook.commands": {name: {"zh-CN": "命令", "en-US": "Commands"}, description: {"zh-CN": "登记与执行命令；命令面板与快捷键执行的都是这里登记的命令。", "en-US": "Registers and runs commands; the command palette and keybindings run the commands registered here."}},
    "nbook.desktop": {name: {"zh-CN": "桌面", "en-US": "Desktop"}, description: {"zh-CN": "桌面版的窗口设置：界面缩放（含快捷键与命令）、登录 Windows 时打开 NeuroBook、关掉最后一个窗口时退出还是留在系统托盘；设置分区只在桌面版的窗口里出现。", "en-US": "Window settings of the desktop app: zoom (with its shortcuts and commands), opening NeuroBook when you sign in to Windows, and whether closing the last window quits NeuroBook or keeps it in the system tray. The settings section appears only in desktop app windows."}},
    "nbook.editor": {name: {"zh-CN": "编辑器", "en-US": "Editor"}, description: {"zh-CN": "编辑区的标签与分组、文档的打开与保存。", "en-US": "Editor tabs and groups; opening and saving documents."}},
    "nbook.explorer": {name: {"zh-CN": "资源管理器", "en-US": "Explorer"}, description: {"zh-CN": "侧栏里作品的文件树。", "en-US": "The file tree of your book in the sidebar."}},
    "nbook.export": {name: {"zh-CN": "作品导出", "en-US": "Book Export"}, description: {"zh-CN": "把作品按书稿顺序导出为 EPUB 3、Markdown 或 TXT，并接收插件贡献的新导出格式。", "en-US": "Exports your book in manuscript order as EPUB 3, Markdown or TXT, and accepts new export formats from plugins."}},
    "nbook.files": {name: {"zh-CN": "文件", "en-US": "Files"}, description: {"zh-CN": "读写作品目录里的文件与文件夹。", "en-US": "Reads and writes files and folders in your book."}},
    "nbook.history": {name: {"zh-CN": "改动记录", "en-US": "Change History"}, description: {"zh-CN": "记下这本书的每一次改动，AI 的一轮改动可以整个撤回，之后写的字不丢。", "en-US": "Records every change made to your book and lets you undo an AI turn without losing what you wrote since."}},
    "nbook.html-preview": {name: {"zh-CN": "HTML 预览", "en-US": "HTML Preview"}, description: {"zh-CN": "在沙箱里预览 HTML 文件。", "en-US": "Previews HTML files in a sandbox."}},
    "nbook.http": {name: {"zh-CN": "本机服务", "en-US": "Local Server"}, description: {"zh-CN": "提供页面与接口的本机 HTTP 服务。", "en-US": "The local HTTP server for pages and APIs."}},
    "nbook.image-viewer": {name: {"zh-CN": "图片查看器", "en-US": "Image Viewer"}, description: {"zh-CN": "查看作品里的图片。", "en-US": "Views images in your book."}},
    "nbook.inline-ai": {name: {"zh-CN": "稿纸行内 AI", "en-US": "Inline AI"}, description: {"zh-CN": "在稿纸上就地改稿、续写与按节拍起稿，逐字对照后采纳。", "en-US": "Rewrites, continues and drafts beats right on the manuscript with word-level review."}},
    "nbook.markdown": {name: {"zh-CN": "Markdown", "en-US": "Markdown"}, description: {"zh-CN": "作品的 Markdown 写法：读写规则、编辑器扩展与显示。", "en-US": "Markdown for your book: reading and writing rules, editor extensions and rendering."}},
    "nbook.canon": {name: {"zh-CN": "世界引擎", "en-US": "World engine"}, description: {"zh-CN": "作品的设定与剧情：条目、剧情变更、核对点与改动记录，按章算出每个位置上的样子。", "en-US": "The book's setting and story: entries, story changes, checks and the change history, worked out for every point in the book."}},
    "nbook.agent": {name: {"zh-CN": "Agent", "en-US": "Agent"}, description: {"zh-CN": "写作助手的会话与运行：接收插件给的扩展、工具与 Profile。", "en-US": "Writing assistant sessions and runs; takes the extensions, tools and profiles plugins provide."}},
    "nbook.models": {name: {"zh-CN": "模型服务", "en-US": "Model Service"}, description: {"zh-CN": "服务商与模型、密钥与默认模型；给写作助手提供模型。", "en-US": "Providers and models, keys and default models; supplies models to the writing assistant."}},
    "nbook.network": {name: {"zh-CN": "网络", "en-US": "Network"}, description: {"zh-CN": "设置里的“网络代理”页：对外请求走不走代理，以及模型名单的自动更新。", "en-US": "The Network Proxy page in settings: whether outgoing requests use a proxy, and automatic updates of the model list."}},
    "nbook.onboarding": {name: {"zh-CN": "新手引导", "en-US": "First-run Guide"}, description: {"zh-CN": "第一次打开时的五步引导：外观与语言、登录、写作偏好、连接 AI、收尾；帮助菜单里可以重新打开。", "en-US": "The five-step guide on first launch: appearance and language, sign-in, writing preferences, connecting an AI, and finishing; reopen it from the Help menu."}},
    "nbook.book-opening": {name: {"zh-CN": "一起开书", "en-US": "Start a Book Together"}, description: {"zh-CN": "从书架开始一本新书：在题材星海里找一颗种子，定下书名，立起世界与人物，再写成一部新作品。", "en-US": "Start a book from the bookshelf: find a seed among the genre stars, name the book, set up its world and people, then turn it into a new work."}},
    "nbook.page-agent": {name: {"zh-CN": "界面引导", "en-US": "UI Guide"}, description: {"zh-CN": "让写作助手看懂当前窗口（文字快照、截图、设置与命令在哪里），并一步步高亮控件带你操作。", "en-US": "Lets the writing assistant see the current window (text snapshots, screenshots, where settings and commands are) and guide you step by step by highlighting controls."}},
    "nbook.plot": {name: {"zh-CN": "剧情", "en-US": "Story"}, description: {"zh-CN": "知识点与知情、伏笔、角色的目标：在世界引擎之上算出谁知道什么、伏笔走到了哪一步。", "en-US": "Knowledge, foreshadowing and character goals on top of the world engine: who knows what, and how far each setup has come."}},
    "nbook.plugins": {name: {"zh-CN": "插件管理", "en-US": "Plugin Manager"}, description: {"zh-CN": "安装、启用、禁用与卸载插件。", "en-US": "Installs, enables, disables and uninstalls plugins."}},
    "nbook.projects": {name: {"zh-CN": "作品", "en-US": "Books"}, description: {"zh-CN": "书架、作品的新建与打开。", "en-US": "The bookshelf; creating and opening books."}},
    "nbook.radar": {name: {"zh-CN": "扫榜情报", "en-US": "Rank Radar"}, description: {"zh-CN": "跨作品的网文排行榜与潜力新书采集、反爬字体解码、确定性统计与语料导出，支持插件扩展新平台。", "en-US": "Cross-book web-fiction chart and newcomer library collection, anti-scraping font decoding, deterministic analytics, and corpus export, extensible with new platform sources."}},
    "nbook.search": {name: {"zh-CN": "全书查找", "en-US": "Book Search"}, description: {"zh-CN": "按阅读序在整本书的正文卷章、设定条目与剧情伏笔里查找，并在正文里安全批量替换、一键撤回。", "en-US": "Searches chapters in reading order, canon entries and plot beats across the book, with safe batch replace and one-step undo in chapters."}},
    "nbook.settings": {name: {"zh-CN": "设置", "en-US": "Settings"}, description: {"zh-CN": "设置窗口与设置项的读写。", "en-US": "The settings window and setting values."}},
    "nbook.state": {name: {"zh-CN": "公开状态", "en-US": "Public State"}, description: {"zh-CN": "插件之间共享的界面状态。", "en-US": "UI state shared between plugins."}},
    "nbook.storage": {name: {"zh-CN": "存储", "en-US": "Storage"}, description: {"zh-CN": "插件的记录与偏好。", "en-US": "Records and preferences for plugins."}},
    "nbook.tasks": {name: {"zh-CN": "后台任务", "en-US": "Background Tasks"}, description: {"zh-CN": "插件发起的长任务：进度、取消与重试，结束时发通知。", "en-US": "Long-running tasks started by plugins: progress, cancelling and retrying, and a notification when they finish."}},
    "nbook.mcp-server": {name: {"zh-CN": "外部 Agent（MCP）", "en-US": "External agents (MCP)"}, description: {"zh-CN": "让 Codex、Claude Code 这类外部 Agent 经 MCP 连上正在运行的 NeuroBook，用开放的工具读写作品。", "en-US": "Lets external agents such as Codex and Claude Code connect to the running NeuroBook over MCP and read and write your projects with its tools."}},
    "nbook.account": {name: {"zh-CN": "账号", "en-US": "Account"}, description: {"zh-CN": "官方站账号的可选登录：用浏览器授权登录、保存登录状态、退出；不登录也能使用全部本地功能。", "en-US": "Optional sign-in to the official site account: authorize in the browser, keep the signed-in state, sign out. Every local feature works without signing in."}},
    "nbook.feedback": {name: {"zh-CN": "反馈", "en-US": "Feedback"}, description: {"zh-CN": "官方站发布的问卷，以及写给开发者的反馈：取问卷清单、邀请参加、存下并发送答卷与反馈，Agent 代写的反馈草稿也在这里审阅。", "en-US": "Surveys published by the official site and the feedback you write to the developers: fetching the survey list, inviting you to take part, storing and sending your answers and feedback, and reviewing the feedback drafts the Agent writes for you."}},
    "nbook.telemetry": {name: {"zh-CN": "统计的发送", "en-US": "Sending Statistics"}, description: {"zh-CN": "设置里的“统计与隐私”页：选择是否发送基础统计、在线心跳与使用统计。", "en-US": "The Stats & Privacy page in settings: choose whether to send basic statistics, the online heartbeat and usage statistics."}},
    "nbook.theme-study": {name: {"zh-CN": "书房主题", "en-US": "Study Theme"}, description: {"zh-CN": "白天窗边、夜里台灯的一套外观。", "en-US": "A look for writing: a window by day, a desk lamp by night."}},
    "nbook.web": {name: {"zh-CN": "网页工具", "en-US": "Web Tools"}, description: {"zh-CN": "给写作助手的网页搜索与读取，经 DeepSeek 或 Tavily 的搜索接口。", "en-US": "Web search and page reading for the writing assistant, through the DeepSeek or Tavily search API."}},
    "nbook.workbench": {name: {"zh-CN": "工作台", "en-US": "Workbench"}, description: {"zh-CN": "工作台的外壳：侧栏、面板、标题栏与状态栏。", "en-US": "The workbench shell: sidebars, panel, title bar and status bar."}},
    "nbook.workflow": {name: {"zh-CN": "工作流", "en-US": "Workflow"}, description: {"zh-CN": "持久执行插件登记的分步与流式流程：预算记账、停下与接着做、按候选版本早停选稿。", "en-US": "Durably runs multi-step and streaming workflows registered by plugins, with budget tracking, pause/resume and candidate snapshot selection."}},
    "nbook.writing": {name: {"zh-CN": "章节写作管线", "en-US": "Writing Pipeline"}, description: {"zh-CN": "整章与大节的敏捷起草与可选有界审修：默认极速直出，按需开启承重墙与去 AI 味双尺局部精修，显式采纳后落盘。", "en-US": "Agile chapter drafting and optional bounded review: fast single-pass streaming by default, dual-ruler span refinement on demand, and explicit adoption."}},
    "runtime.diagnostics": {name: {"zh-CN": "诊断", "en-US": "Diagnostics"}, description: {"zh-CN": "运行日志与诊断记录。", "en-US": "Runtime logs and diagnostic records."}},
};

/** 按目录键取文字：键是点号路径，逐段下钻。 */
const lookup = (catalog: object, key: string): unknown => key.split(".").reduce<unknown>((node, segment) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[segment] : undefined), catalog);

describe("内置插件的名称与说明", () => {
    it("id 列表与产品清单一致，Lab 不在其中", () => {
        const ids = productPlugins.map((plugin) => plugin.id).sort();
        expect([...BUILTIN_PLUGIN_IDS].sort() as string[]).toEqual(ids);
        expect(builtinPluginTextKey("nbook.lab", "name")).toBeNull();
        expect(builtinPluginTextKey("nbook.lab", "description")).toBeNull();
        expect(builtinPluginTextKey("third.party", "name")).toBeNull();
    });

    it("每个内置插件在两种语言下都有名称与说明，文字与迁移前逐字相同，目录里没有多余的条目", () => {
        expect(Object.keys(LEGACY).sort()).toEqual([...BUILTIN_PLUGIN_IDS].sort());
        for (const id of BUILTIN_PLUGIN_IDS) {
            for (const field of ["name", "description"] as const) {
                const key = builtinPluginTextKey(id, field);
                expect(key).not.toBeNull();
                for (const [locale, catalog] of Object.entries(CATALOGS)) {
                    expect({id, field, locale, value: lookup(catalog, key!)}).toEqual({id, field, locale, value: LEGACY[id]![field]![locale]});
                }
            }
        }
        for (const catalog of Object.values(CATALOGS)) expect(Object.keys(catalog.builtin).length).toBe(BUILTIN_PLUGIN_IDS.length);
    });
});
