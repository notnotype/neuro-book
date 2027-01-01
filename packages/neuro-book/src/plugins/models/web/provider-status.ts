/**
 * 服务商的诚实连接状态与连接区展开判定（docs/specs/models/settings-pages.md 输出 1、4、23）：
 * 侧栏、窄屏下拉、粘性头部与连接区共用同一份判定，避免“侧栏写 N 个模型在用、详情里却报错没有密钥”的矛盾。
 */

import {splitReference} from "@notnotype/nb-models/config";
import type {ModelsSnapshot, SnapshotProvider} from "@notnotype/nb-models/contract";

import type {CheckState} from "./models-store";
import type {ModelsText} from "./text";

export type ProviderStatusTone = "ok" | "warning" | "error" | "neutral";

export interface ProviderStatusInfo {
    readonly tone: ProviderStatusTone;
    readonly text: string;
    /** 凭据不足或有连接/拉取/模型测试错误：侧栏显示警示图标而非正常启用计数。 */
    readonly troubled: boolean;
}

/** 凭据是否就绪：有本机密钥、免密钥、环境变量已读到、或已登录 ChatGPT。 */
export function isProviderKeyReady(provider: SnapshotProvider): boolean {
    if (provider.auth === "none") return true;
    switch (provider.key.kind) {
        case "stored":
        case "keyless":
            return true;
        case "env":
            return provider.key.found;
        case "login":
            return provider.key.state === "signed-in";
        default:
            return false;
    }
}

/**
 * 计算服务商的诚实状态：先报凭据/登录/环境变量缺失与失效，再报拉取失败与检测失败，最后报健康态（连得上/已登录/本机免密钥/密钥已存）。
 */
export function providerStatusOf(
    provider: SnapshotProvider,
    checks: ReadonlyMap<string, CheckState>,
    text: ModelsText,
): ProviderStatusInfo {
    if (provider.key.kind === "none" && provider.auth !== "none") {
        return {tone: "warning", text: text("list.keyMissing"), troubled: true};
    }
    if (provider.key.kind === "login") {
        if (provider.key.state === "signed-out" || provider.key.state === "pending") {
            return {tone: "warning", text: text("list.loginMissing"), troubled: true};
        }
        if (provider.key.state === "expired") {
            return {tone: "error", text: text("list.loginExpired"), troubled: true};
        }
        if (provider.key.limited) {
            return {tone: "error", text: text("list.usageLimited"), troubled: true};
        }
    }
    if (provider.key.kind === "env" && !provider.key.found) {
        return {tone: "error", text: text("list.envMissing"), troubled: true};
    }
    if (provider.source.error !== null) {
        return {tone: "error", text: text("list.sourceFailed"), troubled: true};
    }
    const results = [...checks].flatMap(([key, state]) => (key.startsWith(`${provider.id}/`) && state.status === "done" ? [state.result.ok] : []));
    if (results.includes(false)) {
        return {tone: "error", text: text("list.checkFailed"), troubled: true};
    }
    if (results.length > 0 || (provider.source.state === "ok" && provider.source.error === null && provider.source.checkedAt !== null)) {
        return {tone: "ok", text: text("list.reachable"), troubled: false};
    }
    if (provider.auth === "none" || provider.key.kind === "keyless") {
        return {tone: "ok", text: text("list.keyless"), troubled: false};
    }
    if (provider.key.kind === "login" && provider.key.state === "signed-in") {
        return {tone: "ok", text: text("list.signedIn"), troubled: false};
    }
    return {tone: "neutral", text: text("list.keyStored"), troubled: false};
}

/** 连接区是否应默认自动展开：缺凭据、环境变量未设、登录异常/额度用完、拉取失败或有连接侧未受理错误时展开。 */
export function providerNeedsConnectionAttention(
    provider: SnapshotProvider,
    sourceError: string,
    checks: ReadonlyMap<string, CheckState>,
): boolean {
    if (!isProviderKeyReady(provider)) return true;
    if (provider.key.kind === "login" && (provider.key.limited || (provider.key.error !== null && provider.key.state !== "pending"))) return true;
    if (provider.source.error !== null || sourceError !== "") return true;
    // 有模型测出鉴权/连接类失败时自动展开方便直接换密钥。
    for (const [key, state] of checks) {
        if (!key.startsWith(`${provider.id}/`)) continue;
        if (state.status === "done" && !state.result.ok && (state.result.kind === "auth" || state.result.kind === "network" || state.result.kind === "quota")) {
            return true;
        }
    }
    return false;
}

/**
 * “默认模型”入口是否需要显示提醒点：主力还没选模型，或某个显式选了模型的用途所选模型/服务商不可用。
 * 非主力用途未单独选模型时自动跟随主力，不算故障。
 */
export function hasRoleAttention(
    snapshot: ModelsSnapshot,
    checks: ReadonlyMap<string, CheckState>,
): boolean {
    const byId = new Map(snapshot.providers.map((provider) => [provider.id, provider] as const));
    for (const role of snapshot.roles) {
        if (role.model === null) {
            if (role.id === "main") return true;
            continue;
        }
        if (role.status !== "ok") return true;
        const providerId = splitReference(role.model)?.provider;
        const provider = providerId === undefined ? undefined : byId.get(providerId);
        if (provider === undefined || providerNeedsConnectionAttention(provider, "", checks)) return true;
    }
    return false;
}
