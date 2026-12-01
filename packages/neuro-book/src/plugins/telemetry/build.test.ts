/**
 * 发行构建的标记（`backend/build.ts`，docs/specs/telemetry/client.md 的“发行构建”）：源码与不经 `pack-app` 的构建里是 false；
 * 用 `pack-app` 交给 `Bun.build` 的那份 `define` 真实打包之后是 true。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PRODUCTION_INGEST_ORIGIN, RELEASE_BUILD, RELEASE_BUILD_DEFINE} from "./backend/build";

const roots: string[] = [];
afterEach(async () => {
    for (const root of roots.splice(0)) await rm(root, {recursive: true, force: true});
});

/** 把 `build.ts` 打成一个文件（可选带 `define`），导入打出来的模块。 */
async function bundled(define: Readonly<Record<string, string>> | undefined): Promise<typeof import("./backend/build")> {
    const root = await createTestTmpRoot("neuro-book-telemetry", "release-build");
    roots.push(root);
    const built = await Bun.build({entrypoints: [join(import.meta.dir, "backend", "build.ts")], target: "bun", outdir: root, naming: "build.js", ...(define === undefined ? {} : {define: {...define}})});
    if (!built.success) throw new AggregateError(built.logs, "bundling build.ts failed");
    return (await import(join(root, "build.js"))) as typeof import("./backend/build");
}

describe("发行构建", () => {
    it("源码里不是发行构建；生产地址是官方站的写入口", () => {
        expect(RELEASE_BUILD).toBe(false);
        expect(PRODUCTION_INGEST_ORIGIN).toBe("https://telemetry.neurobook.net");
    });

    it("pack-app 的 define 打包之后是发行构建；不带 define 的打包不是", async () => {
        expect((await bundled(RELEASE_BUILD_DEFINE)).RELEASE_BUILD).toBe(true);
        expect((await bundled(undefined)).RELEASE_BUILD).toBe(false);
    });
});
