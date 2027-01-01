/** 写前简报的取数（docs/specs/plot/author-ui.md 输出 25、plot/outline.md 输出 12）：作者没改过细纲时不传，由服务端现算、带注释。 */

import {expect, test} from "bun:test";
import {ref} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../author";
import {sampleLoop} from "../lab/loop-sample";
import {useChapterBrief} from "./chapter-loop";

function panel() {
    const sent: (string | undefined)[] = [];
    const client = {brief: (input: Parameters<NonNullable<PlotAuthorClient["brief"]>>[0]) => (sent.push(input.outline), sampleLoop("none").brief(input))} as unknown as PlotAuthorClient;
    const derived = ref("进门\n落座");
    const brief = useChapterBrief({reads: {version: ref(null)} as unknown as CanonReads, client, chapterId: ref("1"), derivedOutline: derived, nameOf: () => null});
    return {brief, derived, sent};
}

test("细纲框改了又改回原样：回到现算的那份，拼过的简报也不算过期", async () => {
    const {brief, derived, sent} = panel();
    await brief.generate();
    brief.setOutline("进门\n落座，不说话");
    expect(brief.outdated.value).toBe(true);
    await brief.generate();
    brief.setOutline("进门\n落座");
    await brief.generate();
    expect(sent).toEqual([undefined, "进门\n落座，不说话", undefined]);
    expect(brief.outdated.value).toBe(false);
    // 真的回到没改过：剧情再变，框里跟着变，仍不算作者给的。
    derived.value = "进门\n落座\n告辞";
    expect(brief.outline.value).toBe("进门\n落座\n告辞");
    await brief.generate();
    expect(sent.at(-1)).toBeUndefined();
});

test("改成别的、清空，都照作者的给", async () => {
    const {brief, sent} = panel();
    brief.setOutline("");
    await brief.generate();
    brief.setOutline("进门");
    await brief.generate();
    expect(sent).toEqual(["", "进门"]);
});

test("自己拼：没拼过、剧情变了各拼一次；没拼成、或拼出来就已经旧了，不来回重试", async () => {
    const version = ref<number | null>(1);
    let fails = false;
    let calls = 0;
    const client = {brief: (input: Parameters<NonNullable<PlotAuthorClient["brief"]>>[0]) => {
        calls += 1;
        return fails ? Promise.resolve({ok: false, failure: {code: "external-failed", detail: "断了"}}) : sampleLoop("none").brief(input);
    }} as unknown as PlotAuthorClient;
    const brief = useChapterBrief({reads: {version} as unknown as CanonReads, client, chapterId: ref("1"), derivedOutline: ref(""), nameOf: () => null});
    const settle = async (): Promise<void> => {
        brief.ensure();
        for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
        brief.ensure();
    };
    await settle();
    expect([calls, brief.outdated.value]).toEqual([1, false]);
    // 样本总说自己是第 1 版：剧情走到第 2 版，拼出来仍是旧的，也只试一次。
    version.value = 2;
    await settle();
    expect([calls, brief.outdated.value]).toEqual([2, true]);
    fails = true;
    version.value = 3;
    await settle();
    expect([calls, brief.failure.value?.code]).toEqual([3, "external-failed"]);
    fails = false;
    version.value = 4;
    await settle();
    expect([calls, brief.failure.value]).toEqual([4, null]);
});
