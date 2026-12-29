import {emptyAnswerDraft, hasDraftContent, parseAnswerDraft, type AnswerDraft} from "./answers.js";
import {NAV_ARRANGES, NAV_WIDTH_DEFAULT, NAV_WIDTH_MAX, NAV_WIDTH_MIN, type NavArrange} from "./nav.js";

/**
 * 面板的偏好（明暗、左栏各组的展开、左栏的宽度与收起、左栏 Work 列表的排列方式、通知里“知道了”的尝试、审计与“代码已更新”提示的“知道了”）与答复表单的草稿：只在这一处读写 localStorage，组件不碰浏览器存储。
 * 键都带 `nbdev-panel:` 前缀；读写都包 try/catch（隐私模式、存储被禁用时照常工作，只是记不住）。
 * localStorage 按来源分开：`127.0.0.1:4400` 与 `localhost:4400` 各有一份，可以接受。
 */

const PREFIX = "nbdev-panel:";

export type Appearance = "system" | "light" | "dark";

function read(key: string): string | null {
    try {
        return window.localStorage.getItem(`${PREFIX}${key}`);
    } catch (error) {
        console.warn(`读不了面板偏好 ${key}，按缺省处理`, error);
        return null;
    }
}

function write(key: string, value: string): void {
    try {
        window.localStorage.setItem(`${PREFIX}${key}`, value);
    } catch (error) {
        console.warn(`存不了面板偏好 ${key}，这次改动只在本页有效`, error);
    }
}

function remove(key: string): void {
    try {
        window.localStorage.removeItem(`${PREFIX}${key}`);
    } catch (error) {
        console.warn(`删不了面板偏好 ${key}`, error);
    }
}

export function readAppearance(): Appearance {
    const value = read("appearance");
    return value === "light" || value === "dark" ? value : "system";
}

export function writeAppearance(value: Appearance): void {
    write("appearance", value);
}

/** 左栏各组的展开状态；没记过的组缺省展开。 */
export function readNavOpen(): Record<string, boolean> {
    const value = read("nav-open");
    if (!value) return {};
    try {
        const parsed = JSON.parse(value) as unknown;
        return typeof parsed === "object" && parsed !== null ? parsed as Record<string, boolean> : {};
    } catch (error) {
        console.warn("面板偏好 nav-open 不是合法 JSON，按缺省处理", error);
        return {};
    }
}

export function writeNavOpen(value: Record<string, boolean>): void {
    write("nav-open", JSON.stringify(value));
}

/**
 * 左栏的宽度（用户拖出来的，CSS px）。读到的不是正数时按缺省；超出范围时夹回（旧外壳存过 200 到 480）。
 * 这里只夹固定范围；按视口再收窄由外壳做，且不回写，窗口放宽后恢复用户选的宽度。
 */
export function readNavWidth(): number {
    const value = Number(read("nav-width"));
    if (!Number.isFinite(value) || value <= 0) return NAV_WIDTH_DEFAULT;
    return Math.min(NAV_WIDTH_MAX, Math.max(NAV_WIDTH_MIN, value));
}

export function writeNavWidth(value: number): void {
    write("nav-width", String(Math.round(value)));
}

/** 放大看图的对比模式（t27）：默认单图铺满，开发者切换到并排或叠图后记住这次选择。 */
export type LightboxCompareMode = "single" | "side" | "overlay";

export function readLightboxCompareMode(): LightboxCompareMode {
    const value = read("lightbox-compare-mode");
    return value === "side" || value === "overlay" || value === "single" ? value : "single";
}

export function writeLightboxCompareMode(value: LightboxCompareMode): void {
    write("lightbox-compare-mode", value);
}

/** 左栏是否收起（决定点 8：完全收起，顶栏左侧给展开按钮）。 */
export function readNavCollapsed(): boolean {
    return read("nav-collapsed") === "true";
}

export function writeNavCollapsed(value: boolean): void {
    write("nav-collapsed", String(value));
}

/** S01 上下文次浮岛三态模式：固定停靠（docked）/ 浮层速览（overlay）/ 收起（collapsed），向后兼容旧 nav-collapsed。 */
export type SidebarMode = "docked" | "overlay" | "collapsed";

export function readSidebarMode(): SidebarMode {
    const value = read("sidebar-mode");
    if (value === "docked" || value === "overlay" || value === "collapsed") return value;
    return readNavCollapsed() ? "collapsed" : "docked";
}

export function writeSidebarMode(value: SidebarMode): void {
    write("sidebar-mode", value);
    writeNavCollapsed(value === "collapsed");
}

/** 次浮岛展开时的偏好停靠方式（固定停靠 vs 浮层速览）。 */
export function readSidebarExpandMode(): "docked" | "overlay" {
    return read("sidebar-expand-mode") === "overlay" ? "overlay" : "docked";
}

export function writeSidebarExpandMode(value: "docked" | "overlay"): void {
    write("sidebar-expand-mode", value);
}

/** 左栏 Work 列表的排列方式（t15 阶段 4 第 2 批；w00076 t17 缺省升级为“含蜂群置顶”）。 */
export function readNavArrange(): NavArrange {
    const value = read("nav-arrange");
    return NAV_ARRANGES.some((entry) => entry.value === value) ? (value as NavArrange) : "swarm";
}

export function writeNavArrange(value: NavArrange): void {
    write("nav-arrange", value);
}

/**
 * 提示“审计未开启”点过“知道了”的那一次：记“原因 + 审计文件路径”，换了原因或路径（换机器、换配置目录）会重新出现。
 * 只有 `not_initialized` 可以关；初始化过又坏了的（权限、文件被动过）是故障，提示常驻。
 */
export function readDismissedAudit(): string | null {
    return read("audit-dismissed");
}

export function writeDismissedAudit(key: string): void {
    write("audit-dismissed", key);
}

/**
 * 提示“代码已更新”点过“知道了”的那一次：记面板服务的实例 id（t22）。重启之后是新的实例，代码再变时提示重新出现；
 * 同一个实例里代码又变了不再出现（`codeChanged` 一个实例里只会从假变真一次）。
 */
export function readDismissedCode(): string | null {
    return read("code-dismissed");
}

export function writeDismissedCode(instance: string): void {
    write("code-dismissed", instance);
}

/** 通知里“知道了”的尝试（attemptId）：只在本浏览器记住，最多留最近 200 个。 */
export function readDismissedNotify(): string[] {
    const value = read("notify-dismissed");
    if (!value) return [];
    try {
        const parsed = JSON.parse(value) as unknown;
        return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
    } catch (error) {
        console.warn("面板偏好 notify-dismissed 不是合法 JSON，按缺省处理", error);
        return [];
    }
}

export function writeDismissedNotify(value: readonly string[]): void {
    write("notify-dismissed", JSON.stringify(value.slice(-200)));
}

/**
 * 答复表单的草稿（t21），一块评审一份，键是“Work/Task/产物”。没有内容时删掉这一项，不留空草稿；
 * 存坏了（不是 JSON、形状不对）按没有草稿处理。存不下（配额满、存储被禁用）时只在本页有效。
 */
export function readAnswerDraft(target: string): AnswerDraft {
    const value = read(`answer-draft:${target}`);
    if (!value) return emptyAnswerDraft();
    try {
        const parsed = parseAnswerDraft(JSON.parse(value));
        if (parsed) return parsed;
        console.warn(`答复草稿 ${target} 的形状不对，按没有草稿处理`);
    } catch (error) {
        console.warn(`答复草稿 ${target} 不是合法 JSON，按没有草稿处理`, error);
    }
    return emptyAnswerDraft();
}

export function writeAnswerDraft(target: string, draft: AnswerDraft): void {
    if (hasDraftContent(draft)) write(`answer-draft:${target}`, JSON.stringify(draft));
    else remove(`answer-draft:${target}`);
}

/** 本机某块评审板还没提交的草稿摘要（首页待审行提示用，t29 第 1 批）。 */
export type AnswerDraftSummary = {
    questionCount: number;
    annotationCount: number;
    attachmentCount: number;
    hasNote: boolean;
    totalChanges: number;
};

export function summarizeAnswerDraft(draft: AnswerDraft): AnswerDraftSummary | null {
    const touchedIds = new Set<string>();
    for (const [id, flag] of Object.entries(draft.touched)) if (flag) touchedIds.add(id);
    for (const [id, text] of Object.entries(draft.comments)) if (text.trim() !== "") touchedIds.add(id);
    for (const attachment of draft.attachments) if (attachment.questionId !== null) touchedIds.add(attachment.questionId);
    const questionCount = touchedIds.size;
    const annotationCount = draft.annotations.length;
    const attachmentCount = draft.attachments.length;
    const hasNote = draft.note.trim() !== "" || draft.attachments.some((attachment) => attachment.questionId === null);
    const totalChanges = questionCount + annotationCount + (hasNote ? 1 : 0);
    if (totalChanges === 0) return null;
    return {questionCount, annotationCount, attachmentCount, hasNote, totalChanges};
}

export function readAnswerDraftSummary(target: string): AnswerDraftSummary | null {
    const value = read(`answer-draft:${target}`);
    if (!value) return null;
    try {
        const parsed = parseAnswerDraft(JSON.parse(value));
        return parsed ? summarizeAnswerDraft(parsed) : null;
    } catch {
        return null;
    }
}
