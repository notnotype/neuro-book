/** `nbook.inline-ai` 的服务端入口：把稿纸上的话送进自己的 Agent 会话，再把回复、思考流与对话分回窗口，边写边推。 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";

import {agentKey, agentProfile, PROFILES_POINT} from "nbook/plugins/agent/shared/contracts";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";

import {descriptor} from "../plugin";
import {INLINE_PROFILE, inlineAiContract} from "../shared/contracts";
import type {InlineDeltaPayload, InlineTalkState} from "../shared/contracts";
import {INLINE_PROFILE_DECLARATION, inlineProfile} from "./profile";
import {Talks} from "./talks";

const PROFILE = agentProfile(INLINE_PROFILE, INLINE_PROFILE_DECLARATION);
type Scope = {readonly project: string | null};

export const inlineAiBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: [PROFILE.activationEvent],
        // Agent 插件可以被关掉（或启动场景里没装）：稿纸上的对话要用它，没有时照样启动，说话时照实交回 `no-agent`。
        dependencies: [{key: diagnosticsKey}, {key: storageKey}, {key: agentKey, required: false}, {key: modelsKey, required: false}],
        remoteProvides: [inlineAiContract],
        contributions: [PROFILE.contribution],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const models = await context.services.resolve(modelsKey);
            const agent = await context.services.resolve(agentKey);
            // 同一部作品的几个窗口看的是同一场对话，所以事件源所有调用方共用一份，按作品过滤。
            const match = (filter: Scope, payload: Scope): boolean => filter.project === payload.project;
            const changed = eventSource<Scope & {readonly talk: InlineTalkState}, Scope>({match});
            const delta = eventSource<InlineDeltaPayload, Scope>({match});
            const talks = new Talks({
                agent: () => (agent.status === "resolved" ? agent.instance : null),
                models: () => (models.status === "resolved" ? models.instance.port() : null),
                storage: context.services.require(storageKey),
                report: (code, message) => diagnostics.record({level: "warn", event: `inline-ai.${code}`, message, source: {plugin: descriptor.id}}),
                changed: (project, talk) => changed.emit({project, talk}),
                delta: (project, piece) => delta.emit({project, ...piece}),
            });
            context.signal.addEventListener("abort", () => talks.close(), {once: true});
            const done = async (run: Promise<boolean>) => ({ok: true as const, value: {ok: await run}});
            return {
                contributions: {[PROFILES_POINT]: {[INLINE_PROFILE]: inlineProfile()}},
                remote: [provideRemote(inlineAiContract, () => ({
                    methods: {
                        talk: async ({project}) => ({ok: true, value: await talks.of(project).state()}),
                        say: async ({project, payload, delivery}) => ({ok: true, value: await talks.of(project).say(payload, delivery)}),
                        take: ({project, id}) => done(talks.of(project).take(id)),
                        revise: ({project, payload}) => done(talks.of(project).revise(payload)),
                        stop: ({project}) => done(talks.of(project).stop()),
                        resume: ({project}) => done(talks.of(project).resume()),
                        renew: ({project}) => done(talks.of(project).renew()),
                        configure: async ({project, patch}) => ({ok: true, value: await talks.of(project).configure(patch)}),
                        sessions: async ({project}) => ({ok: true, value: await talks.of(project).sessions()}),
                        switch: ({project, sessionId}) => done(talks.of(project).switch(sessionId)),
                        promote: async ({project, sessionId}) => ({ok: true, value: await talks.of(project).promote(sessionId)}),
                    },
                    events: {changed, delta},
                }))],
            };
        },
    })],
};
