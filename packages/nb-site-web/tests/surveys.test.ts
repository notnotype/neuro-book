/**
 * 问卷各页的纯逻辑（`pages/admin/surveys/model.ts`、`issues.ts`）：编号、换题型、截止时刻的换算、邀请条件的读写、两份草稿是不是同一份、
 * 问题归到哪一格。
 * 保存队列要时钟，时钟模块的类型要窗口，它的用例在 `src/pages/admin/surveys/save-queue.dom.test.ts`。
 * 最后一组核对出题页右栏的预览与应用作答对话框的文案键没有走样。页面上的样子与请求在三页的组件测试里。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";

import type {Issue, Question} from "@notnotype/nb-site-feedback-contract/constants";

import adminZhCN from "../src/pages/admin/locales/zh-CN.json";
import {issueSlots, slotOf} from "../src/pages/admin/surveys/issues";
import {blankQuestion, changeKind, createIdCounter, isLocalTime, localParts, moveQuestion, sameContent, utcFromLocal, withAudience} from "../src/pages/admin/surveys/model";

const single = (id: string, options: readonly string[]): Question => ({id, kind: "single", prompt: id, required: true, options: options.map((option) => ({id: option, label: option}))});

describe("编号", () => {
    it("题与选项各取见过的最大号加一；选项的号在整份草稿里不重复；不认识写法的 id 不参与", () => {
        const ids = createIdCounter({questions: [single("q2", ["o1", "o4"]), single("custom", ["o9x", "o3"]), {id: "q7", kind: "text", prompt: "", required: false, maxLength: 10}]});
        expect([ids.next("q"), ids.next("o"), ids.next("o"), ids.next("q")]).toEqual(["q8", "o5", "o6", "q9"]);
    });

    it("发出过的号不再发：删掉号最大的题再加，新题也不拿回旧号", () => {
        const ids = createIdCounter({questions: [single("q1", ["o1", "o2"])]});
        const added = blankQuestion(ids);
        expect(added.id).toBe("q2");
        // 删掉 q2 不影响：计数只往上走。
        expect(blankQuestion(ids).id).toBe("q3");
    });

    it("新题是单选、两个空选项、必答；换题型留着 id、题干与必答，单选与多选之间留着选项", () => {
        const ids = createIdCounter({questions: []});
        const question = blankQuestion(ids);
        expect(question).toEqual({id: "q1", kind: "single", prompt: "", required: true, options: [{id: "o1", label: ""}, {id: "o2", label: ""}]});
        const multi = changeKind({...question, prompt: "题干"}, "multi", ids);
        expect(multi).toMatchObject({id: "q1", kind: "multi", prompt: "题干", required: true, options: [{id: "o1"}, {id: "o2"}]});
        const text = changeKind(multi, "text", ids);
        expect(text).toMatchObject({id: "q1", kind: "text", prompt: "题干"});
        expect(changeKind(text, "single", ids)).toMatchObject({options: [{id: "o3"}, {id: "o4"}]});
    });

    it("上移、下移只换位置，不改 id；到头了不动", () => {
        const questions = [single("q1", []), single("q2", []), single("q3", [])];
        expect(moveQuestion(questions, 1, -1).map((question) => question.id)).toEqual(["q2", "q1", "q3"]);
        expect(moveQuestion(questions, 2, 1).map((question) => question.id)).toEqual(["q1", "q2", "q3"]);
    });
});

describe("截止时刻", () => {
    it("本地的日期与时刻合成到秒的 UTC，再拆回来是同一个", () => {
        const utc = utcFromLocal("2026-12-31", "23:59");
        expect(utc).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/u);
        expect(localParts(utc!)).toEqual({day: "2026-12-31", time: "23:59"});
    });

    it("“时:分”的写法：24 小时制，小时可以一位；别的写法合不出时刻", () => {
        for (const time of ["0:00", "9:05", "23:59", " 07:30 "]) expect({time, ok: isLocalTime(time)}).toEqual({time, ok: true});
        for (const time of ["24:00", "12:60", "1230", "12:5", ""]) {
            expect({time, ok: isLocalTime(time)}).toEqual({time, ok: false});
            expect(utcFromLocal("2026-12-31", time)).toBeUndefined();
        }
    });
});

describe("邀请条件", () => {
    it("列表按取值表的先后存；空了去掉这个键（没有的键就是不限）", () => {
        let audience = withAudience({}, {key: "os", values: ["linux", "windows"]});
        expect(audience).toEqual({os: ["windows", "linux"]});
        audience = withAudience(audience, {key: "os", values: []});
        expect(audience).toEqual({});
    });

    it("版本两端都空了去掉 appVersion；天数没填去掉 minInstallDays；取值表以外的值留在后面", () => {
        let audience = withAudience({}, {key: "versionMin", value: " 0.16.0 "});
        expect(audience).toEqual({appVersion: {min: "0.16.0"}});
        audience = withAudience(audience, {key: "versionMin", value: ""});
        expect(audience).toEqual({});
        expect(withAudience({minInstallDays: 7}, {key: "minInstallDays", value: undefined})).toEqual({});
        expect(withAudience({}, {key: "channel", values: ["nightly", "stable"]})).toEqual({channel: ["stable", "nightly"]});
    });
});

describe("同一份草稿", () => {
    it("按值比、不看键的先后，详情里内容以外的项不算；差一个字、少一项、多一个选项都不是同一份", () => {
        const sent = {title: "标题", intro: "", closesAt: null, audience: {os: ["windows"]}, questions: [single("q1", ["o1"])]};
        const stored = {revision: 9, state: "draft", questions: [{options: [{label: "o1", id: "o1"}], required: true, prompt: "q1", kind: "single" as const, id: "q1"}], audience: {os: ["windows"]}, closesAt: null, intro: "", title: "标题"};
        expect(sameContent(sent, stored)).toBe(true);
        expect(sameContent(sent, {...sent, title: "标题 "})).toBe(false);
        expect(sameContent(sent, {...sent, audience: {}})).toBe(false);
        expect(sameContent(sent, {...sent, questions: [single("q1", ["o1", "o2"])]})).toBe(false);
    });
});

describe("问题归格", () => {
    it("标题、说明、截止各一格；邀请条件一格；每道题一格；题目列表本身与别的路径写在题目的表头", () => {
        expect(["title", "intro", "closesAt", "audience.os", "audience.appVersion.min", "questions.2.options.0.label", "questions.10", "questions", "id", ""].map(slotOf)).toEqual(
            ["title", "intro", "closesAt", "audience", "audience", "questions.2", "questions.10", "questions", "questions", "questions"],
        );
    });

    it("一格只留第一处问题；格数是页头“还有 n 处要改”的 n", () => {
        const issues: Issue[] = [
            {path: "questions.0.prompt", reason: "too_short"},
            {path: "closesAt", reason: "missing"},
            {path: "questions.0.options.1.label", reason: "too_short"},
        ];
        const slots = issueSlots(issues);
        expect([...slots.keys()]).toEqual(["questions.0", "closesAt"]);
        expect(slots.get("questions.0")).toEqual(issues[0]);
    });
});

describe("预览的文案键", () => {
    it("出题页右栏预览用的作答对话框文案，与应用里作答对话框的同名键一致；应用多出的只有预览画不到的那几类", () => {
        const appPath = fileURLToPath(new URL("../../neuro-book/src/plugins/feedback/locales/zh-CN.json", import.meta.url));
        const app = JSON.parse(readFileSync(appPath, "utf8")) as {dialog: Record<string, string>};
        const preview: Record<string, string> = adminZhCN.admin.surveys.preview.dialog;
        // 预览只画静态的作答与发送一步：校验提示、已选计数、提交之后的结果、放弃确认与重新作答都画不到。
        const NOT_PREVIEWED = ["missing", "tooLong", "badText", "required", "multiChosen", "over", "badChars", "rating", "separator", "finish", "retry", "discard", "result"];
        expect(Object.keys(preview).sort()).toEqual(Object.keys(app.dialog).filter((key) => !NOT_PREVIEWED.includes(key)).sort());
        for (const [key, value] of Object.entries(preview)) expect({key, value}).toEqual({key, value: app.dialog[key]});
    });
});
