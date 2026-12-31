/** 写前简报的取数（docs/specs/plot/author-ui.md 输出 25、plot/outline.md 输出 12）：作者没改过细纲时不传，由服务端现算、带注释。 */

import {expect, test} from "bun:test";
import {ref} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";

import type {BriefOutput, PlotAuthorClient} from "../author";
import {sampleLoop} from "../lab/loop-sample";
import {briefView, useChapterBrief} from "./chapter-loop";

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

test("几件秘密要守同一句：只在最后说一遍；不是每件都要守就说清是哪几件", () => {
    const view = (rules: ReadonlyArray<readonly string[]>) => briefView({
        text: "", hints: [], record: {omitted: []}, parts: [],
        common: [{key: "secrets", items: rules.map((more, index) => ({name: `秘密${String(index)}`, text: "", told: {kind: "secret", point: String(index), name: `秘密${String(index)}`, truth: `秘密${String(index)}`, knowing: [], more}}))}],
    } as unknown as BriefOutput, () => null).blocks[0]!.items.map((row) => (row.kind === "secret" ? [row.name, ...row.lines] : row.kind === "text" ? row.text : row.kind));
    expect(view([["别点破"], ["别点破", "只写到暗示"]])).toEqual([["秘密0"], ["秘密1", "只写到暗示"], "别点破"]);
    expect(view([["别点破"], ["别点破"], []])).toEqual([["秘密0"], ["秘密1"], ["秘密2"], "秘密0、秘密1：别点破"]);
});
