/**
 * 内置的进度条与次数点（docs/specs/canon/tags.md 输出 7）：用插件清单里的真实声明建表，按纯文字渲染核对描述，含越界与读不到。
 */

import {describe, expect, test} from "bun:test";

import {buildTagRegistry, renderBlockPlain, type Resolve} from "@notnotype/nb-canon";

import {BUILTIN_TAG_DECLARATIONS, PIPS_TAG, STAT_BAR_TAG} from "./tags";

const tags = buildTagRegistry(BUILTIN_TAG_DECLARATIONS.map(({id, declaration}) => ({plugin: "nbook.canon", declaration: {...declaration, id}})));
const plain = (source: string, values: Readonly<Record<string, unknown>>) => {
    const resolve: Resolve = (reference) => (reference.path in values ? {value: values[reference.path], label: reference.path.split(".").at(-1)!} : {value: null, unavailable: "没有这个字段"});
    const block = renderBlockPlain("b1", source, {resolve, entryName: () => null, isEntry: () => false, tags});
    return [block.text, block.problems];
};

describe("canon.tags 输出 7：内置的两个标签", () => {
    test("两条声明都登记、没有诊断", () => {
        expect([[...tags.byName.values()].map((tag) => tag.id).sort(), tags.diagnostics]).toEqual([[PIPS_TAG, STAT_BAR_TAG].sort(), []]);
    });

    test("进度条：写当前值，写了上限时接上限与百分比", () => {
        expect(plain('<StatBar of="panel.魔力" />', {"panel.魔力": 3110})).toEqual(["一条“魔力”进度条，3,110", []]);
        expect(plain('<StatBar of="panel.魔力" max="panel.魔力上限" />', {"panel.魔力": 3110, "panel.魔力上限": 12000})).toEqual(["一条“魔力”进度条，3,110/12,000（26%）", []]);
    });

    test("次数点：亮着的个数取整、限在 0 到总数之间；没写总数用 3", () => {
        const lit = (value: unknown, count?: number) => plain(`<Pips of="panel.行动点"${count === undefined ? "" : ` count="${String(count)}"`} />`, {"panel.行动点": value})[0];
        expect([lit(2), lit(5), lit(2.5), lit(-1), lit(7, 12)]).toEqual([
            "“行动点”一排 3 个圆点，亮着 2 个",
            "“行动点”一排 3 个圆点，亮着 3 个",
            "“行动点”一排 3 个圆点，亮着 2 个",
            "“行动点”一排 3 个圆点，亮着 0 个",
            "“行动点”一排 12 个圆点，亮着 7 个",
        ]);
    });

    test("读不到字段：纯文字报 unavailable（写手的简报整块扣下）", () => {
        expect(plain('<StatBar of="panel.没有" />', {})[1]).toEqual(["unavailable"]);
        expect(plain('<Pips of="panel.没有" />', {})[1]).toEqual(["unavailable"]);
    });
});
