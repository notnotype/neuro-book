/**
 * 书架宿主的新建结算（docs/specs/workbench/bookshelf.md 输出 11）：建好、封面与作品目录写完之后打开新作品；封面或作品目录
 * 没写成时留在书架上，让失败通知看得见。书架的数据层（`ShelfPage`）用替身：这里只看宿主把几步按什么顺序接起来。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {computed, defineComponent, ref, shallowRef} from "vue";

import {BUILTIN_TEMPLATES} from "../../shared/builtin-templates";
import type {TemplateInfo} from "../../shared/contracts";
import type {ProjectActionOutcome, ShelfPage} from "../shelf-page";
import BookshelfHost from "./BookshelfHost.vue";
import BookshelfPage from "./BookshelfPage.vue";
import ProjectInfoDialog from "./ProjectInfoDialog.vue";
import type {ProjectInfoSubmit} from "./ProjectInfoDialog.vue";
import TemplateStudioDialog from "./TemplateStudioDialog.vue";
import type {StudioSubmit} from "./TemplateStudioDialog.vue";

const LIBRARY = "/home/writer/Documents/NeuroBook";

/** 服务端 `templates()` 的形状：声明去掉“初始化段”，加贡献 id。 */
const TEMPLATES: ReadonlyArray<TemplateInfo> = BUILTIN_TEMPLATES.map(({id, declaration}) => {
    const {sections: _sections, ...shown} = declaration;
    return {id, ...shown};
});

function fakePage(results: {cover: boolean; library: boolean}, created: ProjectActionOutcome = {ok: true, id: "new-book"}): {page: ShelfPage; calls: string[]} {
    const calls: string[] = [];
    const page = {
        status: ref("ready"),
        error: ref(""),
        items: shallowRef([]),
        now: ref("2026-10-27T12:00:00.000Z"),
        activeId: ref(null),
        view: computed(() => "cards"),
        sort: computed(() => "recent"),
        select: () => undefined,
        setView: () => undefined,
        setSort: () => undefined,
        setVisible: () => undefined,
        focused: () => undefined,
        refresh: async () => undefined,
        open: (id: string, scene?: string) => void calls.push(`open:${id}${scene === undefined ? "" : `:${scene}`}`),
        announceFailure: (message: string) => void calls.push(`announce:${message}`),
        templates: async () => ({ok: true, templates: TEMPLATES}),
        openInNewWindow: () => undefined,
        continueWriting: () => undefined,
        library: async () => ({path: LIBRARY, source: "default"}),
        browse: async () => ({ok: false, reason: ""}),
        create: async (_values: unknown, _parent: string, template?: {id: string}) => {
            calls.push(template === undefined ? "create" : `create:${template.id}`);
            return created;
        },
        installSample: async (values: {title: string; description: string}, _parent: string, template: {id: string}) => {
            calls.push(`sample:${template.id}:${values.title}:${values.description === "" ? "没有简介" : "有简介"}`);
            return created;
        },
        update: async () => created,
        setCover: async () => {
            calls.push("cover");
            return results.cover;
        },
        rememberLibrary: async (path: string) => {
            calls.push(`library:${path}`);
            return results.library;
        },
        addExisting: async () => ({ok: true}),
        remove: async () => ({ok: true}),
        runCommand: async () => undefined,
    } as unknown as ShelfPage;
    return {page, calls};
}

const submit = (parent: string, cover: ProjectInfoSubmit["cover"]): ProjectInfoSubmit => ({title: "长夜行", description: "", color: null, parent, cover});

async function createWith(page: ShelfPage, values: ProjectInfoSubmit): Promise<void> {
    const wrapper = mount(BookshelfHost, {props: {page, locale: "zh-CN", settingsOpen: false}, attachTo: document.body});
    wrappers.push(wrapper);
    await flushPromises();
    wrapper.findComponent(BookshelfPage).vm.$emit("create");
    await flushPromises();
    // “新建作品”先呼出模板建书台；快速新建空白作品是它的出口。
    wrapper.findComponent(TemplateStudioDialog).vm.$emit("quick-blank");
    await flushPromises();
    wrapper.findComponent(ProjectInfoDialog).vm.$emit("submit", values);
    await flushPromises();
}

async function mountHost(page: ShelfPage) {
    const wrapper = mount(BookshelfHost, {props: {page, locale: "zh-CN", settingsOpen: false}, attachTo: document.body});
    wrappers.push(wrapper);
    await flushPromises();
    return wrapper;
}

const studioSubmit = (patch: Partial<StudioSubmit> = {}): StudioSubmit => ({
    template: {id: "nbook.projects.xianxia"}, title: "青冥问剑录", description: "", color: null, parent: LIBRARY, cover: {kind: "keep"}, scene: "world", ...patch,
});

const wrappers: Array<ReturnType<typeof mount>> = [];
afterEach(() => {
    for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

const COVER: ProjectInfoSubmit["cover"] = {kind: "set", file: new File(["png"], "cover.png", {type: "image/png"})};

describe("BookshelfHost 的新建", () => {
    it("建好之后打开新作品；有封面时先上传，换了位置时先记住作品目录", async () => {
        const {page, calls} = fakePage({cover: true, library: true});
        await createWith(page, submit("/books", COVER));
        expect(calls).toEqual(["create", "cover", "library:/books", "open:new-book"]);
    });

    it("没给封面、位置是作品目录：建好就打开", async () => {
        const {page, calls} = fakePage({cover: true, library: true});
        await createWith(page, submit(LIBRARY, {kind: "keep"}));
        expect(calls).toEqual(["create", "open:new-book"]);
    });

    it("封面没传上或作品目录没写进设置：留在书架上，失败通知看得见", async () => {
        for (const results of [{cover: false, library: true}, {cover: true, library: false}]) {
            const {page, calls} = fakePage(results);
            await createWith(page, submit("/books", COVER));
            expect(calls).toEqual(["create", "cover", "library:/books"]);
        }
    });

    it("“新建作品”呼出模板建书台，不直接开快速新建对话框", async () => {
        const {page} = fakePage({cover: true, library: true});
        const wrapper = await mountHost(page);
        wrapper.findComponent(BookshelfPage).vm.$emit("create");
        await flushPromises();
        expect(wrapper.findComponent(TemplateStudioDialog).props("open")).toBe(true);
        expect(wrapper.findComponent(ProjectInfoDialog).props("open")).toBe(false);
        expect(wrapper.findComponent(TemplateStudioDialog).props("templates")).toEqual(TEMPLATES);
    });

    it("建书台提交：带模板新建，封面与新作品目录先写，再按启程方式打开作品", async () => {
        const {page, calls} = fakePage({cover: true, library: true});
        const wrapper = await mountHost(page);
        wrapper.findComponent(BookshelfPage).vm.$emit("create");
        await flushPromises();
        wrapper.findComponent(TemplateStudioDialog).vm.$emit("submit", studioSubmit({parent: "/books", cover: COVER}));
        await flushPromises();
        expect(calls).toEqual(["create:nbook.projects.xianxia", "cover", "library:/books", "open:new-book:world"]);
    });

    it("建书台提交失败：留在建书台，原因写在页脚状态行，不打开作品", async () => {
        const {page, calls} = fakePage({cover: true, library: true}, {ok: false, field: null, message: "模板初始化失败，没有建出作品：磁盘已满"});
        const wrapper = await mountHost(page);
        wrapper.findComponent(BookshelfPage).vm.$emit("create");
        await flushPromises();
        wrapper.findComponent(TemplateStudioDialog).vm.$emit("submit", studioSubmit());
        await flushPromises();
        expect(calls).toEqual(["create:nbook.projects.xianxia"]);
        expect(wrapper.findComponent(TemplateStudioDialog).props("open")).toBe(true);
        expect(wrapper.findComponent(TemplateStudioDialog).props("status")).toBe("模板初始化失败，没有建出作品：磁盘已满");
    });

    it("建书台提交时服务端拒绝了书名：字段错误交回建书台，不打开作品", async () => {
        const {page, calls} = fakePage({cover: true, library: true}, {ok: false, field: "title", message: "同名目录已存在"});
        const wrapper = await mountHost(page);
        wrapper.findComponent(BookshelfPage).vm.$emit("create");
        await flushPromises();
        wrapper.findComponent(TemplateStudioDialog).vm.$emit("submit", studioSubmit());
        await flushPromises();
        expect(calls).toEqual(["create:nbook.projects.xianxia"]);
        expect(wrapper.findComponent(TemplateStudioDialog).props("fieldErrors")).toEqual({title: "同名目录已存在"});
        expect(wrapper.findComponent(TemplateStudioDialog).props("status")).toBe("同名目录已存在");
    });

    it("空书架的样书卡：零表单按模板的书名与简介装入并打开；没装成时发通知、留在书架上", async () => {
        const {page, calls} = fakePage({cover: true, library: true});
        const wrapper = await mountHost(page);
        wrapper.findComponent(BookshelfPage).vm.$emit("create-sample");
        await flushPromises();
        expect(calls).toEqual(["sample:nbook.projects.sample-xingxia:星瑕:有简介", "open:new-book:writing"]);

        const failed = fakePage({cover: true, library: true}, {ok: false, field: "title", message: "磁盘已满"});
        const again = await mountHost(failed.page);
        again.findComponent(BookshelfPage).vm.$emit("create-sample");
        await flushPromises();
        expect(failed.calls.at(-1)).toBe("announce:磁盘已满");
        expect(failed.calls.some((call) => call.startsWith("open:"))).toBe(false);
    });
});

describe("BookshelfHost 的“一起开书”（bookshelf.md 输出 29）", () => {
    const Opening = defineComponent({name: "OpeningStub", props: {templates: {type: Array, default: null}, create: {type: Function, required: true}}, emits: ["close", "open"], template: "<div data-stub-opening></div>"});

    async function mountOpening(page: ShelfPage) {
        const wrapper = mount(BookshelfHost, {props: {page, locale: "zh-CN", settingsOpen: false, opening: Opening}, attachTo: document.body});
        wrappers.push(wrapper);
        await flushPromises();
        return wrapper;
    }

    it("没有贡献时没有入口；有时点了铺开、书架不可交互，关掉后焦点回到入口", async () => {
        const {page} = fakePage({cover: true, library: true});
        expect((await mountHost(page)).find("[data-shelf-opening]").exists()).toBe(false);

        const wrapper = await mountOpening(page);
        await wrapper.get("[data-shelf-opening]").trigger("click");
        await flushPromises();
        expect(wrapper.findComponent(Opening).props("templates")).toEqual(TEMPLATES);
        expect(wrapper.get("[data-bookshelf-page]").element.closest("[inert]")).not.toBeNull();
        wrapper.findComponent(Opening).vm.$emit("close");
        await flushPromises();
        expect(wrapper.find("[data-stub-opening]").exists()).toBe(false);
        expect(wrapper.get("[data-bookshelf-page]").element.closest("[inert]")).toBeNull();
        expect(document.activeElement?.matches("[data-shelf-opening]")).toBe(true);
    });

    it("交来的建书请求建在作品目录下；失败原因交回组件，不打开作品；要求打开时进写作景", async () => {
        const input = {title: "渡灯人", description: "", template: "nbook.projects.xianxia", sections: []};
        const failing = fakePage({cover: true, library: true}, {ok: false, field: null, message: "磁盘已满"});
        const failed = await mountOpening(failing.page);
        await failed.get("[data-shelf-opening]").trigger("click");
        expect(await (failed.findComponent(Opening).props("create") as (value: typeof input) => Promise<unknown>)(input)).toEqual({ok: false, field: null, message: "磁盘已满"});
        expect(failing.calls).toEqual(["create:nbook.projects.xianxia"]);

        const {page, calls} = fakePage({cover: true, library: true});
        const wrapper = await mountOpening(page);
        await wrapper.get("[data-shelf-opening]").trigger("click");
        expect(await (wrapper.findComponent(Opening).props("create") as (value: typeof input) => Promise<unknown>)(input)).toEqual({ok: true, id: "new-book"});
        wrapper.findComponent(Opening).vm.$emit("open", "new-book");
        expect(calls).toEqual(["create:nbook.projects.xianxia", "open:new-book:writing"]);
    });
});
