/** 书籍信息窗口“导出作品”的夹具：目录与格式同导出对话框的场景。 */

import {defineComponent, h} from "vue";
import type {Component} from "vue";

import ExportBookPage from "nbook/plugins/export/web/components/ExportBookPage.vue";
import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import {useBookPageFrame} from "nbook/plugins/projects/web/lab/book-page-fixture";

import {provideExportText} from "./export-text";
import {LAB_EXPORT_BOOK, LAB_EXPORT_BOOK_EMPTY, LAB_EXPORT_FORMATS, LAB_EXPORT_VOLUMES} from "./fixture-data";

export const exportPageFixture: Component = defineComponent({
    name: "ExportPageFixture",
    props: {scene: {type: String, required: true}},
    setup(props) {
        provideExportText(props.scene);
        const record = useLabEventSink();
        const {host, frame} = useBookPageFrame({title: LAB_EXPORT_BOOK.title});
        const empty = props.scene === "empty";
        return () => frame(() => h(ExportBookPage, {
            host,
            open: true,
            phase: props.scene === "loading" ? "loading" : props.scene === "error" ? "error" : "ready",
            error: props.scene === "error" ? "没取到章节目录：服务端暂时不可用" : "",
            book: empty ? LAB_EXPORT_BOOK_EMPTY : LAB_EXPORT_BOOK,
            volumes: empty ? [] : LAB_EXPORT_VOLUMES,
            formats: LAB_EXPORT_FORMATS,
            initialScope: props.scene === "selected" ? "selected" : "all",
            busy: props.scene === "busy",
            progressBytes: props.scene === "busy" ? 204_800 : null,
            onSubmit: (payload) => record("submit", payload),
            onRetry: () => record("retry", null),
        }));
    },
});
