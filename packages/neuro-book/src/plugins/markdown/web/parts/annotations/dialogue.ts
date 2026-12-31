/**
 * 对话着色（docs/specs/workbench/prose-marks.md 的“对话”）：成对的引号连里面的字。认引号的规则和全书查找的“只在对话里”是同一份
 * （`nbook/plugins/search` 的 `parseParagraphQuotes`），一段一算：漏了半边引号，只有这一段后面的字不着色，染不到下一段。
 */

import {parseParagraphQuotes} from "nbook/plugins/search/shared/contracts";

import type {AnnotationProvider} from "../../contracts";

export function createDialogueProvider(options: {readonly straightQuotes: () => boolean; readonly enable: () => Promise<boolean>; readonly disable: () => Promise<boolean>; readonly onDidChange: (listener: () => void) => () => void}): AnnotationProvider {
    return {
        scan: async ({blocks}) => ({
            ok: true,
            value: blocks.flatMap(({key, text}) => parseParagraphQuotes(text, {straight: options.straightQuotes()}).inside.map(([from, to]) => ({block: key, from: from - 1, to: to + 1, tone: "speech" as const}))),
        }),
        enable: options.enable,
        disable: options.disable,
        onDidInvalidate: options.onDidChange,
    };
}
