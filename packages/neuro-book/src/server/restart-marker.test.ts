/**
 * 重启标记（docs/specs/runtime/server-host.md）的读写：真实的状态根临时目录。认领之后才读的时序在 `restart.test.ts` 经真实服务端核对。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {restartMarkerPath, takeRestartMarker, writeRestartMarker} from "./restart-marker";

let tmp = "";
let counter = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-restart-marker", "restart-marker");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

async function stateRoot(): Promise<string> {
    counter += 1;
    const root = join(tmp, `state-${String(counter)}`);
    await mkdir(root, {recursive: true});
    return root;
}

describe("重启标记", () => {
    it("写下 runId 与写入时间；读到后删掉，再读没有", async () => {
        const root = await stateRoot();
        const reported: string[] = [];
        expect(await writeRestartMarker(root, "run-1", new Date("2026-12-08T10:00:00.000Z"), (event) => void reported.push(event))).toEqual({ok: true});
        expect(JSON.parse(await readFile(restartMarkerPath(root), "utf8"))).toEqual({runId: "run-1", writtenAt: "2026-12-08T10:00:00.000Z"});
        expect(reported).toEqual([]);

        expect(await takeRestartMarker(root)).toEqual({runId: "run-1", problem: null});
        expect(await readdir(join(root, "run"))).not.toContain("restart.json");
        expect(await takeRestartMarker(root)).toEqual({runId: null, problem: null});
    });

    it("再写一次覆盖旧的", async () => {
        const root = await stateRoot();
        await writeRestartMarker(root, "run-1", new Date(), () => undefined);
        await writeRestartMarker(root, "run-2", new Date(), () => undefined);
        expect((await takeRestartMarker(root)).runId).toBe("run-2");
    });

    it("读不出 runId 的标记（不是 JSON、不合形状）也删掉，交回原因", async () => {
        const root = await stateRoot();
        await mkdir(join(root, "run"), {recursive: true});
        for (const text of ["not json", JSON.stringify({runId: 3}), JSON.stringify({writtenAt: "x"})]) {
            await writeFile(restartMarkerPath(root), text);
            expect(await takeRestartMarker(root)).toEqual({runId: null, problem: expect.any(String)});
            expect(await readdir(join(root, "run"))).not.toContain("restart.json");
        }
    });

    it("run 目录建不出来（同名的是文件）：写失败交回原因，不抛错", async () => {
        const root = await stateRoot();
        await writeFile(join(root, "run"), "占着");
        const written = await writeRestartMarker(root, "run-1", new Date(), () => undefined);
        expect(written).toEqual({ok: false, detail: expect.any(String)});
        expect(await takeRestartMarker(root)).toEqual({runId: null, problem: null});
    });
});
