/**
 * 假接口回答的反馈模块数据（w00053 t04 计划第 8 节“测试分工”第 3 段）：管理面板问卷三页要看的几份问卷。
 * 每份用合同类型 `satisfies` 写，形状错了类型检查失败；`surveys.e2e.ts` 的第一个用例再用合同的 schema 与 `surveyIssues` 逐份核对
 * （类型查不出的：时刻与 id 的写法、草稿能不能发布），所以夹具与合同漂移时先在那里失败，不让场景测的是合同里不存在的回答。
 *
 * 时刻都相对“现在”算：发布时要求截止时刻在此刻之后、至多 90 天，写死的日期会随日历过期。每次调用 `feedbackSurveys()` 得到一份全新的
 * 副本，用例改它不会漏进别的用例。
 *
 * 题目与选项的 id 照出题页的编号规则写成 `q<n>`、`o<n>`，而且每道题的选项都是 `o1` 到 `o4`：新增题或选项时，“同一道题里最大号加一”与
 * “整份草稿里最大号加一”两种读法得到同一个号（`q6`、`o5`），用例不依赖计划里没说清的那一点。
 */

import type {AdminResponseItem, SurveyDetail, SurveyResults} from "@notnotype/nb-site-feedback-contract";

const DAY = 86_400_000;

/** 到秒的 UTC 写法（`closesAt`），如 `2026-12-31T16:00:00Z`。 */
export function utcSecond(ms: number): string {
    return new Date(ms).toISOString().replace(/\.\d{3}Z$/u, "Z");
}

/** 一份问卷在假接口里的记录：详情里的字段（`publishedActive` 由假接口按全部问卷现算），加逐份答卷与可选的冻结汇总。 */
export type FakeSurvey = Omit<SurveyDetail, "publishedActive"> & {
    responses: AdminResponseItem[];
    /** 逐份答卷已按保留天数删除时，汇总照旧给出（Spec 输出 9）；设了就按它回答，不从 `responses` 数。 */
    tallies?: SurveyResults;
};

type Questions = SurveyDetail["questions"];

/** 五道题：四种题型各有，第 4、5 题选答，用来量“分母是这道题作答的份数”。 */
function winterQuestions(): Questions {
    return [
        {
            id: "q1",
            kind: "single",
            prompt: "你现在主要在写什么？",
            required: true,
            options: [{id: "o1", label: "长篇小说"}, {id: "o2", label: "短篇或中篇"}, {id: "o3", label: "同人"}, {id: "o4", label: "别的"}],
        },
        {
            id: "q2",
            kind: "multi",
            prompt: "这个月用得最多的是哪几样？",
            required: true,
            maxChoices: 3,
            options: [{id: "o1", label: "正文编辑"}, {id: "o2", label: "Agent 对话"}, {id: "o3", label: "设定与世界"}, {id: "o4", label: "剧情与伏笔"}],
        },
        {id: "q3", kind: "rating", prompt: "整体用下来怎么样？", required: true, lowLabel: "很不顺手", highLabel: "很顺手"},
        {id: "q4", kind: "text", prompt: "最希望我们先改进哪一点？", required: false, maxLength: 500},
        {
            id: "q5",
            kind: "single",
            prompt: "写作时你最常让 Agent 做什么？",
            required: false,
            options: [{id: "o1", label: "起草段落"}, {id: "o2", label: "挑问题"}, {id: "o3", label: "查设定"}, {id: "o4", label: "基本不用"}],
        },
    ];
}

/** 两道题的小问卷：已关闭的两份用。 */
function smallQuestions(): Questions {
    return [
        {id: "q1", kind: "single", prompt: "主题用得顺手吗？", required: true, options: [{id: "o1", label: "顺手"}, {id: "o2", label: "还行"}, {id: "o3", label: "不顺手"}, {id: "o4", label: "没用过"}]},
        {id: "q2", kind: "rating", prompt: "整体打几分？", required: true, lowLabel: "很差", highLabel: "很好"},
    ];
}

/** 逐份答卷的编号：22 个字符，合 `RESPONSE_ID` 的写法。 */
export function responseId(index: number): string {
    return `resp${String(index + 1).padStart(18, "0")}`;
}

const ENVIRONMENT = {appVersion: "0.19.0", channel: "stable", form: "desktop", os: "windows", locale: "zh-CN"} as const;

/**
 * 23 份答卷，各题的分布是定好的（用例断言这些数）：
 * - q1：长篇 12、短篇 6、同人 3、别的 2，共 23；
 * - q2：多选，正文编辑 23、Agent 对话 12、设定 8、剧情 0；
 * - q3：5 分 4、4 分 10、3 分 6、2 分 2、1 分 1，均分 3.6；
 * - q4：前 15 份写了文字（第 1 份带着像标记的文字），作答 15；
 * - q5：前 18 份答了：起草 9、挑问题 5、查设定 3、基本不用 1，作答 18（占 18 份的 50.0%，不是占 23 份的 39.1%）。
 * 服务端日倒序、同日按编号：前 12 份是 2026-11-30，所以第一页的头一行是 `responseId(0)`。
 */
export function winterResponses(): AdminResponseItem[] {
    return Array.from({length: 23}, (_, index) => {
        const answers: AdminResponseItem["answers"] = {
            q1: index < 12 ? "o1" : index < 18 ? "o2" : index < 21 ? "o3" : "o4",
            q2: [...["o1"], ...(index % 2 === 0 ? ["o2"] : []), ...(index % 3 === 0 ? ["o3"] : [])],
            q3: index < 4 ? 5 : index < 14 ? 4 : index < 20 ? 3 : index < 22 ? 2 : 1,
        };
        if (index < 15) answers.q4 = index === 0 ? "<b>粗体</b> 和 <img src=x onerror=alert(1)>" : `第 ${index + 1} 份的意见`;
        if (index < 18) answers.q5 = index < 9 ? "o1" : index < 14 ? "o2" : index < 17 ? "o3" : "o4";
        return {responseId: responseId(index), day: index < 12 ? "2026-11-30" : "2026-11-29", answers, environment: index % 2 === 0 ? {...ENVIRONMENT} : null};
    });
}

const audience = (): SurveyDetail["audience"] => ({appVersion: {min: "0.16.0"}, os: ["windows", "macos"], minInstallDays: 7});

export const PUBLISHED_ID = "k3v9w2-winter";
export const DRAFT_ID = "p4n8xe-onboard";
export const BLANK_ID = "blank-draft";
export const INVALID_ID = "bad-draft";
export const CLOSED_ID = "z8p1rc-themes";
export const PURGED_ID = "c5d0tt-export";

/** 发布后的几个时间（已发布的问卷共用）。 */
function published(now: number, daysAgo: number): {readonly createdAt: string; readonly publishedAt: string} {
    return {createdAt: new Date(now - (daysAgo + 1) * DAY).toISOString(), publishedAt: new Date(now - daysAgo * DAY).toISOString()};
}

/** 草稿的几个时间。 */
function drafted(now: number, daysAgo: number): {readonly createdAt: string; readonly publishedAt: null} {
    return {createdAt: new Date(now - daysAgo * DAY).toISOString(), publishedAt: null};
}

/** 已发布、收了 23 份、还有 31 天截止的那份（结果页、改截止与上限的用例用它）。 */
export function publishedSurvey(now = Date.now()): FakeSurvey {
    return {
        id: PUBLISHED_ID,
        title: "2026 冬季写作体验调查",
        intro: "想了解你最近用 NeuroBook 写得顺不顺。5 道题，选择题为主。",
        closesAt: utcSecond(now + 31 * DAY),
        audience: audience(),
        questions: winterQuestions(),
        state: "published",
        revision: 4,
        ...published(now, 3),
        endedAt: null,
        responseCount: 23,
        maxResponses: 5000,
        responsesDeletedAt: null,
        responsesRetainUntil: null,
        responses: winterResponses(),
    };
}

/** 草稿，内容合发布的全部规则（有截止时刻、五道题）：出题页的发布用例用它。 */
export function draftSurvey(now = Date.now()): FakeSurvey {
    return {
        id: DRAFT_ID,
        title: "第一次打开时卡在哪里",
        intro: "",
        closesAt: utcSecond(now + 30 * DAY),
        audience: {},
        questions: winterQuestions(),
        state: "draft",
        revision: 3,
        ...drafted(now, 4),
        endedAt: null,
        responseCount: 0,
        maxResponses: 5000,
        responsesDeletedAt: null,
        responsesRetainUntil: null,
        responses: [],
    };
}

/** 刚新建的空草稿：标题空、没有题、没有截止时刻（列表里显示“未命名问卷”）。 */
export function blankSurvey(now = Date.now()): FakeSurvey {
    return {
        id: BLANK_ID,
        title: "",
        intro: "",
        closesAt: null,
        audience: {},
        questions: [],
        state: "draft",
        revision: 1,
        ...drafted(now, 5),
        endedAt: null,
        responseCount: 0,
        maxResponses: 5000,
        responsesDeletedAt: null,
        responsesRetainUntil: null,
        responses: [],
    };
}

/** 发布前校验出两处错的草稿的路径（`surveyIssues(…, "publish")` 的结果，夹具核对用例断言它没漂）。 */
export const INVALID_PATHS = ["closesAt", "questions.0.options.3.label"] as const;

/** 草稿能存、不能发布：没有截止时刻，第 1 题的第 4 个选项没写。 */
export function invalidSurvey(now = Date.now()): FakeSurvey {
    const questions = winterQuestions();
    const first = questions[0];
    if (first?.kind !== "single") throw new Error("夹具的第 1 题应是单选");
    return {
        id: INVALID_ID,
        title: "问卷还没写完",
        intro: "",
        closesAt: null,
        audience: {},
        questions: [{...first, options: first.options.map((option) => (option.id === "o4" ? {...option, label: ""} : option))}, ...questions.slice(1)],
        state: "draft",
        revision: 2,
        ...drafted(now, 6),
        endedAt: null,
        responseCount: 0,
        maxResponses: 5000,
        responsesDeletedAt: null,
        responsesRetainUntil: null,
        responses: [],
    };
}

function closedResponses(count: number): AdminResponseItem[] {
    return Array.from({length: count}, (_, index) => ({
        responseId: responseId(100 + index),
        day: "2026-11-20",
        answers: {q1: index % 2 === 0 ? "o1" : "o2", q2: 4},
        environment: null,
    }));
}

/** 已关闭、逐份答卷还留着（留到 `responsesRetainUntil`）。 */
export function closedSurvey(now = Date.now()): FakeSurvey {
    return {
        id: CLOSED_ID,
        title: "主题与外观",
        intro: "",
        closesAt: utcSecond(now - 3 * DAY),
        audience: {},
        questions: smallQuestions(),
        state: "closed",
        revision: 5,
        ...published(now, 20),
        endedAt: new Date(now - 3 * DAY).toISOString(),
        responseCount: 5,
        maxResponses: 5000,
        responsesDeletedAt: null,
        responsesRetainUntil: new Date(now + 177 * DAY).toISOString(),
        responses: closedResponses(5),
    };
}

/** 已关闭、逐份答卷已按保留天数删除：汇总照旧（40 份），逐份答卷没有了。 */
export function purgedSurvey(now = Date.now()): FakeSurvey {
    return {
        ...closedSurvey(now),
        id: PURGED_ID,
        title: "导出格式的需求",
        endedAt: new Date(now - 200 * DAY).toISOString(),
        closesAt: utcSecond(now - 200 * DAY),
        ...published(now, 230),
        responseCount: 40,
        responsesDeletedAt: new Date(now - 20 * DAY).toISOString(),
        responsesRetainUntil: null,
        responses: [],
        tallies: {
            responseCount: 40,
            questions: [
                {id: "q1", answered: 40, counts: {o1: 25, o2: 10, o3: 3, o4: 2}},
                {id: "q2", answered: 40, counts: {"1": 2, "2": 3, "3": 5, "4": 20, "5": 10}},
            ],
        },
    };
}

/** 假接口缺省的问卷：已发布一份、草稿三份（可发布、空的、没写完的）、已关闭两份（一份答卷还在、一份已删除）。按创建时间倒序给出。 */
export function feedbackSurveys(now = Date.now()): FakeSurvey[] {
    const surveys = [blankSurvey(now), draftSurvey(now), invalidSurvey(now), publishedSurvey(now), closedSurvey(now), purgedSurvey(now)];
    return surveys.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 已发布且没结束的问卷有 5 份（加上缺省里的一份草稿，用来看“满 5 份”）。 */
export function fullQuotaSurveys(now = Date.now()): FakeSurvey[] {
    const letters = ["A", "B", "C", "D", "E"] as const;
    const active = letters.map((letter, index): FakeSurvey => ({
        ...publishedSurvey(now),
        id: `active-${letter.toLowerCase()}`,
        title: `进行中的问卷 ${letter}`,
        ...published(now, 10 + index),
        responseCount: 0,
        responses: [],
    }));
    return [draftSurvey(now), ...active, closedSurvey(now)].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
