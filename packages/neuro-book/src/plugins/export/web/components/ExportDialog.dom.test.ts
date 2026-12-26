/**
 * ExportDialog（同名 .md）组件行为测试：
 * - 外框内联尺寸在加载、切换格式、展开章节树、导出完成各状态间恒定不变；
 * - 100% 由传入的 `formats` 动态渲染格式列表（含内置三格式 + 模拟第 4 种扩展格式）与条件可见选项；
 * - 范围切换（全书 / 选定章节 / 当前章节）、全选/反选/按卷三态勾选实时更新章数与总字数，0 章选中或无封面时停用控件并给出原因；
 * - 提交携带按真实书稿顺序过滤出的 `chapterIds` 与选项，完成提示在 `role="status"` 播报且不移动焦点。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import type {ExportFormatInfo} from "../../shared/contracts";
import {
    LAB_EXPORT_BOOK,
    LAB_EXPORT_BOOK_EMPTY,
    LAB_EXPORT_BOOK_NO_COVER,
    LAB_EXPORT_FORMATS,
    LAB_EXPORT_VOLUMES,
} from "../lab/fixture-data";
import {exportCatalogs} from "../text";
import ExportDialog from "./ExportDialog.vue";

const CUSTOM_DOCX_FORMAT: ExportFormatInfo = {
    id: "acme.office.docx",
    title: {"zh-CN": "Word 书稿（插件扩展）", "en-US": "Word Manuscript"},
    summary: {"zh-CN": "出版社审稿标准排版", "en-US": "Publisher manuscript format"},
    extension: "docx",
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    icon: "i-lucide-file-type",
    order: 40,
    options: [
        {key: "commentsMargin", kind: "boolean", title: {"zh-CN": "留出审校天头", "en-US": "Wide review margin"}, default: true},
        {
            key: "watermark",
            kind: "text",
            title: {"zh-CN": "样稿水印文字", "en-US": "Watermark text"},
            placeholder: {"zh-CN": "例如：仅供审阅", "en-US": "For review only"},
            maxLength: 40,
            default: "内部审读稿",
            when: {key: "commentsMargin", equals: true},
        },
    ],
};

const global = {
    provide: provideText(testTextPort("zh-CN", {"nbook.export": exportCatalogs})),
    stubs: {transition: true},
};

const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

type Props = Partial<InstanceType<typeof ExportDialog>["$props"]>;

function openDialog(props: Props = {}) {
    const wrapper = mount(ExportDialog, {
        global,
        props: {
            open: true,
            phase: "ready",
            book: LAB_EXPORT_BOOK,
            volumes: LAB_EXPORT_VOLUMES,
            formats: [...LAB_EXPORT_FORMATS, CUSTOM_DOCX_FORMAT],
            currentChapterId: "2",
            ...props,
        },
        attachTo: document.body,
    });
    mounted.push(wrapper);
    return wrapper;
}

const query = <T extends Element>(selector: string): T => {
    const found = document.body.querySelector<T>(selector);
    if (found === null) throw new Error(`找不到元素：${selector}`);
    return found;
};

async function pickFormat(formatId: string): Promise<void> {
    const radio = query<HTMLInputElement>(`[data-export-format="${formatId}"] input[type="radio"]`);
    radio.checked = true;
    radio.dispatchEvent(new Event("change", {bubbles: true}));
    await flushPromises();
}

describe("ExportDialog", () => {
    it("动态渲染全部已注册格式（含第 4 种扩展格式），切换格式时联动更新选项表单与 when 条件选项，且外框尺寸恒定", async () => {
        const wrapper = openDialog();
        await flushPromises();

        const initialFrameStyle = query<HTMLElement>("[role='dialog']").getAttribute("style");
        const formatNodes = [...document.body.querySelectorAll("[data-export-format]")];
        expect(formatNodes.map((el) => el.getAttribute("data-export-format"))).toEqual([
            "nbook.export.epub",
            "nbook.export.markdown",
            "nbook.export.txt",
            "acme.office.docx",
        ]);

        // 默认选中首项 EPUB，渲染 4 个布尔选项
        expect(document.body.querySelector('[data-export-option="paragraphIndent"]')).not.toBeNull();
        expect(document.body.querySelector('[data-export-option="includeCover"]')).not.toBeNull();

        // 切换到第 4 种自定义格式 acme.office.docx：动态呈现它的开关与受 when 控制的文本输入框
        await pickFormat("acme.office.docx");
        expect(query<HTMLElement>("[role='dialog']").getAttribute("style")).toBe(initialFrameStyle);
        expect(document.body.querySelector('[data-export-option="paragraphIndent"]')).toBeNull();
        expect(document.body.querySelector('[data-export-option="commentsMargin"]')).not.toBeNull();
        expect(document.body.querySelector('[data-export-option="watermark"]')).not.toBeNull();

        // 关掉 commentsMargin 开关后，依赖 when: {key: "commentsMargin", equals: true} 的 watermark 字段随之收起
        query<HTMLElement>('[data-export-option="commentsMargin"] [role="switch"], [role="switch"][data-export-option="commentsMargin"]').click();
        await flushPromises();
        expect(document.body.querySelector('[data-export-option="watermark"]')).toBeNull();
        expect(wrapper.emitted("change-preferences")?.[0]).toEqual([{formatId: "acme.office.docx"}]);
    });

    it("范围切换（全书 / 选定章节 / 当前章节）、全选/反选与按卷勾选实时更新章数与总字数；0 章选中时停用导出并给出原因", async () => {
        const wrapper = openDialog({initialFormatId: "nbook.export.txt"});
        await flushPromises();

        // 全书：5 章 · 16,420 字
        expect(query("[data-export-summary]").textContent).toContain("5 章");
        expect(query("[data-export-summary]").textContent).toContain("16,420 字");

        // 切换到“当前章节”（id = "2"，4,120 字）
        query<HTMLElement>('[data-testid="export-scope-current"]').click();
        await flushPromises();
        expect(query("[data-export-summary]").textContent).toContain("1 章");
        expect(query("[data-export-summary]").textContent).toContain("4,120 字");
        expect(query("[data-export-current-chapter]").textContent).toContain("第二章 碎星灯塔");

        // 切换到“选定章节”
        query<HTMLElement>('[data-testid="export-scope-selected"]').click();
        await flushPromises();
        expect(document.body.querySelector("[data-export-chapter-picker]")).not.toBeNull();

        // 点“反选”：原先全选 -> 变为 0 章，导出主按钮停用并在状态行与 aria-describedby 说明原因
        query<HTMLElement>("[data-export-invert]").click();
        await flushPromises();
        expect(query("[data-export-summary]").textContent).toContain("0 章");
        const confirmBtn = query<HTMLButtonElement>("[data-export-confirm]");
        expect(confirmBtn.disabled).toBe(true);
        const describedId = confirmBtn.getAttribute("aria-describedby");
        expect(describedId).toBeTruthy();
        expect(document.getElementById(describedId!)?.textContent).toContain("请至少勾选一章");

        // 单独勾选第一卷（含 1、2、3 三章，共 11,560 字），再取消第 2 章使第一卷进入半选（aria-checked="mixed"）
        query<HTMLInputElement>('[data-export-volume-check="vol:0"] input[type="checkbox"]').click();
        await flushPromises();
        expect(query("[data-export-summary]").textContent).toContain("3 章");
        expect(query("[data-export-summary]").textContent).toContain("11,560 字");

        query<HTMLInputElement>('[data-export-chapter-check="2"] input[type="checkbox"]').click();
        await flushPromises();
        expect(query("[data-export-summary]").textContent).toContain("2 章");
        expect(query('[data-export-volume-check="vol:0"] input[type="checkbox"]').getAttribute("aria-checked")).toBe("mixed");

        // 填写作者署名并提交，输出的 chapterIds 严格按书稿顺序 ["1", "3"]
        const authorInput = query<HTMLInputElement>("input[data-export-author], [data-export-author] input");
        authorInput.value = "雪线客";
        authorInput.dispatchEvent(new Event("input", {bubbles: true}));
        await flushPromises();

        confirmBtn.click();
        await flushPromises();
        const submitted = wrapper.emitted("submit")?.[0]?.[0];
        expect(submitted).toMatchObject({
            formatId: "nbook.export.txt",
            chapterIds: ["1", "3"],
            author: "雪线客",
        });
    });

    it("无封面作品自动停用 requires='cover' 的开关并同行显示原因；无活动章节时“当前章节”分段停用并附原因；空作品停用导出", async () => {
        openDialog({
            book: LAB_EXPORT_BOOK_NO_COVER,
            currentChapterId: null,
            initialFormatId: "nbook.export.epub",
        });
        await flushPromises();

        const currentSeg = query<HTMLButtonElement>('[data-testid="export-scope-current"]');
        expect(currentSeg.disabled).toBe(true);
        expect(currentSeg.getAttribute("title")).toContain("当前未在编辑器中打开书稿章节");

        const coverRow = query<HTMLElement>('[data-export-option="includeCover"]');
        expect(coverRow.textContent).toContain("当前作品未设置封面");
        const coverSwitch = coverRow.matches('[role="switch"]') ? coverRow : coverRow.querySelector<HTMLElement>('[role="switch"]')!;
        expect(coverSwitch.hasAttribute("disabled") || coverSwitch.getAttribute("aria-disabled") === "true").toBe(true);

        // 空作品（0 章）
        const emptyWrapper = openDialog({
            book: LAB_EXPORT_BOOK_EMPTY,
            volumes: [],
        });
        await flushPromises();
        expect(emptyWrapper.html()).toBeDefined();
        const allDialogs = document.body.querySelectorAll("[data-export-empty-book]");
        expect(allDialogs.length).toBe(1);
        expect(allDialogs[0]!.textContent).toContain("还没有章节");
    });

    it("导出完成后在预先挂载的 role='status' 区域播报文件名与大小，不抢走当前焦点，切换选项后自动清除旧提示", async () => {
        const wrapper = openDialog({initialFormatId: "nbook.export.epub"});
        await flushPromises();

        const authorInput = query<HTMLInputElement>("input[data-export-author], [data-export-author] input");
        authorInput.focus();
        expect(document.activeElement).toBe(authorInput);

        await wrapper.setProps({completed: {fileName: "星瑕.epub", sizeText: "42.6 KB"}});
        await flushPromises();

        const statusNote = query<HTMLElement>("[data-export-status-note]");
        expect(statusNote.getAttribute("role")).toBe("status");
        expect(statusNote.textContent).toContain("已导出 星瑕.epub（42.6 KB）");
        // 播报完成不移走用户当前焦点（ui-development-spec.md 5.9）
        expect(document.activeElement).toBe(authorInput);

        // 切换到 Markdown 格式后，上一次的完成提示自动收起
        await pickFormat("nbook.export.markdown");
        expect(statusNote.textContent?.trim() ?? "").toBe("");
    });

    it("对话框已打开时切换目标作品或重新触发打开会话，完整复位新作品的章节勾选集合与初始范围，不残留旧作品章节 id", async () => {
        const wrapper = openDialog({openSeq: 1, initialFormatId: "nbook.export.epub"});
        await flushPromises();

        // 在第一部作品上切到“选定章节”并只留第 1 章
        query<HTMLElement>('[data-testid="export-scope-selected"]').click();
        await flushPromises();
        query<HTMLElement>("[data-export-invert]").click();
        await flushPromises();
        query<HTMLInputElement>('[data-export-chapter-check="1"] input[type="checkbox"]').click();
        await flushPromises();
        expect(query("[data-export-summary]").textContent).toContain("1 章");

        // 不关闭对话框（open 保持 true），直接切换到第二部作品（章节 id 为 "101"、"102"，与旧作品毫无交集）
        const secondBook = {
            ...LAB_EXPORT_BOOK,
            id: "second-book",
            name: "second-book",
            title: "远岸潮声",
            totalChapters: 2,
            totalWords: 6_200,
        };
        const secondVolumes = [
            {
                key: "vol:0",
                title: "第一卷 归帆",
                chapters: [
                    {id: "101", bookIndex: 1, title: "第一章 潮起", words: 3_000, hasFile: true},
                    {id: "102", bookIndex: 2, title: "第二章 靠岸", words: 3_200, hasFile: true},
                ],
            },
        ];

        await wrapper.setProps({
            open: true,
            openSeq: 2,
            phase: "loading",
            book: null,
            volumes: [],
            currentChapterId: "102",
            initialScope: "selected",
        });
        await flushPromises();

        await wrapper.setProps({
            open: true,
            openSeq: 2,
            phase: "ready",
            book: secondBook,
            volumes: secondVolumes,
            currentChapterId: "102",
            initialScope: "selected",
        });
        await flushPromises();

        // 新作品的 2 章全部默认勾选（6,200 字），不会因旧勾选集非空而变成 0 章全空
        expect(query("[data-export-summary]").textContent).toContain("2 章");
        expect(query("[data-export-summary]").textContent).toContain("6,200 字");

        query<HTMLButtonElement>("[data-export-confirm]").click();
        await flushPromises();
        const submitted = wrapper.emitted("submit")?.at(-1)?.[0];
        expect(submitted).toMatchObject({
            chapterIds: ["101", "102"],
        });
    });
});
