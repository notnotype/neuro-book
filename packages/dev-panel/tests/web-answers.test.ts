import {describe, expect, test} from "bun:test";
import {
    activeQuestionsInOrder,
    answerText,
    buildAnswerSubmission,
    cancelEditDraftQuestion,
    clearDraftQuestion,
    editingValue,
    emptyAnswerDraft,
    evaluateAnswerDraft,
    formatSubmitLabel,
    groupQuestions,
    hasLeadingQuestionNumber,
    isBlankAnswer,
    isNewQuestion,
    isQuestionFilledInDraft,
    nextUnansweredQuestion,
    setDraftValue,
    startEditDraftQuestion,
    submittedValue,
} from "../src/web/host/answers.js";
import type {QuestionState, VersionQuestion} from "../src/web/host/types.js";

/** 产物页侧栏的分组（t15 阶段 4 第 1 批）：待答、已答、之前几版的题、已取代与撤回。 */
const question = (id: string, patch: Partial<VersionQuestion> = {}): VersionQuestion => ({id, type: "single", label: id, options: [{value: "a", label: "甲"}, {value: "b", label: "乙"}], required: true, recommend: [], origin: "markup", page: "index.html", about: null, since: 1, outcome: null, ...patch});
const answer = (value: unknown) => ({answerId: "x", value, artifactVersion: 1, submittedAt: "2026-10-14T00:00:00.000Z", comment: null});
const state = (q: VersionQuestion, name: QuestionState["state"], value?: unknown): QuestionState => ({question: q, state: name, answer: value === undefined ? null : answer(value), stale: null});

describe("产物页侧栏的分组", () => {
    test("v1 已答、v2 页面上没有的题进“之前几版的题”；ask 登记的题不在页面里照样待答；必答在前", () => {
        const groups = groupQuestions([
            state(question("old", {page: null}), "answered", "a"),
            state(question("optional", {required: false, since: 2}), "open"),
            state(question("asked", {origin: "ask", page: null, since: 2}), "open"),
            state(question("kept", {since: 2}), "answered", "b"),
            state(question("gone", {outcome: {kind: "superseded", in: 2, by: null}}), "superseded"),
        ]);
        const ids = (list: QuestionState[]) => list.map((entry) => entry.question.id);
        expect([ids(groups.pending), ids(groups.answered), ids(groups.earlier), ids(groups.closed)]).toEqual([["asked", "optional"], ["kept"], ["old"], ["gone"]]);
    });

    test("“新”只标最新一版第一次出现的题，第一版不标", () => {
        expect([isNewQuestion({since: 2}, 2), isNewQuestion({since: 1}, 2), isNewQuestion({since: 1}, 1)]).toEqual([true, false, false]);
    });

    test("答案的文字：选项名（含内置「其他」）、多选用顿号、确认题写同意与不同意", () => {
        const multi = question("m", {type: "multi"});
        expect([
            answerText(question("s"), "b"),
            answerText(question("s"), "__other__"),
            answerText(multi, ["a", "b"]),
            answerText(multi, ["a", "__other__"]),
            answerText(question("c", {type: "confirm", options: []}), false),
        ]).toEqual(["乙", "其他", "甲、乙", "甲、其他", "不同意"]);
    });
});

describe("改答的取值", () => {
    test("先答了多选，点“改答”时控件里是现在的答案，加一项后提交的是原选项加新项；只写说明不改取值时交现在的答案", () => {
        const multi = state(question("pick", {type: "multi"}), "answered", ["a"]);
        const values: Record<string, unknown> = {};
        const touched: Record<string, boolean> = {};
        // 提交成功后表单已清空，这道题在本地没有取值；开始改答时取现在的答案。
        expect(editingValue(multi, values, touched)).toEqual(["a"]);
        expect(submittedValue(multi, values, touched)).toEqual(["a"]);
        values.pick = [...(editingValue(multi, values, touched) as string[]), "b"];
        touched.pick = true;
        expect(submittedValue(multi, values, touched)).toEqual(["a", "b"]);
    });
});

describe("清空了的题回到没答（t19、t26）", () => {
    test("多选全取消、文字只剩空白、单选与确认清除选择都算清空；选了的、确认题选“不同意”不算", () => {
        const blank = [[], "", "  \n", undefined].map(isBlankAnswer);
        const filled = [["a"], "a", "__other__", false, true].map(isBlankAnswer);
        expect([blank, filled]).toEqual([[true, true, true, true], [false, false, false, false, false]]);
    });

    test("clearDraftQuestion 一次清空单题的取值、说明、页面标记与附在它上面的图，不影响别的题与备注", () => {
        let draft = setDraftValue(emptyAnswerDraft(), "a", "__other__", true);
        draft = setDraftValue(draft, "b", "x", false);
        const image = (uploadId: string, questionId: string | null) => ({uploadId, questionId, name: `${uploadId}.png`, mime: "image/png", size: 10, width: 4, height: 3});
        draft = {...draft, comments: {a: "自定义想法", b: "保留"}, commenting: {a: true, b: true}, note: "总备注", attachments: [image("a".repeat(32), "a"), image("b".repeat(32), "b"), image("c".repeat(32), null)]};
        const cleared = clearDraftQuestion(draft, "a");
        expect(cleared).toEqual({
            values: {b: "x"},
            touched: {b: true},
            comments: {b: "保留"},
            commenting: {b: true},
            editing: {},
            note: "总备注",
            fromPage: {},
            attachments: [image("b".repeat(32), "b"), image("c".repeat(32), null)],
            annotations: [],
        });
    });
});

describe("核对单与底条共享逻辑（t29 第 1 批）", () => {
    test("activeQuestionsInOrder 保留题表自然顺序并排除撤回、取代与之前几版的题", () => {
        const list = [
            state(question("q1", {required: false}), "open"),
            state(question("old", {page: null}), "answered", "a"),
            state(question("q2", {required: true}), "answered", "b"),
            state(question("gone", {outcome: {kind: "withdrawn", in: 2, reason: "explicit"}}), "withdrawn"),
            state(question("q3", {origin: "ask", page: null, required: false}), "open"),
        ];
        expect(activeQuestionsInOrder(list).map((entry) => entry.question.id)).toEqual(["q1", "q2", "q3"]);
    });

    test("nextUnansweredQuestion 按自然顺序找下一道未答题，到尾回绕，全答完返回 null", () => {
        const list = [
            state(question("q1", {required: false}), "open"),
            state(question("q2", {required: false}), "answered", "a"),
            state(question("q3", {origin: "ask", page: null, required: false}), "open"),
            state(question("q4", {required: false}), "open"),
        ];
        let draft = emptyAnswerDraft();
        expect(nextUnansweredQuestion(list, draft, null)?.question.id).toBe("q1");
        expect(nextUnansweredQuestion(list, draft, "q1")?.question.id).toBe("q3");
        expect(nextUnansweredQuestion(list, draft, "q3")?.question.id).toBe("q4");
        expect(nextUnansweredQuestion(list, draft, "q4")?.question.id).toBe("q1");

        draft = setDraftValue(draft, "q1", "a", true);
        expect(isQuestionFilledInDraft(list[0]!, draft)).toBe(true);
        expect(nextUnansweredQuestion(list, draft, "q4")?.question.id).toBe("q3");

        draft = setDraftValue(draft, "q3", "__other__", false);
        draft = setDraftValue(draft, "q4", "b", true);
        expect(nextUnansweredQuestion(list, draft, "q1")).toBeNull();
    });

    test("startEditDraftQuestion 与 cancelEditDraftQuestion 对称进出改答，未动过的已答题不进提交载荷", () => {
        const q1 = state(question("q1", {required: false}), "answered", "a");
        const q2 = state(question("q2", {required: false}), "answered", "b");
        const list = [q1, q2];
        let draft = emptyAnswerDraft();
        expect(evaluateAnswerDraft(list, draft, false).ready).toBe(false);

        draft = startEditDraftQuestion(draft, q1);
        draft = setDraftValue(draft, "q1", "__other__", false);
        draft = {...draft, comments: {...draft.comments, q1: "按我说的来"}};

        const eval1 = evaluateAnswerDraft(list, draft, false);
        expect(eval1.ready).toBe(true);
        expect(eval1.chosen.map((entry) => entry.question.id)).toEqual(["q1"]);
        expect(formatSubmitLabel(eval1, draft.note, 2)).toBe("提交 1 题");

        const payload = buildAnswerSubmission(list, draft);
        expect(payload.values).toEqual({q1: "__other__"});
        expect(payload.comments).toEqual({q1: "按我说的来"});

        const reverted = cancelEditDraftQuestion(draft, "q1");
        expect(evaluateAnswerDraft(list, reverted, false).chosen).toEqual([]);
        expect(reverted.editing).toEqual({});
    });

    test("必答题只写说明或只附图未选值时不算已填，“下一题”不跳过它；带非法草稿值的题也不算已填（S1）", () => {
        const req = state(question("r1", {required: true}), "open");
        const opt = state(question("o1", {required: false}), "open");
        const list = [req, opt];

        const commentOnly = {...emptyAnswerDraft(), comments: {r1: "先留个言"}};
        expect(isQuestionFilledInDraft(req, commentOnly)).toBe(false);
        expect(nextUnansweredQuestion(list, commentOnly, null)?.question.id).toBe("r1");

        const imageOnly = {...emptyAnswerDraft(), attachments: [{uploadId: "a".repeat(32), questionId: "r1", name: "a.png", mime: "image/png", size: 10, width: 4, height: 3}]};
        expect(isQuestionFilledInDraft(req, imageOnly)).toBe(false);
        expect(nextUnansweredQuestion(list, imageOnly, null)?.question.id).toBe("r1");

        // 选答题发新版删掉旧选项：草稿里留着无效旧值时不算已填。
        const staleOpt = setDraftValue(emptyAnswerDraft(), "o1", "deleted-opt", false);
        expect(isQuestionFilledInDraft(opt, staleOpt)).toBe(false);

        // 选答题未动取值但写了说明算已填。
        const optComment = {...emptyAnswerDraft(), comments: {o1: "只写说明"}};
        expect(isQuestionFilledInDraft(opt, optComment)).toBe(true);
    });

    test("已答多选/文字题带旧说明，进入改答后清空取值：报错禁止提交且绝不静默回交旧答案；未清空只改说明则照常提交（S4）", () => {
        const multi = state(question("m1", {type: "multi", required: false}), "answered", ["a"]);
        multi.answer!.comment = "旧说明";
        const text = state(question("t1", {type: "text", options: [], required: false}), "answered", "旧文字");
        text.answer!.comment = "旧备注";

        // 1. 只改说明不改取值：照常提交原值与新说明。
        const editCommentOnly = {...startEditDraftQuestion(emptyAnswerDraft(), multi), comments: {m1: "新说明"}};
        expect(evaluateAnswerDraft([multi], editCommentOnly, false).ready).toBe(true);
        expect(buildAnswerSubmission([multi], editCommentOnly)).toMatchObject({values: {m1: ["a"]}, comments: {m1: "新说明"}});

        // 2. 多选取消勾选全部选项：必须报错并禁用提交，且 buildAnswerSubmission 不回交旧值 ["a"]。
        const clearedMulti = setDraftValue(startEditDraftQuestion(emptyAnswerDraft(), multi), "m1", [], false);
        const multiEval = evaluateAnswerDraft([multi], clearedMulti, false);
        expect(multiEval.ready).toBe(false);
        expect(multiEval.problems.m1).toBeTruthy();
        expect(buildAnswerSubmission([multi], clearedMulti).values).not.toHaveProperty("m1");

        // 3. 文字题删空：同样报错并禁止提交，不回交 "旧文字"。
        const clearedText = setDraftValue(startEditDraftQuestion(emptyAnswerDraft(), text), "t1", "   ", false);
        const textEval = evaluateAnswerDraft([text], clearedText, false);
        expect(textEval.ready).toBe(false);
        expect(textEval.problems.t1).toBeTruthy();
        expect(buildAnswerSubmission([text], clearedText).values).not.toHaveProperty("t1");
    });

    test("R1：已答必答题与选答题点“写一句”或“附图片”进入改答、未重选选项也未清空原值时，仍算已填", () => {
        const reqAnswered = state(question("req-done", {required: true}), "answered", "a");
        const optAnswered = state(question("opt-done", {required: false}), "answered", "b");
        const list = [reqAnswered, optAnswered];

        // 模拟点“写一句”（尚未打字）或“附图片”：startEditDraftQuestion 把 editing 置 true，touched 仍为空。
        const editingReq = {...startEditDraftQuestion(emptyAnswerDraft(), reqAnswered), commenting: {"req-done": true}};
        expect(isQuestionFilledInDraft(reqAnswered, editingReq)).toBe(true);

        const editingReqWithComment = {...editingReq, comments: {"req-done": "补充说明"}};
        expect(isQuestionFilledInDraft(reqAnswered, editingReqWithComment)).toBe(true);

        const editingReqWithImage = {
            ...startEditDraftQuestion(emptyAnswerDraft(), reqAnswered),
            attachments: [{uploadId: "c".repeat(32), questionId: "req-done", name: "a.png", mime: "image/png", size: 10, width: 4, height: 3}],
        };
        expect(isQuestionFilledInDraft(reqAnswered, editingReqWithImage)).toBe(true);

        // 已答选答题点“写一句”尚未打字时同样不能闪成未答。
        const editingOpt = {...startEditDraftQuestion(emptyAnswerDraft(), optAnswered), commenting: {"opt-done": true}};
        expect(isQuestionFilledInDraft(optAnswered, editingOpt)).toBe(true);
        expect(nextUnansweredQuestion(list, editingReq, null)).toBeNull();
    });

    test("R3：前端 answers 工具遇合法题号 constructor 与不可转字符串的坏值时不命中原型链也不抛 TypeError", () => {
        const ctorQ = question("constructor", {required: true});
        const openCtor = state(ctorQ, "open");
        const empty = emptyAnswerDraft();

        // 空草稿下 constructor 不能因 Object.prototype.constructor 被误判已填或被选入提交。
        expect(isQuestionFilledInDraft(openCtor, empty)).toBe(false);
        expect(evaluateAnswerDraft([openCtor], empty, false).chosen).toEqual([]);
        expect(buildAnswerSubmission([openCtor], empty).values).toEqual({});

        // 正常作答 constructor 题可评估并打包提交。
        const filled = setDraftValue(empty, "constructor", "a", false);
        expect(isQuestionFilledInDraft(openCtor, filled)).toBe(true);
        expect(buildAnswerSubmission([openCtor], filled)).toMatchObject({values: {constructor: "a"}, comments: {}});

        // 已答 constructor 题进入改答时，不会把 Object.prototype.constructor 函数当成旧 comment。
        const answeredCtor = state(ctorQ, "answered", "a");
        const started = startEditDraftQuestion(empty, answeredCtor);
        expect(started.comments).toEqual({});

        // 不可转字符串的坏值 {toString: null, valueOf: null} 经 answerText 不抛 TypeError。
        const badVal = {toString: null, valueOf: null};
        expect(() => answerText(question("q1", {type: "single"}), badVal)).not.toThrow();
        expect(() => answerText(question("q2", {type: "confirm", options: []}), badVal)).not.toThrow();
        expect(() => answerText(question("q3", {type: "text", options: []}), badVal)).not.toThrow();
    });

    test("hasLeadingQuestionNumber：标题开头已有编号时不重复加题号，小数与数量词不误判（t29 第 2 批）", () => {
        for (const numbered of ["1. 选模型", "2、版式怎么选", "3) 颜色方案", "4）交互方式", "5: 细节", "Q1 选模型", "q2. 顶栏布局", "第 1 题 选模型", "第2题：按钮位置"]) {
            expect(hasLeadingQuestionNumber(numbered)).toBe(true);
        }
        for (const plain of ["选模型", "1.5 倍行距好不好", "2 个方案怎么选", "100% 宽度铺满", "390px 手机端布局"]) {
            expect(hasLeadingQuestionNumber(plain)).toBe(false);
        }
    });
});
