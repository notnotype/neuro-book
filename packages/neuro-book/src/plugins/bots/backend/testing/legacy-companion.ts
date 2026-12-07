/**
 * 旧版本（v0.19.2，Profile version "3"）的岗位 Profile，给“同 key 升版本”的用例用：测试里先用它写下主对话的日志，再用现在的代码重开同一个
 * 状态根（docs/specs/bots/main-conversation.md 验收 8）。声明与实现照 `git show v0.19.2:packages/neuro-book/src/plugins/bots/backend/profile.ts`
 * 抄的，名字写“旧版岗位”：Profile 的哈希不含名字，这里不重现旧名字。不冻结日志文件，也不存二进制夹具：日志格式变了夹具就过期，这样总是当前的
 * 内核写、当前的内核读。
 */

import {defineProfile} from "@notnotype/nb-harness/kernel";
import {Fragment, History, Slot, System, Tag, Turn, User} from "@notnotype/nb-harness/prompt";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {ADHOC_PROFILE, AGENT_MODES_EXTENSION, agentProfile, MAIN_PROFILE_TOOLS, PROFILES_POINT} from "nbook/plugins/agent/shared/contracts";

import {COMPANION_PROFILE} from "../../shared/contracts";

const NAME = "旧版岗位";
const DESCRIPTION = "用户身边常驻的助手：在一条长期的对话里陪用户写作、整理想法、帮忙做事。";

const LEGACY = agentProfile(COMPANION_PROFILE, {name: NAME, description: DESCRIPTION, tools: MAIN_PROFILE_TOOLS, referencedExtensions: [AGENT_MODES_EXTENSION], icon: "i-lucide-sparkles", hidden: true, agents: {allowed: [ADHOC_PROFILE], recommended: [ADHOC_PROFILE]}});

const ROLE = `你是常驻在用户身边的助手，和用户在一条长期的对话里来回：陪用户写作、整理想法、查资料、帮忙做事。
对话会一直延续，较早的内容会被压缩成摘要；要紧的事写进文件，不只留在对话里。
这条对话不绑定某一本书，没有 project://：用户提到哪本书时，按 projects://<短名>/… 去读写那本书。中间产物放 session://。`;

const WORK = `- 先弄清用户要什么再动手；范围不清且猜错代价大时问一句。
- 改用户的文件时只改要求的部分，做完用几句话说改了什么。
- 不确定的事说不确定，不编。`;

const legacyProfile = () => defineProfile({
    id: COMPANION_PROFILE,
    version: "3",
    name: NAME,
    description: DESCRIPTION,
    tools: MAIN_PROFILE_TOOLS,
    system: [Tag({name: "role", children: ROLE}), Tag({name: "work", children: WORK})],
    prompt: () => Fragment({children: [
        System({children: [System({}), Slot({name: "persona"}), Slot({name: "*", stable: true})]}),
        User({children: [Slot({name: "memory"}), Slot({name: "opening"})]}),
        History({}),
        Turn({}),
        Slot({name: "*", volatile: true}),
    ]}),
});

/** 把 `createBotsBackendPlugin(...)` 交回的插件里的岗位 Profile 换成旧版本（声明与实现各一处）；别的原样。 */
export function withLegacyCompanion(plugin: PluginDefinition): PluginDefinition {
    const [server, ...rest] = plugin.entries;
    if (server === undefined || server.activate === undefined) throw new Error("the bots plugin has no server entry to replace the companion profile in");
    const activate = server.activate;
    return {
        ...plugin,
        entries: [{
            ...server,
            contributions: (server.contributions ?? []).map((contribution) => (contribution.id === COMPANION_PROFILE && contribution.capability === LEGACY.contribution.capability ? LEGACY.contribution : contribution)),
            activate: async (context) => {
                const result = await activate(context);
                const contributions = (result.contributions ?? {}) as Record<string, Record<string, unknown>>;
                return {...result, contributions: {...contributions, [PROFILES_POINT]: {...contributions[PROFILES_POINT], [COMPANION_PROFILE]: legacyProfile()}}};
            },
        }, ...rest],
    };
}
