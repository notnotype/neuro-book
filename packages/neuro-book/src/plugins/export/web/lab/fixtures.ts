import {createSubjectFixture, defineLabFixture, type LabFixture, type LabHostDriven} from "nbook/plugins/lab/web/scene-kit";
import type ExportBookPage from "nbook/plugins/export/web/components/ExportBookPage.vue";
import type ExportDialog from "nbook/plugins/export/web/components/ExportDialog.vue";

import {withExportText} from "./export-text";
import {
    LAB_EXPORT_BOOK,
    LAB_EXPORT_BOOK_COMPLETED,
    LAB_EXPORT_BOOK_EMPTY,
    LAB_EXPORT_BOOK_NO_COVER,
    LAB_EXPORT_EXTENDED_FORMATS,
    LAB_EXPORT_FORMATS,
    LAB_EXPORT_VOLUMES,
    LAB_EXPORT_VOLUMES_COMPLETED,
} from "./fixture-data";

export const fixtures: LabFixture[] = [
    defineLabFixture<LabHostDriven<typeof ExportBookPage>>({
        component: "ExportBookPage",
        noInput: "窗口的宿主与目录由夹具给",
        scenes: [
            {id: "ready", label: "全书导出"},
            {id: "selected", label: "选定章节"},
            {id: "busy", label: "正在导出"},
            {id: "empty", label: "还没有章节"},
            {id: "loading", label: "目录还在取"},
            {id: "error", label: "目录没取到"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => (await import("./export-page-fixture")).exportPageFixture,
    }),
    defineLabFixture<typeof ExportDialog>({
        component: "ExportDialog",
        scenes: [
            {
                id: "epub",
                label: "就绪（EPUB 成书试样，全书导出）",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK,
                        volumes: LAB_EXPORT_VOLUMES,
                        formats: LAB_EXPORT_FORMATS,
                        currentChapterId: "2",
                        initialAuthor: "北境守灯人",
                    },
                },
            },
            {
                id: "selected-chapters",
                label: "选定章节与无封面素宣试样",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK_NO_COVER,
                        volumes: LAB_EXPORT_VOLUMES,
                        formats: LAB_EXPORT_FORMATS,
                        initialScope: "selected",
                        initialFormatId: "nbook.export.epub",
                    },
                },
            },
            {
                id: "extended-formats",
                label: "插件扩展 6 种格式两行独立纸片",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK,
                        volumes: LAB_EXPORT_VOLUMES,
                        formats: LAB_EXPORT_EXTENDED_FORMATS,
                        currentChapterId: "2",
                        initialAuthor: "北境守灯人",
                        initialFormatId: "acme.print.pdf",
                    },
                },
            },
            {
                id: "txt-completed",
                label: "TXT 稿笺试样与导出完成提示",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK,
                        volumes: LAB_EXPORT_VOLUMES,
                        formats: LAB_EXPORT_FORMATS,
                        currentChapterId: "1",
                        initialScope: "current",
                        initialFormatId: "nbook.export.txt",
                        completed: {fileName: "星瑕.txt", sizeText: "38.4 KB"},
                    },
                },
            },
            {
                id: "epub-completed",
                label: "EPUB 导出完成（成功状态与实际大小）",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK_COMPLETED,
                        volumes: LAB_EXPORT_VOLUMES_COMPLETED,
                        formats: LAB_EXPORT_FORMATS,
                        currentChapterId: "2",
                        initialAuthor: "北境守灯人",
                        completed: {fileName: "星瑕.epub", sizeText: "10.0 KB"},
                    },
                },
            },
            {
                id: "empty",
                label: "空作品（0 章，导出按钮停用）",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK_EMPTY,
                        volumes: [],
                        formats: LAB_EXPORT_FORMATS,
                    },
                },
            },
            {
                id: "loading",
                label: "加载中",
                input: {
                    props: {
                        open: true,
                        phase: "loading",
                        book: null,
                        volumes: [],
                        formats: [],
                    },
                },
            },
            {
                id: "error",
                label: "读取失败",
                input: {
                    props: {
                        open: true,
                        phase: "error",
                        book: null,
                        volumes: [],
                        formats: [],
                        error: "读取书稿目录失败：章节清单（binder.xml）损坏，请修复章节结构后再试",
                    },
                },
            },
            {
                id: "english",
                label: "英文界面",
                input: {
                    props: {
                        open: true,
                        phase: "ready",
                        book: LAB_EXPORT_BOOK,
                        volumes: LAB_EXPORT_VOLUMES,
                        formats: LAB_EXPORT_FORMATS,
                        currentChapterId: "2",
                        initialFormatId: "nbook.export.markdown",
                    },
                },
            },
        ],
        load: async () =>
            withExportText(
                createSubjectFixture<typeof ExportDialog>(
                    (await import("nbook/plugins/export/web/components/ExportDialog.vue")).default,
                    {events: ["submit", "cancel", "retry", "change-preferences"], class: ""},
                ),
            ),
    }),
];
