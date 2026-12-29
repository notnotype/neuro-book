import {ensureVueTestLoader, useDomEnv, vue, vueRouter} from "./web-vue-mount.js";
import {describe, expect, test} from "bun:test";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {App, Component} from "vue";
import {emptyAnswerDraft, setDraftValue, type AnswerDraft, type AnswerSubmission} from "../src/web/host/answers.js";
import {readAnswerDraft, readAnswerDraftSummary, writeAnswerDraft} from "../src/web/host/prefs.js";
import {SHELL_HEADER_KEY, type ShellHeaderContext} from "../src/web/host/shell-header.js";
import type {AnswerRecord, ArtifactPageData, QuestionState, RecentSubmittedItem, VersionQuestion} from "../src/web/host/types.js";
import {imageBytes} from "./fixtures/images.js";
import {gate} from "./web-env.js";

const {computed, createApp, defineComponent, h, nextTick, ref} = vue;
const {createMemoryHistory, createRouter} = vueRouter;
const {startPanelData, stopPanelData} = await import("../src/web/host/panel-data.js");
const {useAnswerUploads} = await import("../src/web/host/answer-uploads.js");

/**
 * 评审流程第 1 批交互测试（S11）：挂载真实的 ReviewDock、ReviewSheet、RecentSubmittedList、ArtifactPage，
 * 直接覆盖 M1–M5、M7、S1–S7、N3 的真实 DOM 交互路径。
 */

ensureVueTestLoader();

const mounted: App[] = [];
const ctx = useDomEnv(() => {
    for (const app of mounted.splice(0).reverse()) app.unmount();
    stopPanelData();
});

function mountApp(rootComponent: Component, setup?: (app: App) => void): HTMLElement {
    const host = document.createElement("div");
    ctx.env.root.appendChild(host);
    const app = createApp(rootComponent);
    setup?.(app);
    app.mount(host);
    mounted.push(app);
    return host;
}

const makeQ = (id: string, patch: Partial<VersionQuestion> = {}): VersionQuestion => ({
    id,
    type: "single",
    label: id,
    options: [{value: "a", label: "甲"}, {value: "b", label: "乙"}],
    required: false,
    recommend: [],
    origin: "markup",
    page: "index.html",
    about: null,
    since: 1,
    outcome: null,
    ...patch,
});

const makeState = (q: VersionQuestion, state: QuestionState["state"] = "open", value?: unknown, comment: string | null = null): QuestionState => ({
    question: q,
    state,
    answer: value === undefined ? null : {answerId: "ans-1", value, artifactVersion: 1, submittedAt: "2026-12-28T00:00:00.000Z", comment},
    stale: null,
});

function makeShell(otherBoards: ShellHeaderContext["inboxArtifacts"]["value"] = []): ShellHeaderContext {
    return {
        narrow: computed(() => false),
        navFolded: computed(() => false),
        sidebarMode: computed(() => "docked" as const),
        openDrawer: () => {},
        expandNav: () => {},
        toggleSidebar: () => {},
        openGlobalSearch: () => {},
        query: ref(""),
        submitSearch: () => {},
        appearance: ref("light"),
        appearanceLabel: computed(() => "浅色"),
        toggleAppearance: () => {},
        crumbsInHeader: computed(() => false),
        registerCrumbs: () => {},
        statusLines: computed(() => []),
        notices: computed(() => []),
        labPool: computed(() => null),
        labSleeping: ref(false),
        sleepLabPool: () => {},
        attention: computed(() => 0),
        inboxArtifacts: computed(() => otherBoards),
        swarms: computed(() => []),
        registerSwarmBridge: () => {},
    };
}

describe("ReviewDock 交互（M3、M5、S6、S11）", () => {
    test("M5：只读态（历史旧版、已关闭板）即使 historyCount === 0 也有打开核对单按钮，点击可进入查看题表", async () => {
        const ReviewDock = (await import("../src/web/parts/ReviewDock.vue")).default;
        const opened: string[] = [];
        const host = mountApp(defineComponent({
            render: () => h(ReviewDock, {
                questions: [makeState(makeQ("q1"), "open")],
                draft: emptyAnswerDraft(),
                historyCount: 0,
                adoption: "none",
                annotateMode: false,
                canAnnotate: false,
                disabledReason: "只能对最新一版（v2）答复；切回最新一版再答",
                isOldVersion: true,
                latestVersion: 2,
                viewingVersion: 1,
                sheetOpen: false,
                hasNextQuestion: false,
                onOpenSheet: (view: string) => void opened.push(view),
            }),
        }));
        const openBtn = host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]');
        expect(openBtn).not.toBeNull();
        expect(openBtn?.textContent).toContain("v1");
        openBtn!.click();
        await nextTick();
        expect(opened).toEqual(["form"]);
    });

    test("M3：提交进行中（pending=true）底条显示提交中状态与 slowText，收起胶囊显示“提交中…”", async () => {
        const ReviewDock = (await import("../src/web/parts/ReviewDock.vue")).default;
        const host = mountApp(defineComponent({
            render: () => h(ReviewDock, {
                questions: [makeState(makeQ("q1"), "open")],
                draft: setDraftValue(emptyAnswerDraft(), "q1", "a", false),
                historyCount: 0,
                adoption: "none",
                annotateMode: false,
                canAnnotate: false,
                disabledReason: null,
                isOldVersion: false,
                latestVersion: 1,
                sheetOpen: false,
                hasNextQuestion: false,
                pending: true,
                slowText: "在等别的写入完成…",
            }),
        }));
        expect(host.textContent).toContain("在等别的写入完成…");
        expect(host.querySelector('[data-dock-action="annotate"]')).toBeNull();
        host.querySelector<HTMLButtonElement>('[data-dock-action="minimize"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-dock-action="restore"]')?.textContent).toContain("提交中");
    });

    test("S6：分次提交后仍有待答题（justSubmitted=true 且 pending.length > 0），底条主按钮仍显示“核对提交”而不是“已提交”", async () => {
        const ReviewDock = (await import("../src/web/parts/ReviewDock.vue")).default;
        const host = mountApp(defineComponent({
            render: () => h(ReviewDock, {
                questions: [makeState(makeQ("q1"), "answered", "a"), makeState(makeQ("q2"), "open")],
                draft: emptyAnswerDraft(),
                historyCount: 1,
                adoption: "waiting",
                annotateMode: false,
                canAnnotate: true,
                disabledReason: null,
                isOldVersion: false,
                latestVersion: 1,
                sheetOpen: false,
                hasNextQuestion: true,
                justSubmitted: true,
            }),
        }));
        expect(host.querySelector('[data-dock-action="open-sheet"]')?.textContent?.trim()).toBe("核对提交");
    });
});

describe("ReviewSheet 交互（M7、S1–S5、S7、N3、S11）", () => {
    test("M7：整份备注用多行 textarea，能输入并保留换行符提交", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const submitted: AnswerSubmission[] = [];
        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: "form",
                questions: [makeState(makeQ("q1"), "open")],
                answers: [],
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                draft: draft.value,
                "onUpdate:draft": (next: AnswerDraft) => (draft.value = next),
                onSubmit: (payload: AnswerSubmission) => void submitted.push(payload),
            }),
        }));
        const noteEl = host.querySelector<HTMLElement>('[data-sheet-note="true"]');
        expect(noteEl?.tagName).toBe("TEXTAREA");
        const textarea = noteEl as HTMLTextAreaElement;
        textarea.value = "第一行\n第二行";
        textarea.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(draft.value.note).toBe("第一行\n第二行");
        host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!.click();
        await nextTick();
        expect(submitted[0]?.note).toBe("第一行\n第二行");
    });

    test("S1 + S2 + S3 + S4 + S7：必答计数、底栏校验报错提示、文字题说明框、改答清空禁交、8 字推荐选项点击不跳动不丢焦点", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        const qReq = makeState(makeQ("req", {label: "必答题", required: true}), "open");
        const qText = makeState(makeQ("txt", {type: "text", label: "文字题", options: []}), "answered", "初稿", "既有旧说明");
        const qMulti = makeState(makeQ("mul", {type: "multi", label: "多选题"}), "answered", ["a"], "旧多选说明");
        const qRec8 = makeState(makeQ("rec8", {
            label: "八字推荐单选",
            options: [{value: "a", label: "八个汉字的推荐项"}, {value: "b", label: "次选项"}],
            recommend: ["a"],
        }), "open");

        const draft = ref<AnswerDraft>({
            ...emptyAnswerDraft(),
            comments: {req: "只写了说明没选值"},
        });
        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: "form",
                questions: [qReq, qText, qMulti, qRec8],
                answers: [],
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                draft: draft.value,
                "onUpdate:draft": (next: AnswerDraft) => (draft.value = next),
            }),
        }));

        // S1：必答题只写说明仍标“必答”，底栏提醒第 1 题必答。
        expect(host.querySelector('[data-q-card="req"]')?.textContent).toContain("必答");
        expect(host.querySelector(".nbdev-sheet-status")?.textContent).toContain("第 1 题必答");

        // S3：已答文字题的既有 comment 可见，且工具栏提供“写一句”。
        const txtCard = host.querySelector<HTMLElement>('[data-q-card="txt"]')!;
        expect(txtCard.querySelector<HTMLTextAreaElement>('[data-note-input="txt"]')?.value).toBe("既有旧说明");
        expect(txtCard.querySelector('[data-q-action="open-note"]')).not.toBeNull();

        // S7：8 字带“推荐”的单选题点击前是 .nbdev-chip-wrap，点击后保持 .nbdev-chip-wrap 且焦点留在按钮上。
        const recCard = host.querySelector<HTMLElement>('[data-q-card="rec8"]')!;
        expect(recCard.querySelector(".nbdev-chip-wrap")).not.toBeNull();
        expect(recCard.querySelector(".nbdev-trough")).toBeNull();
        const optBtn = recCard.querySelector<HTMLButtonElement>('[data-opt-val="a"]')!;
        optBtn.focus();
        optBtn.click();
        await nextTick();
        expect(recCard.querySelector(".nbdev-chip-wrap")).not.toBeNull();
        expect(recCard.querySelector(".nbdev-trough")).toBeNull();
        expect(document.activeElement).toBe(optBtn);

        // S4 + S2：已答多选题带旧说明，取消勾选全部选项后显示错误提示，底栏报“有 1 处需要修改”且提交按钮禁用。
        const mulCard = host.querySelector<HTMLElement>('[data-q-card="mul"]')!;
        mulCard.querySelector<HTMLButtonElement>('[data-opt-val="a"]')!.click();
        await nextTick();
        expect(mulCard.querySelector('[role="alert"]')?.textContent).toContain("取消改答");
        expect(host.querySelector(".nbdev-sheet-status")?.textContent).toContain("有 1 处需要修改");
        expect(host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')?.disabled).toBe(true);
    });

    test("S5 + N3：回执展示服务端警告与提交 SHA；历史记录里空跳过答复展示“没有改答案”", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        const view = ref<"submitted" | "history">("submitted");
        const emptyAnswer: AnswerRecord = {
            answerId: "20261228T000000Z-skip",
            artifactVersion: 1,
            submittedAt: "2026-12-28T00:00:00.000Z",
            submittedBy: {kind: "developer", device: "local"},
            values: {},
            comments: {},
            note: null,
            annotations: [],
            attachments: [],
        };
        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: view.value,
                questions: [makeState(makeQ("q1"), "open")],
                answers: [emptyAnswer],
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                draft: emptyAnswerDraft(),
                receipt: {
                    answerId: "ans-9",
                    title: "答了 1 题",
                    commitText: "已提交 abc123456",
                    warnings: ["审计日志写入失败（audit_write_failed）"],
                    items: [{label: "q1", value: "甲"}],
                    annotations: [],
                    note: null,
                    attachmentCount: 0,
                },
            }),
        }));
        expect(host.textContent).toContain("已提交 abc123456");
        expect(host.textContent).toContain("audit_write_failed");

        view.value = "history";
        await nextTick();
        expect(host.textContent).toContain("没有改答案");
    });

    test("R1：已答必答题在核对单里点“写一句”或“附图片”后，不显示“必答”警告、底栏也不报“第 1 题必答”", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        const qReqAnswered = makeState(makeQ("req-done", {label: "核心方向", required: true}), "answered", "a");
        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: "form",
                questions: [qReqAnswered],
                answers: [],
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                draft: draft.value,
                "onUpdate:draft": (next: AnswerDraft) => (draft.value = next),
            }),
        }));

        // 点“写一句”进入改答但未重选选项：题卡应标“改答中”而不是“必答”，底栏应保持“1 题都答了”。
        host.querySelector<HTMLButtonElement>('[data-q-card="req-done"] [data-q-action="open-note"]')!.click();
        await nextTick();
        const cardHead = host.querySelector('[data-q-card="req-done"] .nbdev-open-title-wrap')?.textContent ?? "";
        expect(cardHead).toContain("改答中");
        expect(cardHead).not.toContain("必答");
        expect(host.querySelector(".nbdev-sheet-status")?.textContent).toBe("1 题都答了");
    });

    test("R3：核对单遇到合法题号 constructor（无报错）与带坏值的历史答复时正常渲染且不报假错误", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        const ctorState = makeState(makeQ("constructor", {label: "构造器题", required: false}), "open");
        const badHistory: AnswerRecord = {
            answerId: "20261228T000000000Z-bad00001",
            artifactVersion: 1,
            submittedAt: "2026-12-28T00:00:00.000Z",
            submittedBy: {kind: "developer", device: "local"},
            values: {constructor: "a", missing: {toString: null, valueOf: null}},
            comments: {},
            note: null,
        };
        const view = ref<"form" | "history">("form");
        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: view.value,
                questions: [ctorState],
                answers: [badHistory],
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                draft: emptyAnswerDraft(),
            }),
        }));
        expect(host.querySelector('[data-q-card="constructor"] [role="alert"]')).toBeNull();
        view.value = "history";
        await nextTick();
        expect(host.textContent).toContain("构造器题");
    });

    test("R6：WriteResult 的 retryDisabled 为真时隐藏重试按钮、为假时点击触发 retry", async () => {
        const WriteResult = (await import("../src/web/parts/WriteResult.vue")).default;
        const disabled = ref(false);
        let retries = 0;
        const host = mountApp(defineComponent({
            render: () => h(WriteResult, {
                notice: {outcome: "failure", title: "答复没有提交", message: "等锁超时", items: [], notes: [], retry: true},
                retryDisabled: disabled.value,
                onRetry: () => {
                    retries += 1;
                },
            }),
        }));
        const retryBtn = host.querySelector<HTMLButtonElement>("[data-notification-action]");
        expect(retryBtn?.textContent?.trim()).toBe("重试");
        retryBtn!.click();
        expect(retries).toBe(1);

        disabled.value = true;
        await nextTick();
        expect(host.querySelector("[data-notification-action]")).toBeNull();
    });
});

describe("RecentSubmittedList 交互（S9、S11）", () => {
    test("按精简后的字段渲染最近交过列表，超过 5 条折叠展开并正确触发 navigate", async () => {
        const RecentSubmittedList = (await import("../src/web/parts/RecentSubmittedList.vue")).default;
        const items: RecentSubmittedItem[] = Array.from({length: 8}, (_, idx) => ({
            workId: "w00022-dev-panel",
            taskId: `t0${idx + 1}-demo`,
            artifactId: `board-${idx + 1}`,
            title: `评审板 ${idx + 1}`,
            waiting: idx === 0 ? 1 : 0,
            adoption: idx === 0 ? "waiting" : "adopted",
            lastAnswer: {
                version: 1,
                submittedAt: "2026-12-28T00:00:00.000Z",
                submittedBy: "developer",
                valueCount: 1,
                annotationCount: 0,
                attachmentCount: 0,
                noteExcerpt: null,
                items: [{label: "版式", answer: "卡片"}],
                ackedAt: idx === 0 ? null : "2026-12-28T01:00:00.000Z",
            },
        }));
        const navigated: string[] = [];
        const host = mountApp(defineComponent({
            render: () => h(RecentSubmittedList, {items, onNavigate: (href: string) => void navigated.push(href)}),
        }));
        expect(host.querySelectorAll("[data-recent-submitted]").length).toBe(5);
        host.querySelector<HTMLButtonElement>("button")!.click();
        await nextTick();
        expect(host.querySelectorAll("[data-recent-submitted]").length).toBe(8);
        host.querySelector<HTMLAnchorElement>('[data-recent-submitted="w00022-dev-panel/t01-demo/board-1"] a')!.click();
        expect(navigated[0]).toContain("?sheet=history");
    });
});

describe("ArtifactPage 交互（M1、M2、M3、M4、M5、S6、S11）", () => {
    function artifactFixture(patch: Partial<ArtifactPageData> = {}): ArtifactPageData {
        return {
            ref: {workId: "w00022-dev-panel", taskId: "t29-review", artifactId: "review"},
            checkoutKey: "main",
            source: "master",
            branch: null,
            versions: [1],
            latestVersion: 1,
            version: 1,
            kind: "design",
            title: "板 A",
            state: "open",
            publishedAt: "2026-12-28T00:00:00.000Z",
            questions: [makeState(makeQ("q1", {label: "第一题"}), "open")],
            answers: [],
            acks: [],
            unpublishedChanges: false,
            pageUrl: "http://127.0.0.1:4491/a/p/main/artifacts/review/index.html",
            pageIsCurrent: true,
            attachmentBase: "/api/answer-attachments/w00022-dev-panel/t29-review/review",
            ...patch,
        };
    }

    async function mountArtifactPage(options: {
        artifact: () => ArtifactPageData;
        revisions?: () => Record<string, number>;
        onAnswerPost?: (call: {body: unknown}) => {status?: number; data?: unknown; errors?: Array<{code: string; message: string}>; wait?: Promise<unknown>};
        onClosePost?: () => {status?: number; data?: unknown};
    }) {
        const ArtifactPage = (await import("../src/web/pages/ArtifactPage.vue")).default;
        ctx.env.respond((call) => {
            const revs = options.revisions?.();
            if (call.url === "/api/meta") return {data: {mainWritable: {ok: true, code: null, message: null}, ready: true}, revisions: revs};
            if (call.url === "/api/runs") return {data: {procs: [], sessions: [], unownedRuns: [], sessionTitles: {}}, revisions: revs};
            if (call.url.startsWith("/api/notify")) return {data: {jobs: [], recent: [], audit: null, auto: {versions: [], version: null, enabled: false}}, revisions: revs};
            if (call.url.startsWith("/api/artifact/")) return {data: options.artifact(), revisions: revs};
            if (call.method === "POST" && call.url === "/api/answers") {
                return options.onAnswerPost?.({body: call.body}) ?? {
                    data: {changed: true, commit: {committed: true, sha: "deadbeef1234", paths: [], viaOtherCommit: false}, answer: {answerId: "ans-new"}},
                };
            }
            if (call.method === "POST" && call.url === "/api/artifact-close") {
                return options.onClosePost?.() ?? {
                    data: {changed: true, commit: {committed: true, sha: "cafe12345678", paths: [], viaOtherCommit: false}},
                };
            }
            return undefined;
        });

        const router = createRouter({
            history: createMemoryHistory(),
            routes: [
                {path: "/", component: {render: () => h("div", "home")}},
                {path: "/works/:workId/tasks/:taskId/artifacts/:artifactId", component: ArtifactPage, props: true},
            ],
        });
        await router.push("/works/w00022-dev-panel/tasks/t29-review/artifacts/review");
        await router.isReady();

        const shell = makeShell([
            {kind: "artifact", key: "w00022-dev-panel/t29-review/review", workId: "w00022-dev-panel", taskId: "t29-review", artifactId: "review", title: "板 A", questions: [], requiredCount: 0, askers: []},
            {kind: "artifact", key: "w00022-dev-panel/t29-review/board-b", workId: "w00022-dev-panel", taskId: "t29-review", artifactId: "board-b", title: "板 B", questions: [], requiredCount: 0, askers: []},
        ]);
        const active = ref(true);
        const host = mountApp(defineComponent({
            render: () => (active.value ? h(ArtifactPage, {workId: "w00022-dev-panel", taskId: "t29-review", artifactId: "review"}) : h("div", "other-board")),
        }), (app) => {
            app.use(router);
            app.provide(SHELL_HEADER_KEY, shell);
        });

        await waitUntil("产物页加载出底条", () => host.querySelector('[data-review-dock="true"]') !== null, {timeoutMs: 3_000});
        return {host, router, unmountPage: () => (active.value = false)};
    }

    test("M1 + M2：提交进行中禁用顶栏切板、并发连点只发一次 POST；切走卸载后原请求成功仍同步清掉 localStorage 草稿", async () => {
        const target = "w00022-dev-panel/t29-review/review";
        writeAnswerDraft(target, setDraftValue(emptyAnswerDraft(), "q1", "a", false));
        const submitGate = gate();
        let posts = 0;
        const {host, unmountPage} = await mountArtifactPage({
            artifact: () => artifactFixture(),
            onAnswerPost: () => {
                posts += 1;
                return {
                    wait: submitGate.promise,
                    data: {changed: true, commit: {committed: true, sha: "123456789abc", paths: [], viaOtherCommit: false}, answer: {answerId: "ans-1"}},
                };
            },
        });

        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        const submitBtn = host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!;
        // 同一帧连点两次（M2）。
        submitBtn.click();
        submitBtn.click();
        await nextTick();
        expect(posts).toBe(1);
        // 提交进行中，顶栏切板按钮被禁用。
        const switchBtn = host.querySelector<HTMLButtonElement>('[data-canvas-action="switch-board"]');
        expect(switchBtn?.disabled).toBe(true);

        // 模拟提交中途通过别处导航卸载页面（M1）。
        unmountPage();
        await nextTick();
        submitGate.open();
        await waitUntil("旧板草稿被同步清除", () => readAnswerDraftSummary(target) === null, {timeoutMs: 2_000});
        expect(localStorage.getItem(`nbdev-panel:answer-draft:${target}`)).toBeNull();
    });

    test("M3：提交进行中收起核对单，底条展示提交中态；请求失败后自动重新弹出核对单展示错误并保留草稿", async () => {
        const target = "w00022-dev-panel/t29-review/review";
        writeAnswerDraft(target, setDraftValue(emptyAnswerDraft(), "q1", "a", false));
        const submitGate = gate();
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture(),
            onAnswerPost: () => ({
                wait: submitGate.promise,
                status: 503,
                errors: [{code: "lock_timeout", message: "等锁超时"}],
            }),
        });

        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!.click();
        await nextTick();

        // 提交中途关掉核对单：底条必须显式呈现提交中状态。
        host.querySelector<HTMLButtonElement>('[data-sheet-action="close"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]')).toBeNull();
        expect(host.querySelector('[data-review-dock="true"]')?.textContent).toContain("正在提交");

        // 提交失败后：核对单必须自动重新弹回并显示错误与重试，草稿完整保留。
        submitGate.open();
        await waitUntil("失败后自动弹回核对单", () => host.querySelector('[data-review-sheet="true"]') !== null, {timeoutMs: 2_000});
        expect(host.querySelector('[data-review-sheet="true"]')?.textContent).toContain("答复没有提交");
        expect(readAnswerDraftSummary(target)?.questionCount).toBe(1);
    });

    test("M4：核对单上叠着 Reka 浮层（[data-dismissable-layer]）时按 Esc 不关核对单、不 preventDefault；浮层关后再按 Esc 才关核对单", async () => {
        const {host} = await mountArtifactPage({artifact: () => artifactFixture()});
        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]')).not.toBeNull();

        // 模拟顶栏切板菜单 / Popover / Drawer 挂在 body 里的 Reka DismissableLayer（不带 aria-modal）。
        const fakeMenu = document.createElement("div");
        fakeMenu.setAttribute("data-dismissable-layer", "");
        fakeMenu.setAttribute("role", "menu");
        fakeMenu.setAttribute("data-state", "open");
        document.body.appendChild(fakeMenu);

        try {
            const firstEsc = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
            window.dispatchEvent(firstEsc);
            await nextTick();
            expect(firstEsc.defaultPrevented).toBe(false);
            expect(host.querySelector('[data-review-sheet="true"]')).not.toBeNull();
        } finally {
            fakeMenu.remove();
        }

        // 浮层关闭后再按一次 Esc，正常关掉核对单。
        const secondEsc = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
        window.dispatchEvent(secondEsc);
        await nextTick();
        expect(secondEsc.defaultPrevented).toBe(true);
        expect(host.querySelector('[data-review-sheet="true"]')).toBeNull();
    });

    test("M4 + S8：先开核对单再开全屏，按 Esc 先关全屏再关核对单；核对单开着时按快捷键 A 不误关核对单", async () => {
        const {host} = await mountArtifactPage({artifact: () => artifactFixture()});
        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]')).not.toBeNull();

        // 核对单开着时按 a 不误关核对单进入标注模式。
        const keyA = new KeyboardEvent("keydown", {key: "a", bubbles: true, cancelable: true});
        window.dispatchEvent(keyA);
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]')).not.toBeNull();

        // 再点全屏画布：全屏在核对单之后打开，第一次 Esc 应先退出全屏、保留核对单。
        host.querySelector<HTMLButtonElement>('[data-canvas-action="fullscreen"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-canvas-fullscreen="true"]')).not.toBeNull();

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(host.querySelector('[data-canvas-fullscreen="true"]')).toBeNull();
        expect(host.querySelector('[data-review-sheet="true"]')).not.toBeNull();

        // 第二次 Esc 关闭核对单。
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]')).toBeNull();
    });

    test("S6：全答提交后发布新版本 v2，清掉旧回执，底条不再停在“已提交”", async () => {
        startPanelData();
        const target = "w00022-dev-panel/t29-review/review";
        writeAnswerDraft(target, setDraftValue(emptyAnswerDraft(), "q1", "a", false));
        let current = artifactFixture();
        let rev = 1;
        const {host} = await mountArtifactPage({
            artifact: () => current,
            revisions: () => ({records: rev, activity: 1, sessions: 1, notify: 1, github: 1, now: 1}),
            onAnswerPost: () => {
                rev = 2;
                current = artifactFixture({
                    questions: [makeState(makeQ("q1", {label: "第一题"}), "answered", "a")],
                    answers: [{answerId: "ans-1", artifactVersion: 1, submittedAt: "2026-12-28T00:00:00.000Z", submittedBy: {kind: "developer", device: "local"}, values: {q1: "a"}, comments: {}, note: null}],
                });
                return {
                    data: {changed: true, commit: {committed: true, sha: "123456789abc", paths: [], viaOtherCommit: false}, answer: {answerId: "ans-1"}},
                };
            },
        });

        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!.click();
        await waitUntil("进入提交回执视图", () => host.querySelector('[data-sheet-view="submitted"]') !== null, {timeoutMs: 2_000});

        host.querySelector<HTMLButtonElement>('[data-sheet-action="close-after-submit"]')!.click();
        await nextTick();
        expect(host.querySelector('[data-dock-action="open-sheet"]')?.textContent?.trim()).toBe("已提交");

        // 模拟 Agent 随后发布 v2（通过 WS 推 records revision 变化触发重取）。
        rev = 3;
        current = artifactFixture({
            versions: [1, 2],
            latestVersion: 2,
            version: 2,
            questions: [makeState(makeQ("q1", {label: "第一题"}), "answered", "a"), makeState(makeQ("q2", {label: "第二题", since: 2}), "open")],
            answers: [{answerId: "ans-1", artifactVersion: 1, submittedAt: "2026-12-28T00:00:00.000Z", submittedBy: {kind: "developer", device: "local"}, values: {q1: "a"}, comments: {}, note: null}],
        });
        const ws = ctx.env.sockets().at(-1);
        ws?.open();
        ws?.push({type: "hello", instance: "i1", revisions: {records: 2, activity: 1, sessions: 1, notify: 1, github: 1, now: 1}});
        ws?.push({type: "changed", instance: "i1", parts: ["records"], revisions: {records: 3, activity: 1, sessions: 1, notify: 1, github: 1, now: 1}});
        await waitUntil("新版 v2 载入后底条切回核对提交", () => host.querySelector('[data-dock-action="open-sheet"]')?.textContent?.trim() === "核对提交", {timeoutMs: 2_000});
    });

    test("S8：AttachmentStrip 点开原图预览注册独立返回层，返回一次只关原图不连带关外层", async () => {
        const {installBackLayers, openBackLayer} = await import("../src/web/host/back-layers.js");
        const AttachmentStrip = (await import("../src/web/parts/AttachmentStrip.vue")).default;
        const router = createRouter({
            history: vueRouter.createWebHistory(),
            routes: [{path: "/", component: {render: () => h("div")}}],
        });
        await router.push("/");
        await router.isReady();
        installBackLayers(router);

        // 先开一层模拟外层核对单（depth=1）。
        let outerClosed = false;
        const releaseOuter = openBackLayer(() => {
            outerClosed = true;
        });
        try {
            await waitUntil("外层核对单垫到 depth=1", () => (window.history.state as {nbdevLayer?: number} | null)?.nbdevLayer === 1, {timeoutMs: 2_000});

            const host = mountApp(defineComponent({
                render: () => h(AttachmentStrip, {
                    label: "附图",
                    items: [{key: "img-1", name: "截图.png", src: "data:image/png;base64,iVBORw0KGgo=", state: "ready", error: null, width: 4, height: 3, size: 100}],
                }),
            }), (app) => app.use(router));

            const thumbBtn = host.querySelector<HTMLButtonElement>('button[aria-label="看大图：截图.png"]')!;
            expect(thumbBtn).not.toBeNull();
            thumbBtn.click();
            await nextTick();
            // ModalDialog 挂到 body，包含“在新标签页打开”链接，且历史垫到 depth=2。
            await waitUntil("附件原图预览打开并垫到 depth=2", () => document.body.textContent?.includes("在新标签页打开") === true && (window.history.state as {nbdevLayer?: number} | null)?.nbdevLayer === 2, {timeoutMs: 2_000});

            // 模拟按一次浏览器返回（回到 depth=1）：只关原图预览，外层核对单必须仍开着！
            window.history.back();
            await waitUntil("返回一次只关原图预览", () => document.body.textContent?.includes("在新标签页打开") === false, {timeoutMs: 2_000});
            expect(outerClosed).toBe(false);
            expect((window.history.state as {nbdevLayer?: number} | null)?.nbdevLayer).toBe(1);
        } finally {
            releaseOuter();
        }
    });

    test("S8：navigateFromLayers 在垫着 depth=1 时用 replace 离开并显式清零 nbdevLayer，不会被 reconcile 弹回原页", async () => {
        const {installBackLayers, navigateFromLayers, openBackLayer} = await import("../src/web/host/back-layers.js");
        const router = createRouter({
            history: vueRouter.createWebHistory(),
            routes: [
                {path: "/", component: {render: () => h("div", "home")}},
                {path: "/board-a", component: {render: () => h("div", "a")}},
                {path: "/task-1", component: {render: () => h("div", "task")}},
            ],
        });
        await router.push("/board-a");
        await router.isReady();
        installBackLayers(router);

        const release = openBackLayer(() => {});
        try {
            await waitUntil("垫到 depth=1", () => (window.history.state as {nbdevLayer?: number} | null)?.nbdevLayer === 1, {timeoutMs: 2_000});
            const lenBefore = window.history.length;
            navigateFromLayers(router, "/task-1?tab=files");
            await waitUntil("到达目标路由且 nbdevLayer 归 0", () => router.currentRoute.value.fullPath === "/task-1?tab=files" && (window.history.state as {nbdevLayer?: number} | null)?.nbdevLayer === 0, {timeoutMs: 2_000});
            // 留一拍让 afterEach -> reconcile 跑完，确认没有弹回 /board-a，也没有增加死历史条目。
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(router.currentRoute.value.fullPath).toBe("/task-1?tab=files");
            expect(window.history.length).toBe(lenBefore);
        } finally {
            release();
        }
    });

    test("R2：提交进行中收起核对单并点开画布大图 ArtifactLightbox，提交失败弹回核对单时先关大图避免层序倒置", async () => {
        const target = "w00022-dev-panel/t29-review/review";
        writeAnswerDraft(target, setDraftValue(emptyAnswerDraft(), "q1", "a", false));
        const submitGate = gate();
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture(),
            onAnswerPost: () => ({
                wait: submitGate.promise,
                status: 503,
                errors: [{code: "lock_timeout", message: "等锁超时"}],
            }),
        });

        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-sheet-action="close"]')!.click();
        await nextTick();

        // 提交在途期间，模拟画布 iframe 触发打开全窗放大看图 ArtifactLightbox。
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [{
                    src: "http://127.0.0.1:4491/a/p/main/artifacts/review/shot.png",
                    alt: "截图",
                    caption: "截图",
                    selector: "img",
                    page: null,
                    naturalWidth: 100,
                    naturalHeight: 80,
                    agentMarks: [],
                    hiddenCategories: [],
                    comparePartnerIndex: null,
                    compareRole: null,
                }],
            },
        }));
        await waitUntil("画布大图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});

        // 提交失败：必须先关掉画布大图再弹出核对单，让报错直接可见且返回层序不倒置。
        submitGate.open();
        await waitUntil("失败后自动弹回核对单", () => host.querySelector('[data-review-sheet="true"]') !== null, {timeoutMs: 2_000});
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') === null).toBe(true);
        expect(host.querySelector('[data-review-sheet="true"]')?.textContent).toContain("答复没有提交");
    });

    test("R6（M5 副路径）：在默认收起核对单的 0 历史板上关闭评审成功后，自动弹出核对单展示“评审关了”结果并清草稿", async () => {
        const target = "w00022-dev-panel/t29-review/review";
        writeAnswerDraft(target, setDraftValue(emptyAnswerDraft(), "q1", "a", false));
        let current = artifactFixture();
        const {host} = await mountArtifactPage({
            artifact: () => current,
            onClosePost: () => {
                current = artifactFixture({
                    state: "closed",
                    questions: [makeState(makeQ("q1", {label: "第一题", outcome: {kind: "withdrawn", in: 1, reason: "closed"}}), "withdrawn")],
                });
                return {
                    data: {changed: true, commit: {committed: true, sha: "cafe12345678", paths: [], viaOtherCommit: false}},
                };
            },
        });

        expect(host.querySelector('[data-review-sheet="true"]')).toBeNull();
        // 打开顶栏“更多”菜单 -> 点“关闭评审” -> 在确认框点“关闭评审”。
        host.querySelector<HTMLButtonElement>('[data-canvas-action="more"]')!.click();
        await waitUntil("更多菜单展开", () => [...document.body.querySelectorAll('[role="menuitem"]')].some((el) => el.textContent?.includes("关闭评审")), {timeoutMs: 2_000});
        const closeMenuItem = [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent?.includes("关闭评审"))!;
        closeMenuItem.click();
        await waitUntil("关闭确认框打开", () => document.body.querySelector('[role="alertdialog"]') !== null, {timeoutMs: 2_000});
        const confirmBtn = [...document.body.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find((btn) => btn.textContent?.includes("关闭评审"))!;
        confirmBtn.click();

        await waitUntil("关闭评审后自动弹出核对单展示成功通知", () => host.querySelector('[data-review-sheet="true"]')?.textContent?.includes("评审关了") === true, {timeoutMs: 2_000});
        expect(readAnswerDraftSummary(target)).toBeNull();
    });

    test("题目标题开头已有编号（如“1. 选模型”）时，核对单与底条跳题菜单不再重复加题号（t29 第 2 批）", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [
                    makeState(makeQ("q1", {label: "1. 选模型配置"}), "open"),
                    makeState(makeQ("q2", {label: "配色主题用哪套"}), "open"),
                ],
            }),
        });

        // 1. 核对单：第一题直接显示“1. 选模型配置”（不出现“1 1.”），第二题统一带点显示“2. 配色主题用哪套”。
        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        const q1Title = host.querySelector('[data-q-card="q1"] .nbdev-open-q')?.textContent?.replace(/\s+/gu, " ").trim();
        const q2Title = host.querySelector('[data-q-card="q2"] .nbdev-open-q')?.textContent?.replace(/\s+/gu, " ").trim();
        expect(q1Title).toBe("1. 选模型配置");
        expect(q2Title).toBe("2. 配色主题用哪套");
        host.querySelector<HTMLButtonElement>('[data-sheet-action="close"]')!.click();
        await nextTick();

        // 2. 底条跳题菜单同样不重复编号。
        host.querySelector<HTMLButtonElement>('[data-dock-action="progress"]')!.click();
        await waitUntil("跳题菜单打开", () => document.body.querySelectorAll('[role="menuitem"]').length >= 2, {timeoutMs: 2_000});
        const menuTexts = [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent?.replace(/\s+/gu, " ").trim() ?? "");
        expect(menuTexts.some((t) => t.includes("1. 选模型配置") && !t.includes("1. 1."))).toBe(true);
        expect(menuTexts.some((t) => t.includes("2. 配色主题用哪套"))).toBe(true);
    });

    test("放大看图：100% 态点图直接关、标注显隐与步进、底栏快捷作答与“按我说的来”实时同步到核对单（t29 第 2 批）", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [makeState(makeQ("q1", {label: "1. 顶栏布局"}), "open")],
            }),
        });

        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        const openLightbox = () => window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [{
                    src: "http://127.0.0.1:4491/a/p/main/artifacts/review/shot.png",
                    alt: "截图",
                    caption: "顶栏原图",
                    selector: "img",
                    page: null,
                    naturalWidth: 1440,
                    naturalHeight: 900,
                    agentMarks: [
                        {markId: "m#0", key: "绿1", categoryId: "g", color: "#0b7a53", box: {x: 10, y: 10, w: 20, h: 15}, label: "顶栏成组", reason: null, suggestion: "收成一行"},
                        {markId: "m#1", key: "红1", categoryId: "r", color: "#c2203f", box: {x: 50, y: 20, w: 20, h: 15}, label: "颜色过重", reason: null, suggestion: "用次要色"},
                    ],
                    hiddenCategories: [],
                    comparePartnerIndex: null,
                    compareRole: null,
                    questionId: "q1",
                    initialMarkId: "m#1",
                }],
            },
        }));

        openLightbox();
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});

        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;
        // 1. 初始聚焦 initialMarkId="m#1"（2/2），点上一处切到 1/2；眼形按钮切换标注显隐。
        expect(lb.querySelector('[data-lightbox-step="open"]')?.textContent).toContain("颜色过重");
        expect(lb.querySelector('[data-lightbox-step="open"]')?.textContent).toContain("2/2");
        lb.querySelector<HTMLButtonElement>('[data-lightbox-step="prev"]')!.click();
        await nextTick();
        expect(lb.querySelector('[data-lightbox-step="open"]')?.textContent).toContain("顶栏成组");
        expect(lb.querySelector('[data-lightbox-step="open"]')?.textContent).toContain("1/2");

        const toggleMarksBtn = lb.querySelector<HTMLButtonElement>('[data-lightbox-action="toggle-marks"]')!;
        toggleMarksBtn.click();
        await nextTick();
        expect(lb.querySelectorAll(".nbdev-lb-mark").length).toBe(0);
        toggleMarksBtn.click();
        await nextTick();
        expect(lb.querySelectorAll(".nbdev-lb-mark").length).toBe(2);

        // 2. 底栏快捷作答：先选“按我说的来”并写自由说明，验证同步写入草稿且不关闭放大层。
        const otherBtn = lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!;
        expect(otherBtn.getAttribute("aria-label")).toBe("其他，按我说的来");
        otherBtn.click();
        await nextTick();
        const otherInput = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        expect(otherInput !== null).toBe(true);
        otherInput.value = "在放大图里直接写的方案";
        otherInput.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);

        // 3. 输入框正在聚焦时点一下图先收起输入不关图，再点一下图才关闭放大看图。
        const stageImg = lb.querySelector<HTMLImageElement>('[data-lightbox-view="single"] img')!;
        stageImg.dispatchEvent(new MouseEvent("pointerdown", {button: 0, clientX: 200, clientY: 200, bubbles: true}));
        stageImg.dispatchEvent(new MouseEvent("click", {button: 0, clientX: 200, clientY: 200, bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);
        stageImg.dispatchEvent(new MouseEvent("pointerdown", {button: 0, clientX: 200, clientY: 200, bubbles: true}));
        stageImg.dispatchEvent(new MouseEvent("click", {button: 0, clientX: 200, clientY: 200, bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') === null).toBe(true);

        // 4. 打开核对单验证放大图里选的“按我说的来”与文字已经同步就位。
        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        const sheetOtherInput = host.querySelector<HTMLTextAreaElement>('[data-other-input="q1"]');
        expect(sheetOtherInput?.value).toBe("在放大图里直接写的方案");
    });

    test("B1：双指能缩放且不误关；拖出再拖回不误关；底栏聚焦输入按 Esc 先收起输入再关图；pointercancel 后不粘住拖拽", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [makeState(makeQ("q1", {label: "1. 顶栏布局"}), "open")],
            }),
        });
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        const emitOpen = () => window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [{
                    src: "http://127.0.0.1:4491/a/p/main/artifacts/review/shot.png",
                    alt: "截图",
                    caption: "顶栏原图",
                    selector: "img",
                    page: null,
                    naturalWidth: 1440,
                    naturalHeight: 900,
                    agentMarks: [],
                    hiddenCategories: [],
                    comparePartnerIndex: null,
                    compareRole: null,
                    questionId: "q1",
                }],
            },
        }));
        const mkPointer = (type: string, opts: {pointerId: number; clientX: number; clientY: number; button?: number}) => {
            const ev = new MouseEvent(type, {button: opts.button ?? 0, clientX: opts.clientX, clientY: opts.clientY, bubbles: true, cancelable: true});
            Object.defineProperty(ev, "pointerId", {value: opts.pointerId});
            return ev;
        };

        emitOpen();
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});
        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;
        const stage = lb.querySelector<HTMLElement>('[data-lightbox-view="single"]')!;
        const img = stage.querySelector<HTMLImageElement>("img")!;

        // 1. 1x 态单指拖出 120px 再拖回起点松手 + 派发 click：不能误关！
        img.dispatchEvent(mkPointer("pointerdown", {pointerId: 1, clientX: 200, clientY: 200}));
        window.dispatchEvent(mkPointer("pointermove", {pointerId: 1, clientX: 320, clientY: 200}));
        window.dispatchEvent(mkPointer("pointermove", {pointerId: 1, clientX: 201, clientY: 200}));
        window.dispatchEvent(mkPointer("pointerup", {pointerId: 1, clientX: 201, clientY: 200}));
        img.dispatchEvent(new MouseEvent("click", {button: 0, clientX: 201, clientY: 200, bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);

        // 2. 双指捏合放大：两指拉开距离放大（scale > 100%），松手派发 click 不误关！
        img.dispatchEvent(mkPointer("pointerdown", {pointerId: 10, clientX: 200, clientY: 200}));
        img.dispatchEvent(mkPointer("pointerdown", {pointerId: 11, clientX: 300, clientY: 200}));
        window.dispatchEvent(mkPointer("pointermove", {pointerId: 11, clientX: 400, clientY: 200}));
        window.dispatchEvent(mkPointer("pointerup", {pointerId: 11, clientX: 400, clientY: 200}));
        window.dispatchEvent(mkPointer("pointerup", {pointerId: 10, clientX: 200, clientY: 200}));
        img.dispatchEvent(new MouseEvent("click", {button: 0, clientX: 200, clientY: 200, bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);
        const zoomText = lb.querySelector("header .nbdev-num")?.textContent?.trim() ?? "";
        expect(Number.parseInt(zoomText, 10)).toBeGreaterThan(150);

        // 3. 放大态拖拽中途遇到 pointercancel：清理拖拽态，随后 pointermove 不再粘住平移。
        const box = stage.querySelector<HTMLElement>(".relative.shrink-0")!;
        img.dispatchEvent(mkPointer("pointerdown", {pointerId: 20, clientX: 200, clientY: 200}));
        window.dispatchEvent(mkPointer("pointermove", {pointerId: 20, clientX: 240, clientY: 220}));
        await nextTick();
        const transformBeforeCancel = box.style.transform;
        window.dispatchEvent(mkPointer("pointercancel", {pointerId: 20, clientX: 240, clientY: 220}));
        window.dispatchEvent(mkPointer("pointermove", {pointerId: 20, clientX: 360, clientY: 310}));
        await nextTick();
        expect(box.style.transform).toBe(transformBeforeCancel);

        // 4. 聚焦底栏“按我说的来”输入框后按一次 Esc：先收起输入不关图，再按一次 Esc 才关图。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!.click();
        await nextTick();
        const ta = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        ta.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);
        expect(lb.querySelector('[data-lightbox-other-pop="true"]') === null).toBe(true);

        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') === null).toBe(true);
    });

    test("S4：并排模式点缝隙关闭；已答多选题在放大底栏清空时提示错误并支持一键还原", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [
                    makeState(
                        makeQ("q-multi", {type: "multi", label: "多选题", options: [{value: "a", label: "甲"}, {value: "b", label: "乙"}]}),
                        "answered",
                        ["a"],
                    ),
                ],
            }),
        });
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/l.png", alt: "左", caption: "左图", selector: "img.l", page: null, naturalWidth: 800, naturalHeight: 600, agentMarks: [], hiddenCategories: [], comparePartnerIndex: 1, compareRole: "left", questionId: "q-multi"},
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/r.png", alt: "右", caption: "右图", selector: "img.r", page: null, naturalWidth: 800, naturalHeight: 600, agentMarks: [], hiddenCategories: [], comparePartnerIndex: 0, compareRole: "right", questionId: "q-multi"},
                ],
            },
        }));
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});
        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;

        // 1. 已答多选题点掉唯一已选项 -> 出现校验提示与“还原”钮；点还原后恢复原答案。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="a"]')!.click();
        await nextTick();
        expect(lb.querySelector('[data-lightbox-problem="true"]') !== null).toBe(true);
        lb.querySelector<HTMLButtonElement>('[data-lightbox-action="cancel-edit"]')!.click();
        await nextTick();
        expect(lb.querySelector('[data-lightbox-problem="true"]') === null).toBe(true);
        expect(lb.querySelector('[data-lightbox-option="a"]')?.getAttribute("aria-pressed")).toBe("true");

        // 2. 切到并排模式，点两图之间的外层网格缝隙 -> 关闭放大层。
        const sideBtn = [...lb.querySelectorAll<HTMLButtonElement>('[data-lightbox-compare-mode="true"] button')].find((b) => b.textContent?.includes("并排"))!;
        sideBtn.click();
        await nextTick();
        const sideGrid = lb.querySelector<HTMLElement>('[data-lightbox-view="side"]')!;
        sideGrid.dispatchEvent(new MouseEvent("pointerdown", {button: 0, clientX: 500, clientY: 300, bubbles: true}));
        sideGrid.dispatchEvent(new MouseEvent("click", {button: 0, clientX: 500, clientY: 300, bubbles: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') === null).toBe(true);
    });

    test("B2：放大底栏的“按我说的来”与文字题保留多行换行符，编辑后不损毁草稿换行", async () => {
        const target = "w00022-dev-panel/t29-review/review";
        let seed = setDraftValue(emptyAnswerDraft(), "q1", "__other__", false);
        seed = {...seed, comments: {q1: "第一行要求\n第二行要求"}, commenting: {q1: true}};
        seed = setDraftValue(seed, "q2", "第一行文字\n第二行文字", false);
        writeAnswerDraft(target, seed);

        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [
                    makeState(makeQ("q1", {label: "1. 顶栏布局"}), "open"),
                    makeState(makeQ("q2", {type: "text", label: "2. 补充意见", options: []}), "open"),
                ],
            }),
        });
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/a.png", alt: "a", caption: "图 1", selector: "img.a", page: null, naturalWidth: 800, naturalHeight: 600, agentMarks: [], hiddenCategories: [], comparePartnerIndex: null, compareRole: null, questionId: "q1"},
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/b.png", alt: "b", caption: "图 2", selector: "img.b", page: null, naturalWidth: 800, naturalHeight: 600, agentMarks: [], hiddenCategories: [], comparePartnerIndex: null, compareRole: null, questionId: "q2"},
                ],
            },
        }));
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});
        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;

        // 1. “按我说的来”已选中，重新点开输入浮层看到原换行符完整保留且可追加。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!.click();
        await nextTick();
        const otherTa = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        expect(otherTa.tagName).toBe("TEXTAREA");
        expect(otherTa.value).toBe("第一行要求\n第二行要求");
        otherTa.value = `${otherTa.value}\n第三行`;
        otherTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        // 2. 翻到下一张图（文字题 q2），验证多行草稿同样保留换行符。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-action="next"]')!.click();
        await nextTick();
        const textTa = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-text-input="true"]')!;
        expect(textTa.tagName).toBe("TEXTAREA");
        expect(textTa.value).toBe("第一行文字\n第二行文字");
        textTa.value = `开头\n${textTa.value}`;
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        // 3. 关闭放大层打开核对单，两题草稿均保留全部换行符。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-action="close"]')!.click();
        await nextTick();
        host.querySelector<HTMLButtonElement>('[data-dock-action="open-sheet"]')!.click();
        await nextTick();
        expect(host.querySelector<HTMLTextAreaElement>('[data-other-input="q1"]')?.value).toBe("第一行要求\n第二行要求\n第三行");
        expect(host.querySelector<HTMLTextAreaElement>('[data-q-card="q2"] textarea')?.value).toBe("开头\n第一行文字\n第二行文字");
    });

    test("放大底栏输入框（文字题与按我说的来）：1–4 行自动长高、超过 4 行框内滚动、图片区让位、清空缩回 1 行且兼容中文 IME 组字", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [
                    makeState(makeQ("q1", {label: "1. 顶栏布局"}), "open"),
                    makeState(makeQ("q2", {type: "text", label: "2. 补一句", options: []}), "open"),
                ],
            }),
        });
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 1,
                gallery: [
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/a.png", alt: "a", caption: "图 1", selector: "img.a", page: null, naturalWidth: 1440, naturalHeight: 900, agentMarks: [], hiddenCategories: [], comparePartnerIndex: null, compareRole: null, questionId: "q1"},
                    {src: "http://127.0.0.1:4491/a/p/main/artifacts/review/b.png", alt: "b", caption: "图 2", selector: "img.b", page: null, naturalWidth: 1440, naturalHeight: 900, agentMarks: [], hiddenCategories: [], comparePartnerIndex: null, compareRole: null, questionId: "q2"},
                ],
            },
        }));
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});
        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;
        const singleView = lb.querySelector<HTMLElement>('[data-lightbox-view="single"]')!;
        const textTa = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-text-input="true"]')!;

        // 1. 初始 1 行：高 18px、无滚动条；记录图片区初始底部让位。
        await nextTick();
        expect(textTa.style.height).toBe("18px");
        expect(textTa.style.overflowY).toBe("hidden");
        const pad1 = Number.parseFloat(singleView.style.paddingBottom) || 0;
        expect(pad1).toBeGreaterThanOrEqual(60);

        // 2. 写两行字：完整长高到 2 行（36px），图片区底部让位随之增大。
        textTa.value = "第一行说明\n第二行说明";
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(textTa.style.height).toBe("36px");
        expect(textTa.style.overflowY).toBe("hidden");
        const pad2 = Number.parseFloat(singleView.style.paddingBottom) || 0;
        expect(pad2).toBeGreaterThan(pad1);

        // 3. 粘贴四行字：完整长高到 4 行（72px），仍不出现滚动条，让位继续增大。
        textTa.value = "一\n二\n三\n四";
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(textTa.style.height).toBe("72px");
        expect(textTa.style.overflowY).toBe("hidden");
        const pad4 = Number.parseFloat(singleView.style.paddingBottom) || 0;
        expect(pad4).toBeGreaterThan(pad2);

        // 4. 超过四行（五行）：封顶在 4 行（72px，不切半行），切为框内滚动。
        textTa.value = "一\n二\n三\n四\n五";
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(textTa.style.height).toBe("72px");
        expect(textTa.style.overflowY).toBe("auto");

        // 5. 中文输入法组字期间按 Enter 选词不误失焦，且组字实时同步行高。
        textTa.focus();
        textTa.dispatchEvent(new Event("compositionstart", {bubbles: true}));
        textTa.value = "第一行\nzhong'wen";
        textTa.dispatchEvent(new Event("compositionupdate", {bubbles: true}));
        textTa.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await nextTick();
        expect(document.activeElement).toBe(textTa);
        expect(textTa.style.height).toBe("36px");
        textTa.value = "第一行\n中文确认";
        textTa.dispatchEvent(new Event("compositionend", {bubbles: true}));
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(textTa.style.height).toBe("36px");

        // 6. 清空后缩回 1 行，图片区让位同步恢复。
        textTa.value = "";
        textTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(textTa.style.height).toBe("18px");
        expect(textTa.style.overflowY).toBe("hidden");
        expect(Number.parseFloat(singleView.style.paddingBottom) || 0).toBe(pad1);

        // 7. 切到选择题 q1 点“按我说的来”：打开至少 4 行（72px），随内容长高到可用高度四成左右再滚动，右下角可拖高并记住手动高度，图片区同步让位，且 Esc 先收输入再关图。
        Object.defineProperty(window, "innerHeight", {configurable: true, value: 900});
        lb.querySelector<HTMLButtonElement>('[data-lightbox-action="prev"]')!.click();
        await nextTick();
        const padBeforeOther = Number.parseFloat(singleView.style.paddingBottom) || 0;
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!.click();
        await nextTick();
        const otherTa = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        expect(Number(otherTa.getAttribute("rows"))).toBeGreaterThanOrEqual(4);
        expect(Number.parseFloat(otherTa.style.height)).toBeGreaterThanOrEqual(72);
        expect(otherTa.style.overflowY).toBe("hidden");
        const padOtherMin = Number.parseFloat(singleView.style.paddingBottom) || 0;
        expect(padOtherMin).toBeGreaterThan(padBeforeOther);

        // 写 6 行：自动长高超过 4 行（108px），不滚动，图片区继续让位。
        otherTa.value = "一\n二\n三\n四\n五\n六";
        otherTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(Number.parseFloat(otherTa.style.height)).toBe(108);
        expect(otherTa.style.overflowY).toBe("hidden");
        expect(Number.parseFloat(singleView.style.paddingBottom) || 0).toBeGreaterThan(padOtherMin);

        // 写 25 行：封顶在可用高度的四成左右（<= 300px）并切为框内滚动。
        otherTa.value = Array.from({length: 25}, (_, i) => `第 ${i + 1} 行`).join("\n");
        otherTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        const capH = Number.parseFloat(otherTa.style.height);
        expect(capH).toBeGreaterThanOrEqual(216);
        expect(capH).toBeLessThanOrEqual(306);
        expect(otherTa.style.overflowY).toBe("auto");

        // 未手动拖过时清空缩回 4 行（72px），图片区恢复。
        otherTa.value = "";
        otherTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(otherTa.style.height).toBe("72px");
        expect(otherTa.style.overflowY).toBe("hidden");
        expect(Number.parseFloat(singleView.style.paddingBottom) || 0).toBe(padOtherMin);

        // 手动从右下角拖高到 210px 后，后续打字或清空都不覆盖这个高度，收起再开也记住。
        otherTa.style.height = "210px";
        otherTa.dispatchEvent(new Event("mouseup", {bubbles: true}));
        await nextTick();
        otherTa.value = "拖高后再打一行";
        otherTa.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        expect(otherTa.style.height).toBe("210px");
        expect(otherTa.style.overflowY).toBe("auto");
        // Enter 收起后再点“按我说的来”重新打开，记住的 210px 仍在。
        otherTa.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await nextTick();
        expect(lb.querySelector('[data-lightbox-other-pop="true"]')).toBeNull();
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!.click();
        await nextTick();
        const reopenedOtherTa = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        expect(reopenedOtherTa.style.height).toBe("210px");

        // Esc 先收起输入浮层，再按一次 Esc 才关图。
        reopenedOtherTa.focus();
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') !== null).toBe(true);
        expect(lb.querySelector('[data-lightbox-other-pop="true"]') === null).toBe(true);
        window.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await nextTick();
        expect(document.body.querySelector('[data-nbdev-lightbox="true"]') === null).toBe(true);
    });

    test("多选题放大作答：Enter 收起“按我说的来”后再点重新打开继续写；点“不选这项”取消勾选并清文字且支持撤回（t29 第 3 批）", async () => {
        const {host} = await mountArtifactPage({
            artifact: () => artifactFixture({
                questions: [makeState(makeQ("q-multi", {type: "multi", label: "哪些处需要改"}), "open")],
            }),
        });
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {
                type: "nbdev:lightbox-open",
                activeIndex: 0,
                gallery: [{
                    src: "http://127.0.0.1:4491/a/p/main/artifacts/review/shot.png",
                    alt: "截图",
                    caption: "多选题截图",
                    selector: "img",
                    page: null,
                    naturalWidth: 1440,
                    naturalHeight: 900,
                    agentMarks: [],
                    hiddenCategories: [],
                    comparePartnerIndex: null,
                    compareRole: null,
                    questionId: "q-multi",
                }],
            },
        }));
        await waitUntil("放大看图打开", () => document.body.querySelector('[data-nbdev-lightbox="true"]') !== null, {timeoutMs: 2_000});
        const lb = document.body.querySelector<HTMLElement>('[data-nbdev-lightbox="true"]')!;

        // 1. 先勾选一个普通项，再点“按我说的来”，输入文字并按 Enter 收起输入框。
        lb.querySelector<HTMLButtonElement>('[data-lightbox-option="a"]')!.click();
        await nextTick();
        const otherBtn = lb.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!;
        otherBtn.click();
        await nextTick();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("true");
        const ta1 = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        expect(ta1).not.toBeNull();
        ta1.value = "保留顶部栏";
        ta1.dispatchEvent(new Event("input", {bubbles: true}));
        ta1.dispatchEvent(new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}));
        await nextTick();
        expect(lb.querySelector('[data-lightbox-other-pop="true"]')).toBeNull();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("true");

        // 2. 收起后再点“按我说的来”：必须保持勾选并重新打开输入框，原有文字还在，可继续写。
        otherBtn.click();
        await nextTick();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("true");
        const ta2 = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]');
        expect(ta2).not.toBeNull();
        expect(ta2?.value).toBe("保留顶部栏");
        ta2!.value = "保留顶部栏，微调间距";
        ta2!.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        // 3. 输入框旁有可见的“不选这项”小按钮：点它取消勾选、清掉草稿说明不留隐形旧文字，且因先前写了字而给出“撤回”入口。
        const uncheckBtn = lb.querySelector<HTMLButtonElement>('[data-lightbox-other-uncheck="true"]');
        expect(uncheckBtn).not.toBeNull();
        expect(uncheckBtn!.textContent?.trim()).toBe("不选这项");
        uncheckBtn!.click();
        await nextTick();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("false");
        expect(lb.querySelector('[data-lightbox-other-pop="true"]')).toBeNull();
        expect(lb.querySelector<HTMLButtonElement>('[data-lightbox-option="a"]')!.getAttribute("aria-pressed")).toBe("true");
        // 草稿里的旧文字必须已清掉（打开核对单看不到隐形残留的注释文字）。
        expect(readAnswerDraft("w00022-dev-panel/t29-review/review")?.comments["q-multi"]).toBeUndefined();
        // 因为清空前写过字，显示轻量“撤回”条；点“撤回”恢复勾选与原文字。
        const undoBtn = lb.querySelector<HTMLButtonElement>('[data-lightbox-other-undo="true"]');
        expect(undoBtn).not.toBeNull();
        undoBtn!.click();
        await nextTick();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("true");
        const ta3 = lb.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]');
        expect(ta3?.value).toBe("保留顶部栏，微调间距");

        // 4. 清空文字后再点“不选这项”：直接取消勾选，不弹多余的撤回条。
        ta3!.value = "";
        ta3!.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        lb.querySelector<HTMLButtonElement>('[data-lightbox-other-uncheck="true"]')!.click();
        await nextTick();
        expect(otherBtn.getAttribute("aria-pressed")).toBe("false");
        expect(lb.querySelector('[data-lightbox-other-undo="true"]')).toBeNull();
    });

    test("页面自绘脚本发出 nbdev:page-error 后，底条亮“页面控件出错”直达核对单（t29 第 2 批）", async () => {
        const {host} = await mountArtifactPage({artifact: () => artifactFixture()});
        const iframe = host.querySelector<HTMLIFrameElement>("iframe")!;
        window.dispatchEvent(new MessageEvent("message", {
            source: iframe.contentWindow,
            data: {type: "nbdev:page-error", message: "ReferenceError: cardRender is not defined"},
        }));
        await nextTick();
        const errBtn = host.querySelector<HTMLButtonElement>('[data-dock-action="page-error-fallback"]');
        expect(errBtn !== null).toBe(true);
        errBtn!.click();
        await nextTick();
        expect(host.querySelector('[data-review-sheet="true"]') !== null).toBe(true);
    });

    test("Item 206：ReviewSheet 粘贴多图在光标处插入 [图 N]、删中间图同步清理且不重排旧引用、提交自动重排对齐 1..k、回执/历史/已答态均带编号", async () => {
        const ReviewSheet = (await import("../src/web/parts/ReviewSheet.vue")).default;
        let uploadSeq = 0;
        const uploadIds: string[] = [];
        ctx.env.respond((call) => {
            if (call.url === "/api/answer-uploads" && call.method === "POST") {
                uploadSeq += 1;
                const uploadId = uploadSeq.toString(16).padStart(32, "0");
                uploadIds.push(uploadId);
                return {data: {upload: {uploadId, name: `paste-${uploadSeq}.png`, mime: "image/png", size: 120, width: 10, height: 10}}};
            }
            return undefined;
        });

        const draft = ref<AnswerDraft>(emptyAnswerDraft());
        const uploads = useAnswerUploads(draft);
        const view = ref<"form" | "history" | "submitted">("form");
        const submitted: AnswerSubmission[] = [];
        const answers = ref<AnswerRecord[]>([]);
        const receipt = ref<{
            answerId: string | null;
            title: string;
            items: Array<{label: string; value: string; comment?: string | null}>;
            annotations: AnswerRecord["annotations"];
            note: string | null;
            attachmentCount: number;
            attachments?: AnswerRecord["attachments"];
        } | null>(null);

        const q1 = makeState(makeQ("q1", {label: "第一题", type: "single"}), "open");
        const q2 = makeState(makeQ("q2", {label: "第二题", type: "text", options: []}), "open");
        const questions = ref<QuestionState[]>([q1, q2]);

        const host = mountApp(defineComponent({
            render: () => h(ReviewSheet, {
                open: true,
                view: view.value,
                questions: questions.value,
                answers: answers.value,
                acks: [],
                latestVersion: 1,
                pending: false,
                slowText: "",
                disabledReason: null,
                errors: {},
                uploads: uploads.jobs.value,
                attachmentBase: "/api/answer-attachments/w00022-dev-panel/t29-review/review",
                receipt: receipt.value,
                draft: draft.value,
                "onUpdate:draft": (next: AnswerDraft) => (draft.value = next),
                "onUpdate:view": (next: "form" | "history" | "submitted") => (view.value = next),
                onAttach: (questionId: string | null, files: File[], seqs?: Array<number | null>) => {
                    void uploads.add(questionId, files, seqs);
                },
                onDismissUpload: (key: string) => uploads.dismiss(key),
                onSubmit: (payload: AnswerSubmission) => void submitted.push(payload),
            }),
        }));

        const makePaste = (name: string) => {
            const file = new File([imageBytes("png")], name, {type: "image/png"});
            const ev = new Event("paste", {bubbles: true, cancelable: true});
            Object.defineProperty(ev, "clipboardData", {value: {files: [file], items: []}});
            return ev;
        };

        // 1. 打开第 1 题说明框，在文字中间光标处连续 Ctrl+V 贴两张图。
        const q1Card = host.querySelector<HTMLElement>('[data-q-card="q1"]')!;
        q1Card.querySelector<HTMLButtonElement>('[data-q-action="open-note"]')!.click();
        await nextTick();
        const q1Note = q1Card.querySelector<HTMLTextAreaElement>('[data-note-input="q1"]')!;
        q1Note.value = "这里边框太粗";
        q1Note.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        q1Note.focus();
        q1Note.setSelectionRange(2, 2);

        q1Note.dispatchEvent(makePaste("shot-1.png"));
        await nextTick();
        expect(q1Note.value).toBe("这里 [图 1] 边框太粗");
        expect(q1Note.selectionStart).toBe(8);
        expect(document.activeElement).toBe(q1Note);

        // 紧接着连贴第 2 张，在光标后形成 [图 1][图 2]。
        q1Note.dispatchEvent(makePaste("shot-2.png"));
        await waitUntil("两张图上传完成", () => draft.value.attachments.length === 2, {timeoutMs: 2_000});
        await nextTick();
        expect(q1Note.value).toBe("这里 [图 1][图 2] 边框太粗");
        expect(q1Note.selectionStart).toBe(13);
        expect([...q1Card.querySelectorAll('[data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 1", "图 2"]);

        // 2. 删除图 1：文本里 [图 1] 干净移除，图 2 保持原编号不错指。
        const removeBtn1 = q1Card.querySelector<HTMLButtonElement>('button[aria-label^="去掉 图 1"]')!;
        expect(removeBtn1).not.toBeNull();
        removeBtn1.click();
        await nextTick();
        expect(draft.value.comments.q1).toBe("这里 [图 2] 边框太粗");
        await waitUntil("图 1 缩略图从 TransitionGroup 移出", () => q1Card.querySelectorAll('[data-tile-badge="true"]').length === 1, {timeoutMs: 2_000});
        expect([...q1Card.querySelectorAll('[data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 2"]);

        // 3. 总附言输入框粘贴图 3（应拿到递增序号 3），并手删文字题里的占位符验证不丢图。
        const sheetNote = host.querySelector<HTMLTextAreaElement>('[data-sheet-note="true"]')!;
        sheetNote.value = "整体参考";
        sheetNote.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        sheetNote.focus();
        sheetNote.setSelectionRange(4, 4);
        sheetNote.dispatchEvent(makePaste("shot-3.png"));
        await waitUntil("图 3 上传完成", () => draft.value.attachments.length === 2, {timeoutMs: 2_000});
        await nextTick();
        expect(draft.value.note).toBe("整体参考 [图 3]");

        // 第 2 题粘贴图 4 后，用户手动删掉文本里的 [图 4]，附件栏图 4 仍在且提交不丢图。
        const q2Text = host.querySelector<HTMLTextAreaElement>('[data-text-input="q2"]')!;
        q2Text.value = "文字说明";
        q2Text.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        q2Text.focus();
        q2Text.setSelectionRange(4, 4);
        q2Text.dispatchEvent(makePaste("shot-4.png"));
        await waitUntil("图 4 上传完成", () => draft.value.attachments.length === 3, {timeoutMs: 2_000});
        await nextTick();
        expect(draft.value.values.q2).toBe("文字说明 [图 4]");
        q2Text.value = "文字说明";
        q2Text.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();

        // 4. 提交：剩余图 2、3、4 连续重排为 [图 1]、[图 2]（图 4 虽被手删占位符仍随第 3 张上传，顺序完全一致）。
        host.querySelector<HTMLButtonElement>('[data-sheet-action="submit"]')!.click();
        await nextTick();
        expect(submitted).toHaveLength(1);
        const payload = submitted[0]!;
        expect(payload.comments.q1).toBe("这里 [图 1] 边框太粗");
        expect(payload.note).toBe("整体参考 [图 2]");
        expect(payload.values.q2).toBe("文字说明");
        expect(payload.attachments).toEqual([
            {uploadId: uploadIds[1]!, questionId: "q1"},
            {uploadId: uploadIds[2]!, questionId: null},
            {uploadId: uploadIds[3]!, questionId: "q2"},
        ]);

        // 5. 模拟服务端落盘 1.png、2.png、3.png 后，验证回执态、历史态、已答只读态均显示对应编号。
        const savedAttachments: AnswerRecord["attachments"] = [
            {key: "20261229T040000000Z-aaaa1111/1.png", questionId: "q1", name: "paste-2.png", mime: "image/png", size: 120, width: 10, height: 10},
            {key: "20261229T040000000Z-aaaa1111/2.png", questionId: null, name: "paste-3.png", mime: "image/png", size: 120, width: 10, height: 10},
            {key: "20261229T040000000Z-aaaa1111/3.png", questionId: "q2", name: "paste-4.png", mime: "image/png", size: 120, width: 10, height: 10},
        ];
        receipt.value = {
            answerId: "20261229T040000000Z-aaaa1111",
            title: "答了 1 题",
            items: [{label: "第一题", value: "", comment: payload.comments.q1}],
            annotations: [],
            note: payload.note,
            attachmentCount: 3,
            attachments: savedAttachments,
        };
        answers.value = [{
            answerId: "20261229T040000000Z-aaaa1111",
            artifactVersion: 1,
            submittedAt: "2026-12-29T04:00:00.000Z",
            submittedBy: {kind: "developer", device: "local"},
            values: payload.values,
            comments: payload.comments,
            note: payload.note,
            annotations: [],
            attachments: savedAttachments,
        }];
        view.value = "submitted";
        await nextTick();
        expect(host.textContent).toContain("这里 [图 1] 边框太粗");
        expect(host.textContent).toContain("整体参考 [图 2]");
        expect([...host.querySelectorAll('[data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 1", "图 2", "图 3"]);

        view.value = "history";
        await nextTick();
        expect(host.textContent).toContain("这里 [图 1] 边框太粗");
        expect(host.textContent).toContain("整体参考 [图 2]");
        expect([...host.querySelectorAll('[data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 1", "图 2", "图 3"]);

        // 已答只读态（q2 对应 3.png -> 图 3）
        draft.value = emptyAnswerDraft();
        questions.value = [
            makeState(makeQ("q1", {label: "第一题", type: "single"}), "answered", "a", payload.comments.q1),
            {
                question: makeQ("q2", {label: "第二题", type: "text", options: []}),
                state: "answered",
                answer: {
                    answerId: "20261229T040000000Z-aaaa1111",
                    value: "文字说明",
                    artifactVersion: 1,
                    submittedAt: "2026-12-29T04:00:00.000Z",
                    comment: null,
                    attachments: [savedAttachments[2]!],
                },
                stale: null,
            },
        ];
        questions.value[0]!.answer!.attachments = [savedAttachments[0]!];
        view.value = "form";
        await nextTick();
        expect([...host.querySelectorAll('[data-q-card="q1"] [data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 1"]);
        expect([...host.querySelectorAll('[data-q-card="q2"] [data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 3"]);
    });

    test("Item 206：LightboxBottomBar 的“按我说的来”输入框按 Ctrl+V 贴图立即在光标处插入 [图 1] 并显示带编号缩略图", async () => {
        const LightboxBottomBar = (await import("../src/web/parts/LightboxBottomBar.vue")).default;
        const draft = ref<AnswerDraft>({
            ...emptyAnswerDraft(),
            values: {q1: "__other__"},
            touched: {q1: true},
            comments: {q1: "看细节"},
        });
        const attached: Array<{questionId: string; names: string[]; seqs?: Array<number | null>}> = [];
        const host = mountApp(defineComponent({
            render: () => h(LightboxBottomBar, {
                question: makeState(makeQ("q1", {label: "选样式"}), "open"),
                questionIndex: 1,
                draft: draft.value,
                disabledReason: null,
                marks: [],
                activeMarkIndex: 0,
                onPickOption: (qId: string, val: unknown) => (draft.value = setDraftValue(draft.value, qId, val, false)),
                onUpdateComment: (qId: string, text: string) => (draft.value = {...draft.value, comments: {...draft.value.comments, [qId]: text}}),
                onAttach: (qId: string, files: File[], seqs?: Array<number | null>) => {
                    attached.push({questionId: qId, names: files.map((f) => f.name), seqs});
                    draft.value = {
                        ...draft.value,
                        attachments: [...draft.value.attachments, {
                            uploadId: "1".repeat(32),
                            questionId: qId,
                            name: files[0]!.name,
                            mime: "image/png",
                            size: 100,
                            width: 10,
                            height: 10,
                            seq: seqs?.[0] ?? 1,
                        }],
                    };
                },
            }),
        }));

        // 点“按我说的来”展开输入框，在末尾粘贴图片。
        host.querySelector<HTMLButtonElement>('[data-lightbox-option="__other__"]')!.click();
        await nextTick();
        const ta = host.querySelector<HTMLTextAreaElement>('[data-lightbox-other-input="true"]')!;
        ta.focus();
        ta.setSelectionRange(3, 3);
        const paste = new Event("paste", {bubbles: true, cancelable: true});
        Object.defineProperty(paste, "clipboardData", {value: {files: [new File([imageBytes("png")], "lb.png", {type: "image/png"})], items: []}});
        ta.dispatchEvent(paste);
        await nextTick();

        expect(paste.defaultPrevented).toBe(true);
        expect(draft.value.comments.q1).toBe("看细节 [图 1]");
        expect(attached).toEqual([{questionId: "q1", names: ["lb.png"], seqs: [1]}]);
        expect([...host.querySelectorAll('[data-tile-badge="true"]')].map((el) => el.textContent?.trim())).toEqual(["图 1"]);
    });
});
