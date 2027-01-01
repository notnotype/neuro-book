/** `nbook.inline-ai` 的浏览器入口：把这部作品的那场对话，连同作者选的辅助程度、本章参考与撤回的登记处交给正文编辑器。 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {computed, effectScope, onScopeDispose, shallowRef, watch} from "vue";
import type {EffectScope} from "vue";

import type {HistoryRevert} from "nbook/plugins/history/shared/contracts";
import {onboardingSettings} from "nbook/plugins/onboarding/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {windowProjectKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {inlineAiContract, inlineAiKey} from "../shared/contracts";
import {openTalk} from "./talk";
import type {ChapterDraft, ChapterDraftSource, InlineAiService, InlineChapterSource} from "../shared/contracts";

export const inlineAiBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        dependencies: [{key: settingsKey}, {key: windowProjectKey, required: false}],
        provides: [inlineAiKey],
        activate: async (context) => {
            const settings = context.services.require(settingsKey);
            const windowProject = await context.services.resolve(windowProjectKey);
            const project = windowProject.status === "resolved" ? windowProject.instance.project?.id ?? null : null;
            const talk = openTalk(context.remote.use(inlineAiContract), project, context.signal);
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
            };
            return {services: [provideService(inlineAiKey, service)]};
        },
    })],
};
