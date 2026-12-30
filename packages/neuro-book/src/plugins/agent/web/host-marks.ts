/**
 * 会话由谁托管（docs/specs/agent/conversation.md 输出 82 的“托管标识”）：名单每一行右侧那枚小标。只看列表里现成的字段，不问引擎、不起进程。
 */

import type {AgentHostView} from "@notnotype/nb-agent-ui";

import {providerIcon} from "nbook/ui/provider-icons";

import type {ExternalRuntime} from "../shared/external-chats";
import {EXTERNAL_RUNTIME_META} from "./external-chats";
import {PROVIDER_ICONS} from "./external-models";
import type {AgentT} from "./work-text";

/** null 是内置会话。 */
export type HostMark = (runtime: ExternalRuntime | null) => AgentHostView;

const NEUROBOOK = new URL("../../../ui/brand/neurobook-mark.svg", import.meta.url).href;

/** 品牌图的地址表按需加载：在计算属性或渲染里调，表到了会自己重画，没到之前用通用图标。 */
export const createHostMark = (t: AgentT): HostMark => (runtime) => {
    if (runtime === null) return {key: "neurobook", label: t("hosts.label", {name: "NeuroBook"}), icon: {kind: "mask", src: NEUROBOOK}};
    const meta = EXTERNAL_RUNTIME_META[runtime];
    return {key: runtime, label: t("hosts.label", {name: meta.name}), icon: providerIcon(PROVIDER_ICONS[runtime]) ?? {kind: "class", name: meta.icon}};
};
