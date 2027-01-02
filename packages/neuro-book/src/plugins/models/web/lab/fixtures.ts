import {createSubjectFixture, defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type ProvidersPage from "nbook/plugins/models/web/components/ProvidersPage.vue";
import {withModelsText} from "./models-text";
import type RolesPage from "nbook/plugins/models/web/components/RolesPage.vue";
import type CompactionPage from "nbook/plugins/models/web/components/CompactionPage.vue";
import {modelsSettings} from "nbook/plugins/models/shared/settings";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type {SettingDefinition} from "nbook/shared/settings";
import type CapabilityIcons from "nbook/plugins/models/web/components/CapabilityIcons.vue";
import type HeadersEditor from "nbook/plugins/models/web/components/HeadersEditor.vue";
import type ModelRow from "nbook/plugins/models/web/components/ModelRow.vue";
import {SAMPLE_ROWS, sampleRow, SAMPLE_PROVIDERS, SAMPLE_TEMPLATES, generatedRows, SOURCE_AT, SAMPLE_DETECTION, SAMPLE_CANDIDATES} from "./sample";
import type ProviderEntry from "nbook/plugins/models/web/components/ProviderEntry.vue";
import type ProviderHeader from "nbook/plugins/models/web/components/ProviderHeader.vue";
import type ProviderIcon from "nbook/plugins/models/web/components/ProviderIcon.vue";
import type ProviderDetail from "nbook/plugins/models/web/components/ProviderDetail.vue";
import type ApiDetectResults from "nbook/plugins/models/web/components/ApiDetectResults.vue";
import type AllModelsView from "nbook/plugins/models/web/components/AllModelsView.vue";
import type ManageModelsDialog from "nbook/plugins/models/web/components/ManageModelsDialog.vue";
import type ModelEditDialog from "nbook/plugins/models/web/components/ModelEditDialog.vue";
import type ModelsFilterPopover from "nbook/plugins/models/web/components/ModelsFilterPopover.vue";
import type ProviderConnection from "nbook/plugins/models/web/components/ProviderConnection.vue";
import type ProviderRail from "nbook/plugins/models/web/components/ProviderRail.vue";
import type ConnectPanel from "nbook/plugins/models/web/components/connect/ConnectPanel.vue";


export const fixtures: LabFixture[] = [
    defineLabFixture<typeof ProvidersPage>({
        component: "ProvidersPage",
        scenes: [
            {id: "providers", label: "四家服务商：目录、改过地址、自定义、本机", input: {props: {writable: true}}},
            {id: "providers-empty", label: "还没有服务商：直接是“先添加一家服务商”", input: {props: {writable: true}}},
            {id: "providers-narrow", label: "560px 宽：模型排成一列", input: {props: {writable: true}}},
            {id: "providers-write-failed", label: "写不进去（窗口通知记进事件）", input: {props: {writable: true}}},
            {id: "providers-readonly", label: "模型服务没有运行（只读）", input: {props: {writable: true}}},
            {id: "providers-english", label: "英文界面", input: {props: {writable: true}}},
            {id: "providers-focus-key", label: "从对话的“设置密钥”打开：展开 OpenAI、焦点在密钥框", input: {props: {writable: true}}},
            {id: "providers-focus-add", label: "从对话的“添加服务商”打开：“再添加一家”开着，下面是已有的几家", input: {props: {writable: true}}},
            {id: "providers-chatgpt", label: "用 ChatGPT 登录：已登录但额度用完、登录失效；点登录会先“登录中”再变成已登录", input: {props: {writable: true}}},
        ],
        load: async () => withModelsText((await import("./ModelsPageFixture.vue")).default),
    }),
    defineLabFixture<typeof RolesPage>({
        component: "RolesPage",
        scenes: [
            {id: "roles", label: "跟主力、没有密钥、模型不可用、自建用途（各行同高）", input: {props: {writable: true}}},
            {id: "roles-empty", label: "一家服务商都没有：照常画出 7 个内置项与仅主力提示未选", input: {props: {writable: true}}},
            {id: "roles-readonly", label: "模型服务没有运行（只读）", input: {props: {writable: true}}},
            {id: "roles-english", label: "英文界面", input: {props: {writable: true}}},
            {id: "roles-focus", label: "从对话的“去选模型”打开：滚到“润色”、焦点在它的模型下拉", input: {props: {writable: true}}},
        ],
        load: async () => withModelsText((await import("./ModelsPageFixture.vue")).default),
    }),
    defineLabFixture<SettingsPageSubject<typeof CompactionPage>>({
        component: "CompactionPage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "留出余量：没有数字框"},
            {id: "percent", label: "按比例"},
            {id: "tokens", label: "定死长度"},
            {id: "reserve-window", label: "设置文件里给留出余量写了窗口大小"},
            {id: "percent-english", label: "英文界面"},
        ],
        load: async () => {
            const percent = {user: {values: {[modelsSettings.settings.compaction.key]: {mode: "percent", value: 80}}}};
            return (await import("nbook/plugins/settings/web/lab/page-fixture")).createSettingsPageFixture((await import("nbook/plugins/models/web/components/CompactionPage.vue")).default, {
                plugin: "nbook.models",
                catalogs: modelsCatalogs,
                settings: [modelsSettings.settings.compaction] as unknown as ReadonlyArray<SettingDefinition<unknown>>,
                layers: {
                    percent,
                    "percent-english": percent,
                    "tokens": {user: {values: {[modelsSettings.settings.compaction.key]: {mode: "tokens", value: 96_000}}}},
                    "reserve-window": {user: {values: {[modelsSettings.settings.compaction.key]: {mode: "reserve", value: 200_000}}}},
                },
            });
        },
    }),
    defineLabFixture<typeof CapabilityIcons>({
        component: "CapabilityIcons",
        scenes: [
            {id: "all", label: "看图与推理（悬停写推理档）", input: {props: {vision: true, reasoning: true, efforts: ["low", "medium", "high"]}}},
            {id: "vision", label: "只能看图", input: {props: {vision: true, reasoning: false}}},
            {id: "none", label: "都没有（什么都不画）", input: {props: {vision: false, reasoning: false}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof CapabilityIcons>((await import("nbook/plugins/models/web/components/CapabilityIcons.vue")).default)),
    }),
    defineLabFixture<typeof HeadersEditor>({
        component: "HeadersEditor",
        scenes: [
            {id: "filled", label: "两行请求头", input: {props: {headers: {"X-Team": "writing", "X-Region": "cn"}, hint: "中转站、网关常要"}}},
            {id: "credential", label: "名称像凭据、值不是 env:（提示）", input: {props: {headers: {"X-Api-Key": "abc"}}}},
            {id: "empty", label: "没有请求头", input: {props: {headers: {}}}},
            {id: "english", label: "英文界面", input: {props: {headers: {"X-Team": "writing"}}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof HeadersEditor>((await import("nbook/plugins/models/web/components/HeadersEditor.vue")).default, {events: ["commit"], writeBack: {commit: {layer: "props", key: "headers"}}, class: "w-full max-w-[520px]"})),
    }),
    defineLabFixture<typeof ModelRow>({
        component: "ModelRow",
        scenes: [
            {id: "enabled", label: "启用、带角色小标、检测通过", input: {props: {model: SAMPLE_ROWS.deepseek![0]!, roles: ["快速", "压缩"], check: {status: "done", at: 0, result: {ok: true}}}}},
            {id: "failed", label: "检测失败（点开看原因）", input: {props: {model: SAMPLE_ROWS.anthropic![0]!, check: {status: "done", at: 0, result: {ok: false, kind: "auth", code: "401", raw: "{\"type\":\"error\",\"error\":{\"type\":\"authentication_error\"}}"}}}}},
            {id: "running", label: "检测中", input: {props: {model: SAMPLE_ROWS.volcengine![0]!, check: {status: "running"}}}},
            {id: "unknown", label: "结果未知（检测被取消，请求可能已经发出）", input: {props: {model: SAMPLE_ROWS.volcengine![0]!, check: {status: "unknown", at: 0}}}},
            {id: "incomplete", label: "缺上下文窗口（开关停用）", input: {props: {model: SAMPLE_ROWS.volcengine![2]!}}},
            {id: "edited", label: "来源模型改过字段（标“已改”）", input: {props: {model: SAMPLE_ROWS.deepseek![1]!}}},
            {id: "missing", label: "目录里没有了", input: {props: {model: SAMPLE_ROWS.anthropic![1]!}}},
            {id: "free", label: "免费的本机模型", input: {props: {model: SAMPLE_ROWS.ollama![0]!}}},
            {id: "unlisted", label: "服务商列表里没有、配置过：照用、标“未在最新名单”", input: {props: {model: sampleRow("deepseek-v4-flash", {name: "DeepSeek V4 Flash", unlisted: true}), roles: ["快速"]}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ModelRow>((await import("nbook/plugins/models/web/components/ModelRow.vue")).default, {events: ["toggle", "check", "edit"], class: "w-full list-none"})),
    }),
    defineLabFixture<typeof ProviderEntry>({
        component: "ProviderEntry",
        scenes: [
            {id: "reachable", label: "连得上（刚拉到过它的列表）", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, source: {state: "ok", refreshing: false, checkedAt: 1, error: null}}, open: false}}},
            {id: "open", label: "展开着", input: {props: {provider: SAMPLE_PROVIDERS[0]!, open: true}}},
            {id: "key-missing", label: "没有密钥", input: {props: {provider: SAMPLE_PROVIDERS[3]!, open: false}}},
            {id: "env-missing", label: "环境变量没有值", input: {props: {provider: SAMPLE_PROVIDERS[1]!, open: false}}},
            {id: "long-name", label: "名字很长（省略号截断）", input: {props: {provider: {...SAMPLE_PROVIDERS[3]!, name: "这是一个名字特别特别长的服务商名称用来看这一行在窄卡片里怎么处理"}, open: false}}},
            {id: "english", label: "英文界面", input: {props: {provider: SAMPLE_PROVIDERS[3]!, open: false}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderEntry>((await import("nbook/plugins/models/web/components/ProviderEntry.vue")).default, {events: ["toggle"], class: "w-full max-w-[620px] px-6"})),
    }),
    defineLabFixture<typeof ProviderHeader>({
        component: "ProviderHeader",
        scenes: [
            {id: "default", label: "模板的图标、名称与“复制一份”", input: {props: {provider: SAMPLE_PROVIDERS[0]!, builtinKeys: ["anthropic", "deepseek", "moonshot", "openai", "openrouter"]}}},
            {id: "initial", label: "空白模板：首字母块", input: {props: {provider: SAMPLE_PROVIDERS[2]!, builtinKeys: ["anthropic", "deepseek", "moonshot"]}}},
            {id: "custom-icon", label: "选过内置图标（面板里有“恢复模板的图标”）", input: {props: {provider: {...SAMPLE_PROVIDERS[3]!, icon: {kind: "builtin", key: "openai"}}, builtinKeys: ["anthropic", "deepseek", "openai"]}}},
            {id: "icon-error", label: "换图标失败（面板里写原因）", input: {props: {provider: SAMPLE_PROVIDERS[0]!, builtinKeys: ["deepseek"], iconError: "服务端没有接受这张图：the image was rejected (too-large)"}}},
            {id: "long-name", label: "名称很长（省略号截断）", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, name: "这是一个名字特别特别长的服务商名称用来看标题区在窄屏下怎么处理"}, builtinKeys: []}}},
            {id: "english", label: "英文界面", input: {props: {provider: SAMPLE_PROVIDERS[4]!, builtinKeys: ["moonshot"]}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderHeader>((await import("nbook/plugins/models/web/components/ProviderHeader.vue")).default, {events: ["rename", "set-icon", "duplicate"], class: "w-full max-w-[560px]"})),
    }),
    defineLabFixture<typeof ProviderIcon>({
        component: "ProviderIcon",
        scenes: [
            {id: "template", label: "跟随模板的图标", input: {props: {icon: null, template: "deepseek", name: "DeepSeek", size: 28}}},
            {id: "initial", label: "首字母块", input: {props: {icon: {kind: "initial"}, template: "deepseek", name: "火山方舟", size: 28}}},
            {id: "unknown", label: "图标表里没有的模板", input: {props: {icon: null, template: "blank-openai", name: "本地 Ollama", size: 28}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderIcon>((await import("nbook/plugins/models/web/components/ProviderIcon.vue")).default, {class: "p-4"})),
    }),
    defineLabFixture<typeof ProviderDetail>({
        component: "ProviderDetail",
        scenes: [
            {id: "catalog", label: "模板服务商，密钥已设置，系列默认收起", input: {props: {provider: SAMPLE_PROVIDERS[0]!, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "overridden", label: "改过地址与协议（有“恢复模板地址”），环境变量没有值", input: {props: {provider: SAMPLE_PROVIDERS[1]!, rows: SAMPLE_ROWS.anthropic!}}},
            {id: "custom", label: "空白模板：接口格式、请求头、缺字段的模型", input: {props: {provider: SAMPLE_PROVIDERS[2]!, rows: SAMPLE_ROWS.volcengine!}}},
            {id: "keyless", label: "不要认证的本机端点（没有密钥框）", input: {props: {provider: SAMPLE_PROVIDERS[5]!, rows: SAMPLE_ROWS.ollama!}}},
            {id: "no-key", label: "还没有密钥（“未设置”）", input: {props: {provider: SAMPLE_PROVIDERS[3]!, rows: SAMPLE_ROWS.openai!}}},
            {id: "env-found", label: "有地区的模板：选了中国大陆，密钥取环境变量、已读到", input: {props: {provider: SAMPLE_PROVIDERS[4]!, rows: SAMPLE_ROWS.moonshot!, template: SAMPLE_TEMPLATES.find((item) => item.id === "moonshot")!}}},
            {id: "check-error", label: "没检成（原因写在模型列表头上）", input: {props: {provider: SAMPLE_PROVIDERS[0]!, rows: SAMPLE_ROWS.deepseek!, checkError: "没检成：模型服务没有运行"}}},
            {id: "big", label: "几百个模型：有搜索框，系列默认收起、收起的不渲染", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, modelCount: 600, enabledCount: 600}, rows: generatedRows(600)}}},
            {id: "loading", label: "模型行读取中", input: {props: {provider: SAMPLE_PROVIDERS[0]!, rows: [], rowsLoading: true}}},
            {id: "rows-failed", label: "读取模型失败（可重试）", input: {props: {provider: SAMPLE_PROVIDERS[0]!, rows: [], rowsFailure: "服务没有回应"}}},
            {id: "english", label: "英文界面", input: {props: {provider: SAMPLE_PROVIDERS[2]!, rows: SAMPLE_ROWS.volcengine!}}},
            {id: "source-ok", label: "服务商的列表：更新于某时、可重新拉取", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, source: {state: "ok", refreshing: false, checkedAt: SOURCE_AT, error: null}}, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "source-refreshing", label: "正在拉取（按钮停用）", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, source: {state: "ok", refreshing: true, checkedAt: SOURCE_AT, error: null}}, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "source-failed", label: "拉取失败，沿用上一次的列表", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, source: {state: "ok", refreshing: false, checkedAt: SOURCE_AT, error: {reason: "auth", message: "401"}}}, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "source-changed", label: "改过地址或凭据：要重新拉取", input: {props: {provider: {...SAMPLE_PROVIDERS[1]!, source: {state: "changed", refreshing: false, checkedAt: null, error: null}}, rows: SAMPLE_ROWS.anthropic!}}},
            {id: "source-failed-english", label: "拉取失败，英文界面", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, source: {state: "ok", refreshing: false, checkedAt: SOURCE_AT, error: {reason: "bad-response", message: "503"}}}, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "detect-done", label: "检测协议的结果在接口格式下面", input: {props: {provider: {...SAMPLE_PROVIDERS[2]!, connection: "c1"}, rows: SAMPLE_ROWS.volcengine!, detect: {status: "done", detection: SAMPLE_DETECTION}}}},
            {id: "detect-done-english", label: "检测协议的结果，英文界面", input: {props: {provider: {...SAMPLE_PROVIDERS[2]!, connection: "c1"}, rows: SAMPLE_ROWS.volcengine!, detect: {status: "done", detection: SAMPLE_DETECTION}}}},
            {id: "detect-running", label: "检测进行中（按钮换成“取消协议检测”）", input: {props: {provider: SAMPLE_PROVIDERS[2]!, rows: SAMPLE_ROWS.volcengine!, detect: {status: "running"}}}},
            {id: "check-run", label: "检测全部进行中：已检 N / 共 M", input: {props: {provider: SAMPLE_PROVIDERS[0]!, rows: SAMPLE_ROWS.deepseek!, checkRun: {done: 3, total: 24}}}},
            {id: "proxy-custom", label: "高级里的代理：自定义地址（展开“高级”看）", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, proxy: {mode: "custom", url: "http://127.0.0.1:7890"}}, rows: SAMPLE_ROWS.deepseek!}}},
            {id: "proxy-direct-english", label: "高级里的代理：直连，英文界面", input: {props: {provider: {...SAMPLE_PROVIDERS[0]!, proxy: {mode: "direct"}}, rows: SAMPLE_ROWS.deepseek!}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderDetail>((await import("nbook/plugins/models/web/components/ProviderDetail.vue")).default, {events: ["set-key", "clear-key", "update", "toggle-model", "check", "check-all", "cancel-checks", "edit-model", "add-model", "manage", "reload-rows", "refresh-source", "detect", "cancel-detect", "adopt", "remove"], class: "w-full"})),
    }),
    defineLabFixture<typeof ApiDetectResults>({
        component: "ApiDetectResults",
        scenes: [
            {id: "done", label: "四行结果：当前的标“正在用”，通过的“用这个”，失败的可复制原文", input: {props: {state: {status: "done", detection: SAMPLE_DETECTION}, connection: "c1"}}},
            {id: "adopted", label: "改用 Responses 之后：结果仍有效，“正在用”跟着换", input: {props: {state: {status: "done", detection: SAMPLE_DETECTION}, connection: "c-responses"}}},
            {id: "stale", label: "配置已改：整块置灰、请重新检测", input: {props: {state: {status: "done", detection: SAMPLE_DETECTION}, connection: "changed"}}},
            {id: "mixed", label: "混合协议的模板跟随中：哪一行都不是“正在用”，结果仍有效", input: {props: {state: {status: "done", detection: {...SAMPLE_DETECTION, connection: "c-follow"}}, connection: "c-follow"}}},
            {id: "running", label: "检测进行中", input: {props: {state: {status: "running"}, connection: "c1"}}},
            {id: "no-model", label: "没有能用来检测的模型：填一个模型 id", input: {props: {state: {status: "failed", code: "no-model", reason: "没有能用来检测的模型"}, connection: "c1"}}},
            {id: "failed", label: "没检成（原因红字）", input: {props: {state: {status: "failed", code: "unknown-provider", reason: "这家服务商已经不在了"}, connection: "c1"}}},
            {id: "done-english", label: "英文界面", input: {props: {state: {status: "done", detection: SAMPLE_DETECTION}, connection: "c1"}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ApiDetectResults>((await import("nbook/plugins/models/web/components/ApiDetectResults.vue")).default, {events: ["adopt", "detect"], class: "w-full max-w-[560px]"})),
    }),
    defineLabFixture<typeof AllModelsView>({
        component: "AllModelsView",
        scenes: [
            {id: "models", label: "每家一节，默认收起（已读到各家的行）", input: {props: {providers: SAMPLE_PROVIDERS, rows: SAMPLE_ROWS}}},
            {id: "empty", label: "没有启用的模型", input: {props: {providers: []}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof AllModelsView>((await import("nbook/plugins/models/web/components/AllModelsView.vue")).default, {events: ["edit", "load"], class: "w-full"})),
    }),
    defineLabFixture<typeof ManageModelsDialog>({
        component: "ManageModelsDialog",
        scenes: [
            {id: "discovered", label: "服务商的列表：已加入、要补字段、类型不明一组", input: {model: {open: true}, props: {providerName: "火山方舟", candidates: SAMPLE_CANDIDATES, current: ["doubao-seed-2-0-pro"]}}},
            {id: "loading", label: "还在读", input: {model: {open: true}, props: {providerName: "火山方舟", candidates: null, current: []}}},
            {id: "failed", label: "读取失败", input: {model: {open: true}, props: {providerName: "火山方舟", candidates: null, current: [], error: "读取模型失败：服务没有回应"}}},
            {id: "english", label: "英文界面", input: {model: {open: true}, props: {providerName: "Volcengine", candidates: SAMPLE_CANDIDATES, current: ["doubao-seed-2-0-pro"]}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ManageModelsDialog>((await import("nbook/plugins/models/web/components/ManageModelsDialog.vue")).default, {events: ["update:open", "done"], writeBack: {"update:open": {layer: "model", key: "open"}}})),
    }),
    defineLabFixture<typeof ModelEditDialog>({
        component: "ModelEditDialog",
        scenes: [
            {id: "manual", label: "手动添加的模型（都能改）", input: {model: {open: true}, props: {model: SAMPLE_ROWS.volcengine![0]!}}},
            {id: "source", label: "来源模型：改过的字段标“已改”、可恢复来源值", input: {model: {open: true}, props: {model: SAMPLE_ROWS.deepseek![1]!}}},
            {id: "add", label: "手动添加", input: {model: {open: true}, props: {model: null, takenIds: ["doubao-seed-2-0-pro"]}}},
            {id: "error", label: "保存失败（页脚写原因）", input: {model: {open: true}, props: {model: SAMPLE_ROWS.volcengine![1]!, error: "设置文件有错或写不进去，先修好设置文件"}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ModelEditDialog>((await import("nbook/plugins/models/web/components/ModelEditDialog.vue")).default, {events: ["update:open", "save"], writeBack: {"update:open": {layer: "model", key: "open"}}})),
    }),
    defineLabFixture<typeof ConnectPanel>({
        component: "ConnectPanel",
        // 面板状态有方法、写不进 JSON，在夹具里按场景 id 建（ConnectPanelFixture.vue）；这里只给放在哪里的两项。
        scenes: [
            {id: "pick", label: "选一家", input: {props: {inline: false}}},
            {id: "ask", label: "模型是什么？", input: {props: {inline: false}}},
            {id: "all", label: "别的接法（可搜）", input: {props: {inline: false}}},
            {id: "all-external", label: "别的接法：外部 Agent 与接进 NeuroBook 两组", input: {props: {inline: false}}},
            {id: "external-checking", label: "外部 Agent：正在检测", input: {props: {inline: false}}},
            {id: "external-missing", label: "外部 Agent：没装", input: {props: {inline: false}}},
            {id: "external-signed-out", label: "外部 Agent：没登录，一步去登录", input: {props: {inline: false}}},
            {id: "external-signing-in", label: "外部 Agent：正在浏览器里登录", input: {props: {inline: false}}},
            {id: "external-ready", label: "外部 Agent：就绪，开始聊", input: {props: {inline: false}}},
            {id: "external-problem", label: "外部 Agent：程序位置无效", input: {props: {inline: false}}},
            {id: "key", label: "填密钥：DeepSeek", input: {props: {inline: false}}},
            {id: "regional", label: "填密钥：有地区（Kimi）", input: {props: {inline: false}}},
            {id: "relay", label: "中转站或别的地址", input: {props: {inline: false}}},
            {id: "local", label: "这台电脑上的模型", input: {props: {inline: false}}},
            {id: "fail-auth", label: "接不上：密钥不对", input: {props: {inline: false}}},
            {id: "fail-quota", label: "接不上：余额不够", input: {props: {inline: false}}},
            {id: "fail-network", label: "接不上：连不上（当场填代理）", input: {props: {inline: false}}},
            {id: "fail-model", label: "接不上：没有这个模型", input: {props: {inline: false}}},
            {id: "fail-busy", label: "接不上：正忙", input: {props: {inline: false}}},
            {id: "fail-local", label: "接不上：本机软件没开", input: {props: {inline: false}}},
            {id: "fail-address", label: "接不上：地址不对", input: {props: {inline: false}}},
            {id: "model", label: "接上了：选模型", input: {props: {inline: false}}},
            {id: "models", label: "全部模型", input: {props: {inline: false}}},
            {id: "key-english", label: "英文：填密钥", input: {props: {inline: false}}},
            {id: "fail-network-english", label: "英文：连不上", input: {props: {inline: false}}},
            {id: "pick-narrow", label: "320 宽：选一家", input: {props: {inline: false}}},
            {id: "pick-inline", label: "放在设置页里：再添加一家，有“暂不添加”", input: {props: {inline: true, leavable: true}}},
            {id: "pick-first-inline", label: "放在设置页里：第一家，没有“暂不添加”", input: {props: {inline: true, leavable: false}}},
            {id: "key-inline", label: "放在设置页里：填密钥", input: {props: {inline: true, leavable: true}}},
        ],
        load: async () => withModelsText((await import("./ConnectPanelFixture.vue")).default),
    }),
    defineLabFixture<typeof ModelsFilterPopover>({
        component: "ModelsFilterPopover",
        scenes: [
            {id: "default", label: "未筛选", input: {props: {brands: ["Claude", "GPT", "DeepSeek"], showBrands: true}, model: {filters: {brand: "all", enabled: false, vision: false, reasoning: false, missingCtx: false}, followSource: true}}},
            {id: "active", label: "已选两项（按钮带计数）", input: {props: {brands: ["Claude", "GPT", "DeepSeek"], showBrands: true}, model: {filters: {brand: "DeepSeek", enabled: true, vision: false, reasoning: true, missingCtx: false}, followSource: false}}},
            {id: "english", label: "英文界面", input: {props: {brands: ["Claude", "GPT"], showBrands: true}, model: {filters: {brand: "all", enabled: true, vision: false, reasoning: false, missingCtx: false}, followSource: true}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ModelsFilterPopover>((await import("nbook/plugins/models/web/components/ModelsFilterPopover.vue")).default, {events: ["reset"]})),
    }),
    defineLabFixture<typeof ProviderRail>({
        component: "ProviderRail",
        scenes: [
            {id: "default", label: "全部模型、子视图与各家服务商", input: {props: {providers: SAMPLE_PROVIDERS, selected: SAMPLE_PROVIDERS[0]!.id, subViews: [{id: "roles", label: "默认模型", icon: "i-lucide-sliders-horizontal"}, {id: "compaction", label: "保护与压缩", icon: "i-lucide-minimize-2"}]}}},
            {id: "all", label: "选中全部模型，带默认模型提醒点", input: {props: {providers: SAMPLE_PROVIDERS, selected: "all", subViews: [{id: "roles", label: "默认模型", icon: "i-lucide-sliders-horizontal", alert: "主力模型未选"}]}}},
            {id: "english", label: "英文界面", input: {props: {providers: SAMPLE_PROVIDERS, selected: "all", subViews: [{id: "roles", label: "Default models", icon: "i-lucide-sliders-horizontal"}]}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderRail>((await import("nbook/plugins/models/web/components/ProviderRail.vue")).default, {events: ["select", "select-sub", "add", "rename", "change-icon", "duplicate", "open-advanced", "remove"], writeBack: {select: {layer: "props", key: "selected"}}, class: "w-full"})),
    }),
    defineLabFixture<typeof ProviderConnection>({
        component: "ProviderConnection",
        scenes: [
            {id: "ready", label: "健康收起态（带触发入口）", input: {props: {provider: SAMPLE_PROVIDERS[0]!}}},
            {id: "missing-key", label: "缺密钥自动展开", input: {props: {provider: SAMPLE_PROVIDERS[3]!}}},
            {id: "english", label: "英文界面", input: {props: {provider: SAMPLE_PROVIDERS[3]!}}},
        ],
        load: async () => withModelsText(createSubjectFixture<typeof ProviderConnection>((await import("nbook/plugins/models/web/components/ProviderConnection.vue")).default, {events: ["set-key", "clear-key", "update", "refresh-source", "detect", "cancel-detect", "adopt", "login", "logout", "state-change"], class: "w-full max-w-[640px]"})),
    }),
];
