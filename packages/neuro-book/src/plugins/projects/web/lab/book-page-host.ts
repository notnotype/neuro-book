/** 单独摆书籍信息窗口里的一页（Lab 与各插件那一页的组件测试共用）：标题、二级页、操作栏与没保存的改动都留在这里给调用方看。 */

import {ref, shallowRef} from "vue";
import type {Ref, ShallowRef} from "vue";

import type {BookPageDraft, BookPageHost} from "nbook/plugins/projects/shared/contracts";

export interface TestBookPageHost extends BookPageHost {
    readonly sub: Ref<string | null>;
    readonly foot: ShallowRef<HTMLElement | null>;
    readonly pending: Readonly<ShallowRef<BookPageDraft | null>>;
    readonly savedCount: Readonly<Ref<number>>;
}

export function createTestBookPageHost(options: {readonly title: string; readonly description?: string; readonly sub?: string | null}): TestBookPageHost {
    const sub = ref<string | null>(options.sub ?? null);
    const pending = shallowRef<BookPageDraft | null>(null);
    const savedCount = ref(0);
    return {
        projectId: "book",
        title: ref(options.title),
        description: ref(options.description ?? ""),
        sub,
        foot: shallowRef(null),
        pending,
        savedCount,
        openSub: (id) => {
            sub.value = id;
        },
        closeSub: () => {
            sub.value = null;
        },
        draft: (value) => {
            pending.value = value;
        },
        saved: () => {
            savedCount.value += 1;
        },
        leave: (run) => run(),
        settle: (run) => run(),
    };
}
