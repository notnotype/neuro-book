/**
 * `./constants` 入口不得在运行时导入 TypeBox（供前端轻量消费），并确保导出的值与主入口引用一致。
 */

import {describe, expect, it} from "bun:test";
import {readFileSync} from "node:fs";
import {join, resolve} from "node:path";

import * as constants from "./constants";
import * as contract from "./index";

const SOURCE = import.meta.dir;

function runtimeSpecifiers(text: string): string[] {
    return [...text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?\bfrom\s+"([^"]+)"/gmu)].map((match) => match[1]!);
}

function reach(entry: string): {readonly files: string[]; readonly external: string[]} {
    const files: string[] = [];
    const external = new Set<string>();
    const pending = [entry];
    while (pending.length > 0) {
        const file = pending.pop()!;
        if (files.includes(file)) continue;
        files.push(file);
        for (const specifier of runtimeSpecifiers(readFileSync(file, "utf8"))) {
            if (specifier.startsWith(".")) pending.push(`${resolve(SOURCE, specifier)}.ts`);
            else external.add(specifier);
        }
    }
    return {files: files.map((file) => file.slice(SOURCE.length + 1)).sort(), external: [...external]};
}

describe("nb-site-novels-contract ./constants 入口", () => {
    it("运行时导入图零 TypeBox 且不拉入 schema.ts", () => {
        const {files, external} = reach(join(SOURCE, "constants.ts"));
        expect(external).toEqual([]);
        expect(files).toEqual(["constants.ts"]);
    });

    it("反例：works.ts 经运行时导入会检出 typebox", () => {
        expect(reach(join(SOURCE, "works.ts")).external).toContain("typebox");
    });

    it("constants 导出的每个值与包根入口是同一个引用", () => {
        const entries = Object.entries(constants);
        expect(entries.length).toBeGreaterThan(0);
        for (const [name, value] of entries) {
            expect((contract as Record<string, unknown>)[name]).toBe(value);
        }
    });
});
