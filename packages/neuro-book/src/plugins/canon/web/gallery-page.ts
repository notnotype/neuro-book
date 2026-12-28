/**
 * 图鉴墙 `nbook.canon.gallery`（docs/specs/canon/author-ui.md 的“图鉴墙”；workbench/editor.md 输出 33）：不带参数的单例页面，只读
 * 条目目录（`use-entry-catalog.ts`）与伏笔计数，不写世界。看哪一类、怎么排存在标签自己的状态里，切走再回来还在。
 */

import {computed, defineComponent, h, onBeforeUnmount} from "vue";
import type {PropType} from "vue";

import type {EditorPageContext, EditorPageImplementation} from "nbook/plugins/editor/web/pages";

import {hiddenEntryKinds} from "../shared/entry-kinds";
import type {EntryKind} from "../shared/entry-kinds";
import {NEW_ENTRY_COMMAND, OPEN_ENTRY_COMMAND} from "./commands";
import {GALLERY_LOOK} from "./components/gallery/gallery";
import type {GalleryLook} from "./components/gallery/gallery";
import {catalogKinds} from "./entry-catalog";
import type {EntryForeshadowRegistry} from "./entry-foreshadows";
import {resolveKindIcon} from "./kind-icons";
import {useCanonText} from "./text";
import {useEntryCatalog} from "./use-entry-catalog";
import {writeBlocked} from "./writable";
import type {CanonWorld} from "./world";

export interface GalleryPageState {
    look: GalleryLook;
}

export interface GalleryPageOptions {
    /** 窗口没有绑定项目时为 null。 */
    readonly world: () => CanonWorld | null;
    readonly kinds: () => readonly EntryKind[];
    readonly foreshadows: EntryForeshadowRegistry;
    readonly execute: (id: string, args: unknown) => void;
}

export function createGalleryPage(options: GalleryPageOptions): EditorPageImplementation<GalleryPageState> {
    return {
        initialState: () => ({look: GALLERY_LOOK}),
        load: async () => {
            const Page = (await import("./components/gallery/GalleryPage.vue")).default;
            return defineComponent({
                name: "CanonGalleryPage",
                props: {context: {type: Object as PropType<EditorPageContext<GalleryPageState>>, required: true}},
                setup(props) {
                    const text = useCanonText();
                    const world = options.world();
                    if (world === null) return () => h("p", {class: "px-6 py-4 text-[length:var(--text-sm)] text-[var(--text-muted)]"}, text("world.unbound"));
                    const registered = options.kinds();
                    const icons = new Map(registered.map((kind) => [kind.kind, kind.icon]));
                    let mounted = true;
                    onBeforeUnmount(() => {
                        mounted = false;
                    });
                    const catalog = useEntryCatalog(world, () => mounted, [...new Set(hiddenEntryKinds(registered))]);
                    options.foreshadows.want();
                    const items = computed(() => catalog.items.value ?? []);
                    const kinds = computed(() => catalogKinds(items.value, registered.map((kind) => kind.kind)).map((kind) => ({...kind, iconClass: resolveKindIcon(kind.kind, icons.get(kind.kind))})));
                    return () => h(Page, {
                        status: catalog.items.value !== null ? "ready" : catalog.failed.value || world.connection.value === "ended" ? "failed" : "loading",
                        items: items.value,
                        look: props.context.state.look,
                        kinds: kinds.value,
                        volumes: catalog.volumes.value.map((volume) => volume.title),
                        chapters: catalog.chapters.value,
                        counted: catalog.counted.value,
                        foreshadows: options.foreshadows.counts.value,
                        creatable: writeBlocked(world) === null,
                        "onUpdate:look": (look: GalleryLook) => {
                            props.context.state.look = look;
                        },
                        onOpen: (id: string) => options.execute(OPEN_ENTRY_COMMAND, {id}),
                        onCreate: () => options.execute(NEW_ENTRY_COMMAND, {}),
                        onRetry: () => void world.retry(),
                    });
                },
            });
        },
    };
}
