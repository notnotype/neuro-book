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
