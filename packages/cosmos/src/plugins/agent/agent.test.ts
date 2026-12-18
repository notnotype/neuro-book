import {afterEach, describe, expect, test} from "bun:test";
import {rmSync, symlinkSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

import {makeCosmosTempDir} from "cosmos/server/testing/temp-dir";
import {startTestApp} from "cosmos/server/testing/test-app";

import {createCosmosMemoryService} from "./backend/memory";
import {createCosmosAgentRuntime} from "./backend/plugin";
import type {AgentModelConnectionView} from "./shared/contracts";

const createdDirs: string[] = [];

function createTempDir(): string {
    const dir = makeCosmosTempDir("cosmos-agent-");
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

    test("expectedHash 为 null 只在文件不存在时写；同时新建同一个文件只有一个成功，不互相覆盖", async () => {
        const memory = await createCosmosMemoryService(createTempDir());
        const contents = Array.from({length: 8}, (_, index) => `第 ${String(index)} 个写者\n`);

        const results = await Promise.all(contents.map((content) => memory.write("notes.md", content, {expectedHash: null})));

        const winners = contents.filter((_, index) => results[index]!.ok);
        expect(winners).toHaveLength(1);
        expect(results.filter((result) => !result.ok && result.code === "conflict")).toHaveLength(contents.length - 1);
        const stored = await memory.read("notes.md");
        expect(stored.ok && stored.value.content).toBe(winners[0]!);

        const again = await memory.write("notes.md", "覆盖", {expectedHash: null});
        expect(again.ok ? "ok" : again.code).toBe("conflict");

        // 同一基线的条件写同样只有一个成功
        const hash = stored.ok ? stored.value.hash : "";
        const updates = await Promise.all(["甲", "乙", "丙"].map((content) => memory.write("notes.md", content, {expectedHash: hash})));
        expect(updates.filter((result) => result.ok)).toHaveLength(1);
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

    test("模型连接 HTTP 路由支持读写与清除密钥，且密钥加密落盘永不回显明文", async () => {
        const app = await startTestApp();
        try {
            const initial = await app.api<AgentModelConnectionView>("cosmos.agent", "GET", "/model");
            expect(initial.status).toBe(200);
            expect(initial.body).toEqual({configured: false, baseUrl: null, modelId: null, keyless: false, hasKey: false});

            const secret = "sk-cosmos-live-secret-9876543210";
            const saved = await app.api<AgentModelConnectionView>("cosmos.agent", "PUT", "/model", {
                baseUrl: "https://api.example.test/v1",
                modelId: "deepseek-chat",
                apiKey: secret,
            });
            expect(saved.status).toBe(200);
            expect(saved.body).toEqual({
                configured: true,
                baseUrl: "https://api.example.test/v1",
                modelId: "deepseek-chat",
                keyless: false,
                hasKey: true,
            });
            expect(JSON.stringify(saved.body)).not.toContain(secret);
            expect(app.filesContaining(secret)).toEqual([]);

            const bad = await app.api<{error: {code: string}}>("cosmos.agent", "PUT", "/model", {
                baseUrl: "ftp://bad.example.test",
                modelId: "m1",
            });
            expect(bad.status).toBe(400);
            expect(bad.body.error.code).toBe("invalid-connection");

            const cleared = await app.api<AgentModelConnectionView>("cosmos.agent", "POST", "/model/clear-key");
            expect(cleared.status).toBe(200);
            expect(cleared.body.hasKey).toBe(false);
            expect(cleared.body.configured).toBe(true);
        } finally {
            await app.stop();
        }
    });
});
