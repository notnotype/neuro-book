/**
 * `nbstory config test` 用的 Profile（nb-harness 新内核的写法，取代 `probe.profile.tsx`）：没有工具，只要模型回一句话。
 * 经内核的单次请求 `complete()` 跑，所以请求里的推理档、认证与问答走同一个模型端口、同一个适配器。文件名里带 kernel 的
 * 原因同 `story-qa-kernel.profile.ts`，旧文件删除时改回 `probe.profile.ts`。
 */

import {defineProfile, type AnyProfile} from "@notnotype/nb-harness/kernel/contracts";

export const PROBE_PROFILE_ID = "story.qa-probe";

/** 带具体类型参数的 Profile 赋不进 `AnyProfile`（见 nb-harness 的 `AnyProfile` 说明），这里收窄一次。 */
export const probeProfile = defineProfile({
    id: PROBE_PROFILE_ID,
    version: "2",
    name: "问答连通性检查",
    description: "检查问答配置能不能让模型回话。",
    system: "这是一次连通性检查。只回复“好”这一个字。",
}) as unknown as AnyProfile;
