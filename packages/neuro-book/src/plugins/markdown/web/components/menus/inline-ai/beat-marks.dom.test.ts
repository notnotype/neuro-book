/** 拍标落在哪一段（docs/specs/workbench/inline-ai.md 输出 14）：真实语言读出的文档，断言找到的段与合并。 */
import {createMarkdownEditorExtensions} from "@notnotype/nb-markdown/editor";
import {schemeTargets} from "@notnotype/nb-markdown";
import {codecFor, defaultMarkdownLanguage} from "@notnotype/nb-markdown/language";
import {getSchema} from "@tiptap/core";
import {describe, expect, it} from "vitest";

import type {InlineBeat} from "nbook/plugins/inline-ai/shared/contracts";

import {beatMarks, orderLabel} from "./beat-marks";

const language = defaultMarkdownLanguage();
const schema = getSchema(createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: {targets: schemeTargets, fileIcon: () => null as never}}, commentMarkerLabel: null}));
const doc = codecFor(schema, language).read("# 雨夜\n\n他**掏出**一叠钱，拍在柜台上。\n\n> 她没接。\n").doc;
const beat = (order: number, quote: string | null): InlineBeat => ({id: `b${String(order)}`, order, text: "", detail: "", written: quote !== null, quote});

describe("拍标", () => {
    it("原句隔着格式也找得到；同一段的几拍合成一条，按先后；没写的、原句改没了的不标", () => {
        const marks = beatMarks(doc, [beat(1, "拍在柜台上"), beat(2, "她没接"), beat(3, "他掏出一叠钱"), beat(4, null), beat(5, "早就删掉的一句")]);
        expect(marks.map((mark) => [doc.nodeAt(mark.pos)!.textContent, mark.beats.map((item) => item.order)])).toEqual([["他掏出一叠钱，拍在柜台上。", [1, 3]], ["她没接。", [2]]]);
    });

    it("连着的序号写成一段", () => {
        expect(orderLabel([3, 4, 5, 8], "、")).toBe("3–5、8");
    });
});
