/** `nbook.inline-ai` 的浏览器入口：把这部作品的那场对话、模型选择器视图，连同作者选的辅助程度、本章参考与撤回的登记处交给正文编辑器。 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {computed, effectScope, onScopeDispose, shallowRef, watch} from "vue";
import type {EffectScope} from "vue";

import type {HistoryRevert} from "nbook/plugins/history/shared/contracts";
import {modelsSettingsContract} from "nbook/plugins/models/shared/contracts";
import {onboardingSettings} from "nbook/plugins/onboarding/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {windowProjectKey} from "nbook/shared/projects";
import {windowTextKey, windowTextPort} from "nbook/shared/window-text";

import {descriptor} from "../plugin";
import {INLINE_KEPT_PREFIX, inlineAiContract, inlineAiKey} from "../shared/contracts";
import type {ChapterDraft, ChapterDraftSource, InlineAiService, InlineChapterSource} from "../shared/contracts";
import {createInlineModelPicker} from "./picker";
import {openTalk} from "./talk";
import {claimWindow} from "./window";
import type {WindowLocks, WindowStorage} from "./window";

export const inlineAiBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        dependencies: [{key: settingsKey}, {key: windowProjectKey, required: false}, {key: storageKey, required: false}, {key: windowTextKey, required: false}],
        provides: [inlineAiKey],
        activate: async (context) => {
            const settings = context.services.require(settingsKey);
            const [windowProject, storage, text] = await Promise.all([
                context.services.resolve(windowProjectKey),
                context.services.resolve(storageKey),
                windowTextPort(context.services, () => displayLocale(settings)),
            ]);
            const project = windowProject.status === "resolved" ? windowProject.instance.project?.id ?? null : null;
            // 先认下标签页的号再交出服务：复制出来的一页要在编辑器读留存稿之前把带过来的清掉。
            const scope = globalThis as {readonly sessionStorage?: WindowStorage; readonly navigator?: {readonly locks?: WindowLocks}};
            const tab = await claimWindow({storage: scope.sessionStorage, locks: scope.navigator?.locks, keptPrefix: INLINE_KEPT_PREFIX, signal: context.signal});
            const talk = openTalk(context.remote.use(inlineAiContract), project, context.signal, tab);
            const picker = createInlineModelPicker({
                remote: context.remote.use(modelsSettingsContract),
                storage: storage.status === "resolved" ? storage.instance : null,
                t: text.t,
                signal: context.signal,
            });
            const source = shallowRef<InlineChapterSource | null>(null);
            const history = shallowRef<HistoryRevert | null>(null);
            const drafts = shallowRef<ChapterDraftSource | null>(null);
            const service: InlineAiService = {
                assist: computed(() => (settings.declaration(onboardingSettings.aiAssist) === null ? "light" : settings.get(onboardingSettings.aiAssist))),
                chapterSource: source,
                registerChapterSource: (next) => {
                    source.value = next;
                    return () => {
                        if (source.value === next) source.value = null;
                    };
                },
                chapterDraft: (address, options) => {
                    const draft = shallowRef<ChapterDraft | null>(null);
                    let scope: EffectScope | null = null;
                    // 写作插件可能比稿纸晚登记，也会随重载换一份。
                    watch(drafts, (next) => {
                        scope?.stop();
                        scope = next === null ? null : effectScope(true);
                        draft.value = scope?.run(() => next!.open(address, options)) ?? null;
                    }, {immediate: true, flush: "sync"});
                    onScopeDispose(() => scope?.stop());
                    return draft;
                },
                registerChapterDrafts: (next) => {
                    drafts.value = next;
                    return () => {
                        if (drafts.value === next) drafts.value = null;
                    };
                },
                history,
                registerHistory: (next) => {
                    history.value = next;
                    return () => {
                        if (history.value === next) history.value = null;
                    };
                },
                talk,
                picker,
            };
            return {services: [provideService(inlineAiKey, service)]};
        },
    })],
};
