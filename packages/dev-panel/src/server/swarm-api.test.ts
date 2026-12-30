import {afterEach, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, readFile, symlink, writeFile} from "node:fs/promises";
import {join, resolve} from "node:path";
import {locateRepository} from "../core/repo.js";
import {createLoginTicket} from "./auth.js";
import {startPanelServer, type PanelServer} from "./serve.js";
import {candidateConfigRoots, listSwarmSummaries, summarizeSwarm, type SwarmSummary} from "./swarm-api.js";
import {cleanupFixtures, createFixture, git, panelEnv, workReadme, type Fixture} from "../../tests/git-fixture.js";

/**
 * 阶段 3B 后端 HTTP 集成测试：
 * 覆盖 GET /api/swarm/:workId/state、POST /api/swarm/:workId/command、GET /api/swarm/:workId/capture/:captureId，
 * 并在所有请求结束后断言主工作区 tracked tree 零脏写入。
 */

const REPO_ROOT = resolve(import.meta.dir, "../../../..");
const W76_SWARM_DIR = resolve(REPO_ROOT, ".agents/works/w00076-ui-fidelity-and-ux-overhaul/swarm");
const WORK_ID = "w00076-ui-fidelity-and-ux-overhaul";

// 合法 1x1 PNG 字节，用于验证截图通道返回真实图片字节
const TINY_PNG = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
);

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    await cleanupFixtures();
});

type SwarmTestPanel = {
    fixture: Fixture;
    server: PanelServer;
    isolatedDir: string;
    sliceDir: string;
    cookie: string;
    csrf: string;
    origin: string;
    get(path: string, headers?: Record<string, string>): Promise<Response>;
    post(path: string, body: unknown, headers?: Record<string, string>): Promise<Response>;
};

async function createSwarmPanel(name: string, options: {isolateToMain?: boolean} = {}): Promise<SwarmTestPanel> {
    const fixture = await createFixture(name);
    await fixture.write(`.agents/works/${WORK_ID}/README.md`, workReadme(WORK_ID, "status: active\n"));
    await fixture.write(".agents/works/w00001-plain/README.md", workReadme("w00001-plain", "status: active\n"));

    // 复制真实对账完毕的 w00076 配置包到测试主仓
    for (const file of ["topology.json", "budget-policy.json", "state.json"]) {
        const content = await readFile(resolve(W76_SWARM_DIR, file), "utf8");
        await fixture.write(`.agents/works/${WORK_ID}/swarm/${file}`, content);
    }
    await fixture.commit("seed w00076 swarm bundle");

    // 建一个隔离工作区与一个 S4-Workflow 切片工作区（模拟真实 2x 截图目录）
    const isolatedDir = await fixture.addWorktree("w76-swarm-integration", "integration/w76-swarm-overhaul");
    const sliceDir = await fixture.addWorktree("w76-swarm-s4-workflow", "swarm/w76/s4-workflow");
    const shotsDir = join(sliceDir, ".local", "agent", "works", WORK_ID, "tasks", "t09-fidelity-workflow-ui", "shots");
    await mkdir(shotsDir, {recursive: true});
    await writeFile(join(shotsDir, "writing-light.png"), TINY_PNG);
    await writeFile(join(shotsDir, "notes.txt"), "not an image");
    // 尝试放一个指向受控根外面的 symlink，验证会被拒绝
    const outsideSecret = join(fixture.root, "outside-secret.png");
    await writeFile(outsideSecret, TINY_PNG);
    await symlink(outsideSecret, join(shotsDir, "escaped-link.png"));

    const staticDir = join(fixture.root, "web");
    await mkdir(join(staticDir, "assets"), {recursive: true});
    await writeFile(join(staticDir, "index.html"), "<!doctype html><html><head><title>nbdev</title></head><body>ok</body></html>\n");

    const token = randomBytes(32).toString("hex");
    const baseEnv = panelEnv(fixture);
    const env: NodeJS.ProcessEnv = {
        ...baseEnv,
        NBDEV_SWARM_NO_QUOTA_PROBE: "1",
        ...(options.isolateToMain
            ? {NBDEV_SWARM_ISOLATED_ROOT: fixture.main}
            : {NBDEV_SWARM_CHECKOUT_MAP: JSON.stringify({[WORK_ID]: isolatedDir})}),
    };

    const server = await startPanelServer({
        context: await locateRepository(fixture.main),
        host: "127.0.0.1",
        port: 0,
        artifactPort: 0,
        herdr: null,
        token,
        log: () => undefined,
        env,
    });
    closers.push(() => server.stop());
    await server.setStatic(staticDir, {failed: null});
    await server.warm();

    const sessionId = server.auth.redeem(createLoginTicket(token))!;
    const cookie = `nbdev_panel_${server.port}=${sessionId}`;
    const indexRes = await fetch(`${server.url}/`, {headers: {Cookie: cookie}});
    const indexText = await indexRes.text();
    const csrfMatch = /<meta name="nbdev-csrf" content="([^"]+)"/u.exec(indexText);
    expect(csrfMatch).not.toBeNull();
    const csrf = csrfMatch![1]!;
    const origin = server.url;

    const get = (path: string, headers: Record<string, string> = {}) =>
        fetch(`${server.url}${path}`, {headers: {Cookie: cookie, ...headers}, redirect: "manual"});
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
        fetch(`${server.url}${path}`, {
            method: "POST",
            headers: {
                Cookie: cookie,
                Origin: origin,
                "X-Nbdev-Csrf": csrf,
                "Content-Type": "application/json",
                ...headers,
            },
            body: typeof body === "string" ? body : JSON.stringify(body),
            redirect: "manual",
        });

    return {fixture, server, isolatedDir, sliceDir, cookie, csrf, origin, get, post};
}

describe("Swarm 4400 HTTP API", () => {
    test("GET /api/swarm/:workId/state 待命只读回退、overview hasSwarm 标记、非法与未知 workId 拒绝", async () => {
        const panel = await createSwarmPanel("swarm-api-state");

        // 1) overview 与 work 详情暴露 hasSwarm 标记
        const ovRes = await panel.get("/api/overview");
        expect(ovRes.status).toBe(200);
        const ovBody = await ovRes.json() as {data: {works: Array<{workId: string; hasSwarm: boolean}>}};
        const w76 = ovBody.data.works.find((w) => w.workId === WORK_ID);
        const w01 = ovBody.data.works.find((w) => w.workId === "w00001-plain");
        expect(w76?.hasSwarm).toBe(true);
        expect(w01?.hasSwarm).toBe(false);

        // 2) 未初始化 SQLite 时回退只读待命配置，绝不创建 sqlite 文件，且暴露完整种子 changeRequestDetails（M6）
        const stateRes = await panel.get(`/api/swarm/${WORK_ID}/state`);
        expect(stateRes.status).toBe(200);
        const stateBody = await stateRes.json() as {
            ok: boolean;
            data: {
                source: string;
                isolatedWritable: boolean;
                artifactBase: string;
                snapshot: {swarmId: string; nodes: Array<{nodeId: string; visualEvidence?: {latestCaptures: Array<{captureId: string}>} | null}>};
                changeRequestDetails: Array<{requestId: string; kind: string; primitiveRequestDetail?: {requestingNodeId: string}}>;
                evidenceUrls: {captures: Record<string, string>; references: Record<string, {url: string | null}>};
            };
        };
        expect(stateBody.ok).toBe(true);
        expect(stateBody.data.source).toBe("standby-config");
        expect(stateBody.data.isolatedWritable).toBe(true);
        expect(stateBody.data.artifactBase).toContain(`:${panel.server.artifactPort}/a/`);
        expect(stateBody.data.snapshot.swarmId).toBe("w00076-ui-overhaul");
        expect(stateBody.data.changeRequestDetails.length).toBe(4);
        expect(stateBody.data.changeRequestDetails.every((c) => Boolean(c.primitiveRequestDetail?.requestingNodeId))).toBe(true);

        // 隔离区和主工作区都未产生 sqlite 文件
        const isoDb = join(panel.isolatedDir, ".local", "agent", "works", WORK_ID, "swarm", "swarm.sqlite");
        const mainDb = join(panel.fixture.main, ".local", "agent", "works", WORK_ID, "swarm", "swarm.sqlite");
        expect(existsSync(isoDb)).toBe(false);
        expect(existsSync(mainDb)).toBe(false);

        // 已登记的 S4-Workflow 截图出现在 captures 白名单，但 symlink 与非图片被忽略
        expect(stateBody.data.evidenceUrls.captures["s4-workflow--writing-light"]).toBe(
            `/api/swarm/${WORK_ID}/capture/s4-workflow--writing-light`,
        );
        expect(stateBody.data.evidenceUrls.captures["s4-workflow--escaped-link"]).toBeUndefined();
        expect(stateBody.data.evidenceUrls.captures["s4-workflow--notes"]).toBeUndefined();

        // 3) 非法 workId -> 400，未知 workId -> 404
        const badRes = await panel.get("/api/swarm/BAD_WORK_ID/state");
        expect(badRes.status).toBe(400);
        const missingRes = await panel.get("/api/swarm/w99999-missing/state");
        expect(missingRes.status).toBe(404);

        // 4) 主工作区 tracked tree 零脏写入
        expect((await git(panel.fixture.main, "status", "--porcelain")).trim()).toBe("");
    });

    test("POST /api/swarm/:workId/command 幂等 202、冲突 409、审批版本与摘要 409、安全与越界拒绝、切入 live-ledger", async () => {
        const panel = await createSwarmPanel("swarm-api-command");

        // 1) 合法 feedback：首次写命令自动在隔离区建 standby Run 并返回 202
        const cmdPayload = {
            commandId: "cmd-feedback-001",
            intent: "feedback",
            targetNodeId: "S4-Workflow",
            message: "首审优先看暗色时间线对比度",
        };
        const r1 = await panel.post(`/api/swarm/${WORK_ID}/command`, cmdPayload);
        expect(r1.status).toBe(202);
        const b1 = await r1.json() as {ok: boolean; data: {idempotentReplay: boolean; command: {commandId: string; status: string}}};
        expect(b1.ok).toBe(true);
        expect(b1.data.idempotentReplay).toBe(false);
        expect(b1.data.command.status).toBe("accepted");

        // 2) 同 commandId + 同载荷幂等重放仍返 202
        const rReplay = await panel.post(`/api/swarm/${WORK_ID}/command`, cmdPayload);
        expect(rReplay.status).toBe(202);
        const bReplay = await rReplay.json() as {data: {idempotentReplay: boolean}};
        expect(bReplay.data.idempotentReplay).toBe(true);

        // 3) 同 commandId + 不同载荷返 409
        const rConflict = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            ...cmdPayload,
            message: "篡改后的不同内容",
        });
        expect(rConflict.status).toBe(409);

        // 4) 此时 GET /state 切为 live-ledger 且严格只读：连续 GET 不自增 stateRevision、不覆写磁盘 state.json（MF-3）
        const liveRes = await panel.get(`/api/swarm/${WORK_ID}/state`);
        expect(liveRes.status).toBe(200);
        const liveBody = await liveRes.json() as {
            data: {
                source: string;
                snapshot: {
                    stateRevision: number;
                    ownerCommands: Array<{commandId: string; message: string}>;
                    changeRequests: Array<{requestId: string; baseTopologyRevision: number; payloadDigest: string}>;
                };
            };
        };
        expect(liveBody.data.source).toBe("live-ledger");
        expect(liveBody.data.snapshot.ownerCommands.some((c) => c.commandId === "cmd-feedback-001")).toBe(true);

        const stateFilePath = join(panel.isolatedDir, ".local", "agent", "works", WORK_ID, "swarm", "state.json");
        const stateDiskBefore = await readFile(stateFilePath, "utf8");
        const liveRes2 = await panel.get(`/api/swarm/${WORK_ID}/state`);
        expect(liveRes2.status).toBe(200);
        const liveBody2 = await liveRes2.json() as {data: {snapshot: {stateRevision: number}}};
        expect(liveBody2.data.snapshot.stateRevision).toBe(liveBody.data.snapshot.stateRevision);
        expect(await readFile(stateFilePath, "utf8")).toBe(stateDiskBefore);

        // 5) 审批变更请求（MF-5）：缺版本/摘要 -> 400；版本过期/摘要不匹配 -> 409；submitted 直接 approve -> 409；defer_change / reject_change 绑定正确 -> 202
        const cr = liveBody.data.snapshot.changeRequests.find((c) => c.requestId === "cr-0001-tabs-polish")!;
        expect(cr).toBeDefined();

        const rMissingBinding = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-approve-missing-binding",
            intent: "approve_change",
            changeRequestId: cr.requestId,
        });
        expect(rMissingBinding.status).toBe(400);

        const rStaleRev = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-approve-stale-rev",
            intent: "approve_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision - 1,
            payloadDigest: cr.payloadDigest,
        });
        expect(rStaleRev.status).toBe(409);

        const rStaleDigest = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-approve-stale-digest",
            intent: "approve_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision,
            payloadDigest: "sha256:0000000000000000000000000000000000000000000000000000000000000000",
        });
        expect(rStaleDigest.status).toBe(409);

        // submitted 态尚未完成 C-Audit 验重与系统试算，禁止直接 approve_change -> 409
        const rApproveSubmitted = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-approve-submitted",
            intent: "approve_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision,
            payloadDigest: cr.payloadDigest,
        });
        expect(rApproveSubmitted.status).toBe(409);

        // defer_change 过期版本返 409，版本+摘要一致返 202
        const rDeferStale = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-defer-stale",
            intent: "defer_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision + 1,
            payloadDigest: cr.payloadDigest,
        });
        expect(rDeferStale.status).toBe(409);

        const rDeferOk = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-defer-ok",
            intent: "defer_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision,
            payloadDigest: cr.payloadDigest,
        });
        expect(rDeferOk.status).toBe(202);

        const rRejectOk = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-reject-ok",
            intent: "reject_change",
            changeRequestId: cr.requestId,
            baseTopologyRevision: cr.baseTopologyRevision,
            payloadDigest: cr.payloadDigest,
        });
        expect(rRejectOk.status).toBe(202);

        // SF-6：ownerProposal.backwardCompatible 传字符串 "false" 必须返 400
        const rBadBool = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-bad-bool",
            intent: "inject_change",
            ownerProposal: {
                kind: "owner_core",
                title: "核心热插",
                description: "测试非布尔拒绝",
                backwardCompatible: "false",
            },
        });
        expect(rBadBool.status).toBe(400);

        // 6) 未知节点 -> 404
        const rUnknownNode = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-unknown-node",
            intent: "feedback",
            targetNodeId: "S99-NoSuchNode",
            message: "test",
        });
        expect(rUnknownNode.status).toBe(404);

        // 7) 严禁透传任意字段（session / cli / prompt / actor）-> 400
        const rExtraField = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-bad-field",
            intent: "feedback",
            message: "hi",
            sessionId: "orca_session_id:evil",
        });
        expect(rExtraField.status).toBe(400);

        // 8) 超大载荷 (> 32 KiB) -> 413
        const rOversize = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-oversize",
            intent: "feedback",
            message: "x".repeat(34 * 1024),
        });
        expect(rOversize.status).toBe(413);

        // 9) 跨源 Origin / 缺失 CSRF -> 403；未登录 -> 401
        const rBadOrigin = await panel.post(`/api/swarm/${WORK_ID}/command`, cmdPayload, {Origin: "http://evil.example:4400"});
        expect(rBadOrigin.status).toBe(403);
        const rBadCsrf = await panel.post(`/api/swarm/${WORK_ID}/command`, cmdPayload, {"X-Nbdev-Csrf": "wrong-token"});
        expect(rBadCsrf.status).toBe(403);
        const rNoAuth = await fetch(`${panel.server.url}/api/swarm/${WORK_ID}/command`, {
            method: "POST",
            headers: {Origin: panel.origin, "X-Nbdev-Csrf": panel.csrf, "Content-Type": "application/json"},
            body: JSON.stringify(cmdPayload),
        });
        expect(rNoAuth.status).toBe(401);

        // 10) 主工作区零 sqlite、零 git 脏改动
        const mainDb = join(panel.fixture.main, ".local", "agent", "works", WORK_ID, "swarm", "swarm.sqlite");
        expect(existsSync(mainDb)).toBe(false);
        expect((await git(panel.fixture.main, "status", "--porcelain")).trim()).toBe("");
    });

    test("GET /api/swarm/:workId/capture/:captureId 仅放行已登记白名单图片并拒绝穿越与逃逸", async () => {
        const panel = await createSwarmPanel("swarm-api-capture");

        // 1) 已登记真实 PNG 返 200 及原始字节
        const okRes = await panel.get(`/api/swarm/${WORK_ID}/capture/s4-workflow--writing-light`);
        expect(okRes.status).toBe(200);
        expect(okRes.headers.get("content-type")).toBe("image/png");
        expect(okRes.headers.get("cache-control")).toBe("no-store");
        const bytes = Buffer.from(await okRes.arrayBuffer());
        expect(bytes.equals(TINY_PNG)).toBe(true);

        // 2) 未登记 captureId / 被忽略的 symlink / 非图片文件 -> 404
        expect((await panel.get(`/api/swarm/${WORK_ID}/capture/not-registered`)).status).toBe(404);
        expect((await panel.get(`/api/swarm/${WORK_ID}/capture/s4-workflow--escaped-link`)).status).toBe(404);
        expect((await panel.get(`/api/swarm/${WORK_ID}/capture/s4-workflow--notes`)).status).toBe(404);

        // 3) 路径穿越段 -> 400 或 404
        const travRes = await panel.get(`/api/swarm/${WORK_ID}/capture/..%2f..%2fetc%2fpasswd`);
        expect([400, 404]).toContain(travRes.status);

        // 4) 主工作区 tracked tree 零脏写入
        expect((await git(panel.fixture.main, "status", "--porcelain")).trim()).toBe("");
    });

    test("隔离路径若指向主工作区会被硬拒绝，绝不往主区写账本", async () => {
        const fixture = await createFixture("swarm-api-main-guard");
        await fixture.write(`.agents/works/${WORK_ID}/README.md`, workReadme(WORK_ID, "status: active\n"));
        for (const file of ["topology.json", "budget-policy.json", "state.json"]) {
            const content = await readFile(resolve(W76_SWARM_DIR, file), "utf8");
            await fixture.write(`.agents/works/${WORK_ID}/swarm/${file}`, content);
        }
        await fixture.commit("seed");

        const staticDir = join(fixture.root, "web");
        await mkdir(staticDir, {recursive: true});
        await writeFile(join(staticDir, "index.html"), "<!doctype html><html><head></head><body>ok</body></html>\n");
        const token = randomBytes(32).toString("hex");
        const server = await startPanelServer({
            context: await locateRepository(fixture.main),
            host: "127.0.0.1",
            port: 0,
            artifactPort: 0,
            herdr: null,
            token,
            log: () => undefined,
            env: {
                ...panelEnv(fixture),
                NBDEV_SWARM_NO_QUOTA_PROBE: "1",
                NBDEV_SWARM_ISOLATED_ROOT: fixture.main,
            },
        });
        closers.push(() => server.stop());
        await server.setStatic(staticDir, {failed: null});
        await server.warm();

        const sessionId = server.auth.redeem(createLoginTicket(token))!;
        const cookie = `nbdev_panel_${server.port}=${sessionId}`;
        const indexText = await (await fetch(`${server.url}/`, {headers: {Cookie: cookie}})).text();
        const csrf = /<meta name="nbdev-csrf" content="([^"]+)"/u.exec(indexText)![1]!;

        // GET /state 仍安全回退只读待命视图且 isolatedWritable=false
        const stRes = await fetch(`${server.url}/api/swarm/${WORK_ID}/state`, {headers: {Cookie: cookie}});
        expect(stRes.status).toBe(200);
        const stBody = await stRes.json() as {data: {source: string; isolatedWritable: boolean}};
        expect(stBody.data.source).toBe("standby-config");
        expect(stBody.data.isolatedWritable).toBe(false);

        // POST /command 拒绝写主工作区 -> 409
        const cmdRes = await fetch(`${server.url}/api/swarm/${WORK_ID}/command`, {
            method: "POST",
            headers: {
                Cookie: cookie,
                Origin: server.url,
                "X-Nbdev-Csrf": csrf,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({commandId: "cmd-guard-1", intent: "feedback", message: "try main"}),
        });
        expect(cmdRes.status).toBe(409);
        expect(existsSync(join(fixture.main, ".local", "agent", "works", WORK_ID, "swarm", "swarm.sqlite"))).toBe(false);
        expect((await git(fixture.main, "status", "--porcelain")).trim()).toBe("");
    });

    test("M5：扫描切片目录截图时解析 PNG / WebP / JPEG 真实文件头宽高，按 width < height 判定 mobile/desktop，损坏头回退 1440×900", async () => {
        const panel = await createSwarmPanel("swarm-api-image-dims");
        const shotsDir = join(panel.sliceDir, ".local", "agent", "works", WORK_ID, "tasks", "t09-fidelity-workflow-ui", "shots");

        // 1) 构造 744x2232 竖条 PNG IHDR（模拟 S1 real-lore-light.png）与 2912x1784 横屏 PNG IHDR（模拟 real-scene-light.png）
        const makePngHeader = (w: number, h: number): Buffer => {
            const buf = Buffer.alloc(33);
            Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
            buf.writeUInt32BE(13, 8);
            buf.write("IHDR", 12, "ascii");
            buf.writeUInt32BE(w, 16);
            buf.writeUInt32BE(h, 20);
            buf[24] = 8;
            buf[25] = 2;
            return buf;
        };
        // 2) 构造 1600x1000 WebP VP8X 头
        const makeWebpVp8xHeader = (w: number, h: number): Buffer => {
            const buf = Buffer.alloc(30);
            buf.write("RIFF", 0, "ascii");
            buf.writeUInt32LE(22, 4);
            buf.write("WEBP", 8, "ascii");
            buf.write("VP8X", 12, "ascii");
            buf.writeUInt32LE(10, 16);
            const wm1 = w - 1;
            const hm1 = h - 1;
            buf[24] = wm1 & 0xff;
            buf[25] = (wm1 >> 8) & 0xff;
            buf[26] = (wm1 >> 16) & 0xff;
            buf[27] = hm1 & 0xff;
            buf[28] = (hm1 >> 8) & 0xff;
            buf[29] = (hm1 >> 16) & 0xff;
            return buf;
        };
        // 3) 构造 780x1688 竖屏 JPEG SOF0 头
        const makeJpegSof0Header = (w: number, h: number): Buffer => {
            const buf = Buffer.alloc(20);
            buf[0] = 0xff;
            buf[1] = 0xd8;
            buf[2] = 0xff;
            buf[3] = 0xc0; // SOF0
            buf.writeUInt16BE(11, 4);
            buf[6] = 8;
            buf.writeUInt16BE(h, 7);
            buf.writeUInt16BE(w, 9);
            return buf;
        };

        await writeFile(join(shotsDir, "real-lore-light.png"), makePngHeader(744, 2232));
        await writeFile(join(shotsDir, "real-scene-light.png"), makePngHeader(2912, 1784));
        await writeFile(join(shotsDir, "design-board.webp"), makeWebpVp8xHeader(1600, 1000));
        await writeFile(join(shotsDir, "real-sheet-dark.jpg"), makeJpegSof0Header(780, 1688));
        await writeFile(join(shotsDir, "corrupt-header.png"), Buffer.from("not-valid-header"));

        // 等待超过 3s 扫描缓存或建新请求（createSwarmPanel 尚未请求 /state，因此首次请求直接命中最新磁盘）
        const res = await panel.get(`/api/swarm/${WORK_ID}/state`);
        expect(res.status).toBe(200);
        const body = await res.json() as {
            data: {
                snapshot: {
                    nodes: Array<{
                        nodeId: string;
                        visualEvidence: {
                            latestCaptures: Array<{captureId: string; width: number; height: number; viewport: string}>;
                        } | null;
                    }>;
                };
            };
        };
        const s4 = body.data.snapshot.nodes.find((n) => n.nodeId === "S4-Workflow");
        const caps = new Map((s4?.visualEvidence?.latestCaptures ?? []).map((c) => [c.captureId, c]));

        expect(caps.get("s4-workflow--real-lore-light")).toMatchObject({width: 744, height: 2232, viewport: "mobile"});
        expect(caps.get("s4-workflow--real-scene-light")).toMatchObject({width: 2912, height: 1784, viewport: "desktop"});
        expect(caps.get("s4-workflow--design-board")).toMatchObject({width: 1600, height: 1000, viewport: "desktop"});
        expect(caps.get("s4-workflow--real-sheet-dark")).toMatchObject({width: 780, height: 1688, viewport: "mobile"});
        expect(caps.get("s4-workflow--corrupt-header")).toMatchObject({width: 1440, height: 900, viewport: "desktop"});
    });

    test("蜂群配置 JSON 合法但形状不对时跳过那一个蜂群，列表、首页、搜索照常返回 200", async () => {
        const panel = await createSwarmPanel("swarm-api-bad-shape");
        const topology = JSON.parse(await readFile(resolve(W76_SWARM_DIR, "topology.json"), "utf8")) as Record<string, unknown>;
        const policy = await readFile(resolve(W76_SWARM_DIR, "budget-policy.json"), "utf8");
        const seed = async (workId: string, files: Record<string, string>) => {
            await panel.fixture.write(`.agents/works/${workId}/README.md`, workReadme(workId, "status: active\n"));
            for (const [name, text] of Object.entries(files)) await panel.fixture.write(`.agents/works/${workId}/swarm/${name}`, text);
        };
        const topologyFor = (workId: string, title?: string) => JSON.stringify({
            ...topology,
            swarmId: `${workId}-swarm`,
            title,
            workRef: {...(topology.workRef as Record<string, unknown>), workId},
        });
        await seed("w00081-empty-objects", {"topology.json": "{}", "budget-policy.json": "{}"});
        await seed("w00082-partial-state", {
            "topology.json": topologyFor("w00082-partial-state", "半成品状态"),
            "budget-policy.json": policy,
            "state.json": JSON.stringify({lifecyclePhase: "standby"}),
        });
        await seed("w00083-no-title", {"topology.json": topologyFor("w00083-no-title"), "budget-policy.json": policy});
        await panel.fixture.commit("seed malformed swarms");
        await panel.server.state.records.run();

        const listRes = await panel.get("/api/swarms");
        expect(listRes.status).toBe(200);
        const swarms = (await listRes.json() as {data: {swarms: SwarmSummary[]}}).data.swarms;
        expect(swarms.map((s) => s.workId).sort()).toEqual([WORK_ID, "w00083-no-title"]);
        expect(swarms.find((s) => s.workId === "w00083-no-title")!.title).toBe("w00083-no-title");

        const overview = await panel.get("/api/overview");
        expect(overview.status).toBe(200);
        expect((await overview.json() as {data: {swarms: SwarmSummary[]}}).data.swarms).toHaveLength(2);
        expect((await panel.get("/api/work/w00081-empty-objects")).status).toBe(200);
        expect((await panel.get("/api/work/w00082-partial-state")).status).toBe(200);
        const search = await panel.get(`/api/search?q=${encodeURIComponent("蜂群")}&checkout=main`);
        expect(search.status).toBe(200);
        expect(await search.text()).toContain(WORK_ID);
    });

    test("GET /api/swarms、overview.swarms、work.swarm 轻量只读聚合、优先级排序与 GET /api/search kind=swarm 命中", async () => {
        const panel = await createSwarmPanel("swarm-api-summaries");

        // 再造 4 个不同阶段的蜂群（running、paused、standby 含待拍板、completed）核验优先级稳定排序（运行中/待拍板 → 暂停 → 待命 → 完成）
        const topoBase = JSON.parse(await readFile(resolve(W76_SWARM_DIR, "topology.json"), "utf8")) as Record<string, unknown>;
        const policyRaw = await readFile(resolve(W76_SWARM_DIR, "budget-policy.json"), "utf8");
        const stateBase = JSON.parse(await readFile(resolve(W76_SWARM_DIR, "state.json"), "utf8")) as Record<string, unknown>;

        const seedExtraSwarm = async (
            workId: string,
            title: string,
            phase: string,
            updatedAt: string,
            options: {pendingOwnerSlices?: boolean} = {},
        ) => {
            const baseNodes = (stateBase.nodes as Array<Record<string, unknown>>).map((n) => ({
                ...n,
                executionStatus: phase === "completed" ? "completed" : "standby",
                integrationStatus: phase === "completed" ? n.integrationStatus : "not_queued",
                blockedReasons: [],
            }));
            const baseSlices = (stateBase.handoffSlices as Array<Record<string, unknown>>).map((s) => {
                if (options.pendingOwnerSlices && (s.nodeId === "S2-Canon" || s.nodeId === "S5-Sessions")) {
                    return {...s, state: "observing", disposition: "awaiting_owner_decision"};
                }
                return s;
            });
            await panel.fixture.write(`.agents/works/${workId}/README.md`, workReadme(workId, "status: active\n"));
            await panel.fixture.write(`.agents/works/${workId}/swarm/topology.json`, JSON.stringify({
                ...topoBase,
                swarmId: `${workId}-swarm`,
                title,
                workRef: {...(topoBase.workRef as Record<string, unknown>), workId},
            }));
            await panel.fixture.write(`.agents/works/${workId}/swarm/budget-policy.json`, policyRaw);
            await panel.fixture.write(`.agents/works/${workId}/swarm/state.json`, JSON.stringify({
                ...stateBase,
                swarmId: `${workId}-swarm`,
                title,
                lifecyclePhase: phase,
                updatedAt,
                nodes: baseNodes,
                handoffSlices: baseSlices,
            }));
        };

        await seedExtraSwarm("w00060-done", "已收口历史蜂群", "completed", "2026-12-29T06:00:00Z");
        await seedExtraSwarm("w00072-paused", "暂停整顿蜂群", "paused", "2026-12-29T07:00:00Z");
        await seedExtraSwarm("w00073-standby", "待命蜂群", "standby", "2026-12-29T07:30:00Z");
        await seedExtraSwarm("w00074-running", "外部 Agent 并行实装蜂群", "running", "2026-12-29T08:00:00Z", {pendingOwnerSlices: true});
        await panel.fixture.commit("seed extra swarms for priority sort");
        await panel.server.state.records.run();

        // 1) GET /api/swarms 按 running/待拍板 → paused → standby → completed（同优先级按 updatedAt 倒序）稳定排序
        const listRes = await panel.get("/api/swarms");
        expect(listRes.status).toBe(200);
        const listBody = await listRes.json() as {ok: boolean; data: {swarms: SwarmSummary[]}};
        expect(listBody.ok).toBe(true);
        expect(listBody.data.swarms.map((s) => s.workId)).toEqual([
            "w00074-running",
            "w00072-paused",
            "w00073-standby",
            WORK_ID,
            "w00060-done",
        ]);

        // 已完工的 w00076 首页待拍板计数必须实打实归零，已合入计数真实准确
        const w76Summary = listBody.data.swarms.find((s) => s.workId === WORK_ID)!;
        expect(w76Summary).toMatchObject({
            workId: WORK_ID,
            workNumber: "w00076",
            lifecyclePhase: "completed",
            source: "standby-config",
            isolatedWritable: true,
            totalNodes: 12,
            hardCap: 32,
            mergedNodes: 8,
            trainTotal: 10,
            budgetAvailable: 242,
            budgetTotal: 256,
            readyCrCount: 0,
            auditCrCount: 0,
            needsOwnerCount: 0,
            ownerItems: [],
            awaitingFinalMerge: false,
        });
        expect(w76Summary.deliveredNodes).toBe(12);

        // 含 awaiting_owner_decision 切片的运行中蜂群如实列出待拍板节点
        const w74Summary = listBody.data.swarms.find((s) => s.workId === "w00074-running")!;
        expect(w74Summary.needsOwnerCount).toBe(2);
        expect(w74Summary.ownerItems.map((item) => [item.kind, item.id])).toEqual([["node", "S2-Canon"], ["node", "S5-Sessions"]]);

        // 2) 单 Work 摘要耗时 < 5ms（连续热读 20 次取平均，确保零外部进程阻塞）
        const envForBench = {...panelEnv(panel.fixture), NBDEV_SWARM_CHECKOUT_MAP: JSON.stringify({[WORK_ID]: panel.isolatedDir})};
        summarizeSwarm(panel.server.state, envForBench, WORK_ID);
        const t0 = performance.now();
        for (let i = 0; i < 20; i += 1) {
            const s = summarizeSwarm(panel.server.state, envForBench, WORK_ID);
            expect(s?.workNumber).toBe("w00076");
        }
        const avgMs = (performance.now() - t0) / 20;
        expect(avgMs).toBeLessThan(5);
        expect(listSwarmSummaries(panel.server.state, envForBench).length).toBe(5);

        // 3) GET /api/overview 同时保留 works[i].hasSwarm 并附带顶层 swarms[]
        const ovRes = await panel.get("/api/overview");
        expect(ovRes.status).toBe(200);
        const ovBody = await ovRes.json() as {
            data: {
                works: Array<{workId: string; hasSwarm: boolean}>;
                swarms: SwarmSummary[];
            };
        };
        expect(ovBody.data.works.find((w) => w.workId === WORK_ID)?.hasSwarm).toBe(true);
        expect(ovBody.data.works.find((w) => w.workId === "w00001-plain")?.hasSwarm).toBe(false);
        expect(ovBody.data.swarms.map((s) => s.workId)).toEqual([
            "w00074-running",
            "w00072-paused",
            "w00073-standby",
            WORK_ID,
            "w00060-done",
        ]);

        // 4) GET /api/work/:workId 附带 swarm: SwarmSummary | null
        const work76Res = await panel.get(`/api/work/${WORK_ID}`);
        expect(work76Res.status).toBe(200);
        const work76Body = await work76Res.json() as {data: {hasSwarm: boolean; swarm: SwarmSummary | null}};
        expect(work76Body.data.hasSwarm).toBe(true);
        expect(work76Body.data.swarm?.workNumber).toBe("w00076");

        const work01Res = await panel.get("/api/work/w00001-plain");
        expect(work01Res.status).toBe(200);
        const work01Body = await work01Res.json() as {data: {hasSwarm: boolean; swarm: SwarmSummary | null}};
        expect(work01Body.data.hasSwarm).toBe(false);
        expect(work01Body.data.swarm).toBeNull();

        // 5) 写入一条命令切入 live-ledger 后，summarizeSwarm 自动反映 source = "live-ledger"
        const cmdRes = await panel.post(`/api/swarm/${WORK_ID}/command`, {
            commandId: "cmd-summary-live-1",
            intent: "feedback",
            message: "切入实时账本",
        });
        expect(cmdRes.status).toBe(202);
        const work76LiveBody = await (await panel.get(`/api/work/${WORK_ID}`)).json() as {data: {swarm: SwarmSummary | null}};
        expect(work76LiveBody.data.swarm?.source).toBe("live-ledger");

        // 6) GET /api/search 搜 "蜂群"、"swarm"、"w00076" 均产出 kind="swarm" 记录类命中
        for (const query of ["蜂群", "swarm", "w00076"]) {
            const searchRes = await panel.get(`/api/search?q=${encodeURIComponent(query)}&checkout=main`);
            expect(searchRes.status).toBe(200);
            const lines = (await searchRes.text())
                .trim()
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line) as {type: string; kind?: string; workId?: string; title?: string});
            const swarmRecords = lines.filter((line) => line.type === "record" && line.kind === "swarm");
            expect(swarmRecords.some((item) => item.workId === WORK_ID)).toBe(true);
        }

        // 只是“swarm”里一段字母的查询词不算蜂群关键词
        for (const query of ["ar", "wa"]) {
            const text = await (await panel.get(`/api/search?q=${query}&checkout=main`)).text();
            const hits = text.trim().split("\n").map((line) => JSON.parse(line) as {type: string; kind?: string; workId?: string});
            expect(hits.filter((hit) => hit.kind === "swarm" && hit.workId === "w00072-paused")).toEqual([]);
        }
    });

    test("candidateConfigRoots 优先主工作区 mainRoot（免疫旧分支陈旧 state.json 串读红点）且 completed 态零残留红点", async () => {
        const panel = await createSwarmPanel("swarm-api-main-priority");

        // 1) 模拟 21 小时前的陈旧孤枝工作树（w76-fork-r1c）：写一份过期 standby + 2 项待拍板的 state.json，并让分支上的 Work README 较新，使 knownWork.checkout 落到旧工作树！
        const staleBranchDir = await panel.fixture.addWorktree("w76-fork-r1c", "notnotype/w76-fork-r1c");
        const mainState = JSON.parse(await readFile(resolve(W76_SWARM_DIR, "state.json"), "utf8")) as Record<string, unknown>;
        const mainTopo = JSON.parse(await readFile(resolve(W76_SWARM_DIR, "topology.json"), "utf8")) as Record<string, unknown>;

        const staleNodes = (mainState.nodes as Array<Record<string, unknown>>).map((n) => ({
            ...n,
            executionStatus: "standby",
            integrationStatus: "not_queued",
            blockedReasons: n.nodeId === "S2-Canon" ? [{kind: "owner_decision", detail: "旧分支 21 小时前待拍板"}] : [],
        }));
        const staleSlices = (mainState.handoffSlices as Array<Record<string, unknown>>).map((s) =>
            s.nodeId === "S2-Canon" || s.nodeId === "S5-Sessions"
                ? {...s, state: "observing", disposition: "awaiting_owner_decision"}
                : s,
        );
        await panel.fixture.write(
            `.agents/works/${WORK_ID}/swarm/state.json`,
            JSON.stringify({
                ...mainState,
                lifecyclePhase: "standby",
                updatedAt: "2026-12-29T05:40:00Z",
                nodes: staleNodes,
                handoffSlices: staleSlices,
            }),
            staleBranchDir,
        );
        // 在旧分支改写 README 使 records 扫描把 knownWork.checkout 绑定到该分支工作树
        await panel.fixture.write(
            `.agents/works/${WORK_ID}/README.md`,
            workReadme(WORK_ID, "status: active\nupdated: 2026-12-30\n"),
            staleBranchDir,
        );
        await panel.fixture.commit("stale branch readme and old swarm state", staleBranchDir);

        // 同时在主工作区构造一个“topology.json 仍残余旧 awaiting_owner_decision 切片、但 state.json 已标记 completed”的场景
        await panel.fixture.write(
            `.agents/works/${WORK_ID}/swarm/topology.json`,
            JSON.stringify({
                ...mainTopo,
                handoffSlices: staleSlices,
            }),
        );
        await panel.fixture.commit("main completed state with leftover topology slices");
        await panel.server.state.records.run();

        // 2) 直接核验 candidateConfigRoots 优先级：显式 preferredRoot > mainRoot > callerRoot > knownWork.checkout
        const rootsDefault = candidateConfigRoots(panel.server.state, WORK_ID);
        expect(rootsDefault[0]).toBe(panel.server.state.context.mainRoot);
        const staleIdx = rootsDefault.indexOf(staleBranchDir);
        if (staleIdx >= 0) {
            expect(staleIdx).toBeGreaterThan(0);
        }
        const rootsExplicit = candidateConfigRoots(panel.server.state, WORK_ID, staleBranchDir);
        expect(rootsExplicit[0]).toBe(staleBranchDir);
        expect(rootsExplicit[1]).toBe(panel.server.state.context.mainRoot);

        // 3) 即使 knownWork.checkout 指向旧工作树且 topology.json 残余旧切片，首页 /api/overview、/api/swarms、/api/work 与 /api/swarm/:workId/state 必须读主区 completed 态且零红点！
        const ovRes = await panel.get("/api/overview");
        expect(ovRes.status).toBe(200);
        const ovData = (await ovRes.json() as {data: {swarms: SwarmSummary[]}}).data;
        const ovW76 = ovData.swarms.find((s) => s.workId === WORK_ID)!;
        expect(ovW76.lifecyclePhase).toBe("completed");
        expect(ovW76.needsOwnerCount).toBe(0);
        expect(ovW76.ownerItems).toEqual([]);
        expect(ovW76.mergedNodes).toBe(8);

        const stateRes = await panel.get(`/api/swarm/${WORK_ID}/state`);
        expect(stateRes.status).toBe(200);
        const stData = (await stateRes.json() as {
            data: {snapshot: {lifecyclePhase: string; cockpit: {agents: {needsOwner: number; active: number}}}};
        }).data;
        expect(stData.snapshot.lifecyclePhase).toBe("completed");
        expect(stData.snapshot.cockpit.agents.needsOwner).toBe(0);
        expect(stData.snapshot.cockpit.agents.active).toBe(0);

        // 4) 回退路径：若主工作区无该蜂群配置、仅在分支 worktree 上存在配置，必须平滑回退读取分支 worktree
        const branchOnlyWorkId = "w00091-branch-only-swarm";
        const branchOnlyDir = await panel.fixture.addWorktree("w91-branch-only", "notnotype/w91-branch-only");
        await panel.fixture.write(
            `.agents/works/${branchOnlyWorkId}/README.md`,
            workReadme(branchOnlyWorkId, "status: active\n"),
            branchOnlyDir,
        );
        await panel.fixture.write(
            `.agents/works/${branchOnlyWorkId}/swarm/topology.json`,
            JSON.stringify({...mainTopo, workId: branchOnlyWorkId, title: "仅分支存在的蜂群"}),
            branchOnlyDir,
        );
        await panel.fixture.write(
            `.agents/works/${branchOnlyWorkId}/swarm/budget-policy.json`,
            await readFile(resolve(W76_SWARM_DIR, "budget-policy.json"), "utf8"),
            branchOnlyDir,
        );
        await panel.fixture.write(
            `.agents/works/${branchOnlyWorkId}/swarm/state.json`,
            JSON.stringify({...mainState, workId: branchOnlyWorkId, title: "仅分支存在的蜂群", lifecyclePhase: "running"}),
            branchOnlyDir,
        );
        await panel.fixture.commit("add branch-only swarm config", branchOnlyDir);
        await panel.server.state.records.run();

        const branchOnlyRes = await panel.get(`/api/swarm/${branchOnlyWorkId}/state`);
        expect(branchOnlyRes.status).toBe(200);
        const branchOnlyBody = await branchOnlyRes.json() as {data: {workId: string; snapshot: {title: string; lifecyclePhase: string}}};
        expect(branchOnlyBody.data.workId).toBe(branchOnlyWorkId);
        expect(branchOnlyBody.data.snapshot.title).toBe("仅分支存在的蜂群");
        expect(branchOnlyBody.data.snapshot.lifecyclePhase).toBe("running");
    });
});
