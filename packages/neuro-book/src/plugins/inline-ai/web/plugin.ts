/** `nbook.inline-ai` 的浏览器入口：把远程的生成接成一次带流式回调的调用，连同作者选的辅助程度、本章参考与撤回的登记处交给正文编辑器。 */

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
            const boundProject = windowProject.status === "resolved" ? (windowProject.instance.project?.id ?? undefined) : undefined;
            const remote = context.remote.use(inlineAiContract);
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
                generate: async (request, {signal, onText}) => {
                    const id = crypto.randomUUID();
                    const texts = request.places.map(() => "");
                    const effectiveRequest = request.project === undefined && boundProject !== undefined ? {...request, project: boundProject} : request;
                    // 先订上再发：第一截可能紧跟着请求就到。订不上只是看不到边写边出，结果照样由方法交回。
                    const subscribed = await remote.events.delta.subscribe({id}, (delta) => {
                        if (signal.aborted || delta.at !== texts[delta.place]?.length) return;
                        texts[delta.place] += delta.text;
                        onText(delta.place, texts[delta.place]!);
                    });
                    try {
                        if (signal.aborted) return {outcome: "aborted"};
                        const result = await remote.generate({id, request: effectiveRequest}, {signal});
                        if (result.ok) return result.value;
                        return signal.aborted ? {outcome: "aborted"} : {outcome: "failed", reason: "network"};
                    } finally {
                        if (subscribed.ok) subscribed.value.release();
                    }
                },
            };
            return {services: [provideService(inlineAiKey, service)]};
        },
    })],
};
