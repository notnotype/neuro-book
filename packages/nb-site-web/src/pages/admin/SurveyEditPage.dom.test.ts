/**
 * 管理面板的出题页（`SurveyEditPage.vue`）：装起整个站点（`testing/site-harness.ts`），以管理员身份打开一份草稿，反馈接口由
 * `testing/feedback-answers.ts` 的假接口回答，停顿计时由手动时钟推进。断言保存队列的先后与合并、状态格的先后与读屏播报、版本冲突
 * 之后停下与重新读出、回应丢了之后核对服务端那一份、新题与新选项的编号、删题前的确认、上移下移后的焦点、预览里清空的数字框、
 * 发布前的校验与确认、发布失败后重读、离开时的拦截与关窗口时的询问、页面卸载后不再保存、满 5 份，以及路由与问卷状态对不上时换页。
 * 真实布局（错误行不推动编辑区、窄窗口的抽屉）在 `e2e/surveys.e2e.ts`。
 */

import {CLOSES_WITHIN_DAYS} from "@notnotype/nb-site-feedback-contract/constants";
import {afterEach, describe, expect, it, vi} from "vitest";

import zhCN from "../../locales/zh-CN.json";
import {closesAfter, feedbackFailure, feedbackHandlers, FEEDBACK_URLS, publishedDetail, surveyDetail} from "../../testing/feedback-answers";
import type {FakeSurvey, FeedbackServer} from "../../testing/feedback-answers";
import {cleanUp, held, nextTask, openMenu, SETTLE_TIMEOUT_MS, settledAt, startAt, stopKeepingStorage} from "../../testing/site-harness";
import type {Handler, Harness} from "../../testing/site-harness";
import adminZhCN from "./locales/zh-CN.json";
import {SAVE_PAUSE_MS} from "./surveys/save-queue";

const text = adminZhCN.admin.surveys;
const editor = text.editor;
const ID = "draft-1";
const PUT = `PUT ${FEEDBACK_URLS.survey(ID)}`;

afterEach(cleanUp);

const fill = (template: string, values: Readonly<Record<string, string | number>>): string => template.replace(/\{\{(\w+)\}\}/gu, (_match, key: string) => String(values[key]));

interface Opened {
    readonly harness: Harness;
    readonly survey: FakeSurvey;
}

async function openEditor(options: {readonly survey?: FakeSurvey; readonly otherPublished?: number; readonly handlers?: (fake: FeedbackServer) => Readonly<Record<string, Handler>>} = {}): Promise<Opened> {
    const survey = options.survey ?? {detail: surveyDetail(ID), responses: []};
    const fake: FeedbackServer = {surveys: [survey], otherPublished: options.otherPublished ?? 0};
    const harness = startAt(`/admin/surveys/${survey.detail.id}/edit`, {session: {role: "admin", consentRequired: false}, handlers: {...feedbackHandlers(fake), ...options.handlers?.(fake)}});
    await settledAt(harness, `/admin/surveys/${survey.detail.id}/edit`, "admin-survey-edit");
    await vi.waitFor(() => expect(saveCell(harness)).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return {harness, survey};
}

function page(harness: Harness): HTMLElement {
    return harness.target.querySelector<HTMLElement>('[data-site-page="admin-survey-edit"]')!;
}

function saveCell(harness: Harness): HTMLElement | null {
    return harness.target.querySelector<HTMLElement>("[data-survey-save-state]");
}

function saveState(harness: Harness): string | undefined {
    return saveCell(harness)?.dataset.surveySaveState;
}

function statusText(harness: Harness): string {
    return saveCell(harness)?.textContent?.replace(/\s+/gu, " ").trim() ?? "";
}

/** 用 `<label for>` 找到的控件。 */
type Field = HTMLInputElement | HTMLTextAreaElement;

/** 写进输入框或多行框：同 `site-harness.ts` 的 `type`，也收多行框。 */
function type(input: Field, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
}

/** 离开输入框：同 `site-harness.ts` 的 `leaveField`，也收多行框。 */
function leaveField(input: Field): void {
    input.dispatchEvent(new Event("change", {bubbles: true}));
    input.dispatchEvent(new FocusEvent("blur"));
    input.dispatchEvent(new FocusEvent("focusout", {bubbles: true}));
}

function field(harness: Harness, label: string): Field {
    const found = [...page(harness).querySelectorAll<HTMLLabelElement>("label[for]")].find((element) => element.textContent?.trim() === label);
    if (found === undefined) throw new Error(`没有“${label}”这一项`);
    return document.getElementById(found.htmlFor) as Field;
}

function button(harness: Harness, label: string): HTMLButtonElement {
    const found = [...page(harness).querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === label);
    if (found === undefined) throw new Error(`没有“${label}”按钮`);
    return found;
}

function publishButton(harness: Harness): HTMLButtonElement {
    return page(harness).querySelector<HTMLButtonElement>("[data-survey-publish]")!;
}

function puts(harness: Harness): {revision: number; title?: string; intro?: string; questions?: {id: string; options?: {id: string}[]}[]}[] {
    return harness.requests.filter((request) => request.method === "PUT").map((request) => request.body as {revision: number; title?: string; intro?: string});
}

function questionIds(harness: Harness): string[] {
    return [...page(harness).querySelectorAll<HTMLElement>("[data-survey-question-card]")].map((card) => card.dataset.surveyQuestionCard ?? "");
}

async function confirmDialog(): Promise<HTMLElement> {
    await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
    return document.body.querySelector<HTMLElement>("[data-site-admin-confirm]")!;
}

function pressSave(): void {
    window.dispatchEvent(new KeyboardEvent("keydown", {key: "s", ctrlKey: true, bubbles: true, cancelable: true}));
}

/** 关窗口、刷新时页面有没有让浏览器问一句（`beforeunload` 被 `preventDefault`）。 */
function unloadPrevented(): boolean {
    const event = new Event("beforeunload", {cancelable: true});
    window.dispatchEvent(event);
    return event.defaultPrevented;
}

/** 页头里给读屏播报的那一格（状态格本身不播）。 */
function spoken(harness: Harness): string {
    return page(harness).querySelector<HTMLElement>('header [role="status"]')?.textContent?.trim() ?? "";
}

function confirmButton(dialog: HTMLElement): HTMLButtonElement {
    return dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!;
}

function cancelButton(dialog: HTMLElement): HTMLButtonElement {
    return [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === adminZhCN.admin.list.cancel)!;
}

async function dialogClosed(): Promise<void> {
    await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
}

function publishBodies(harness: Harness): unknown[] {
    return harness.requests.filter((request) => request.path === FEEDBACK_URLS.publish(ID)).map((request) => request.body);
}

/** 第一次 `PUT` 在服务端生效了，回应却没到页面（`fetch` 失败，页面得到的是网络错）；之后的照常回答。 */
function losingFirstReply(fake: FeedbackServer): Readonly<Record<string, Handler>> {
    let lost = true;
    return {
        [PUT]: async (body, server, query) => {
            const response = await feedbackHandlers(fake)[PUT]!(body, server, query);
            if (!lost) return response;
            lost = false;
            throw new TypeError("回应在路上丢了");
        },
    };
}

describe("保存队列", () => {
    it("改了停顿到点才保存；保存在途时又到了时机，等它回来再发一次，带上一次回应的 revision，期间的改动都合进去", async () => {
        let fake: FeedbackServer | undefined;
        const hold = held((body, server, query) => feedbackHandlers(fake!)[PUT]!(body, server, query));
        // 只拦第一次保存；之后的照常回答。
        const {harness, survey} = await openEditor({handlers: (value) => {
            fake = value;
            return {[PUT]: (body, server, query) => (hold.asked ? feedbackHandlers(value)[PUT]!(body, server, query) : hold.handler(body, server, query))};
        }});

        type(field(harness, editor.fields.title), "新标题 A");
        harness.clock.advance(SAVE_PAUSE_MS - 1);
        await nextTask();
        expect(puts(harness)).toEqual([]);
        harness.clock.advance(1);
        await vi.waitFor(() => expect(hold.asked).toBe(true));
        expect(saveState(harness)).toBe("saving");

        // 第一次还没回：再改两处，失焦与 Ctrl+S 都只记一笔。
        type(field(harness, editor.fields.intro), "第二处改动");
        leaveField(field(harness, editor.fields.intro));
        pressSave();
        await nextTask();
        expect(puts(harness)).toHaveLength(1);

        hold.release();
        await vi.waitFor(() => expect(puts(harness)).toHaveLength(2));
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));
        expect(puts(harness).map(({revision, title, intro}) => ({revision, title, intro}))).toEqual([
            {revision: 3, title: "新标题 A", intro: "三道题，一分钟。"},
            {revision: 4, title: "新标题 A", intro: "第二处改动"},
        ]);
        expect(survey.detail.revision).toBe(5);
        await vi.waitFor(() => expect(statusText(harness)).toBe(fill(editor.saved, {time: localTime(harness.clock.now())})));
        expect(page(harness).querySelector("h1")?.textContent?.trim()).toBe("新标题 A");
    });

    it("草稿不合草稿的规则时不发，状态格写还有几处要改；改对了照常保存", async () => {
        const {harness} = await openEditor();
        const title = field(harness, editor.fields.title);
        type(title, "长".repeat(81));
        harness.clock.advance(SAVE_PAUSE_MS);
        leaveField(title);
        await nextTask();
        expect(puts(harness)).toEqual([]);
        expect(saveCell(harness)!.dataset.surveyIssues).toBe("1");
        await vi.waitFor(() => expect(statusText(harness)).toBe(fill(editor.issuesToSave, {count: 1})));
        expect(page(harness).querySelector('[data-survey-error="title"]')?.textContent).not.toBe("");

        type(title, "改短了");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(puts(harness)).toHaveLength(1));
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));
        expect(saveCell(harness)!.dataset.surveyIssues).toBe("0");
    });

    it("保存失败：状态格写原因与“重试”，下一次时机照常重发；“重试”就是现在再发", async () => {
        let fail = true;
        const {harness} = await openEditor({
            handlers: (fake) => ({[PUT]: (body, server, query) => (fail ? feedbackFailure({error: {code: "unavailable"}}, 503) : feedbackHandlers(fake)[PUT]!(body, server, query))}),
        });
        type(field(harness, editor.fields.title), "要存的标题");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("failed"));
        await vi.waitFor(() => expect(statusText(harness)).toContain(fill(editor.saveFailed, {reason: zhCN.errors.feedback.unavailable})));
        expect(spoken(harness)).toBe(fill(editor.saveFailed, {reason: zhCN.errors.feedback.unavailable}));

        fail = false;
        button(harness, editor.retrySave).click();
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));
        expect(puts(harness)).toHaveLength(2);
    });

    it("“正在保存”“已保存”不给读屏播报", async () => {
        const hold = held((body, server, query) => feedbackHandlers(fake!)[PUT]!(body, server, query));
        let fake: FeedbackServer | undefined;
        const {harness} = await openEditor({handlers: (value) => {
            fake = value;
            return {[PUT]: hold.handler};
        }});
        type(field(harness, editor.fields.title), "要存的标题");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(statusText(harness)).toBe(editor.saving));
        expect(spoken(harness)).toBe("");
        hold.release();
        await vi.waitFor(() => expect(statusText(harness)).toBe(fill(editor.saved, {time: localTime(harness.clock.now())})));
        expect(spoken(harness)).toBe("");
    });

    it("没存上之后又改成不合规则的：状态格写还有几处要改，不给发不出去的“重试”", async () => {
        const {harness} = await openEditor({handlers: () => ({[PUT]: () => feedbackFailure({error: {code: "unavailable"}}, 503)})});
        const title = field(harness, editor.fields.title);
        type(title, "要存的标题");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("failed"));

        type(title, "长".repeat(81));
        await vi.waitFor(() => expect(statusText(harness)).toBe(fill(editor.issuesToSave, {count: 1})));
        expect(saveState(harness)).toBe("failed");
        expect([...saveCell(harness)!.querySelectorAll("button")]).toEqual([]);
        expect(spoken(harness)).toBe(fill(editor.issuesToSave, {count: 1}));
    });
});

describe("回应丢了之后", () => {
    it("其实已经存上：重发撞上 stale_revision 时读一次服务端那一份，与发出的相同就认它的 revision，接着存后面的改动", async () => {
        const {harness, survey} = await openEditor({handlers: losingFirstReply});
        const title = field(harness, editor.fields.title);
        type(title, "第一次");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("failed"));
        expect(survey.detail).toMatchObject({title: "第一次", revision: 4});

        type(title, "第二次");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(puts(harness)).toHaveLength(3));
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));
        expect(puts(harness).map(({revision, title: sent}) => ({revision, title: sent}))).toEqual([
            {revision: 3, title: "第一次"},
            {revision: 3, title: "第二次"},
            {revision: 4, title: "第二次"},
        ]);
        expect(survey.detail).toMatchObject({title: "第二次", revision: 5});
        expect(publishButton(harness).disabled).toBe(false);
    });

    it("服务端那一份与发出的不同（别人改过）：照常进冲突", async () => {
        const {harness, survey} = await openEditor({handlers: losingFirstReply});
        const title = field(harness, editor.fields.title);
        type(title, "第一次");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("failed"));
        survey.detail = {...survey.detail, title: "别人改的标题", revision: survey.detail.revision + 1};

        type(title, "第二次");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("stale"));
        expect(puts(harness)).toHaveLength(2);
        expect(survey.detail.title).toBe("别人改的标题");
        expect(publishButton(harness).disabled).toBe(true);
    });
});

describe("版本冲突", () => {
    it("stale_revision 之后：状态格写冲突（排在“还有几处要改”之前），发布不可用，不再自动保存；“重新读出”先确认，确认后换成服务端那一份", async () => {
        const {harness, survey} = await openEditor({handlers: () => ({[PUT]: () => feedbackFailure({error: {code: "stale_revision"}}, 409)})});
        const title = field(harness, editor.fields.title);
        type(title, "我的改动");
        leaveField(title);
        await vi.waitFor(() => expect(saveState(harness)).toBe("stale"));
        expect(publishButton(harness).disabled).toBe(true);
        expect(title.disabled).toBe(false);

        // 冲突之后再改，改成不合规则的：状态格仍写冲突，不发保存。
        type(title, "长".repeat(81));
        harness.clock.advance(SAVE_PAUSE_MS);
        leaveField(title);
        pressSave();
        await nextTask();
        expect(puts(harness)).toHaveLength(1);
        expect(saveState(harness)).toBe("stale");
        expect(saveCell(harness)!.dataset.surveyIssues).toBe("1");
        await vi.waitFor(() => expect(statusText(harness)).toContain(editor.stale));

        survey.detail = {...survey.detail, title: "别人改的标题", revision: survey.detail.revision + 1};
        button(harness, editor.reload).click();
        const dialog = await confirmDialog();
        expect(dialog.textContent).toContain(editor.discard.title);
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await vi.waitFor(() => expect(field(harness, editor.fields.title).value).toBe("别人改的标题"));
        expect(saveState(harness)).toBe("saved");
        expect(publishButton(harness).disabled).toBe(false);
        expect(puts(harness)).toHaveLength(1);
    });
});

describe("编号", () => {
    it("新题取已用过的最大题号加一；新选项取整份草稿里已用过的最大选项号加一；删掉号最大的题再加，不拿回旧号", async () => {
        const {harness} = await openEditor();
        expect(questionIds(harness)).toEqual(["q1", "q2", "q3"]);
        button(harness, editor.questions.add).click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q1", "q2", "q3", "q4"]));

        // 新题带两个空选项（o4、o5），所以第 1 题新加的选项是 o6。
        const first = page(harness).querySelector<HTMLElement>('[data-survey-question-card="q1"]')!;
        [...first.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === editor.questions.addOption)!.click();
        await nextTask();

        // 删掉 q4 再加一题：是 q5。
        const last = page(harness).querySelector<HTMLElement>('[data-survey-question-card="q4"]')!;
        await openMenu(last.querySelector<HTMLElement>("[aria-haspopup]")!);
        document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q1", "q2", "q3"]));
        button(harness, editor.questions.add).click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q1", "q2", "q3", "q5"]));

        // 新题空着、不合草稿规则也没关系：编号只看已用过的号。补上题干与选项再存，看存出去的 id。
        const card = page(harness).querySelector<HTMLElement>('[data-survey-question-card="q5"]')!;
        const inputs = [...card.querySelectorAll<HTMLInputElement>("input")];
        type(inputs[0]!, "新题");
        for (const [index, input] of inputs.slice(1).entries()) type(input, `选项 ${index + 1}`);
        const firstInputs = [...first.querySelectorAll<HTMLInputElement>("input")];
        type(firstInputs.at(-1)!, "新选项");
        pressSave();
        // 开菜单时焦点离开编辑区，已经存过一次；看的是最后这一次。
        await vi.waitFor(() => expect(puts(harness).at(-1)?.questions?.[3]).toMatchObject({id: "q5"}));
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));
        const saved = puts(harness).at(-1)!.questions!;
        expect(saved.map((question) => question.id)).toEqual(["q1", "q2", "q3", "q5"]);
        expect(saved[0]!.options!.map((option) => option.id)).toEqual(["o1", "o2", "o3", "o6"]);
        expect(saved[3]!.options!.map((option) => option.id)).toEqual(["o7", "o8"]);
    });
});

describe("删题与挪题", () => {
    it("删一道写了字的题先确认，取消就不删；空题直接删（见“编号”）", async () => {
        const {harness} = await openEditor();
        const removeFirst = async (): Promise<HTMLElement> => {
            await openMenu(page(harness).querySelector<HTMLElement>(`[aria-label="${fill(editor.questions.more, {index: 1})}"]`)!);
            document.body.querySelector<HTMLElement>('[role="menuitem"]')!.click();
            return confirmDialog();
        };

        let dialog = await removeFirst();
        expect(dialog.textContent).toContain(fill(editor.removeQuestion.title, {index: 1}));
        expect(questionIds(harness)).toEqual(["q1", "q2", "q3"]);
        cancelButton(dialog).click();
        await dialogClosed();
        expect(questionIds(harness)).toEqual(["q1", "q2", "q3"]);

        dialog = await removeFirst();
        confirmButton(dialog).click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q2", "q3"]));
    });

    it("上移、下移之后焦点留在刚点的按钮上；挪到头、这个按钮停用了，焦点到另一个方向的按钮", async () => {
        const {harness} = await openEditor();
        const moveButton = (id: string, label: string): HTMLButtonElement => page(harness).querySelector<HTMLButtonElement>(`[data-survey-question-card="${id}"] button[aria-label="${label}"]`)!;

        moveButton("q1", editor.questions.moveDown).click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q2", "q1", "q3"]));
        await vi.waitFor(() => expect(document.activeElement).toBe(moveButton("q1", editor.questions.moveDown)));

        moveButton("q1", editor.questions.moveDown).click();
        await vi.waitFor(() => expect(questionIds(harness)).toEqual(["q2", "q3", "q1"]));
        expect(moveButton("q1", editor.questions.moveDown).disabled).toBe(true);
        await vi.waitFor(() => expect(document.activeElement).toBe(moveButton("q1", editor.questions.moveUp)));
    });
});

describe("预览", () => {
    it("清空“最多选几项”“最多几个字”：预览按没写处理，不出现 NaN 或没填的占位", async () => {
        const detail = surveyDetail(ID, {
            questions: [
                {id: "q1", kind: "multi", prompt: "你常用哪些功能？", required: true, options: [{id: "o1", label: "大纲"}, {id: "o2", label: "设定"}, {id: "o3", label: "对话"}], maxChoices: 2},
                {id: "q2", kind: "text", prompt: "还想要什么？", required: true, maxLength: 500},
            ],
        });
        const {harness} = await openEditor({survey: {detail, responses: []}});
        button(harness, editor.preview).click();
        await vi.waitFor(() => expect(document.body.querySelector('[role="dialog"]')).not.toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        const drawer = document.body.querySelector<HTMLElement>('[role="dialog"]')!;
        const limit = fill(text.preview.dialog.multiLimit, {max: 2});
        const count = fill(text.preview.dialog.count, {count: 0, max: 500});
        await vi.waitFor(() => {
            expect(drawer.textContent).toContain(limit);
            expect(drawer.textContent).toContain(count);
        });

        const numberBox = (id: string, label: string): HTMLInputElement => page(harness).querySelector<HTMLInputElement>(`[data-survey-question-card="${id}"] [title="${label}"] input`)!;
        type(numberBox("q1", editor.questions.maxChoicesLabel), "");
        type(numberBox("q2", editor.questions.maxLengthLabel), "");
        await vi.waitFor(() => {
            expect(drawer.textContent).not.toContain(limit);
            expect(drawer.textContent).not.toContain(count);
        });
        expect(drawer.textContent).toContain("你常用哪些功能？");
        // 文案接口收到 NaN 时不填这个占位，留下原样的“{{max}}”；两种都不该出现。
        expect(drawer.textContent).not.toMatch(/NaN|\{\{/u);

        // 抽屉顶上的无底槽 ViewSwitch 切到发送步并切回作答步。
        drawer.querySelector<HTMLButtonElement>('[data-survey-preview-step] [role="radio"][data-value="send"]')!.click();
        await vi.waitFor(() => expect(drawer.textContent).toContain(text.preview.dialog.summary));
        drawer.querySelector<HTMLButtonElement>('[data-survey-preview-step] [role="radio"][data-value="answer"]')!.click();
        await vi.waitFor(() => expect(drawer.textContent).toContain("你常用哪些功能？"));
    });
});

describe("发布", () => {
    it("不合发布的规则：点发布不弹确认框，原因写在那一项下面，状态格写还有几处要改；不发发布请求", async () => {
        const {harness} = await openEditor({survey: {detail: surveyDetail(ID, {closesAt: null}), responses: []}});
        publishButton(harness).click();
        await vi.waitFor(() => expect(saveCell(harness)!.dataset.surveyIssues).toBe("1"));
        await vi.waitFor(() => expect(statusText(harness)).toBe(fill(editor.issuesToPublish, {count: 1})));
        expect(page(harness).querySelector('[data-survey-error="closesAt"]')?.textContent).toBe(text.issues.closesAtMissing);
        await nextTask();
        expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull();
        expect(harness.requests.filter((request) => request.path === FEEDBACK_URLS.publish(ID))).toEqual([]);
    });

    it("先等在途的保存回来，合规则时弹确认框（写着题数、截止、上限、邀请条件），确认后带保存回应的 revision 发布，换成结果页", async () => {
        const hold = held((body, server, query) => feedbackHandlers(fake!)[PUT]!(body, server, query));
        let fake: FeedbackServer | undefined;
        const {harness, survey} = await openEditor({handlers: (value) => {
            fake = value;
            return {[PUT]: hold.handler};
        }});
        type(field(harness, editor.fields.title), "改过的标题");
        publishButton(harness).click();
        await vi.waitFor(() => expect(hold.asked).toBe(true));
        await nextTask();
        expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull();
        hold.release();

        const dialog = await confirmDialog();
        expect(dialog.textContent).toContain(fill(editor.publishConfirm.title, {title: "改过的标题"}));
        expect(dialog.textContent).toContain(fill(editor.publishConfirm.questionsValue, {count: 3}));
        expect(dialog.textContent).toContain(text.editor.audience.any);
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await settledAt(harness, `/admin/surveys/${ID}`, "admin-survey");
        const publish = harness.requests.find((request) => request.path === FEEDBACK_URLS.publish(ID));
        expect(publish?.body).toEqual({revision: 4});
        expect(survey.detail.state).toBe("published");
    });

    it("已发布且没结束的已有 5 份：发布不可用，页头写原因", async () => {
        const {harness} = await openEditor({otherPublished: 5});
        expect(publishButton(harness).disabled).toBe(true);
        expect(page(harness).textContent).toContain(fill(editor.full, {count: 5, max: 5}));
    });

    it("截止设在几分钟后、过一阵不改任何字再点发布：按点的那一刻判，截止已过，不弹确认框", async () => {
        const {harness} = await openEditor({survey: {detail: surveyDetail(ID, {closesAt: closesAfter(5 / (24 * 60))}), responses: []}});
        harness.clock.advance(10 * 60_000);
        publishButton(harness).click();
        await vi.waitFor(() => expect(page(harness).querySelector('[data-survey-error="closesAt"]')?.textContent).toBe(fill(text.issues.closesAtRange, {days: CLOSES_WITHIN_DAYS})));
        await nextTask();
        expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull();
        expect(publishBodies(harness)).toEqual([]);
    });
});

describe("发布失败后重读", () => {
    it("草稿已被别人改过（stale_revision）：页面换成服务端那一份，确认框留着写原因；再确认带新的 revision 发布", async () => {
        const {harness, survey} = await openEditor();
        publishButton(harness).click();
        const dialog = await confirmDialog();
        survey.detail = {...survey.detail, title: "别人改的标题", revision: survey.detail.revision + 1};
        confirmButton(dialog).click();

        await vi.waitFor(() => expect(field(harness, editor.fields.title).value).toBe("别人改的标题"), {timeout: SETTLE_TIMEOUT_MS});
        expect(dialog.textContent).toContain(fill(editor.publishConfirm.title, {title: "别人改的标题"}));
        expect(dialog.textContent).toContain(zhCN.errors.feedback.stale_revision);
        confirmButton(dialog).click();
        await settledAt(harness, `/admin/surveys/${ID}`, "admin-survey");
        expect(publishBodies(harness)).toEqual([{revision: 3}, {revision: 4}]);
    });

    it("已经发布了（not_draft）：换成结果页", async () => {
        const {harness, survey} = await openEditor();
        publishButton(harness).click();
        const dialog = await confirmDialog();
        survey.detail = publishedDetail(ID);
        confirmButton(dialog).click();
        await settledAt(harness, `/admin/surveys/${ID}`, "admin-survey");
    });

    it("期间别处发布满了 5 份（too_many_published）：发布不可用，页头写原因", async () => {
        let server: FeedbackServer | undefined;
        const {harness} = await openEditor({handlers: (fake) => {
            server = fake;
            return {};
        }});
        publishButton(harness).click();
        const dialog = await confirmDialog();
        server!.otherPublished = 5;
        confirmButton(dialog).click();
        await vi.waitFor(() => expect(publishButton(harness).disabled).toBe(true), {timeout: SETTLE_TIMEOUT_MS});
        expect(page(harness).textContent).toContain(fill(editor.full, {count: 5, max: 5}));
        expect(dialog.textContent).toContain(zhCN.errors.feedback.too_many_published);
    });
});

describe("离开", () => {
    it("没存上的改动先存完再走", async () => {
        const {harness, survey} = await openEditor();
        type(field(harness, editor.fields.title), "走之前存");
        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        expect(survey.detail.title).toBe("走之前存");
    });

    it("存不上时问一句：留下就不走，确认离开才走", async () => {
        const {harness} = await openEditor({handlers: () => ({[PUT]: () => feedbackFailure({error: {code: "unavailable"}}, 503)})});
        type(field(harness, editor.fields.title), "存不上的标题");
        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        let dialog = await confirmDialog();
        expect(dialog.textContent).toContain(editor.leave.title);
        expect(harness.site.router.currentRoute.value.fullPath).toBe(`/admin/surveys/${ID}/edit`);

        // 取消：留在这一页。
        [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((element) => element.textContent?.trim() === adminZhCN.admin.list.cancel)!.click();
        await vi.waitFor(() => expect(document.body.querySelector("[data-site-admin-confirm]")).toBeNull(), {timeout: SETTLE_TIMEOUT_MS});
        expect(harness.site.router.currentRoute.value.fullPath).toBe(`/admin/surveys/${ID}/edit`);

        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        dialog = await confirmDialog();
        dialog.querySelector<HTMLButtonElement>("[data-alert-confirm]")!.click();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
    });

    it("冲突之后离开：不再发保存，问一句；确认离开才走", async () => {
        const {harness} = await openEditor({handlers: () => ({[PUT]: () => feedbackFailure({error: {code: "stale_revision"}}, 409)})});
        const title = field(harness, editor.fields.title);
        type(title, "我的改动");
        leaveField(title);
        await vi.waitFor(() => expect(saveState(harness)).toBe("stale"));
        await vi.waitFor(() => expect(spoken(harness)).toBe(editor.stale));
        expect(unloadPrevented()).toBe(true);

        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        const dialog = await confirmDialog();
        expect(dialog.textContent).toContain(editor.leave.title);
        expect(puts(harness)).toHaveLength(1);
        confirmButton(dialog).click();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        expect(puts(harness)).toHaveLength(1);
    });

    it("确认离开却没走成（被别的守卫拦下）：拦截复位，再离开还会问；之后的改动照常保存", async () => {
        let fail = true;
        const {harness, survey} = await openEditor({
            handlers: (fake) => ({[PUT]: (body, server, query) => (fail ? feedbackFailure({error: {code: "unavailable"}}, 503) : feedbackHandlers(fake)[PUT]!(body, server, query))}),
        });
        let block = true;
        harness.site.router.beforeEach((to) => !(block && to.name === "admin-surveys"));
        const title = field(harness, editor.fields.title);
        type(title, "存不上的标题");

        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        let dialog = await confirmDialog();
        confirmButton(dialog).click();
        await dialogClosed();
        await nextTask();
        expect(harness.site.router.currentRoute.value.fullPath).toBe(`/admin/surveys/${ID}/edit`);

        // 拦截复位了：再点返回，还是先问。
        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        dialog = await confirmDialog();
        expect(dialog.textContent).toContain(editor.leave.title);
        cancelButton(dialog).click();
        await dialogClosed();

        fail = false;
        type(title, "后来存上的标题");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(survey.detail.title).toBe("后来存上的标题"));
        await vi.waitFor(() => expect(saveState(harness)).toBe("saved"));

        block = false;
        page(harness).querySelector<HTMLAnchorElement>("header a")!.click();
        await settledAt(harness, "/admin/surveys", "admin-surveys");
    });

    it("关窗口、刷新：有没存上的改动或没存上时让浏览器问一句，都存上了不问", async () => {
        let fail = false;
        const {harness} = await openEditor({
            handlers: (fake) => ({[PUT]: (body, server, query) => (fail ? feedbackFailure({error: {code: "unavailable"}}, 503) : feedbackHandlers(fake)[PUT]!(body, server, query))}),
        });
        expect(unloadPrevented()).toBe(false);
        const title = field(harness, editor.fields.title);
        type(title, "改了还没存");
        expect(unloadPrevented()).toBe(true);
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(puts(harness)).toHaveLength(1));
        await vi.waitFor(() => expect(unloadPrevented()).toBe(false));

        fail = true;
        type(title, "存不上");
        harness.clock.advance(SAVE_PAUSE_MS);
        await vi.waitFor(() => expect(saveState(harness)).toBe("failed"));
        expect(unloadPrevented()).toBe(true);
    });

    it("页面卸载之后：不再拦关窗口，Ctrl+S 与停顿到点都不再保存", async () => {
        const {harness} = await openEditor();
        type(field(harness, editor.fields.title), "卸载前的改动");
        expect(unloadPrevented()).toBe(true);

        stopKeepingStorage(harness);
        expect(unloadPrevented()).toBe(false);
        pressSave();
        harness.clock.advance(SAVE_PAUSE_MS);
        await nextTask();
        expect(puts(harness)).toEqual([]);
    });
});

describe("路由与状态对不上", () => {
    it("已发布的问卷打开出题页：换成结果页", async () => {
        const fake: FeedbackServer = {surveys: [{detail: publishedDetail("live-1"), responses: []}], otherPublished: 0};
        const harness = startAt("/admin/surveys/live-1/edit", {session: {role: "admin", consentRequired: false}, handlers: feedbackHandlers(fake)});
        await settledAt(harness, "/admin/surveys/live-1", "admin-survey");
        expect(harness.target.querySelector('[data-site-page="admin-survey-edit"]')).toBeNull();
    });

    it("问卷已经不在了：回列表，页脚写“这份问卷已经不在了”", async () => {
        const harness = startAt("/admin/surveys/gone/edit", {session: {role: "admin", consentRequired: false}, handlers: {[`GET ${FEEDBACK_URLS.survey("gone")}`]: () => feedbackFailure({error: {code: "not_found"}}, 404)}});
        await settledAt(harness, "/admin/surveys", "admin-surveys");
        await vi.waitFor(() => expect(harness.target.textContent).toContain(text.list.missing));
    });

    it("保存时发现已经不是草稿（not_draft）：换成结果页", async () => {
        const {harness, survey} = await openEditor();
        survey.detail = {...survey.detail, state: "published", publishedAt: new Date(harness.clock.now()).toISOString(), closesAt: closesAfter(10)};
        type(field(harness, editor.fields.title), "晚了一步");
        harness.clock.advance(SAVE_PAUSE_MS);
        await settledAt(harness, `/admin/surveys/${ID}`, "admin-survey");
    });
});

/** 状态格里“几点已保存”的时刻：本地时区的“时:分”。 */
function localTime(ms: number): string {
    const date = new Date(ms);
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
