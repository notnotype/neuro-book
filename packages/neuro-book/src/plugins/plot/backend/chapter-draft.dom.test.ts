/**
 * 草稿与写作指示的读写（docs/specs/plot/author-ui.md 输出 36、plot/decisions.md 输入），经远程合同落到真实存储：各章互不影响、
 * 两个写入者不互相盖、重开项目后还在。
 */

import {rm} from "node:fs/promises";

import {afterEach, beforeEach, describe, expect, it} from "vitest";

import type {DelegatedRemoteAccess} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";

import {descriptor} from "../plugin";
import {createPlotAuthorClient} from "../web/author";
import type {PlotAuthorClient} from "../web/author";
import {plotProjectPlugin} from "./plugin";

let tmp: string;
let world: CanonNodeWorld | null = null;

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "chapter-draft");
});
afterEach(async () => {
    await world?.close();
    world = null;
    await rm(tmp, {recursive: true, force: true});
});

async function open(name: string): Promise<PlotAuthorClient> {
    world ??= await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    let remote: DelegatedRemoteAccess | null = null;
    const window = await world.window(name, [{id: "test.draft-user", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        remote = context.remote;
        return {};
    }}]}]);
    await waitUntil("世界打开", async () => (await window.canon.call("status", {})).ok, {timeoutMs: 10_000});
    return createPlotAuthorClient(() => remote!);
}

const EMPTY = {text: "", roles: [], target: null, sources: []};

describe("一章的草稿", () => {
    it("各章各一份，只改给了的几项；旧版本的写入被拒、什么都不写；重开项目以后还在", async () => {
        const client = await open("w1");
        expect(await client.draft!("read", {chapter: "1"})).toEqual({ok: true, value: {version: null, draft: EMPTY}});
        const first = await client.draft!("put", {chapter: "1", base: null, patch: {text: "星瑕先去买早饭，\n别说破他是谁"}});
        if (!first.ok) throw new Error(JSON.stringify(first));
        const source = {beat: "c1", quote: "先去买早饭", at: 2};
        const second = await client.draft!("put", {chapter: "1", base: first.value.version, patch: {roles: ["advance", "climax"], target: 2500, sources: [source]}});
        expect(second.ok).toBe(true);
        const kept = {text: "星瑕先去买早饭，\n别说破他是谁", roles: ["advance", "climax"], target: 2500, sources: [source]};
        expect(await client.draft!("read", {chapter: "1"})).toMatchObject({ok: true, value: {draft: kept}});
        expect(await client.draft!("read", {chapter: "2"})).toEqual({ok: true, value: {version: null, draft: EMPTY}});

        // 另一个窗口拿着旧版本写：被拒，原来的字还在。
        const other = await open("w2");
        expect(await other.draft!("put", {chapter: "1", base: first.value.version, patch: {text: "盖掉"}})).toMatchObject({ok: false, failure: {code: "draft-conflict"}});
        expect(await other.draft!("put", {chapter: "1", base: null, patch: {text: "盖掉"}})).toMatchObject({ok: false, failure: {code: "draft-conflict"}});
        expect(await other.draft!("read", {chapter: "1"})).toMatchObject({ok: true, value: {draft: kept}});

        await world!.close();
        world = null;
        const reopened = await open("w3");
        expect(await reopened.draft!("read", {chapter: "1"})).toMatchObject({ok: true, value: {draft: kept}});
    });

    it("草稿不进数据版本：存草稿不让依赖剧情数据的读取作废；写作指示改一项，别的项原样", async () => {
        const client = await open("w1");
        const none = await client.instructions!.get("1");
        if (!none.ok) throw new Error(JSON.stringify(none));
        expect(none.value.snapshot).toBeNull();
        await client.draft!("put", {chapter: "1", base: null, patch: {text: "随手记"}});
        expect(await client.instructions!.get("1")).toEqual(none);
        const input = async (): Promise<string> => {
            const read = await client.call("secrets", {});
            if (!read.ok) throw new Error(JSON.stringify(read));
            return read.value.inputDigest;
        };
        const before = await input();
        const draft = await client.draft!("read", {chapter: "1"});
        if (!draft.ok) throw new Error(JSON.stringify(draft));
        await client.draft!("put", {chapter: "1", base: draft.value.version, patch: {text: "随手记两句"}});
        expect(await input()).toBe(before);

        const written = await client.instructions!.put("1", {chapter: "1", version: "v1", tone: "冷", readerChange: "她认没认出来"}, none.value.dataVersion);
        if (!written.ok) throw new Error(JSON.stringify(written));
        const read = await client.instructions!.get("1");
        expect(read).toEqual({ok: true, value: {snapshot: {chapter: "1", version: "v1", tone: "冷", readerChange: "她认没认出来"}, dataVersion: written.value.dataVersion}});
        expect(await client.instructions!.get("2")).toMatchObject({ok: true, value: {snapshot: null}});
        expect(await client.instructions!.put("1", null, none.value.dataVersion)).toMatchObject({ok: false, failure: {code: "instructions-conflict"}});
    });
});
