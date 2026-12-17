import {afterEach, describe, expect, test} from "bun:test";
import {mkdtempSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {resolveAgentTempRoot} from "@notnotype/neuro-book-test-support/paths";

import {createCosmosMemoryService} from "./backend/memory";
import {createCosmosAgentRuntime} from "./backend/plugin";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = mkdtempSync(join(resolveAgentTempRoot(), "cosmos-agent-"));
    createdDirs.push(dir);
    return dir;
}

afterEach(() => {
    while (createdDirs.length > 0) {
        rmSync(createdDirs.pop()!, {recursive: true, force: true});
    }
});

describe("cosmos.agent", () => {
    test("memory/ 服务支持嵌套读写、列目录与乐观锁冲突，并严格拦截路径穿越与符号链接越界", async () => {
        const dir = createTempDir();
        const memory = await createCosmosMemoryService(dir);

        // 正常嵌套读写与列出目录
        const written = await memory.write("topics/ai-infra.md", "# AI Infra\n- Blackwell liquid cooling\n");
        expect(written.ok).toBe(true);
        if (!written.ok) return;

        const readBack = await memory.read("topics/ai-infra.md");
        expect(readBack.ok).toBe(true);
        if (!readBack.ok) return;
        expect(readBack.value.content).toContain("Blackwell liquid cooling");
        expect(readBack.value.hash).toBe(written.value.hash);

        const rootList = await memory.list();
        expect(rootList.ok).toBe(true);
        if (rootList.ok) {
            expect(rootList.value).toEqual([{path: "topics", kind: "directory"}]);
        }

        // 过期 expectedHash 必须返回 conflict
        const staleWrite = await memory.write("topics/ai-infra.md", "overwrite", {expectedHash: "deadbeef"});
        expect(staleWrite.ok).toBe(false);
        if (!staleWrite.ok) expect(staleWrite.code).toBe("conflict");

        // 路径穿越必须被拦截
        for (const badPath of ["../secret-master.key", "topics/../../etc/passwd", "a\\b.md"]) {
            const badRead = await memory.read(badPath);
            expect(badRead.ok).toBe(false);
            if (!badRead.ok) expect(badRead.code).toBe("invalid-address");
        }

        // 符号链接越界必须被 localFiles 以 outside-root 拦截
        const outsideFile = join(dir, "outside-secret.txt");
        writeFileSync(outsideFile, "TOP_SECRET", "utf8");
        symlinkSync(outsideFile, join(memory.rootDir, "escape-link.md"));

        const escapeRead = await memory.read("escape-link.md");
        expect(escapeRead.ok).toBe(false);
        if (!escapeRead.ok) expect(escapeRead.code).toBe("outside-root");

        const escapeWrite = await memory.write("escape-link.md", "tamper");
        expect(escapeWrite.ok).toBe(false);
        if (!escapeWrite.ok) expect(escapeWrite.code).toBe("outside-root");
    });

    test("createCosmosAgentRuntime 正确装配 nb-harness/kernel AgentHost 与 SessionTable 并可创建会话", async () => {
        const dir = createTempDir();
        const runtime = await createCosmosAgentRuntime({
            stateRoot: dir,
            modelPort: {
                resolve: () => ({ok: false, code: "no-model"}),
            },
            clock: systemClock,
            report: () => undefined,
        });

        try {
            expect(runtime.service.listProfiles()).toContain("cosmos.research");
            const created = await runtime.service.sessions.create({profile: "cosmos.research"});
            expect(created.ok).toBe(true);
            const sessions = await runtime.service.listSessions();
            expect(sessions.length).toBe(1);
            expect(sessions[0]?.profile).toBe("cosmos.research");
        } finally {
            await runtime.stop();
        }
    });
});
