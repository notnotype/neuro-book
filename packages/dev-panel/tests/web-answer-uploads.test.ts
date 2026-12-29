import {describe, expect, test} from "bun:test";
import {effectScope, ref, type EffectScope} from "vue";
import {localImageProblem, useAnswerUploads} from "../src/web/host/answer-uploads.js";
import {chosenQuestions, emptyAnswerDraft, submittedAttachments, type AnswerDraft} from "../src/web/host/answers.js";
import {acceptPageAttachment} from "../src/web/host/artifact-bridge.js";
import type {QuestionState} from "../src/web/host/types.js";
import {imageBytes} from "./fixtures/images.js";
import {gate, until, useWebEnv} from "./web-env.js";

/**
 * 答复草稿里贴图（事项 #86）：贴的时候就暂存到面板，传好的进草稿，还在传与失败的只在 `jobs` 里；提交时按 uploadId 引用。
 * 服务端由 web-env 的假 fetch 扮演，回应的形状同 POST /api/answer-uploads。
 */
const scopes: EffectScope[] = [];
const web = useWebEnv(() => {
    for (const scope of scopes.splice(0)) scope.stop();
});

function setup(initial: AnswerDraft = emptyAnswerDraft()) {
    const draft = ref<AnswerDraft>(initial);
    const scope = effectScope();
    scopes.push(scope);
    return {draft, uploads: scope.run(() => useAnswerUploads(draft))!};
}

const png = (name = "截图.png") => new File([imageBytes("png")], name, {type: "image/png"});
let sequence = 0;
function uploadReply(name: string) {
    sequence += 1;
    return {data: {upload: {uploadId: sequence.toString(16).padStart(32, "0"), name, mime: "image/png", size: 104, width: 4, height: 3}, url: "/api/answer-uploads/x"}};
}

function question(id: string, state: "open" | "answered" = "open"): QuestionState {
    return {
        question: {id, type: "single", label: id, options: [{value: "a", label: "甲"}], required: false, recommend: [], since: 1, origin: "markup", page: "index.html", about: null, outcome: null} as unknown as QuestionState["question"],
        state, answer: state === "answered" ? {answerId: "x", value: "a", artifactVersion: 1, submittedAt: "2026-12-22T00:00:00.000Z", comment: null} : null, stale: null,
    };
}

describe("贴图上传", () => {
    test("贴的图传好后进草稿（记住附在哪道题、沿用格子的键），在传时只在 jobs 里", async () => {
        const hold = gate();
        web.env.respond((call) => (call.url === "/api/answer-uploads" && call.method === "POST" ? {...uploadReply("截图.png"), wait: hold.promise} : undefined));
        const {draft, uploads} = setup();
        const done = uploads.add("layout", [png()]);
        await until(() => uploads.jobs.value, (jobs) => jobs.length === 1, 1_000, "上传中的格子");
        expect(uploads.jobs.value[0]).toMatchObject({questionId: "layout", name: "截图.png", state: "uploading", error: null});
        expect(draft.value.attachments).toEqual([]);
        const key = uploads.jobs.value[0]!.key;
        hold.open();
        await done;
        expect(uploads.jobs.value).toEqual([]);
        expect(draft.value.attachments).toEqual([{uploadId: expect.stringMatching(/^[0-9a-f]{32}$/u), questionId: "layout", name: "截图.png", mime: "image/png", size: 104, width: 4, height: 3, key, seq: 1}]);
    });

    test("两张图乱序完成上传时草稿仍按分配序号排列；服务端拒收或取消上传中任务时同步清理文本里的 [图 N]", async () => {
        const hold1 = gate();
        const hold2 = gate();
        let calls = 0;
        web.env.respond((call) => {
            if (call.url !== "/api/answer-uploads" || call.method !== "POST") return undefined;
            calls += 1;
            if (calls === 1) return {...uploadReply("第一张.png"), wait: hold1.promise};
            if (calls === 2) return {...uploadReply("第二张.png"), wait: hold2.promise};
            if (calls === 3) return {status: 400, errors: [{code: "invalid_attachment", message: "坏图.png不是 PNG、JPEG、WebP 或 GIF 图片"}]};
            return {...uploadReply("取消图.png"), wait: gate().promise};
        });
        const {draft, uploads} = setup({...emptyAnswerDraft(), note: "先看 [图 1][图 2]"});
        const batch = uploads.add(null, [png("第一张.png"), png("第二张.png")], [1, 2]);
        await until(() => uploads.jobs.value.length, (count) => count === 2, 1_000, "两张上传中");
        expect(uploads.jobs.value.map((job) => job.seq)).toEqual([1, 2]);
        // 第 2 张先完成，第 1 张后完成：草稿仍按 seq 1、2 升序排列。
        hold2.open();
        await until(() => draft.value.attachments.length, (count) => count === 1, 1_000, "第二张完成");
        hold1.open();
        await batch;
        expect(draft.value.attachments.map((att) => [att.seq, att.name])).toEqual([[1, "第一张.png"], [2, "第二张.png"]]);

        // 服务端拒收第 3 张：自动清除文本里的 [图 3]，失败格子不再占用有效序号。
        draft.value = {...draft.value, note: `${draft.value.note} 再看 [图 3]`};
        await uploads.add(null, [png("坏图.png")], [3]);
        expect(draft.value.note).toBe("先看 [图 1][图 2] 再看");
        expect(uploads.jobs.value.at(-1)).toMatchObject({state: "failed", seq: null});

        // 取消正在上传的第 3 张：同步清除文本里的 [图 3]。
        draft.value = {...draft.value, note: `${draft.value.note} 还有 [图 3]`};
        void uploads.add(null, [png("取消图.png")], [3]);
        await until(() => uploads.jobs.value.some((job) => job.name === "取消图.png"), Boolean, 1_000, "第四张上传中");
        const inFlight = uploads.jobs.value.find((job) => job.name === "取消图.png")!;
        uploads.dismiss(inFlight.key);
        expect(draft.value.note).toBe("先看 [图 1][图 2] 再看 还有");
    });

    test("本地挡掉的（不是白名单图片、空文件、超过 10 MB、超过 20 张）不发请求，记成失败并写原因；服务端拒了也记成失败", async () => {
        web.env.respond((call) => (call.url === "/api/answer-uploads" ? {status: 400, errors: [{code: "invalid_attachment", message: "a.png不是 PNG、JPEG、WebP 或 GIF 图片"}]} : undefined));
        expect(localImageProblem({type: "image/svg+xml", size: 10})).toContain("不是 PNG");
        expect(localImageProblem({type: "image/png", size: 0})).toBe("是空文件");
        expect(localImageProblem({type: "image/png", size: 10 * 1024 * 1024 + 1})).toBe("超过 10 MB");
        expect(localImageProblem({type: "", size: 10})).toBeNull();

        const full = {...emptyAnswerDraft(), attachments: Array.from({length: 20}, (_, index) => ({uploadId: index.toString(16).padStart(32, "0"), questionId: null, name: "x", mime: "image/png", size: 1, width: null, height: null}))};
        const crowded = setup(full);
        await crowded.uploads.add(null, [png()]);
        expect(crowded.uploads.jobs.value.map((job) => [job.state, job.error])).toEqual([["failed", "一份答复最多 20 张图片"]]);

        const {draft, uploads} = setup();
        await uploads.add(null, [new File(["<svg/>"], "a.svg", {type: "image/svg+xml"}), png("a.png")]);
        expect(uploads.jobs.value.map((job) => [job.name, job.state, job.error])).toEqual([
            ["a.svg", "failed", "不是 PNG、JPEG、WebP 或 GIF 图片"],
            ["a.png", "failed", "a.png不是 PNG、JPEG、WebP 或 GIF 图片"],
        ]);
        expect(web.env.calls.filter((call) => call.url === "/api/answer-uploads")).toHaveLength(1);
        expect(draft.value.attachments).toEqual([]);
        uploads.dismiss(uploads.jobs.value[0]!.key);
        expect(uploads.jobs.value.map((job) => job.name)).toEqual(["a.png"]);
    });

    test("草稿清掉（提交成功、关闭评审）之后才回来的上传不写进新草稿", async () => {
        const hold = gate();
        web.env.respond((call) => (call.url === "/api/answer-uploads" ? {...uploadReply("晚到.png"), wait: hold.promise} : undefined));
        const {draft, uploads} = setup();
        const done = uploads.add(null, [png("晚到.png")]);
        await until(() => uploads.jobs.value.length, (count) => count === 1, 1_000, "上传中的格子");
        uploads.reset();
        draft.value = emptyAnswerDraft();
        hold.open();
        await done;
        expect([draft.value.attachments, uploads.jobs.value]).toEqual([[], []]);
    });
});

describe("提交时带哪些图", () => {
    test("只附了图的待答题也算这次会交的题；附在不交的题上的图不带，附在备注上的总带", () => {
        const image = (uploadId: string, questionId: string | null) => ({uploadId: uploadId.repeat(32), questionId, name: "x.png", mime: "image/png", size: 1, width: null, height: null});
        const draft: AnswerDraft = {...emptyAnswerDraft(), attachments: [image("a", "pending"), image("b", "answered"), image("c", null)]};
        const questions = [question("pending"), question("answered", "answered")];
        const chosen = chosenQuestions(questions, draft).map((state) => state.question.id);
        expect(chosen).toEqual(["pending"]);
        expect(submittedAttachments(draft, new Set(chosen))).toEqual([{uploadId: "a".repeat(32), questionId: "pending"}, {uploadId: "c".repeat(32), questionId: null}]);
        // 点了“改答”的已答题，附的图跟着交。
        const editing = {...draft, editing: {answered: true}};
        expect(chosenQuestions(questions, editing).map((state) => state.question.id)).toEqual(["pending", "answered"]);
    });
});

describe("评审板页面里贴的图", () => {
    const questions = [question("pending"), question("answered", "answered")];
    const data = imageBytes("png").buffer;

    test("附在待答的题或备注上、种类与大小合格的收下，交出要上传的文件", () => {
        const outcome = acceptPageAttachment({questions, disabledReason: null, id: "pending", name: "页面截图.png", mime: "image/png", data});
        if ("rejected" in outcome) throw new Error(outcome.rejected);
        expect([outcome.questionId, outcome.file.name, outcome.file.type, outcome.file.size]).toEqual(["pending", "页面截图.png", "image/png", imageBytes("png").byteLength]);
        const note = acceptPageAttachment({questions, disabledReason: null, id: null, name: "", mime: "", data});
        expect("rejected" in note ? note.rejected : [note.questionId, note.file.name]).toEqual([null, "页面里贴的图片"]);
    });

    test("只读时、附在已答或不存在的题上、不是图片、太大、数据不是 ArrayBuffer 都不收", () => {
        const reject = (change: Record<string, unknown>) => {
            const outcome = acceptPageAttachment({questions, disabledReason: null, id: "pending", name: "a.png", mime: "image/png", data, ...change});
            return "rejected" in outcome ? outcome.rejected : null;
        };
        expect(reject({disabledReason: "产物已关闭，不能再答"})).toContain("只读");
        expect(reject({id: "answered"})).toContain("不是这一版里待答的题");
        expect(reject({id: "ghost"})).toContain("不是这一版里待答的题");
        expect(reject({mime: "image/svg+xml"})).toContain("不收 image/svg+xml");
        expect(reject({data: new ArrayBuffer(10 * 1024 * 1024 + 1)})).toContain("超过 10 MB");
        expect(reject({data: new ArrayBuffer(0)})).toContain("空文件");
        expect(reject({data: "AAAA"})).toContain("不是 ArrayBuffer");
    });
});
