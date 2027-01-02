/** “本章剧情”选章与删章回退：光标不在章上时保留刚看过的章；刚看过的章被删后清掉它并退到别栏还开着的章。 */

import {describe, expect, it} from "bun:test";
import {effectScope, ref, shallowRef} from "vue";

import type {PlotAuthorClient} from "../author";
import type {PlotBeatsSharedStore} from "./shared-store";
import type {BeatState} from "./story-beat-model";
import {EMPTY_BEAT_STATE, useChapterFocus} from "./use-chapter-focus";

function fakeStore(initial: readonly BeatState["chapters"][number][]) {
    const chapters = shallowRef(initial);
    const snapshot = shallowRef<object | null>({});
    const dataRevision = ref(0);
    const store = {
        snapshot,
        dataRevision,
        beatState: (): BeatState => ({...EMPTY_BEAT_STATE, chapters: [...chapters.value]}),
    } as unknown as PlotBeatsSharedStore;
    const setChapters = (next: readonly BeatState["chapters"][number][]): void => {
        chapters.value = next;
        dataRevision.value += 1;
    };
    return {store, snapshot, setChapters};
}

const chapter = (id: string, order: number): BeatState["chapters"][number] => ({
    id,
    volumeId: "v1",
    order,
    label: `第 ${order} 章`,
    shortLabel: String(order),
    title: `章${id}`,
});

describe("useChapterFocus", () => {
    it("刚看过的章被删后清掉 pinned 并退到别栏开着的章，别栏也没章时退为 null", () => {
        const client = {} as PlotAuthorClient;
        const {store, setChapters} = fakeStore([chapter("1", 1), chapter("2", 2)]);
        const activeDocument = ref("project://manuscripts.binder/00001-甲.md");
        const visibleChapters = shallowRef<readonly string[]>(["2"]);

        const scope = effectScope();
        try {
            const focus = scope.run(() => useChapterFocus({
                client,
                beatsStore: store,
                activeDocument,
                visibleChapters,
                follow: null,
            }))!;
            expect(focus.chapterId.value).toBe("1");
            expect(focus.pinned.value).toBe("1");

            // 切去设定页：继续留着刚看过的第 1 章。
            activeDocument.value = "project://canon/entry-1";
            expect(focus.chapterId.value).toBe("1");
            expect(focus.pinned.value).toBe("1");

            // 第 1 章被删：清掉失效的 pinned，退到别栏还开着的第 2 章。
            setChapters([chapter("2", 2)]);
            expect(focus.pinned.value).toBeNull();
            expect(focus.chapterId.value).toBe("2");

            // 别栏开着的章也被删后，退回 null。
            setChapters([]);
            expect(focus.chapterId.value).toBeNull();
        } finally {
            scope.stop();
        }
    });

    it("别栏列表首项已删时继续取后面还存在的章", () => {
        const client = {} as PlotAuthorClient;
        const {store} = fakeStore([chapter("2", 2)]);
        const activeDocument = ref("project://canon/entry-1");
        const visibleChapters = shallowRef<readonly string[]>(["1", "2"]);

        const scope = effectScope();
        try {
            const focus = scope.run(() => useChapterFocus({
                client,
                beatsStore: store,
                activeDocument,
                visibleChapters,
                follow: null,
            }))!;
            expect(focus.chapterId.value).toBe("2");
        } finally {
            scope.stop();
        }
    });
});
