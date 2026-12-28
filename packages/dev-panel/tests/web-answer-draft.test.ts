import {describe, expect, test} from "bun:test";
import {effectScope, nextTick, type EffectScope} from "vue";
import {useAnswerDraft} from "../src/web/host/answer-draft.js";
import {emptyAnswerDraft} from "../src/web/host/answers.js";
import {readAnswerDraftSummary} from "../src/web/host/prefs.js";
import {useWebEnv} from "./web-env.js";

/**
 * 评审板的填写存在本机（t21）：产物页打开时读回上次没交的填写，改一处存一次；提交成功、自己关闭评审后清掉。
 * “重新打开页面”用新的 scope 再调一次 `useAnswerDraft`，与产物页按路径参数重建实例时一样。
 */
const scopes: EffectScope[] = [];
useWebEnv(() => {
    for (const scope of scopes.splice(0)) scope.stop();
});

function openPage(target: string): ReturnType<typeof useAnswerDraft> {
    const scope = effectScope();
    scopes.push(scope);
    return scope.run(() => useAnswerDraft(target))!;
}

const REVIEW = "w00022-dev-panel/t21-panel-answer-drafts/review";

describe("答复草稿", () => {
    test("填了选项、文字、说明、备注与贴的图，离开再回来都还在；另一块评审看不到", async () => {
        const page = openPage(REVIEW);
        const image = {uploadId: "d".repeat(32), questionId: "pick", name: "截图.png", mime: "image/png", size: 182, width: 4, height: 3, key: "upload-1"};
        const ann = {id: "ann-1", target: {page: null, selector: "#title", excerpt: "标题", tag: "h1", box: null, mark: null, markId: null}, note: "收短一点"};
        page.draft.value = {...page.draft.value, values: {pick: "b", words: "第二段太长"}, touched: {pick: true, words: true}};
        page.draft.value = {...page.draft.value, comments: {pick: "倾向乙"}, commenting: {pick: true}, note: "整体可以", attachments: [image], annotations: [ann]};
        await nextTick();

        expect(openPage(REVIEW).draft.value).toEqual({values: {pick: "b", words: "第二段太长"}, touched: {pick: true, words: true}, comments: {pick: "倾向乙"}, commenting: {pick: true}, editing: {}, note: "整体可以", fromPage: {}, attachments: [image], annotations: [ann]});
        expect(openPage("w00022-dev-panel/t21-panel-answer-drafts/other").draft.value).toEqual(emptyAnswerDraft());
    });

    test("提交成功或关闭评审后清掉：再打开是空的，存储里也不留这一项", async () => {
        const page = openPage(REVIEW);
        page.draft.value = {...page.draft.value, values: {words: "要改"}, touched: {words: true}};
        await nextTick();
        expect(localStorage.getItem(`nbdev-panel:answer-draft:${REVIEW}`)).not.toBeNull();

        page.clear();
        await nextTick();
        expect(localStorage.getItem(`nbdev-panel:answer-draft:${REVIEW}`)).toBeNull();
        expect(openPage(REVIEW).draft.value).toEqual(emptyAnswerDraft());
    });

    test("清空了的题、只展开了空说明框、备注只有空白：没有值得留的，不存", async () => {
        const page = openPage(REVIEW);
        page.draft.value = {...page.draft.value, values: {pick: undefined, words: "  "}, touched: {pick: false, words: false}, commenting: {pick: true}, note: " \n"};
        await nextTick();
        expect(localStorage.getItem(`nbdev-panel:answer-draft:${REVIEW}`)).toBeNull();
    });

    test("点了“改答”还没改的题也留着，回来仍是改答的样子", async () => {
        const page = openPage(REVIEW);
        page.draft.value = {...page.draft.value, values: {pick: ["a"]}, editing: {pick: true}};
        await nextTick();
        expect(openPage(REVIEW).draft.value.editing).toEqual({pick: true});
    });

    test("只有标注、没有答案与备注也保留草稿（t27）", async () => {
        const page = openPage(REVIEW);
        const ann = {id: "ann-only", target: {page: null, selector: "#x", excerpt: "按钮", tag: "button", box: null, mark: null, markId: null}, note: "换位置"};
        page.draft.value = {...page.draft.value, annotations: [ann]};
        await nextTick();
        expect(openPage(REVIEW).draft.value.annotations).toEqual([ann]);
    });

    test("t21 存下的草稿没有“页面里填的”标记、图与标注：照常读回，均补成空的", () => {
        localStorage.setItem(`nbdev-panel:answer-draft:${REVIEW}`, JSON.stringify({values: {words: "旧的"}, touched: {words: true}, comments: {}, commenting: {}, editing: {}, note: ""}));
        expect(openPage(REVIEW).draft.value).toEqual({...emptyAnswerDraft(), values: {words: "旧的"}, touched: {words: true}});
    });

    test("存坏了（不是 JSON、形状不对）按没有草稿处理，页面照常打开", () => {
        localStorage.setItem(`nbdev-panel:answer-draft:${REVIEW}`, "{坏的");
        expect(openPage(REVIEW).draft.value).toEqual(emptyAnswerDraft());
        localStorage.setItem(`nbdev-panel:answer-draft:${REVIEW}`, JSON.stringify({values: {}, touched: {pick: "yes"}, comments: {}, commenting: {}, editing: {}, note: ""}));
        expect(openPage(REVIEW).draft.value).toEqual(emptyAnswerDraft());
        // 图的 uploadId 不是暂存的 id 形状（被手改成路径）：整份不要，提交时不会拿它去引用。
        localStorage.setItem(`nbdev-panel:answer-draft:${REVIEW}`, JSON.stringify({values: {}, touched: {}, comments: {}, commenting: {}, editing: {}, note: "", attachments: [{uploadId: "../x", questionId: null, name: "a", mime: "image/png", size: 1, width: null, height: null}]}));
        expect(openPage(REVIEW).draft.value).toEqual(emptyAnswerDraft());
    });

    test("readAnswerDraftSummary 汇总未交题数、标注数与备注，无草稿返回 null（首页草稿提示）", async () => {
        expect(readAnswerDraftSummary(REVIEW)).toBeNull();
        const page = openPage(REVIEW);
        const ann = {id: "ann-1", target: {page: null, selector: "#title", excerpt: "标题", tag: "h1", box: null, mark: null, markId: null}, note: "收短一点"};
        page.draft.value = {
            ...page.draft.value,
            values: {q1: "a"},
            touched: {q1: true},
            comments: {q1: "理由", q2: "只写了说明"},
            note: "整份备注",
            annotations: [ann],
        };
        await nextTick();
        expect(readAnswerDraftSummary(REVIEW)).toEqual({
            questionCount: 2,
            annotationCount: 1,
            attachmentCount: 0,
            hasNote: true,
            totalChanges: 4,
        });
        page.clear();
        await nextTick();
        expect(readAnswerDraftSummary(REVIEW)).toBeNull();
    });

    test("页面卸载（如提交中切到另一块板）之后才调 clear()：仍然同步清掉 localStorage，避免残留草稿引发二次提交（M1）", async () => {
        const scope = effectScope();
        scopes.push(scope);
        const page = scope.run(() => useAnswerDraft(REVIEW))!;
        page.draft.value = {...page.draft.value, values: {q1: "a"}, touched: {q1: true}, note: "待提交"};
        await nextTick();
        expect(readAnswerDraftSummary(REVIEW)).toMatchObject({questionCount: 1, hasNote: true});

        // 模拟切板导致旧页面卸载，watcher 停止。
        scope.stop();
        // 随后挂在途中的提交成功，回调 clear()。
        page.clear();
        expect(localStorage.getItem(`nbdev-panel:answer-draft:${REVIEW}`)).toBeNull();
        expect(readAnswerDraftSummary(REVIEW)).toBeNull();
    });
});
