import {afterEach, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {chmod, rename, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {locateRepository} from "../src/core/repo.js";
import {NowView} from "../src/server/now-view.js";
import {startPanelServer} from "../src/server/serve.js";
import {cleanupFixtures, createFixture, panelEnv} from "./git-fixture.js";

/**
 * `NowView` 只读 git 分支采样防抖回归单测（S2）：
 * 已有成功缓存快照后，单次偶发 git 读取失败容忍并保持 `available: true`（记内部日志）；
 * 连续第 2 次仍失败才置 `available: false`，同时完整保留上次的 `fetchedAt` 与分支 `tips`；
 * git 恢复后自动回到 `available: true` 并刷新 `fetchedAt`。
 */

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    await cleanupFixtures();
});

describe("NowView git 分支采样防抖（S2）", () => {
    test("已有快照时单次失败容忍保持 available:true，连续两次失败才降级为 available:false 并保留 fetchedAt 与 tips", async () => {
        const fixture = await createFixture("now-git-debounce");
        const wt = await fixture.addWorktree("w76-t17-branch", "me/w76-t17-branch");
        await fixture.commit("feat: 新增图谱分支提交", wt);

        const orca = join(fixture.root, "orca-stub");
        await writeFile(orca, "#!/bin/sh\nprintf '%s\\n' '{\"ok\":true,\"result\":{\"worktrees\":[]}}'\n");
        await chmod(orca, 0o755);

        let nowMs = Date.now();
        const logs: string[] = [];
        const env = {...panelEnv(fixture), ORCA_CLI_COMMAND: orca, PATH: "/usr/bin:/bin"};
        const server = await startPanelServer({
            context: await locateRepository(fixture.main),
            host: "127.0.0.1",
            port: 0,
            artifactPort: 0,
            herdr: null,
            token: randomBytes(32).toString("hex"),
            log: (m) => logs.push(m),
            env,
        });
        closers.push(() => server.stop());
        await server.warm();

        const nowView = new NowView(server.state, env, (m) => logs.push(m), () => nowMs);

        // 1) 首次采样成功
        const first = await nowView.view();
        expect(first.sources.git.available).toBe(true);
        expect(first.sources.git.error).toBeNull();
        const firstFetchedAt = first.sources.git.fetchedAt;
        expect(firstFetchedAt).not.toBeNull();
        expect(first.recentDelivered.some((item) => item.kind === "branch" && item.branch === "me/w76-t17-branch")).toBe(true);

        // 移走 .git/HEAD 制造真实的 git 读取失败（无需 mock）
        const headPath = join(fixture.main, ".git", "HEAD");
        const headBak = join(fixture.main, ".git", "HEAD.bak");
        await rename(headPath, headBak);

        try {
            // 2) 推进时钟越过 5s TTL：第 1 次失败应容忍防抖，保持 available: true 且保留上次 tips 与 fetchedAt
            nowMs += 6_000;
            const afterSingleFail = await nowView.view();
            expect(afterSingleFail.sources.git.available).toBe(true);
            expect(afterSingleFail.sources.git.error).toBeNull();
            expect(afterSingleFail.sources.git.fetchedAt).toBe(firstFetchedAt);
            expect(afterSingleFail.recentDelivered.some((item) => item.kind === "branch" && item.branch === "me/w76-t17-branch")).toBe(true);
            expect(logs.some((l) => l.includes("单次失败"))).toBe(true);

            // 3) 再推进 6s：连续第 2 次失败才降级为 available: false，但依然完整保留 fetchedAt 与 tips
            nowMs += 6_000;
            const afterDoubleFail = await nowView.view();
            expect(afterDoubleFail.sources.git.available).toBe(false);
            expect(afterDoubleFail.sources.git.error).toBe("git 读不出最近的分支");
            expect(afterDoubleFail.sources.git.fetchedAt).toBe(firstFetchedAt);
            expect(afterDoubleFail.recentDelivered.some((item) => item.kind === "branch" && item.branch === "me/w76-t17-branch")).toBe(true);
        } finally {
            await rename(headBak, headPath);
        }

        // 4) git 恢复后再推进 6s：自动恢复 available: true 并刷新 fetchedAt
        nowMs += 6_000;
        const recovered = await nowView.view();
        expect(recovered.sources.git.available).toBe(true);
        expect(recovered.sources.git.error).toBeNull();
        expect(recovered.sources.git.fetchedAt).not.toBe(firstFetchedAt);
    });
});
