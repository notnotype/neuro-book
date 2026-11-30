/**
 * 格式规则（`./rules`）对着 Spec 的表逐条核对：protocol 的问卷格式、答卷表与边界与兼容，site.feedback 输入一节的草稿宽度。
 * 期望值照 Spec 手写，不从包里算。每条规则一格合格、一格不合格；三种口径各一组。
 */

import {describe, expect, it} from "bun:test";

import {
    answerIssues,
    choiceColumns,
    codePointLength,
    compareCoreVersions,
    coreVersion,
    draftContent,
    isUtcSecond,
    multiHint,
    responseIdentity,
    responseIssues,
    surveyIssues,
    type Issue,
    type MultiQuestion,
    type Question,
    type Survey,
} from "./rules";

const NOW = Date.parse("2026-12-01T00:00:00Z");
const DAY = 86_400_000;

/** 一份合格的问卷：四种题型各一道。 */
function survey(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id: "k3v9w2-winter",
        title: "2026 冬季写作体验调查",
        intro: "想了解你最近写得顺不顺。",
        closesAt: "2026-12-31T16:00:00Z",
        audience: {appVersion: {min: "0.16.0"}, os: ["windows", "macos"], minInstallDays: 7},
        questions: [
            {id: "genre", kind: "single", prompt: "你现在主要在写什么？", required: true, options: [{id: "long", label: "长篇"}, {id: "short", label: "短篇"}]},
            {id: "features", kind: "multi", prompt: "用得最多的？", required: true, maxChoices: 2, options: [{id: "editor", label: "编辑"}, {id: "agent", label: "Agent"}, {id: "canon", label: "设定"}]},
            {id: "overall", kind: "rating", prompt: "整体怎么样？", required: true, lowLabel: "很差", highLabel: "很好"},
            {id: "wish", kind: "text", prompt: "最希望改进哪一点？", required: false, maxLength: 500},
        ],
        ...overrides,
    };
}

function withQuestion(index: number, patch: Record<string, unknown>): Record<string, unknown> {
    const base = survey();
    const questions = [...(base.questions as Record<string, unknown>[])];
    questions[index] = {...questions[index], ...patch};
    return {...base, questions};
}

/** 只比路径与原因，忽略先后之外的东西。 */
function issues(list: Issue[]): string[] {
    return list.map((issue) => `${issue.path}:${issue.reason}`);
}

describe("问卷格式：三种口径都合格的样本", () => {
    it("合格的问卷在 publish 与 client 口径下都没有问题", () => {
        expect(issues(surveyIssues(survey(), "publish", NOW))).toEqual([]);
        expect(issues(surveyIssues(survey(), "client"))).toEqual([]);
    });

    it("去掉 id 的同一份内容在 draft 口径下合格", () => {
        const {id: _id, ...content} = survey();
        expect(issues(surveyIssues(content, "draft"))).toEqual([]);
    });
});

describe("问卷格式：字段规则（protocol 问卷格式表）", () => {
    const cases: [string, Record<string, unknown>, string[]][] = [
        ["id 的字符集只有小写字母、数字、-", survey({id: "Winter_1"}), ["id:pattern"]],
        ["id 至多 64 个字符", survey({id: "a".repeat(65)}), ["id:pattern"]],
        ["标题 80 个码点合格", survey({title: "字".repeat(80)}), []],
        ["标题 81 个码点超长", survey({title: "字".repeat(81)}), ["title:too_long"]],
        ["标题按码点数：40 个四字节字符算 40 个", survey({title: "𝄞".repeat(80)}), []],
        ["标题不能是空的", survey({title: ""}), ["title:too_short"]],
        ["说明可以是空的", survey({intro: ""}), []],
        ["说明至多 1000 个码点", survey({intro: "字".repeat(1001)}), ["intro:too_long"]],
        ["单独的代理码点不合格", survey({title: "a\uD800b"}), ["title:ill_formed"]],
        ["落单的高位代理在末尾不合格", survey({title: "ab\uD834"}), ["title:ill_formed"]],
        ["落单的低位代理在开头不合格", survey({title: "\uDD1Eab"}), ["title:ill_formed"]],
        ["低位在前、高位在后不成对，不合格", survey({title: "a\uDD1E\uD834b"}), ["title:ill_formed"]],
        ["成对的代理（一个四字节字符）合格", survey({title: "a\uD834\uDD1Eb"}), []],
        ["截止时刻不带小数秒", survey({closesAt: "2026-12-31T16:00:00.000Z"}), ["closesAt:pattern"]],
        ["截止时刻不收别的时区写法", survey({closesAt: "2026-12-31T16:00:00+08:00"}), ["closesAt:pattern"]],
        ["截止时刻要是真实存在的日子", survey({closesAt: "2026-02-30T00:00:00Z"}), ["closesAt:pattern"]],
        ["至少 1 道题", survey({questions: []}), ["questions:out_of_range"]],
        ["多余的键拒收", survey({extra: 1}), ["extra:unknown_field"]],
    ];
    for (const [name, value, expected] of cases) {
        it(name, () => expect(issues(surveyIssues(value, "publish", NOW))).toEqual(expected));
    }

    it("至多 20 道题", () => {
        const base = survey();
        const one = (base.questions as Record<string, unknown>[])[2]!;
        const questions = Array.from({length: 21}, (_, index) => ({...one, id: `q${index}`}));
        expect(issues(surveyIssues({...base, questions}, "publish", NOW))).toEqual(["questions:out_of_range"]);
        expect(issues(surveyIssues({...base, questions: questions.slice(0, 20)}, "publish", NOW))).toEqual([]);
    });
});

describe("问卷格式：题目（protocol 题目表）", () => {
    const cases: [string, Record<string, unknown>, string[]][] = [
        ["题 id 不重复", withQuestion(1, {id: "genre"}), ["questions.1.id:duplicate"]],
        ["题 id 的字符集", withQuestion(0, {id: "Genre"}), ["questions.0.id:pattern"]],
        ["题干至多 300 个码点", withQuestion(0, {prompt: "字".repeat(301)}), ["questions.0.prompt:too_long"]],
        ["required 是布尔", withQuestion(0, {required: "yes"}), ["questions.0.required:type"]],
        ["单选至少 2 个选项", withQuestion(0, {options: [{id: "a", label: "一"}]}), ["questions.0.options:out_of_range"]],
        ["选项 id 在同一题里不重复", withQuestion(0, {options: [{id: "a", label: "一"}, {id: "a", label: "二"}]}), ["questions.0.options.1.id:duplicate"]],
        ["选项文字至多 100 个码点", withQuestion(0, {options: [{id: "a", label: "字".repeat(101)}, {id: "b", label: "二"}]}), ["questions.0.options.0.label:too_long"]],
        ["多选的 maxChoices 不超过选项个数", withQuestion(1, {maxChoices: 4}), ["questions.1.maxChoices:out_of_range"]],
        ["多选的 maxChoices 至少 1", withQuestion(1, {maxChoices: 0}), ["questions.1.maxChoices:out_of_range"]],
        ["评分两端的说明至多 30 个码点", withQuestion(2, {lowLabel: "字".repeat(31)}), ["questions.2.lowLabel:too_long"]],
        ["评分两端的说明可以是空的", withQuestion(2, {lowLabel: "", highLabel: ""}), []],
        ["文字题的 maxLength 在 1 到 2000", withQuestion(3, {maxLength: 2001}), ["questions.3.maxLength:out_of_range"]],
        ["题型里多出的键拒收", withQuestion(2, {options: []}), ["questions.2.options:unknown_field"]],
        ["不认识的题型拒收", withQuestion(2, {kind: "ranking"}), ["questions.2.kind:pattern"]],
    ];
    for (const [name, value, expected] of cases) {
        it(name, () => expect(issues(surveyIssues(value, "publish", NOW))).toEqual(expected));
    }

    it("文字题的 maxLength 加起来至多 6000", () => {
        const base = survey();
        const text = (id: string, maxLength: number) => ({id, kind: "text", prompt: "说说看", required: false, maxLength});
        expect(issues(surveyIssues({...base, questions: [text("a", 2000), text("b", 2000), text("c", 2000)]}, "publish", NOW))).toEqual([]);
        expect(issues(surveyIssues({...base, questions: [text("a", 2000), text("b", 2000), text("c", 2000), text("d", 1)]}, "publish", NOW))).toEqual(["questions:text_budget"]);
    });
});

describe("问卷格式：邀请条件（protocol audience 表）", () => {
    const cases: [string, Record<string, unknown>, string[]][] = [
        ["版本写成三段", survey({audience: {appVersion: {min: "0.16"}}}), ["audience.appVersion.min:pattern"]],
        ["版本不带预发布后缀", survey({audience: {appVersion: {max: "0.19.0-canary.3"}}}), ["audience.appVersion.max:pattern"]],
        ["列表不能是空的", survey({audience: {os: []}}), ["audience.os:too_short"]],
        ["列表不重复", survey({audience: {os: ["linux", "linux"]}}), ["audience.os.1:duplicate"]],
        ["系统只有三个取值", survey({audience: {os: ["android"]}}), ["audience.os.0:pattern"]],
        ["安装天数至多 365", survey({audience: {minInstallDays: 366}}), ["audience.minInstallDays:out_of_range"]],
        ["不认识的条件拒收", survey({audience: {form: ["desktop"]}}), ["audience.form:unknown_field"]],
    ];
    for (const [name, value, expected] of cases) {
        it(name, () => expect(issues(surveyIssues(value, "publish", NOW))).toEqual(expected));
    }
});

describe("问卷格式：大小（protocol 问卷格式表之后一段）", () => {
    /**
     * 一份紧凑写出的字节数刚好为 `bytes` 的问卷：20 道单选、每题 10 个选项（选项文字起码一个字），再用汉字（每个 3 字节）把选项文字加长到差不多，
     * 余下的不到 3 字节与零头用说明里的 ASCII 补齐。
     */
    function sized(bytes: number): Record<string, unknown> {
        const encoder = new TextEncoder();
        const questions = Array.from({length: 20}, (_, index) => ({
            id: `q${index}`,
            kind: "single",
            prompt: "选",
            required: false,
            options: Array.from({length: 10}, (_, option) => ({id: `o${option}`, label: "字"})),
        }));
        const shell = survey({intro: "", questions});
        let remaining = bytes - encoder.encode(JSON.stringify(shell)).length;
        for (const question of questions) {
            for (const option of question.options) {
                const take = Math.min(99, Math.floor((remaining - 2) / 3));
                if (take <= 0) break;
                option.label += "字".repeat(take);
                remaining -= take * 3;
            }
        }
        return {...shell, intro: "a".repeat(remaining)};
    }

    it("紧凑写出刚好 64 KiB 合格，多 1 字节超出", () => {
        const exact = sized(64 * 1024);
        expect(new TextEncoder().encode(JSON.stringify(exact)).length).toBe(64 * 1024);
        expect(issues(surveyIssues(exact, "publish", NOW))).toEqual([]);
        const over = {...exact, intro: `${exact.intro as string}a`};
        expect(issues(surveyIssues(over, "publish", NOW))).toEqual([":too_large"]);
    });

    it("草稿没有 id：按最长的 id 算，带上 id 才越界的草稿也拒收", () => {
        const exact = sized(64 * 1024);
        const {id, ...content} = exact;
        // 原样带的 id 是 13 个字符，最长 64：多出 51 字节，草稿按最长的算就越界。
        expect((id as string).length).toBe(13);
        expect(issues(surveyIssues(content, "draft"))).toEqual([":too_large"]);
    });
});

describe("问卷格式：publish 口径的截止时刻（site.feedback 输入一节）", () => {
    const at = (time: number) => new Date(time).toISOString().replace(".000Z", "Z");

    it("要晚于发布时刻", () => {
        expect(issues(surveyIssues(survey({closesAt: at(NOW)}), "publish", NOW))).toEqual(["closesAt:out_of_range"]);
        expect(issues(surveyIssues(survey({closesAt: at(NOW + 1000)}), "publish", NOW))).toEqual([]);
    });

    it("至多在发布时刻之后 90 天", () => {
        expect(issues(surveyIssues(survey({closesAt: at(NOW + 90 * DAY)}), "publish", NOW))).toEqual([]);
        expect(issues(surveyIssues(survey({closesAt: at(NOW + 90 * DAY + 1000)}), "publish", NOW))).toEqual(["closesAt:out_of_range"]);
    });

    it("要有截止时刻", () => {
        expect(issues(surveyIssues(survey({closesAt: null}), "publish", NOW))).toEqual(["closesAt:missing"]);
    });

    it("client 口径不判截止时刻的范围（过没过期由应用按服务端时间另判）", () => {
        expect(issues(surveyIssues(survey({closesAt: "2020-01-01T00:00:00Z"}), "client"))).toEqual([]);
    });
});

describe("问卷格式：draft 口径只查上界（site.feedback 输入一节）", () => {
    it("空标题、空题干、空选项、少于 2 个选项、0 道题、没有截止时刻都存得下", () => {
        const content = {
            title: "",
            intro: "",
            closesAt: null,
            audience: {},
            questions: [{id: "q1", kind: "single", prompt: "", required: true, options: [{id: "o1", label: ""}]}],
        };
        expect(issues(surveyIssues(content, "draft"))).toEqual([]);
        expect(issues(surveyIssues({...content, questions: []}, "draft"))).toEqual([]);
    });

    it("键都可以省：空对象是一份空草稿", () => {
        expect(issues(surveyIssues({}, "draft"))).toEqual([]);
        expect(draftContent({})).toEqual({title: "", intro: "", closesAt: null, audience: {}, questions: []});
    });

    it("上界照查：超长、超过 20 道、重复的 id、多余的键", () => {
        const content = {
            title: "字".repeat(81),
            questions: [
                {id: "q1", kind: "text", prompt: "", required: true, maxLength: 1},
                {id: "q1", kind: "text", prompt: "", required: true, maxLength: 1},
            ],
            id: "x",
        };
        expect(issues(surveyIssues(content, "draft"))).toEqual(["id:unknown_field", "title:too_long", "questions.1.id:duplicate"]);
    });

    it("一次给出全部问题，不只第一处", () => {
        const content = {title: "字".repeat(81), intro: "字".repeat(1001)};
        expect(issues(surveyIssues(content, "draft"))).toEqual(["title:too_long", "intro:too_long"]);
    });
});

describe("问卷格式：client 口径（protocol 边界与兼容）", () => {
    it("多余的键忽略", () => {
        expect(issues(surveyIssues(survey({extra: 1}), "client"))).toEqual([]);
        expect(issues(surveyIssues(withQuestion(0, {hint: "新字段"}), "client"))).toEqual([]);
    });

    it("不认识的题型与邀请条件单独标出，应用据此跳过整份问卷", () => {
        expect(issues(surveyIssues(withQuestion(2, {kind: "ranking"}), "client"))).toEqual(["questions.2.kind:unknown_kind"]);
        expect(issues(surveyIssues(survey({audience: {milestone: "100k"}}), "client"))).toEqual(["audience.milestone:unknown_audience"]);
    });

    it("已知条件里不认识的取值不算问题（判合适时当作不匹配）", () => {
        expect(issues(surveyIssues(survey({audience: {locale: ["ja-JP"], os: ["android"]}}), "client"))).toEqual([]);
    });
});

describe("答案（protocol 题目表“答案的取值”）", () => {
    const [single, multi, rating, text] = survey().questions as Question[];
    const cases: [string, Question, unknown, string[]][] = [
        ["单选：一个选项的 id", single!, "long", []],
        ["单选：不是选项", single!, "other", ["answers.genre:not_option"]],
        ["多选：1 到 maxChoices 个", multi!, ["editor", "agent"], []],
        ["多选：超过 maxChoices", multi!, ["editor", "agent", "canon"], ["answers.features:out_of_range"]],
        ["多选：空数组", multi!, [], ["answers.features:out_of_range"]],
        ["多选：不重复", multi!, ["editor", "editor"], ["answers.features.1:duplicate"]],
        ["评分：1 到 5 的整数", rating!, 5, []],
        ["评分：越界", rating!, 6, ["answers.overall:out_of_range"]],
        ["评分：不是整数", rating!, 4.5, ["answers.overall:type"]],
        ["文字：换行与制表可以", text!, "第一行\n\t第二行", []],
        ["文字：别的控制字符不行", text!, "a\u0007b", ["answers.wish:bad_text"]],
        ["文字：去掉首尾空白后不能是空的", text!, "  \n ", ["answers.wish:bad_text"]],
        ["文字：按码点计 maxLength", text!, "𝄞".repeat(500), []],
        ["文字：超过 maxLength", text!, "字".repeat(501), ["answers.wish:too_long"]],
        ["文字：单独的代理码点", text!, "\uDC00", ["answers.wish:ill_formed"]],
    ];
    for (const [name, question, answer, expected] of cases) {
        it(name, () => expect(issues(answerIssues(question, answer))).toEqual(expected));
    }
});

describe("答卷（protocol 答卷表、输出 7、12）", () => {
    const published = survey() as unknown as Survey;
    const body = (overrides: Record<string, unknown> = {}) => ({
        surveyId: "k3v9w2-winter",
        responseId: "r".repeat(22),
        answers: {genre: "long", features: ["editor"], overall: 4},
        ...overrides,
    });
    const environment = {appVersion: "0.19.0-canary.3", channel: "canary", form: "desktop", os: "other", locale: "other"};

    it("合格的答卷，带不带环境都可以", () => {
        expect(issues(responseIssues(published, body()))).toEqual([]);
        expect(issues(responseIssues(published, body({environment})))).toEqual([]);
    });

    const cases: [string, unknown, string[]][] = [
        ["请求体不是对象", [], [":type"]],
        ["答卷编号至少 22 个字符", body({responseId: "r".repeat(21)}), ["responseId:pattern"]],
        ["答卷编号至多 64 个字符", body({responseId: "r".repeat(65)}), ["responseId:pattern"]],
        ["多余的键拒收", body({extra: 1}), ["extra:unknown_field"]],
        ["问卷编号与对着判的问卷不是同一份", body({surveyId: "other-survey"}), ["surveyId:pattern"]],
        ["答了问卷里没有的题", body({answers: {genre: "long", features: ["editor"], overall: 4, extra: "x"}}), ["answers.extra:not_a_question"]],
        ["必答题没答", body({answers: {genre: "long", overall: 4}}), ["answers.features:required"]],
        ["题 id 是原型上的名字也按没答处理", body({answers: {genre: "long", overall: 4, features: ["editor"], constructor: "x"}}), ["answers.constructor:not_a_question"]],
        ["环境五项都要有", body({environment: {...environment, locale: undefined}}), ["environment.locale:missing"]],
        ["环境的系统多一个 other", body({environment: {...environment, os: "android"}}), ["environment.os:pattern"]],
        ["环境的版本至多 32 个字符", body({environment: {...environment, appVersion: `1.0.0-${"a".repeat(27)}`}}), ["environment.appVersion:pattern"]],
        ["环境里多余的键拒收", body({environment: {...environment, device: "x"}}), ["environment.device:unknown_field"]],
    ];
    for (const [name, value, expected] of cases) {
        it(name, () => expect(issues(responseIssues(published, JSON.parse(JSON.stringify(value)) as unknown))).toEqual(expected));
    }

    it("编号的写法在查问卷之前单独判（输出 12）", () => {
        expect(responseIdentity(body())).toEqual({surveyId: "k3v9w2-winter", responseId: "r".repeat(22)});
        expect(responseIdentity(body({surveyId: "BAD"}))).toEqual({path: "surveyId", reason: "pattern"});
        expect(responseIdentity("x")).toEqual({path: "", reason: "type"});
    });
});

describe("工具函数", () => {
    it("码点长度：四字节字符算 1，组合重音各算 1", () => {
        expect(codePointLength("𝄞")).toBe(1);
        expect(codePointLength("é")).toBe(2);
    });

    it("UTC 到秒的时刻", () => {
        expect(isUtcSecond("2026-12-31T16:00:00Z")).toBe(true);
        expect(isUtcSecond("2026-13-01T00:00:00Z")).toBe(false);
    });

    it("版本只比前三段，预发布后缀去掉（protocol audience 表）", () => {
        expect(coreVersion("0.19.0-canary.3")).toEqual([0, 19, 0]);
        expect(coreVersion("0.19.0+build.7")).toEqual([0, 19, 0]);
        expect(coreVersion("0.19")).toBeNull();
        expect(compareCoreVersions([0, 19, 0], [0, 9, 9])).toBeGreaterThan(0);
        expect(compareCoreVersions([1, 0, 0], [1, 0, 0])).toBe(0);
    });

    it("选项排两列：至少 4 个且都不超过 8 个字", () => {
        const options = (labels: string[]) => labels.map((label, index) => ({id: `o${index}`, label}));
        expect(choiceColumns(options(["长篇小说", "短篇", "同人", "别的"]))).toBe(2);
        expect(choiceColumns(options(["长篇小说", "短篇", "同人"]))).toBe(1);
        expect(choiceColumns(options(["长篇小说", "短篇", "同人", "九个字的一个选项啊"]))).toBe(1);
    });

    it("多选的提示：没选时给上限，选了以后给已选几个", () => {
        const question = (survey().questions as Question[])[1] as MultiQuestion;
        expect(multiHint(question, 0)).toEqual({kind: "limit", max: 2});
        expect(multiHint(question, 1)).toEqual({kind: "chosen", chosen: 1, max: 2});
    });
});
