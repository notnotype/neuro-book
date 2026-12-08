/**
 * 从上一版真实产出的状态根起步的迁移 0001（docs/specs/runtime/state-migrations.md 验收 1）：夹具在 `fixtures/<来源>/`，
 * 由 `scripts/state-fixtures/make.ts` 用旧版服务端真跑生成，再加上旧版独有的数据（改过的人设、记忆文件、`avatar-user.png/`
 * 目录残留；各夹具的 README 逐文件标明）。这里核对这些字节在新位置原样在、旧位置不在、残留已改名、再跑一遍不改一个字节。
 * 墓碑不被当成 bot、bot 服务照常读到迁移后的数据，由起真实 bots 插件的 `src/plugins/bots/bots.test.ts` 核对。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {cp, lstat, readdir, readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {migrateStateRoot} from "./runner";
import {filesUnder, FIXTURES, FIXTURE_SOURCES, RESIDUE, RESIDUE_MOVED} from "./testing/upgrade-fixtures";

const ID = "0001-bots-out-of-user";
let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-state-fixtures", "0001-fixtures");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

/** 把夹具放成一个新的状态根（`user/bots` 在旧位置），交回状态根与夹具里的文件。 */
async function stateRootFrom(source: string): Promise<{readonly stateRoot: string; readonly fixture: Map<string, Buffer>}> {
    sequence += 1;
    const stateRoot = join(tmp, `case-${String(sequence)}`, "state");
    await cp(join(FIXTURES, source, "user"), join(stateRoot, "user"), {recursive: true});
    return {stateRoot, fixture: await filesUnder(join(FIXTURES, source, "user", "bots"))};
}

/** 状态根下全部文件的内容（含账本与迁移日志）：比较两次之间有没有变。 */
async function everything(stateRoot: string): Promise<Record<string, string>> {
    const result: Record<string, string> = {};
    for (const [path, bytes] of await filesUnder(stateRoot)) result[path] = bytes.toString("base64");
    return result;
}

describe.each([...FIXTURE_SOURCES])("从夹具 %s 升级", (source) => {
    it("夹具含旧版独有的数据（改过的人设、记忆文件、目录残留）", async () => {
        const {fixture} = await stateRootFrom(source);
        expect(fixture.get("lyra/persona.md")?.toString("utf8")).toMatch(/legacy-persona-[0-9a-f-]{36}/u);
        expect(fixture.get("lyra/memory/legacy-note.md")?.toString("utf8")).toMatch(/legacy-memory-[0-9a-f-]{36}/u);
        expect([...fixture.keys()].filter((path) => path.startsWith(`lyra/${RESIDUE}/`))).toHaveLength(1);
        // 真跑产出的部分也在：创建凭据与头像。
        expect(fixture.has("lyra/.created.json")).toBe(true);
        expect([...fixture.keys()].some((path) => path.startsWith("lyra/avatar."))).toBe(true);
    });

    it("迁移之后 bots/ 下的每个文件与夹具逐字节相同，user/bots 不在，目录残留改名，账本记 applied", async () => {
        const {stateRoot, fixture} = await stateRootFrom(source);
        const outcome = await migrateStateRoot({stateRoot, version: "9.9.9", report: () => undefined});
        expect(outcome).toMatchObject({ok: true, applied: expect.arrayContaining([ID])});

        // 旧位置：user/bots 不在（user 目录本身可以在）。
        expect(await readdir(join(stateRoot, "user"))).not.toContain("bots");
        // 新位置的文件集合等于夹具的文件集合，只有残留目录改了名；每个文件的字节与夹具相同。
        const migrated = await filesUnder(join(stateRoot, "bots"));
        const expected = new Map([...fixture].map(([path, bytes]) => [path.replace(`lyra/${RESIDUE}/`, `lyra/${RESIDUE_MOVED}/`), bytes] as const));
        expect([...migrated.keys()]).toEqual([...expected.keys()]);
        for (const [path, bytes] of expected) expect(migrated.get(path)?.equals(bytes), path).toBe(true);
        await expect(lstat(join(stateRoot, "bots", "lyra", RESIDUE))).rejects.toMatchObject({code: "ENOENT"});

        const ledger = JSON.parse(await readFile(join(stateRoot, "state-migrations.json"), "utf8")) as {migrations: Array<{id: string; state: string}>};
        expect(ledger.migrations.map(({id, state}) => ({id, state}))).toEqual([{id: ID, state: "applied"}, {id: "0002-plugin-registry-origin", state: "applied"}]);
    });

    it("再跑一遍不改状态根里的一个字节（含账本与迁移日志）", async () => {
        const {stateRoot} = await stateRootFrom(source);
        expect(await migrateStateRoot({stateRoot, version: "9.9.9", report: () => undefined})).toMatchObject({ok: true});
        const once = await everything(stateRoot);
        const again = await migrateStateRoot({stateRoot, version: "9.9.9", report: () => undefined});
        expect(again).toMatchObject({ok: true, applied: []});
        expect(await everything(stateRoot)).toEqual(once);
    });
});

describe("夹具 pre-t27-master 含 bot 删除留下的墓碑", () => {
    it("墓碑目录里有删除标记，迁移后墓碑原样随容器搬到 bots/", async () => {
        const {stateRoot, fixture} = await stateRootFrom("pre-t27-master");
        const tombstones = [...new Set([...fixture.keys()].filter((path) => path.startsWith(".removed-")).map((path) => path.split("/")[0]!))];
        expect(tombstones).toHaveLength(1);
        expect(fixture.has(`${tombstones[0]!}/.removed.json`)).toBe(true);
        await migrateStateRoot({stateRoot, version: "9.9.9", report: () => undefined});
        const migrated = await filesUnder(join(stateRoot, "bots", tombstones[0]!));
        const original = await filesUnder(join(FIXTURES, "pre-t27-master", "user", "bots", tombstones[0]!));
        expect([...migrated.keys()]).toEqual([...original.keys()]);
    });
});
