/** 正在编辑的这一章的参考（docs/specs/workbench/inline-ai.md 输出 11）：起稿菜单、文末的续写入口、拍标与改写框共用一份，来源换了就换。 */

import {effectScope, onScopeDispose, shallowRef, watch} from "vue";
import type {EffectScope, Ref} from "vue";

import type {InlineAiService, InlineChapter} from "nbook/plugins/inline-ai/shared/contracts";

/** 在组件的 `setup` 里调用。`address` 为 null 时来源不读剧情。 */
export function useInlineChapter(service: InlineAiService | null, address: Readonly<Ref<string | null>>): Readonly<Ref<InlineChapter | null>> {
    const chapter = shallowRef<InlineChapter | null>(null);
    if (service === null) return chapter;
    let scope: EffectScope | null = null;
    watch(service.chapterSource, (source) => {
        scope?.stop();
        scope = null;
        chapter.value = null;
        if (source === null) return;
        scope = effectScope(true);
        chapter.value = scope.run(() => source.open(address)) ?? null;
    }, {immediate: true});
    onScopeDispose(() => scope?.stop());
    return chapter;
}
