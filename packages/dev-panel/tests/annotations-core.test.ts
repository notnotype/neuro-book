import {afterEach, describe, expect, test} from "bun:test";
import {randomBytes} from "node:crypto";
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {formatAnnotationLine, formatAnnotationLocation, parseAnnotations, serializeAnnotation, type AnswerAnnotation} from "../src/core/annotations.js";
import {publishArtifact, readAnswers, submitAnswer, type ArtifactOpOptions} from "../src/core/artifact-ops.js";
import {answerPath, readArtifact, type ArtifactRef} from "../src/core/artifacts.js";
import type {SessionCaller} from "../src/core/identity.js";
import {locateRepository} from "../src/core/repo.js";
import {createLoginTicket} from "../src/server/auth.js";
import {startPanelServer} from "../src/server/serve.js";
import {cleanupFixtures, createFixture, panelEnv} from "./git-fixture.js";

afterEach(async () => {
    await cleanupFixtures();
});

const TASK_DIR = ".agents/works/w00001-seed/tasks/t01-seed";
const DIR = `${TASK_DIR}/artifacts/review`;
const REF: ArtifactRef = {workId: "w00001-seed", taskId: "t01-seed", artifactId: "review"};
const TARGET = {workRef: "w00001", taskRef: "t01", artifactId: "review"};
const bob: SessionCaller = {kind: "session", ref: {key: "external:bob", agent: "external", sessionId: null, label: "bob", parentSessionId: null, nestedSessionId: null}, via: "as", process: null, herdr: null};
const asBob: ArtifactOpOptions = {caller: bob, herdr: null};

const SAMPLE_ELEMENT: AnswerAnnotation = {
    id: "ann-1",
    target: {page: null, selector: "#hero-title", excerpt: "主标题", tag: "h1", box: null, mark: null, markId: null},
    note: "字号略大，收小两号",
};

const SAMPLE_IMG_BOX: AnswerAnnotation = {
    id: "ann-2",
    target: {page: "r2/demo.html", selector: "img[src=\"img/chat.webp\"]", excerpt: "聊天页截图", tag: "img", box: {x: 12.5, y: 20, w: 30.25, h: 15.5}, mark: null, markId: null},
    note: "右侧留白太多",
};

const SAMPLE_AGENT_MARK: AnswerAnnotation = {
    id: "ann-3",
    target: {page: null, selector: "img[src=\"img/home.webp\"]", excerpt: "首页悬浮球", tag: "img", box: {x: 70, y: 80, w: 18, h: 12}, mark: "红7", markId: "home.marks.json#7"},
    note: "不改",
};

describe("结构化标注数据与格式化（t27 阶段 2）", () => {
    test("parseAnnotations 校验元素、框选、子页与 Agent 标注，拒绝越界框与非法字段", () => {
        const ok = parseAnnotations([SAMPLE_ELEMENT, SAMPLE_IMG_BOX, SAMPLE_AGENT_MARK]);
        expect("annotations" in ok).toBe(true);
        if ("annotations" in ok) {
            expect(ok.annotations).toEqual([SAMPLE_ELEMENT, SAMPLE_IMG_BOX, SAMPLE_AGENT_MARK]);
        }
        expect(parseAnnotations(undefined)).toEqual({annotations: []});

        // 越界 box、未知字段、路径穿越 page、空 note、缺少定位均被拒绝。
        expect("problem" in parseAnnotations([{id: "a1", target: {selector: "#x", box: {x: 90, y: 10, w: 20, h: 10}, excerpt: "x"}, note: "坏框"}])).toBe(true);
        expect("problem" in parseAnnotations([{id: "a1", target: {selector: "#x", page: "../escape.html", excerpt: "x"}, note: "越界路径"}])).toBe(true);
        expect("problem" in parseAnnotations([{id: "a1", target: {selector: "#x", excerpt: "x"}, note: "   "}])).toBe(true);
        expect("problem" in parseAnnotations([{id: "a1", target: {excerpt: ""}, note: "没定位"}])).toBe(true);
        expect("problem" in parseAnnotations([{id: "a1", target: {selector: "#x", excerpt: "x", extra: 1}, note: "未知字段"}])).toBe(true);
    });

    test("serializeAnnotation 省略 null 字段；formatAnnotationLine 对 Agent 标注带编号输出“红7：不改”", () => {
        expect(serializeAnnotation(SAMPLE_ELEMENT)).toEqual({
            id: "ann-1",
            target: {selector: "#hero-title", excerpt: "主标题", tag: "h1"},
            note: "字号略大，收小两号",
        });
        expect(formatAnnotationLocation(SAMPLE_ELEMENT.target)).toBe("主标题");
        expect(formatAnnotationLocation(SAMPLE_IMG_BOX.target)).toBe("[r2/demo.html] 图「聊天页截图」（13%,20% 30×16%）");
        expect(formatAnnotationLine(SAMPLE_ELEMENT)).toBe("主标题：字号略大，收小两号");
        expect(formatAnnotationLine(SAMPLE_AGENT_MARK)).toBe("红7：不改（首页悬浮球）");
    });
});

describe("答复与标注提交、CLI 读回与旧答复兼容（t27 阶段 2）", () => {
    test("无题产物可只交标注；有题产物支持只交答案、只交标注、两样都交；nbdev answers 文本与 --json 完整读回", async () => {
        const fixture = await createFixture("annotations-e2e");
        const html = [
            "<!doctype html><title>评审板</title>",
            '<h1 id="hero-title">主标题</h1>',
            '<section data-nbdev-question="layout" data-nbdev-type="single"><h2>版式</h2>',
            '<div data-nbdev-option="cards"><h3>卡片</h3></div><div data-nbdev-option="table"><h3>表</h3></div></section>',
        ].join("\n");
        await fixture.write(`${DIR}/index.html`, html);
        const context = await locateRepository(fixture.main);
        await publishArtifact(context, {...TARGET, kind: "design"}, asBob);

        // 1. 只交答案（不写 annotations 字段到磁盘）
        const onlyAnswer = await submitAnswer(context, {
            ...TARGET,
            artifactVersion: 1,
            submittedBy: {kind: "developer", device: "test"},
            values: {layout: "cards"},
            comments: {},
            note: null,
        });
        const raw1 = JSON.parse(await readFile(join(fixture.main, answerPath(REF, onlyAnswer.data.answer.answerId)), "utf8")) as Record<string, unknown>;
        expect(raw1.annotations).toBeUndefined();

        // 2. 只交标注（没有答案也没有备注）
        const onlyAnn = await submitAnswer(context, {
            ...TARGET,
            artifactVersion: 1,
            submittedBy: {kind: "developer", device: "test"},
            values: {},
            comments: {},
            note: null,
            annotations: [SAMPLE_ELEMENT, SAMPLE_AGENT_MARK],
        });
        expect(onlyAnn.data.answer.annotations).toEqual([SAMPLE_ELEMENT, SAMPLE_AGENT_MARK]);

        // 3. 答案和标注两样都交
        const both = await submitAnswer(context, {
            ...TARGET,
            artifactVersion: 1,
            submittedBy: {kind: "developer", device: "test"},
            values: {layout: "table"},
            comments: {layout: "换表更清楚"},
            note: "顺手标了子页",
            annotations: [SAMPLE_IMG_BOX],
        });
        expect(both.data.answer.annotations).toEqual([SAMPLE_IMG_BOX]);

        // 4. 模拟旧版本留下的无 annotations 字段答复文件，确认照常可读。
        const legacyId = "20261001T000000000Z-00000001";
        await writeFile(
            join(fixture.main, answerPath(REF, legacyId)),
            `${JSON.stringify({
                schema: "nbdev.answer/v1",
                ...REF,
                answerId: legacyId,
                artifactVersion: 1,
                contentHash: null,
                submittedAt: "2026-10-01T00:00:00.000Z",
                submittedBy: {kind: "developer", device: "legacy"},
                values: {},
                comments: {},
                note: "旧格式答复",
            }, null, 4)}\n`,
        );

        const loaded = await readArtifact(fixture.main, REF);
        expect(loaded.answers.find((entry) => entry.answerId === legacyId)?.annotations).toEqual([]);

        const view = await readAnswers(context, {...TARGET, filter: "all"});
        expect(view.artifacts[0]?.annotations.map((entry) => entry.id)).toEqual(["ann-1", "ann-3", "ann-2"]);

        // CLI 人类可读输出逐条列出标注且带 Agent 编号。
        const textOut = await fixture.cli(["answers", "w00001", "t01", "review"]);
        expect(textOut.exitCode).toBe(0);
        expect(textOut.stdout).toContain("标注（");
        expect(textOut.stdout).toContain("主标题：字号略大，收小两号");
        expect(textOut.stdout).toContain("红7：不改（首页悬浮球）");
        expect(textOut.stdout).toContain("[r2/demo.html] 图「聊天页截图」（13%,20% 30×16%）：右侧留白太多");
        expect(textOut.stdout).toContain("旧格式答复");

        // CLI --json 带完整位置信息（selector、box、mark、page）。
        const jsonOut = await fixture.cli(["answers", "w00001", "t01", "review", "--json"]);
        expect(jsonOut.exitCode).toBe(0);
        const artifacts = (jsonOut.json?.data as {artifacts: Array<{annotations: Array<AnswerAnnotation & {answerId: string; artifactVersion: number}>}>}).artifacts;
        expect(artifacts[0]?.annotations.map(({id, target, note}) => ({id, target, note}))).toEqual([SAMPLE_ELEMENT, SAMPLE_AGENT_MARK, SAMPLE_IMG_BOX]);
    });

    test("0 题评审板（无 data-nbdev-question）也可只提交标注并从 nbdev answers 读回", async () => {
        const fixture = await createFixture("annotations-zero-q");
        await fixture.write(`${DIR}/index.html`, "<!doctype html><title>还原稿对比板</title><main><img src='a.png' alt='对比图'></main>");
        const context = await locateRepository(fixture.main);
        await publishArtifact(context, {...TARGET, kind: "design"}, asBob);

        const res = await submitAnswer(context, {
            ...TARGET,
            artifactVersion: 1,
            submittedBy: {kind: "developer", device: "test"},
            values: {},
            comments: {},
            note: null,
            annotations: [SAMPLE_AGENT_MARK],
        });
        expect(res.data.answer.annotations).toEqual([SAMPLE_AGENT_MARK]);
        const cli = await fixture.cli(["answers", "w00001", "t01", "review"]);
        expect(cli.exitCode).toBe(0);
        expect(cli.stdout).toContain("红7：不改（首页悬浮球）");
    });

    test("面板 POST /api/answers 接受结构化 annotations 并拒绝非法标注", async () => {
        const fixture = await createFixture("annotations-http");
        await fixture.write(`${DIR}/index.html`, "<!doctype html><title>板子</title><h1>标题</h1>");
        const context = await locateRepository(fixture.main);
        await publishArtifact(context, {...TARGET, kind: "design"}, asBob);

        const staticDir = join(fixture.root, "web");
        await mkdir(staticDir, {recursive: true});
        await writeFile(join(staticDir, "index.html"), "<!doctype html><html><head><title>面板</title></head><body>ok</body></html>\n");
        const token = randomBytes(32).toString("hex");
        const server = await startPanelServer({context, host: "127.0.0.1", port: 0, artifactPort: 0, herdr: null, token, log: () => undefined, env: panelEnv(fixture)});
        try {
            await server.setStatic(staticDir, {failed: null});
            await server.warm();
            const cookie = `nbdev_panel_${server.port}=${server.auth.redeem(createLoginTicket(token))}`;
            const index = await (await fetch(`${server.url}/`)).text();
            const csrf = /name="nbdev-csrf" content="([^"]+)"/u.exec(index)![1]!;
            const post = async (body: unknown) => {
                const res = await fetch(`${server.url}/api/answers`, {
                    method: "POST",
                    headers: {Cookie: cookie, Origin: server.url, "X-Nbdev-Csrf": csrf, "Content-Type": "application/json"},
                    body: JSON.stringify(body),
                });
                return {status: res.status, body: await res.json() as {ok: boolean; data: {answer?: {annotations?: AnswerAnnotation[]}}; errors: Array<{code: string}>}};
            };

            const bad = await post({workId: REF.workId, taskId: REF.taskId, artifactId: REF.artifactId, version: 1, values: {}, comments: {}, note: null, annotations: [{id: "bad", target: {selector: "#x", excerpt: "x"}, note: "  "}]});
            expect([bad.status, bad.body.ok]).toEqual([400, false]);

            const good = await post({workId: REF.workId, taskId: REF.taskId, artifactId: REF.artifactId, version: 1, values: {}, comments: {}, note: null, annotations: [SAMPLE_ELEMENT, SAMPLE_AGENT_MARK]});
            expect([good.status, good.body.ok]).toEqual([200, true]);
            expect(good.body.data.answer?.annotations).toEqual([SAMPLE_ELEMENT, SAMPLE_AGENT_MARK]);
        } finally {
            await server.stop();
        }
    });
});
