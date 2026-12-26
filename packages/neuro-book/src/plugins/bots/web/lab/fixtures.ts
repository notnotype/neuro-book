import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type AvatarCropDialog from "nbook/plugins/bots/web/components/AvatarCropDialog.vue";
import type BotAvatar from "nbook/plugins/bots/web/components/BotAvatar.vue";
import type BotIdentity from "nbook/plugins/bots/web/components/BotIdentity.vue";
import type BotMainGroup from "nbook/plugins/bots/web/components/BotMainGroup.vue";
import type BotMemoryGroup from "nbook/plugins/bots/web/components/BotMemoryGroup.vue";
import type BotSettingsPage from "nbook/plugins/bots/web/components/BotSettingsPage.vue";
import type BotStrip from "nbook/plugins/bots/web/components/BotStrip.vue";
import type NewBotDialog from "nbook/plugins/bots/web/components/NewBotDialog.vue";

import {withBotsPageText} from "./bots-text";
import {BUILTIN_PRESETS, SAMPLE_BOTS, SAMPLE_PRESETS, SAMPLE_PROFILES, sampleAvatar, samplePresetAvatar} from "./samples";

/**
 * 场景登记（`nbook.bots` 的“Bot”页，docs/specs/bots/bots.md 输出 14–18、26）。组件清单由 component-index 扫文档得到，这里只补每个组件摆哪几个场景。
 */

const stripItems = SAMPLE_BOTS.map((bot) => ({id: bot.id, name: bot.name, avatar: sampleAvatar(bot)}));
const LONG_NAME = "一个名字很长很长的 bot，长到一格放不下";
/** 多个预设：两个同名的来自不同插件，要写来源区分。 */
const ROLE = {profile: "nbook.bots.companion", profiles: SAMPLE_PROFILES, profileLocked: false, profileError: null};
const MANY_PRESETS = [...SAMPLE_PRESETS, {id: "acme.bots.lyra", name: "星璃", plugin: "acme.bots"}, {id: "acme.bots.vega", name: "织女", plugin: "acme.bots"}];
const identity = (extra: Partial<InstanceType<typeof BotIdentity>["$props"]> = {}) => ({
    name: "星璃", storedName: "星璃", avatar: sampleAvatar(SAMPLE_BOTS[0]!), avatarState: "custom" as const, canReset: true, error: null, ...extra,
});

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof BotSettingsPage>({
        component: "BotSettingsPage",
        noInput: "页面的输入是页面模型与几个回调，不能写成 JSON；夹具按场景 id 建模型（samples.ts）",
        scenes: [
            {id: "ready", label: "书房窗口：头像、名字与主对话"},
            {id: "project", label: "作品窗口：多一组人设与记忆"},
            {id: "project-english", label: "作品窗口、英文界面"},
            {id: "uploading", label: "换头像：写入中"},
            {id: "name-failed", label: "改名失败：原因一行"},
            {id: "profile-busy", label: "换岗位没成：原因一行"},
            {id: "main-loading", label: "主对话还在打开"},
            {id: "main-failed", label: "主对话打不开：原因与重试"},
            {id: "loading", label: "读取中"},
            {id: "failed", label: "读失败：原因与重试"},
            {id: "empty", label: "还没有 bot：新建按钮"},
            {id: "empty-english", label: "还没有 bot、英文界面"},
            {id: "single", label: "只剩一个 bot：删除按钮停用"},
            {id: "single-english", label: "只剩一个 bot、英文界面"},
            {id: "create", label: "新建对话框：一个预设"},
            {id: "create-english", label: "新建对话框、英文界面"},
            {id: "create-loading", label: "新建对话框：正在读取预设"},
            {id: "create-failed", label: "新建对话框：读不到预设"},
            {id: "create-failed-english", label: "新建对话框：读不到预设、英文界面"},
            {id: "remove-confirm", label: "删除确认框"},
            {id: "remove-confirm-english", label: "删除确认框、英文界面"},
            {id: "removing", label: "删除进行中：按钮转圈、详情不能编辑"},
            {id: "narrow", label: "480px 宽"},
            {id: "narrow-english", label: "480px 宽、英文界面"},
            {id: "narrow-390", label: "390px 宽：最窄的窗口，那一排与详情都不横向溢出"},
            {id: "narrow-390-english", label: "390px 宽、英文界面"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => withBotsPageText((await import("./BotSettingsFixture.vue")).default),
    }),
    defineLabFixture<typeof NewBotDialog>({
        component: "NewBotDialog",
        scenes: [
            {id: "single", label: "一个预设：头像与名字成对", input: {model: {open: true}, props: {presets: {state: "ready", presets: SAMPLE_PRESETS}}}},
            {id: "builtin-two", label: "应用自带的两个预设：星璃与助手，头像是各自的真实头像", input: {model: {open: true}, props: {presets: {state: "ready", presets: BUILTIN_PRESETS}}}},
            {id: "multiple", label: "多个预设：单选，同名的写来源插件", input: {model: {open: true}, props: {presets: {state: "ready", presets: MANY_PRESETS}}}},
            {id: "loading", label: "正在读取预设", input: {model: {open: true}, props: {presets: {state: "loading"}}}},
            {id: "failed", label: "读不到预设：原因与重试", input: {model: {open: true}, props: {presets: {state: "failed", code: "timeout"}}}},
            {id: "none", label: "没有可用的预设：新建停用", input: {model: {open: true}, props: {presets: {state: "ready", presets: []}}}},
            {id: "status", label: "提交之后的错：状态行，“新建”仍能再试", input: {model: {open: true}, props: {presets: {state: "ready", presets: SAMPLE_PRESETS}, status: "bot 的文件没有建成"}}},
            {id: "busy", label: "等回执：按钮转圈", input: {model: {open: true}, props: {presets: {state: "ready", presets: SAMPLE_PRESETS}, busy: true}}},
            {id: "single-english", label: "一个预设、英文界面", input: {model: {open: true}, props: {presets: {state: "ready", presets: SAMPLE_PRESETS}}}},
            {id: "multiple-english", label: "多个预设、英文界面", input: {model: {open: true}, props: {presets: {state: "ready", presets: MANY_PRESETS}}}},
            {id: "failed-english", label: "读不到预设、英文界面", input: {model: {open: true}, props: {presets: {state: "failed", code: "timeout"}}}},
            // 对话框按画布收窄：这两个场景在 390 宽的画布（vp=phone）里看。
            {id: "multiple-390-english", label: "390 宽画布、多个预设、英文界面", input: {model: {open: true}, props: {presets: {state: "ready", presets: MANY_PRESETS}}}},
            {id: "failed-390-english", label: "390 宽画布、读不到预设、英文界面", input: {model: {open: true}, props: {presets: {state: "failed", code: "timeout"}}}},
        ],
        load: async () => withBotsPageText(createSubjectFixture<typeof NewBotDialog>((await import("nbook/plugins/bots/web/components/NewBotDialog.vue")).default, {
            events: ["create", "retry", "edit"],
            runtimeProps: {presetAvatar: samplePresetAvatar},
        })),
    }),
    defineLabFixture<typeof BotStrip>({
        component: "BotStrip",
        scenes: [
            {id: "strip", label: "两个 bot，第一个选中", input: {props: {items: stripItems, current: "lyra"}}},
            {id: "long", label: "名字放不下截断；头像取不到画首字", input: {props: {items: [...stripItems, {id: "long", name: LONG_NAME, avatar: null}], current: "long"}}},
            {id: "many", label: "多到一行放不下：折行", input: {props: {items: Array.from({length: 9}, (_, index) => ({...stripItems[index % stripItems.length]!, id: `bot-${String(index)}`})), current: "bot-0"}}},
            {id: "english", label: "英文界面", input: {props: {items: stripItems, current: "nova"}}},
            {id: "single", label: "只有一个", input: {props: {items: stripItems.slice(0, 1), current: "lyra"}}},
            // 在 390 宽的画布（vp=phone）里看折行与“添一位”。
            {id: "long-390-english", label: "390 宽画布、英文界面：长名字截断", input: {props: {items: [...stripItems, {id: "long", name: LONG_NAME, avatar: null}], current: "long"}}},
        ],
        load: async () => withBotsPageText(createSubjectFixture<typeof BotStrip>((await import("nbook/plugins/bots/web/components/BotStrip.vue")).default, {events: ["select", "create"], writeBack: {select: {layer: "props", key: "current"}}})),
    }),
    defineLabFixture<typeof BotIdentity>({
        component: "BotIdentity",
        scenes: [
            {id: "custom", label: "换过头像", input: {props: identity()}},
            {id: "preset", label: "预设头像：恢复一项停用", input: {props: identity({avatar: sampleAvatar(SAMPLE_BOTS[1]!), avatarState: "preset", canReset: false, name: "诺娃", storedName: "诺娃"})}},
            {id: "uploading", label: "写入中：图变淡、转圈", input: {props: identity({avatarState: "uploading"})}},
            {id: "failed", label: "失败原因一行", input: {props: identity({error: "头像没有换上：图片超过 20 MiB"})}},
            {id: "no-image", label: "头像取不到：画首字", input: {props: identity({avatar: null})}},
            {id: "english", label: "英文界面、长原因截断", input: {props: identity({error: "Avatar not changed: line breaks, tabs and other control characters aren't allowed"})}},
            {id: "removing", label: "删除进行中：头像与名字只读", input: {props: identity({removing: true})}},
            {id: "removing-english", label: "删除进行中、英文界面", input: {props: identity({removing: true})}},
        ],
        load: async () => withBotsPageText(createSubjectFixture<typeof BotIdentity>((await import("nbook/plugins/bots/web/components/BotIdentity.vue")).default, {
            events: ["name-input", "name-blur", "name-enter", "name-cancel", "upload", "reset"],
            writeBack: {"name-input": {layer: "props", key: "name"}},
        })),
    }),
    defineLabFixture<typeof BotAvatar>({
        component: "BotAvatar",
        scenes: [
            {id: "image", label: "有图", input: {props: {src: sampleAvatar(SAMPLE_BOTS[0]!), name: "星璃", size: 72}}},
            // 地址本身就解不出图：走组件的加载失败分支，又不向开发服务发一个必然 404 的请求（Lab 的遍历用例把控制台错误算问题）。
            {id: "initial", label: "取不到图：首字", input: {props: {src: "data:image/png;base64,", name: "星璃", size: 72}}},
            {id: "small", label: "18px", input: {props: {src: null, name: "诺娃", size: 18}}},
        ],
        load: async () => createSubjectFixture<typeof BotAvatar>((await import("nbook/plugins/bots/web/components/BotAvatar.vue")).default),
    }),
    defineLabFixture<typeof BotMainGroup>({
        component: "BotMainGroup",
        scenes: [
            {id: "ready", label: "取到：岗位与审批模式", input: {props: {...ROLE, main: {state: "ready", sessionId: "bot-lyra"}}}},
            {id: "roles-loading", label: "岗位目录还没取到", input: {props: {...ROLE, profiles: null, main: {state: "loading"}}}},
            {id: "role-failed", label: "岗位没有换：原因一行", input: {props: {...ROLE, profileError: "岗位没有换：有一场聊天正在回复或等你处理，等它停下再换", main: {state: "ready", sessionId: "bot-lyra"}}}},
            {id: "loading", label: "主对话还在打开：占位", input: {props: {...ROLE, main: {state: "loading"}}}},
            {id: "failed", label: "打不开：原因与重试；岗位解析不到时写 key", input: {props: {...ROLE, profile: "user.gone", profiles: [{key: "user.gone", name: "user.gone", description: "", selectable: false}, ...SAMPLE_PROFILES], main: {state: "failed", code: "session-busy"}}}},
            {id: "unavailable-english", label: "审批模式控件不可用、英文界面", input: {props: {...ROLE, main: {state: "failed", code: "control-unavailable"}}}},
            {id: "bot-unavailable", label: "bot 不能用：缺工具的原因与重试", input: {props: {...ROLE, main: {state: "unavailable", reason: {code: "profile-unavailable", profile: "user.helper", problem: {code: "tools-missing", tools: ["read_file", "web_search"]}}}}}},
            {id: "bot-unavailable-english", label: "bot 不能用、英文界面：最长的缺工具原因", input: {props: {...ROLE, main: {state: "unavailable", reason: {code: "profile-unavailable", profile: "user.helper", problem: {code: "tools-missing", tools: ["read_file", "web_search"]}}}}}},
        ],
        load: async () => withBotsPageText(createSubjectFixture<typeof BotMainGroup>((await import("nbook/plugins/bots/web/components/BotMainGroup.vue")).default, {
            events: ["profile", "open-profile", "retry"],
            class: "w-full",
            runtimeProps: {control: (await import("./LabApprovalControl.vue")).default, report: () => undefined},
        })),
    }),
    defineLabFixture<typeof BotMemoryGroup>({
        component: "BotMemoryGroup",
        noInput: "没有 props，两行只有固定的行名与按钮",
        scenes: [
            {id: "ready", label: "人设与记忆两行"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => withBotsPageText(createSubjectFixture<typeof BotMemoryGroup>((await import("nbook/plugins/bots/web/components/BotMemoryGroup.vue")).default, {
            events: ["open-persona", "reveal-memory"],
            class: "w-full",
        })),
    }),
    defineLabFixture<typeof AvatarCropDialog>({
        component: "AvatarCropDialog",
        // 图片地址由夹具按尺寸在浏览器里画一张样图，输入里的 url 不用。
        scenes: [
            {id: "landscape", label: "横图 1200×800：横向能拖", input: {model: {open: true}, props: {source: {url: "", width: 1200, height: 800}}}},
            {id: "portrait", label: "竖图 600×1800：纵向能拖", input: {model: {open: true}, props: {source: {url: "", width: 600, height: 1800}}}},
            {id: "tiny", label: "极小的图 40×20：放大到短边填满", input: {model: {open: true}, props: {source: {url: "", width: 40, height: 20}}}},
            {id: "english", label: "英文界面", input: {model: {open: true}, props: {source: {url: "", width: 1200, height: 800}}}},
        ],
        load: async () => withBotsPageText((await import("./AvatarCropFixture.vue")).default),
    }),
];
