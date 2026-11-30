/**
 * w00053 t04 静态稿的样本：一份照 `feedback.protocol` 问卷格式写的问卷，四种题型各有。
 * 只给草稿用；真实实现的类型来自反馈的合同包。
 */
export type SampleQuestion =
    | {id: string; kind: "single"; prompt: string; required: boolean; options: {id: string; label: string}[]}
    | {id: string; kind: "multi"; prompt: string; required: boolean; maxChoices: number; options: {id: string; label: string}[]}
    | {id: string; kind: "rating"; prompt: string; required: boolean; lowLabel: string; highLabel: string}
    | {id: string; kind: "text"; prompt: string; required: boolean; maxLength: number};

export interface SampleSurvey {
    id: string;
    title: string;
    intro: string;
    closesAt: string;
    questions: SampleQuestion[];
}

export const SURVEY: SampleSurvey = {
    id: "k3v9w2-winter",
    title: "2026 冬季写作体验调查",
    intro: "想了解你最近用 NeuroBook 写得顺不顺。5 道题，选择题为主。",
    closesAt: "2026-12-31T16:00:00Z",
    questions: [
        {id: "genre", kind: "single", prompt: "你现在主要在写什么？", required: true, options: [
            {id: "long", label: "长篇小说"},
            {id: "short", label: "短篇或中篇"},
            {id: "fanfic", label: "同人"},
            {id: "other", label: "别的"},
        ]},
        {id: "features", kind: "multi", prompt: "这个月用得最多的是哪几样？", required: true, maxChoices: 3, options: [
            {id: "editor", label: "正文编辑"},
            {id: "agent", label: "Agent 对话"},
            {id: "canon", label: "设定与世界"},
            {id: "plot", label: "剧情与伏笔"},
            {id: "stats", label: "字数统计"},
        ]},
        {id: "overall", kind: "rating", prompt: "整体用下来怎么样？", required: true, lowLabel: "很不顺手", highLabel: "很顺手"},
        {id: "wish", kind: "text", prompt: "最希望我们先改进哪一点？", required: false, maxLength: 500},
        {id: "agent-model", kind: "single", prompt: "写作时你最常让 Agent 做什么？", required: false, options: [
            {id: "draft", label: "起草段落"},
            {id: "review", label: "挑问题"},
            {id: "lookup", label: "查设定"},
            {id: "none", label: "基本不用"},
        ]},
    ],
};

/** 一份答过的样本：作答、预览、完成几步共用。 */
export const ANSWERS: Record<string, string | string[] | number> = {
    genre: "long",
    features: ["editor", "agent", "canon"],
    overall: 4,
    wish: "希望设定条目能按章节看到当时的状态。",
};

export const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "windows", locale: "zh-CN"};

/** 将要发送的全文：除答卷编号外与请求体逐字段相同（`feedback.surveys` 输出 8）。 */
export function previewBody(withEnvironment: boolean, answers: Record<string, unknown> = ANSWERS): string {
    const body: Record<string, unknown> = {surveyId: SURVEY.id, answers};
    if (withEnvironment) body.environment = ENVIRONMENT;
    return JSON.stringify(body, null, 2);
}

/** 设置里“问卷”页的列表样本：一份可作答、一份等待发送、一份已提交。 */
export const LISTED = [
    {id: SURVEY.id, title: SURVEY.title, count: SURVEY.questions.length, closes: "12 月 31 日截止", state: "open" as const},
    {id: "m2q7aa-agent", title: "Agent 对话的使用习惯", count: 3, closes: "12 月 20 日截止", state: "pending" as const},
    {id: "z8p1rc-themes", title: "主题与外观", count: 4, closes: "12 月 10 日截止", state: "done" as const},
];

/** 官方站后台“问卷”列表的样本：五种情形各一份（`site.feedback` 的三种状态，加收满与过了截止）。 */
export const ADMIN_LIST = [
    {id: "k3v9w2-winter", title: "2026 冬季写作体验调查", state: "published" as const, responses: 412, max: 5000, closes: "12-31", published: "11-28"},
    {id: "p4n8xe-onboard", title: "第一次打开时卡在哪里", state: "draft" as const, responses: 0, max: 5000, closes: "", published: ""},
    {id: "m2q7aa-agent", title: "Agent 对话的使用习惯", state: "published" as const, responses: 1873, max: 2000, closes: "12-20", published: "11-15"},
    {id: "z8p1rc-themes", title: "主题与外观", state: "closed" as const, responses: 960, max: 5000, closes: "12-10", published: "11-02"},
    {id: "c5d0tt-export", title: "导出格式的需求", state: "closed" as const, responses: 233, max: 5000, closes: "10-30", published: "10-01"},
];

/** 结果页的样本汇总：与 SURVEY 的题目一一对应；文字题只有作答条数（`site.feedback` 输出 7）。 */
export const RESULTS = {
    responses: 412,
    max: 5000,
    counts: {
        genre: {long: 268, short: 71, fanfic: 52, other: 21},
        features: {editor: 371, agent: 244, canon: 198, plot: 120, stats: 64},
        overall: {1: 9, 2: 23, 3: 88, 4: 174, 5: 118},
        wish: 187,
        "agent-model": {draft: 96, review: 131, lookup: 77, none: 58},
    } as Record<string, Record<string, number> | number>,
};

/** 逐份答卷的样本：服务端日、每题的答案、附上的环境（没附的为 null）。 */
export const RESPONSES = [
    {id: "r-7f3a", day: "11-30", answers: {genre: "long", features: ["editor", "agent", "canon"], overall: 4, wish: "希望设定条目能按章节看到当时的状态。"}, environment: {appVersion: "0.19.0", channel: "正式版", form: "桌面版", os: "Windows", locale: "简体中文"}},
    {id: "r-0c91", day: "11-30", answers: {genre: "fanfic", features: ["editor"], overall: 5, "agent-model": "none"}, environment: null},
    {id: "r-b22e", day: "11-29", answers: {genre: "long", features: ["agent", "plot"], overall: 3, wish: "Agent 改稿时能只动我选中的那一段。", "agent-model": "review"}, environment: {appVersion: "0.18.2", channel: "正式版", form: "桌面版", os: "macOS", locale: "简体中文"}},
    {id: "r-5d07", day: "11-29", answers: {genre: "short", features: ["editor", "stats"], overall: 2, wish: "字数统计希望能按天导出。"}, environment: null},
] as {id: string; day: string; answers: Record<string, string | string[] | number>; environment: Record<string, string> | null}[];
