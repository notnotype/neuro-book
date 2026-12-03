/**
 * 本机参考实现跑一遍 `SessionFiles` 的合同（docs/specs/harness/host-kit.md）：kit 自己的测试把它当真实依赖用，所以它先要过合同。
 */

import {describe, expect, test} from "bun:test";
import {mkdir, rm, truncate, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {sessionFilesContract} from "../testing/index.js";
import {shown, shownText} from "./index.js";
import {localFiles} from "./local.js";

sessionFilesContract("本机参考实现", async () => {
    const root = await createTestTmpRoot("nb-harness-kit", "local-files");
    const work = join(root, "work");
    await mkdir(join(work, "home", "contract"), {recursive: true});
    await mkdir(join(work, "readonly"), {recursive: true});
    const {files, artifacts} = localFiles({
        roots: {work},
        aliases: {home: "work://home"},
        layout: {working: "home://", own: {roots: ["home://"], except: []}, autoWrites: ["home://"], confirmWrites: [], shellEnv: {}, searchExcludes: () => []},
        writeAccess: (address) => (address.startsWith("work://readonly") ? "denied" : "allowed"),
        artifacts: "work://artifacts",
        present: {global: "work://home", local: "home://"},
    });
    return {
        files,
        artifacts,
        writable: "work://home/contract",
        singular: "home://contract",
        writablePath: join(work, "home", "contract"),
        denied: "work://readonly/a.md",
        presented: {global: "work://home/contract/a.md", shown: "home://contract/a.md", outside: "work://readonly/a.md"},
        close: () => rm(root, {recursive: true, force: true}),
    };
});

describe("本机参考实现的 present", () => {
    test("host-kit.md 输出 14：选项里没给 present 时交回的对象也没有，地址与文字一律原样", () => {
        const {files} = localFiles({
            roots: {work: "/nonexistent"},
            aliases: {home: "work://home"},
            layout: {working: "home://", own: {roots: [], except: []}, autoWrites: [], confirmWrites: [], shellEnv: {}, searchExcludes: () => []},
            writeAccess: () => "allowed",
            artifacts: "work://artifacts",
        });
        expect(files.present).toBeUndefined();
        expect(shown(files, "work://home/a.md")).toBe("work://home/a.md");
        expect(shownText(files, "not-found: work://home/a.md 不存在；work://home")).toBe("not-found: work://home/a.md 不存在；work://home");
    });
});

describe("本机参考实现自己的上限", () => {
    test("输出 5：超过 32 MiB 的文件读为 too-large，不整份读进内存", async () => {
        const root = await createTestTmpRoot("nb-harness-kit", "local-files-limit");
        try {
            const work = join(root, "work");
            await mkdir(work, {recursive: true});
            // 延长成稀疏文件：不真的写 32 MiB。
            await writeFile(join(work, "big.bin"), "");
            await truncate(join(work, "big.bin"), 32 * 1024 * 1024 + 1);
            const {files} = localFiles({
                roots: {work},
                aliases: {},
                layout: {working: "work://", own: {roots: [], except: []}, autoWrites: [], confirmWrites: [], shellEnv: {}, searchExcludes: () => []},
                writeAccess: () => "allowed",
                artifacts: "work://artifacts",
            });
            expect(await files.read("work://big.bin")).toMatchObject({ok: false, code: "too-large"});
        } finally {
            await rm(root, {recursive: true, force: true});
        }
    });
});
