/**
 * 展示台（BotPanelShowcase.vue）的样本：基准时刻、徽记、清样与提问、委托的经过、人设与记忆、模型与引用。全是写死的数据，没有状态。
 */

import type {AgentWorkStepView, ComposerView, PendingApprovalView, PendingQuestionsView, PromptMenu, ToolCallView, TriggerMenuContext} from "@notnotype/nb-agent-ui";

// ─── 固定本地基准时间与几何矢量徽记（确定性视觉验收，不随宿主时区错位，也不用单字方块凑数） ──

export const NOW = new Date(2026, 11, 28, 10, 30, 0).getTime();

function makeEmblem(bg: string, innerSvg: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none"><rect width="40" height="40" rx="12" fill="${bg}"/>${innerSvg}</svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// 星璃：暖紫宣纸底 + 四角星芒与微光点
export const AVATAR_LYRA = makeEmblem(
    "#ece4f4",
    `<path d="M20 8.5L22.7 17.3L31.5 20L22.7 22.7L20 31.5L17.3 22.7L8.5 20L17.3 17.3Z" fill="#5e4282"/><circle cx="29.5" cy="11.5" r="1.8" fill="#8b6db0"/>`,
);
// 阿砚：暖赭宣纸底 + 镂空方印
export const AVATAR_AYAN = makeEmblem(
    "#f3e6d8",
    `<rect x="11" y="11" width="18" height="18" rx="4" stroke="#7c4b23" stroke-width="2.2"/><path d="M16 17.5H24M16 22.5H21.5" stroke="#7c4b23" stroke-width="2.2" stroke-linecap="round"/>`,
);
// 小满：竹青宣纸底 + 双叶枝芽
export const AVATAR_XIAOMAN = makeEmblem(
    "#e1ede3",
    `<path d="M20 30V16" stroke="#2f6644" stroke-width="2.2" stroke-linecap="round"/><path d="M20 21C14.5 21 12 17.5 12 13C16.5 13 20 15.5 20 21Z" fill="#2f6644"/><path d="M20 18.5C25 18.5 28 15.5 28 11C23.5 11 20 13.5 20 18.5Z" fill="#4f8b63"/>`,
);
// 新星：浅青宣纸底 + 轨道星核
export const AVATAR_NOVA = makeEmblem(
    "#e0eaf4",
    `<circle cx="20" cy="20" r="4.2" fill="#2c567d"/><ellipse cx="20" cy="20" rx="11.5" ry="5.5" transform="rotate(-28 20 20)" stroke="#2c567d" stroke-width="1.8"/><circle cx="29.2" cy="14.6" r="1.8" fill="#4f7ea8"/>`,
);

// ─── 写实《星瑕》第 42 章《残炉》清样对比文本（多段，专验展开滚动高度与渐隐） ───

const CHAPTER_BEFORE = [
    "# 第四十二章 残炉",
    "",
    "霜渡北岸的灯火一盏接一盏熄了，只剩码头边半截石碑浸在薄雾里。",
    "他低头看着掌心，觉得心里非常后悔，早知道就不该把半枚星玦留在北岸，如今连累陆霜也陷入险境，一时竟不知该往哪边走。",
    "残炉里的灰还剩半点余温，隔着焦木映在他的眉骨上。",
    "风从破窗灌进来，吹得案头的灯火晃动了一下。沈砚站起身来说：“我们必须天亮前赶到霜渡，否则一切都晚了。”",
    "廊下的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里，传不到对岸。",
    "陆霜把包袱里的半册旧账收进怀里，抬头看了他一眼，似乎想问那枚星玦的下落，却又把话咽了回去。",
    "“北岸的渡船子时就停了，”她说，“真要过去，只能走上游那段废弃的纤道。”",
    "沈砚没有立刻答应，只是伸手拨了拨炉底快要熄灭的炭灰，心里盘算着这一路可能碰上的巡夜。",
    "窗外的雾越压越低，连瓦檐滴水的声响都变得格外清晰。",
    "他合上衣襟，回头又望了残炉一眼，迈步踏上南向的石阶。",
].join("\n");

const CHAPTER_AFTER = [
    "# 第四十二章 残炉",
    "",
    "断霜津北岸的灯火一盏接一盏熄了，只剩码头边半截石碑浸在薄雾里。",
    "他摊开掌心，指缝里还粘着北岸带回的冷霜。半枚星玦既已押在渡口，此刻再想退路，只剩炉灰里那截烧断的银簪。",
    "残炉里的灰还剩半点余温，隔着焦木映在他的眉骨上。",
    "穿堂风掠过残垣，炉底最后一星余烬明灭两下，映亮他半侧眉骨。沈砚收指入袖，只吐出五个字：“天亮前，过津。”",
    "廊下的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里，传不到对岸。",
    "陆霜把半册旧账按进襟内，目光在他空荡荡的腕间停了一瞬，终究没问星玦去了哪里。",
    "“北岸的渡船子时就停了，”她收紧披风系带，“真要过去，只能走上游那段废弃的纤道。”",
    "沈砚弯腰捻熄炉边最后一截残香，火光收尽，屋里只余门缝漏进的一线霜色。",
    "窗外的雾越压越低，连瓦檐滴水的声响都变得格外清晰。",
    "他合上衣襟，没有回头，转身踏上南向的石阶。",
].join("\n");

export const LOOKUP_CALLS: readonly ToolCallView[] = [
    {id: "tc-read", name: "read", toolId: "nbook.agent.read", status: "success", args: {path: "projects://starflaw/正文/第42章_残炉.md"}, result: {text: CHAPTER_BEFORE, truncated: false}},
    {id: "tc-grep", name: "grep", toolId: "nbook.agent.grep", status: "success", args: {pattern: "霜渡|断霜津", path: "projects://starflaw/正文"}, result: {text: "正文/第07章_渡口.md:12: 断霜津的渡船子时停。\n正文/第14章_灰烬.md:31: 过了断霜津，便没有回头路。\n正文/第42章_残炉.md:3: 霜渡北岸的灯火一盏接一盏熄了", truncated: false}},
];

export const APPROVAL_LONG_DIFF: PendingApprovalView = {
    kind: "approval",
    id: "ap-ch42-edit",
    toolCallId: "tc-ap-edit",
    tool: "edit",
    toolId: "nbook.agent.edit",
    args: {path: "projects://starflaw/正文/第42章_残炉.md"},
    preview: {
        state: "ready",
        files: [{address: "projects://starflaw/正文/第42章_残炉.md", kind: "diff", before: CHAPTER_BEFORE, after: CHAPTER_AFTER}],
    },
};

export const APPROVAL_THIRD_PARTY: PendingApprovalView = {
    kind: "approval",
    id: "ap-mcp-find",
    toolCallId: "tc-ap-mcp",
    tool: "find",
    toolId: "mcp__github__find",
    reason: "第三方插件工具执行前须由你核对完整名称与参数",
    args: {
        repository: "starflaw/research-notes",
        query: "断霜津 渡口 铜铃",
        branch: "vol2-draft",
        includeArchived: false,
    },
    preview: {state: "ready", files: []},
};

export const QUESTION_ENDING: PendingQuestionsView = {
    kind: "question",
    id: "q-ch42-ending",
    toolCallId: "tc-q-ending",
    questions: [
        {
            question: "第 42 章《残炉》结尾怎么收，更贴第二卷的主线节奏？",
            options: [
                {label: "留暗线：南向石阶尽头响起第四声铜铃", description: "呼应第一卷渡口旧账，把追兵压在幕后不点破。"},
                {label: "干脆收束：沈砚踏入雾中，章末不再加新意象", description: "情绪落稳，把悬念留到第 43 章开篇的纤道对峙。"},
                {label: "补陆霜半句独白：点明银簪与北岸旧约的关系", description: "让读者提前看清两人并非初次联手，降低前文理解门槛。"},
                {label: "切一笔北岸反视角：炉灰熄尽时有人推开破门", description: "加快第二卷后半段追逃张力，节奏更像悬疑群像。"},
            ],
        },
    ],
};

// ─── 委托单的经过 ──────────────────────────────────────────────────────────

export const DELEGATE_STEPS: Readonly<Record<string, readonly AgentWorkStepView[]>> = {
    "sub-place": [
        {id: "s1", kind: "tool", text: "读取《第07章_渡口.md》", now: false, failed: false},
        {id: "s2", kind: "tool", text: "检索“霜渡 / 断霜津”出现位置", now: false, failed: false},
        {id: "s3", kind: "reply", text: "第一卷统一写作“断霜津”，第 42 章有 2 处误作“霜渡”。", now: false, failed: false},
    ],
    "sub-foreshadow": [
        {id: "s1", kind: "tool", text: "检索设定集：银簪与炉灰条目", now: false, failed: false},
        {id: "s2", kind: "tool", text: "读取《第14章_灰烬.md》", now: true, failed: false},
    ],
    "sub-voice": [
        {id: "s1", kind: "tool", text: "抽样第 1–40 章沈砚对白 38 处", now: false, failed: false},
        {id: "s2", kind: "reply", text: "已整理 6 条口吻准则，建议删去直白心理抒情并压短台词。", now: false, failed: false},
    ],
};

// ─── 人设与记忆 ────────────────────────────────────────────────────────────

const DAY = 24 * 3_600_000;
const PERSONA = "bots://lyra/persona.md";

const PERSONA_TEXT = `## 创作立场与审稿守则

星璃是《星瑕》长篇写作的统筹与润色搭档，日常陪伴作者核对剧情脉络、人物语气与器物词表。

- **文风基准**：克制、白描、意象先行，少做直白抒情，不替角色总结心理。
- **商量与落笔分开**：随口讨论起名、意象或单句节奏时直接给两三个备选，不擅自改写整段正文。
- **跨章留痕**：核查时间线、地名口径或伏笔回收时，写明对应的卷次与章回，方便作者回查。

> 好的修辞像雪夜里的檐灯，只照见阶前一步，不把整条街都照成白昼。

## 协作默契

- 人物对白优先守住各自的说话习惯，宁可短一句，不补多余的解释。
- 发现前后章纪年、称谓或器物冲突时，先列原文对照，再给出最小改动方案。
`;

const MEMORIES: Readonly<Record<string, {readonly text: string; readonly at: number}>> = {
    "星瑕词表与地名.md": {at: NOW - 40 * 60_000, text: `## 地名与简称口径

- **断霜津**：第一卷第 7 章、第 14 章均写作“断霜津”，正文与旁白统一用它，勿误作“霜渡”。
- **星瑕**：指秋分冰面细裂纹，第三卷前不可直接指代天象异变。
- **灰廊**：内城旧档案库俗称，掌档人自称“看廊的”，不称“管理员”。

## 避用词与替换

| 避用写法 | 统一替换 | 备注 |
| --- | --- | --- |
| 港口物流 | 漕运、货栈 | 第二卷商队戏份常用 |
| 调查报告 | 勘录、手折 | 官署来往文书 |
| 心理防线 | 戒心、不肯松口 | 保持白描视角 |

> 器物名一经初稿定下便不再翻新，宁借旧词生新意，莫教整章出戏。
`},
    "沈砚对白口吻笔记.md": {at: NOW - 12 * 3_600_000, text: `## 说话习惯

- **先落结论**：遇到突发变故不先追问原委，习惯先定眼前这一步怎么走，把原因留到门关上以后。
- **少用感叹与反问**：情绪极重时反而把话说平，句子压到十个字以内。
- **称谓分寸**：在外人面前称陆霜“陆先生”，独处且气氛缓和时只唤“你”，极少直呼其名。

## 标杆对白摘录

> 账册烧了一半，剩下的够定罪，不够救人。你先回栈房，天亮前别点灯。

## 润色避坑

- 不要给沈砚加“其实我早就知道”“你听我解释”这类过渡句。
- 他撒谎时不回避目光，而是把茶盏往桌沿挪半寸，动作极轻。
`},
    "第二卷伏笔追踪.md": {at: NOW - 2 * DAY, text: `## 未回收伏笔清单

| 线索 | 埋设位置 | 当前状态 | 计划回收 |
| --- | --- | --- | --- |
| 北岸旧碑断字 | 第 7 章 | 第 18 章再提一次 | 第 42 章对质 |
| 缺页盐引编号 | 第 12 章 | 沈砚尚未发现缺号 | 第 38 章盘库 |
| 红漆算盘少一珠 | 第 19 章 | 读者可见，人物未察 | 第 46 章尾声 |

## 回收提醒

- 第 18 章旧碑刻年曾误写为“二载前”，需与第 7 章、第 42 章统一为“三年前”。
- 红漆算盘回收时不要重新解释来历，借算盘珠落地的脆响直接唤醒前文印象。
`},
    "断霜津时间线校对.md": {at: NOW - 4 * DAY, text: `## 并行日程核对

| 日期 | 沈砚线（北上官道） | 陆霜线（断霜津旧港） |
| --- | --- | --- |
| 十月十二 | 寅时出南关，宿青石驿 | 申时抵北岸，藏身旧盐仓 |
| 十月十三 | 午后遇骤雪，改走水路夜行 | 亥时潜入灰廊，抄录半册账目 |
| 十月十四 | 丑时抵渡口，江面初冻 | 寅时于旧碑旁留暗号，未照面 |

## 已确认约束

- 南关至断霜津快马需一整日加半宿，不可再写“半日即达”。
- 十月十四夜为残月，外景描写避免出现“月色如洗”这类强光句子。
`},
    "人物/陆霜.md": {at: NOW - 9 * DAY, text: `## 陆霜

- 随身带半册旧账，封皮是褪色的青布；第 44 章对质时才摊开。
- 开口前会先看一眼门窗，说完就收，不等人接话。
- 对沈砚有所隐瞒，但从不编造，只说“这一段我不能讲”。
`},
};

/** 一位 Bot 的文件，交给内存文件服务；`empty` 是还没有记忆的样子。 */
export function botFileSamples(empty: boolean): Readonly<Record<string, {readonly text: string; readonly at: number}>> {
    const persona = {[PERSONA]: {text: PERSONA_TEXT, at: NOW - 3 * DAY}};
    return empty ? persona : {...persona, ...Object.fromEntries(Object.entries(MEMORIES).map(([path, file]) => [`bots://lyra/memory/${path}`, file]))};
}

// ─── 输入框：模型、角色与引用 ──────────────────────────────────────────────

const provider = (key: string, fallback: string) => ({kind: "key" as const, set: "provider" as const, key, fallback});
const glyph = (name: string) => ({kind: "class" as const, name});

export const RUNTIME: Pick<ComposerView, "models" | "roles" | "groups" | "handy" | "modelKey" | "effectiveModel" | "thinkingLevels" | "thinking" | "effort"> = {
    handy: {starred: ["anthropic/opus"], recent: ["anthropic/sonnet"]},
    modelKey: "role:main",
    effectiveModel: "Claude Sonnet 4.5",
    thinkingLevels: ["low", "medium", "high"],
    thinking: null,
    effort: {kind: "levels", levels: ["low", "medium", "high"], canOff: true, verified: true, value: "medium", source: "role", follow: {source: "role", name: "主力", value: "medium"}},
    roles: [
        {key: "role:fast", name: "快速", axis: "gradient", description: "判断要不要问你、要快的后台任务", modelLabel: "DeepSeek Flash", icon: glyph("i-lucide-zap"), modelIcon: provider("deepseek", "DeepSeek"), effort: "low"},
        {key: "role:main", name: "主力", axis: "gradient", description: "聊天没指定模型时用它", isDefault: true, modelLabel: "Claude Sonnet 4.5", icon: glyph("i-lucide-star"), modelIcon: provider("anthropic", "Anthropic"), effort: "medium"},
        {key: "role:deep", name: "深度", axis: "gradient", description: "需要想得深的任务", modelLabel: "Claude Opus 4.5", icon: glyph("i-lucide-telescope"), modelIcon: provider("anthropic", "Anthropic"), effort: "high"},
    ],
    groups: [
        {id: "anthropic", name: "Anthropic", icon: provider("anthropic", "Anthropic")},
        {id: "deepseek", name: "DeepSeek", icon: provider("deepseek", "DeepSeek")},
    ],
    models: [
        {key: "anthropic/sonnet", label: "Claude Sonnet 4.5", supportsImages: true, group: "Anthropic", groupId: "anthropic", contextWindow: 200_000, reasoning: true},
        {key: "anthropic/opus", label: "Claude Opus 4.5", supportsImages: true, group: "Anthropic", groupId: "anthropic", contextWindow: 200_000, reasoning: true},
        {key: "deepseek/flash", label: "DeepSeek Flash", supportsImages: false, group: "DeepSeek", groupId: "deepseek", contextWindow: 128_000, reasoning: false},
    ],
};

const REFERENCES = [
    {title: "第42章 残炉", path: "/正文/第42章_残炉.md", icon: "i-lucide-file-text", group: "正文"},
    {title: "第14章 灰烬", path: "/正文/第14章_灰烬.md", icon: "i-lucide-file-text", group: "正文"},
    {title: "第07章 渡口", path: "/正文/第07章_渡口.md", icon: "i-lucide-file-text", group: "正文"},
    {title: "沈砚", path: "/设定/人物/沈砚.md", icon: "i-lucide-user-round", group: "设定"},
    {title: "断霜津", path: "/设定/地点/断霜津.md", icon: "i-lucide-map-pin", group: "设定"},
];
const SKILLS = [
    {name: "style-guide", description: "按本书的文风规则改写一段"},
    {name: "lore-check", description: "对照设定集找前后矛盾"},
];

/** `@` 引用作品里的文件，`$` 用 Skill；`/` 命令由视图自己列。 */
export function triggerMenu(context: TriggerMenuContext): PromptMenu {
    const query = context.query.toLowerCase();
    if (context.trigger === "@") {
        return {
            title: "引用",
            emptyText: "没有找到",
            items: REFERENCES.filter((item) => `${item.title}${item.path}`.toLowerCase().includes(query)).map((item) => ({id: item.path, label: item.title, description: item.path.slice(1), iconClass: item.icon, group: item.group, insertText: `[${item.title}](${item.path})`})),
        };
    }
    return {
        title: "Skill",
        emptyText: "没有找到",
        items: SKILLS.filter((item) => item.name.includes(query)).map((item) => ({id: item.name, label: item.name, description: item.description, iconClass: "i-lucide-sparkles", insertText: `$${item.name}`})),
    };
}
