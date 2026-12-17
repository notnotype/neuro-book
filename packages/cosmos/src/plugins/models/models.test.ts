import {afterEach, describe, expect, test} from "bun:test";
import {mkdtempSync, rmSync} from "node:fs";
import {join} from "node:path";

import {openCredentials} from "@notnotype/nb-harness/models";
import {createModelsCore} from "@notnotype/nb-models/core";
import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";

import {openFileSettingsStore} from "cosmos/plugins/settings/backend/store";

import {createCosmosModelsConfigStore, createFileIconStore, createFileSourceStore, loadInstallSecret} from "./backend/store";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = mkdtempSync(join(resolveAgentTempRoot(), "cosmos-models-"));
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        const dir = createdDirs.pop()!;
        rmSync(dir, {recursive: true, force: true});
    }
});

describe("cosmos.models", () => {
    test("离线装配 nb-models core 与 openCredentials，暴露内置五角色快照与 ModelPort", async () => {
        const dir = createTempDir();
        const settings = await openFileSettingsStore({filePath: join(dir, "settings.json")});
        const credentials = await openCredentials(join(dir, "agent", "credentials.db"));
        const secret = await loadInstallSecret(join(dir, "agent", "identity.key"));
        const core = createModelsCore({
            config: createCosmosModelsConfigStore(settings),
            credentials,
            env: {},
            catalogUrl: null,
            secret,
            icons: createFileIconStore(dir),
            sources: createFileSourceStore(dir),
            record: () => undefined,
        });

        try {
            await core.start();
            const snapshot = core.service.snapshot();
            const roleIds = snapshot.roles.map((role) => role.id);
            expect(roleIds).toEqual(expect.arrayContaining(["tiny", "fast", "main", "deep", "compaction"]));
            const port = core.service.port();
            expect(typeof port.resolve).toBe("function");
        } finally {
            await core.close();
            credentials.close();
        }
    });
});
