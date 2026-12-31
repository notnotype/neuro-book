/**
 * 书籍信息窗口（docs/specs/workbench/bookshelf.md 的“书籍信息窗口”）：改完一格就存、存不上不丢字，页面登记的改动离开前先问，关窗
 * 之后才做“打开别的作品”这类动作。模型是产品里那一份，只把远端换成内存里的一本书。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it, vi} from "vitest";
import {defineComponent, h, onBeforeUnmount, ref} from "vue";
import type {PropType} from "vue";

import type {BookPageDraft, BookPageHost, BookPageImplementation, BookPagePreviewHost} from "nbook/plugins/projects/shared/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {createBookInfo} from "../book-info";
import type {BookInfoOptions} from "../book-info";
import {SHELF_ITEMS} from "../lab/shelf-fixture-data";
import {projectsCatalogs} from "../text";
import BookInfoDialog from "./BookInfoDialog.vue";

const port = testTextPort("zh-CN", {"nbook.projects": projectsCatalogs});

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const run of cleanup.splice(0)) run();
    document.body.innerHTML = "";
});

const find = <T extends HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const need = <T extends HTMLElement>(selector: string): T => {
    const found = find<T>(selector);
    if (found === null) throw new Error(`没有 ${selector}`);
    return found;
};
const click = async (selector: string): Promise<void> => {
    need(selector).click();
    await flushPromises();
};
const editable = (selector: string) => need<HTMLInputElement>(`${selector}:is(input, textarea), ${selector} :is(input, textarea)`);
async function write(selector: string, value: string): Promise<HTMLInputElement> {
    const input = editable(selector);
    input.focus();
    input.value = value;
    input.dispatchEvent(new Event("input", {bubbles: true}));
    await flushPromises();
    return input;
}
const press = async (key: string): Promise<void> => {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true, cancelable: true}));
    await flushPromises();
};
const guarded = (): boolean => need("[data-book-info-guard]").hasAttribute("data-on");
const shownPage = (): string | undefined => find("[data-book-info-shown]")?.dataset.bookInfoShown;

/** 一页假的贡献：点“改”登记一处改动。 */
const PAGE = "acme.notes.page";
function pageImplementation(draft: () => BookPageDraft): BookPageImplementation {
    return {
        load: async () => defineComponent({
            props: {host: {type: Object as PropType<BookPageHost>, required: true}},
            setup(props) {
                onBeforeUnmount(() => props.host.draft(null));
                return () => h("div", [
                    h("button", {type: "button", "data-test-edit": "", onClick: () => props.host.draft(draft())}),
                    h("button", {type: "button", "data-test-sub": "", onClick: () => props.host.openSub("more", "更多")}),
                    h("i", {"data-test-at": props.host.sub.value ?? "first"}),
                ]);
            },
        }),
        summary: () => ({badge: "三条", line: "记了三条"}),
    };
}

async function open(options: {readonly draft?: () => BookPageDraft; readonly preview?: BookPageImplementation["preview"]; readonly refuse?: () => boolean} = {}) {
    let stored = {...SHELF_ITEMS[0]!, id: "book", title: "长夜行", description: "守灯人"};
    const patches: unknown[] = [];
    const remote = {
        shelf: async () => ({ok: true, value: [stored]}),
        update: async (patch: {readonly title?: string | null; readonly description?: string | null; readonly color?: string | null}) => {
            if (options.refuse?.() === true) return {ok: false, code: "unavailable"};
            patches.push(patch);
            stored = {...stored, ...patch, id: "book"} as typeof stored;
            return {ok: true, value: stored};
        },
    } as unknown as BookInfoOptions["remote"];
    const model = createBookInfo({project: {id: "book", title: "长夜行"}, remote, cover: {upload: async () => ({ok: true}), remove: async () => ({ok: true})} as BookInfoOptions["cover"], text: port, report: () => undefined});
    const declaration = {title: {"zh-CN": "笔记", "en-US": "Notes"}, icon: "i-lucide-book", group: "book" as const, order: 1, listed: true};
    const handle = {id: PAGE, implementation: () => ({...pageImplementation(options.draft ?? (() => ({label: "笔记", discard: () => undefined}))), ...(options.preview === undefined ? {} : {preview: options.preview})})};
    model.receiver({get: () => ({declaration})} as never).published?.(handle as never, undefined as never);
    const done = ref<string[]>([]);
    const wrapper = mount(BookInfoDialog, {
        global: {provide: provideText(port)},
        props: {model, openSettingsFile: () => done.value.push("file"), openProject: () => done.value.push("open"), backToShelf: () => done.value.push("shelf"), readSettings: async () => "{}"},
        attachTo: document.body,
    });
    cleanup.push(() => wrapper.unmount());
    model.toggle();
    await vi.waitFor(() => expect(find("[data-book-info-title]")).not.toBeNull());
    await flushPromises();
    return {model, patches, done};
}
const openPage = async (): Promise<void> => {
    await click(`[data-book-info-page="${PAGE}"]`);
    await vi.waitFor(() => expect(find("[data-test-edit]")).not.toBeNull());
};

describe("书籍信息窗口", () => {
    it("双击书名的第二下落在遮罩上不关窗；隔一会儿、或紧接着在别处点遮罩都会关", async () => {
        const {model} = await open();
        /** 按事件自己的时刻与位置派发：第二下离上一次按下多久、多远由这里定。 */
        const press = async (target: Element, at: number, x: number): Promise<void> => {
            for (const type of ["pointerdown", "pointerup"]) {
                const event = new PointerEvent(type, {bubbles: true, button: 0, clientX: x, clientY: 20});
                Object.defineProperty(event, "timeStamp", {value: at});
                target.dispatchEvent(event);
            }
            await flushPromises();
        };
        const overlay = (): Element => need("[data-dialog-overlay]");
        await press(document.body, 10_000, 60);
        await press(overlay(), 10_120, 61);
        expect(model.open.value).toBe(true);
        await press(overlay(), 12_000, 61);
        expect(model.open.value).toBe(false);

        model.toggle();
        await flushPromises();
        await press(need("[data-book-info-id]"), 20_000, 400);
        await press(overlay(), 20_120, 20);
        expect(model.open.value).toBe(false);
    });

    it("书名离开输入框就存、清空则恢复；简介没离开就关窗也先存上", async () => {
        const {model, patches} = await open();
        (await write("[data-book-info-title]", "  雾港 ")).blur();
        await flushPromises();
        expect(patches).toEqual([{id: "book", title: "雾港"}]);
        expect(need("[data-book-info-id]").textContent).toContain("雾港");

        (await write("[data-book-info-title]", "  ")).blur();
        await flushPromises();
        expect(editable("[data-book-info-title]").value).toBe("雾港");

        (await write("[data-book-info-title]", "雾港\n夜航")).blur();
        await flushPromises();
        expect(patches.at(-1)).toEqual({id: "book", title: "雾港 夜航"});

        await write("[data-book-info-description]", "一封不会来的信");
        model.requestClose();
        await flushPromises();
        expect(patches.at(-1)).toEqual({id: "book", description: "一封不会来的信"});
        expect(model.open.value).toBe(false);
    });

    it("存不上时字留在原处、写出原因；要关窗时停下来问，放弃才关", async () => {
        const {model} = await open({refuse: () => true});
        (await write("[data-book-info-title]", "雾港")).blur();
        await flushPromises();
        expect(editable("[data-book-info-title]").value).toBe("雾港");
        expect(need("[data-book-info-meta]").getAttribute("role")).toBe("alert");
        await click("[data-book-info-close]");
        expect(guarded()).toBe(true);
        expect(model.open.value).toBe(true);
        await click("[data-book-info-guard-discard]");
        expect(model.open.value).toBe(false);
    });

    it("页面有没保存的改动：换页先问；继续编辑留在原处，保存成功才走，保存失败留下", async () => {
        let saves = false;
        const {model} = await open({draft: () => ({label: "笔记", save: async () => saves, discard: () => undefined})});
        await openPage();
        await click("[data-test-edit]");
        await click('[data-book-info-page="files"]');
        expect(guarded()).toBe(true);
        expect(shownPage()).toBe(PAGE);
        await click("[data-book-info-guard-stay]");
        expect(guarded()).toBe(false);
        expect(shownPage()).toBe(PAGE);

        await click('[data-book-info-page="files"]');
        await click("[data-book-info-guard-save]");
        expect(shownPage()).toBe(PAGE);
        saves = true;
        await click('[data-book-info-page="files"]');
        await click("[data-book-info-guard-save]");
        expect(shownPage()).toBe("files");
        expect(model.open.value).toBe(true);
    });

    it("即改即存的一格：离开时直接存、不问；存不上才问，且只能放弃或继续编辑", async () => {
        let saves = true;
        let discarded = 0;
        await open({draft: () => ({label: "日期", auto: true, save: async () => saves, discard: () => {
            discarded += 1;
        }})});
        await openPage();
        await click("[data-test-edit]");
        await click('[data-book-info-page="files"]');
        expect(shownPage()).toBe("files");

        saves = false;
        await openPage();
        await click("[data-test-edit]");
        await click('[data-book-info-page="files"]');
        expect(guarded()).toBe(true);
        expect(find("[data-book-info-guard-save]")).toBeNull();
        await click("[data-book-info-guard-discard]");
        expect(discarded).toBe(1);
        expect(shownPage()).toBe("files");
    });

    it("Esc 一次退一层：护栏、二级页、窗口", async () => {
        const {model} = await open();
        await openPage();
        await click("[data-test-sub]");
        expect(find("[data-test-at='more']")).not.toBeNull();
        await click("[data-test-edit]");
        need("[data-book-info-close]").focus();
        await press("Escape");
        expect(guarded()).toBe(true);
        await press("Escape");
        expect(guarded()).toBe(false);
        expect(find("[data-test-at='more']")).not.toBeNull();
        need("[data-book-info-close]").focus();
        await press("Escape");
        await click("[data-book-info-guard-discard]");
        expect(find("[data-test-at='first']")).not.toBeNull();
        need("[data-book-info-close]").focus();
        await press("Escape");
        expect(model.open.value).toBe(false);
    });

    it("还做不了的一页列着、点不动并说明原因；“打开别的作品”等窗口关完才做", async () => {
        const {model, done} = await open();
        const item = need('[data-book-info-page="new-book"]');
        expect(item.getAttribute("aria-disabled")).toBe("true");
        expect(item.querySelector(".sr-only")?.textContent ?? "").not.toBe("");
        item.click();
        await flushPromises();
        expect(shownPage()).toBe("info");
        await click("[data-book-info-open-other]");
        expect(model.open.value).toBe(false);
        await vi.waitFor(() => expect(done.value).toEqual(["open"]));
        expect(model.out.value).toBe(false);
    });

    it("分区给了预览时画在第一页上，拿得到书名与简介，从预览能进到那一页", async () => {
        await open({preview: async () => defineComponent({
            props: {host: {type: Object as PropType<BookPagePreviewHost>, required: true}},
            setup: (props) => () => h("button", {type: "button", "data-test-preview": "", onClick: () => props.host.open()}, `${props.host.title.value}：${props.host.description.value}`),
        })});
        await vi.waitFor(() => expect(need("[data-test-preview]").textContent).toBe("长夜行：守灯人"));
        need("[data-test-preview]").click();
        await vi.waitFor(() => expect(shownPage()).toBe(PAGE));
        expect(find("[data-test-preview]")).toBeNull();
    });

    it("书现在的颜色不在色板里：补一颗，选中的就是它", async () => {
        const {model} = await open();
        const checked = (): string[] => [...document.querySelectorAll<HTMLElement>("[data-book-info-color] [data-color-swatch][data-state='checked']")].map((item) => item.dataset.colorSwatch!);
        const count = (): number => document.querySelectorAll("[data-book-info-color] [data-color-swatch]").length;
        await model.setColor("#123456");
        await flushPromises();
        expect(checked()).toEqual(["#123456"]);
        const extra = count();
        await click("[data-book-info-color] [data-color-swatch='#b4376c']");
        expect(checked()).toEqual(["#b4376c"]);
        expect(count()).toBe(extra - 1);
    });

    it("贡献的分区列进目录与“设定与文件”，右边写它的现状；点那一行就进去", async () => {
        await open();
        expect(need(`[data-book-info-page="${PAGE}"]`).textContent).toContain("三条");
        const row = need(`[data-book-info-row="${PAGE}"]`);
        expect(row.textContent).toContain("记了三条");
        row.click();
        await vi.waitFor(() => expect(shownPage()).toBe(PAGE));
    });
});
