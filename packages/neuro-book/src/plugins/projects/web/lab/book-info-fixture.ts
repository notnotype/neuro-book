/** 书籍信息窗口的夹具：模型是产品里那一份，远端换成内存里的一本书；标题栏的小书与分区贡献由夹具给。 */

import {defineComponent, h, onBeforeUnmount, onMounted} from "vue";
import type {Component, PropType} from "vue";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {BookPageHost, ShelfItem} from "nbook/plugins/projects/shared/contracts";
import BookInfoDialog from "nbook/plugins/projects/web/components/BookInfoDialog.vue";

import {createBookInfo} from "../book-info";
import {provideProjectsText} from "./projects-text";
import {SHELF_ITEMS} from "./shelf-fixture-data";

const [WRITTEN] = SHELF_ITEMS as [ShelfItem, ...ShelfItem[]];
const LONG = "雪线以北的守灯人与那封永远不会寄到的信以及他后来记起的每一个冬天";
const EMPTY_STATS = {...WRITTEN.stats, files: 0, words: 0};

const BOOKS: Readonly<Record<string, ShelfItem>> = {
    written: {...WRITTEN, outline: {volumes: 2, chapters: 5}},
    empty: {...WRITTEN, title: "未命名", description: null, color: null, cover: null, stats: EMPTY_STATS},
    long: {...WRITTEN, title: LONG, description: `${LONG}。`.repeat(6)},
    english: {...WRITTEN, title: "The Lamplighter North of the Snow Line", description: "A lamplighter waits for a letter that never comes."},
};

export const bookInfoFixture: Component = defineComponent({
    name: "BookInfoFixture",
    props: {scene: {type: String, required: true}, input: {type: Object as PropType<LabSceneInput>, default: undefined}},
    setup(props) {
        const text = provideProjectsText(props.scene);
        const record = useLabEventSink();
        let stored = BOOKS[props.scene] ?? WRITTEN;
        const model = createBookInfo({
            project: {id: stored.id, title: stored.title ?? ""},
            remote: {
                shelf: async () => ({ok: true, value: [stored]}),
                update: async ({id: _id, ...patch}) => {
                    record("update", patch);
                    if (props.scene === "refused") return {ok: false, code: "unavailable"};
                    stored = {...stored, ...patch};
                    return {ok: true, value: stored};
                },
            } as Parameters<typeof createBookInfo>[0]["remote"],
            cover: {upload: async () => ({ok: true}), remove: async () => ({ok: true})},
            text,
            report: (_event, message) => record("report", message),
        });
        const page = defineComponent({
            props: {host: {type: Object as PropType<BookPageHost>, required: true}},
            setup: (inner) => {
                onBeforeUnmount(() => inner.host.draft(null));
                return () => h("button", {type: "button", onClick: () => inner.host.draft({label: "Notes", save: async () => true, discard: () => undefined})}, "Edit");
            },
        });
        const handle = {id: "lab.notes.page", implementation: () => ({load: async () => page, summary: () => ({badge: "3", line: "3"})})};
        const declaration = {title: {"zh-CN": "笔记", "en-US": "Notes"}, icon: "i-lucide-notebook", group: "book", order: 1, listed: true};
        model.receiver({get: () => ({declaration})} as never).published?.(handle as never, undefined as never);
        onMounted(() => model.show());
        return () => h(BookInfoDialog, {
            model,
            openSettingsFile: () => record("openSettingsFile", null),
            openProject: () => record("openProject", null),
            backToShelf: () => record("backToShelf", null),
            readSettings: async () => "{\n    \"nbook.workbench/theme\": \"ink\"\n}\n",
        });
    },
});
