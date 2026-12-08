/**
 * 贡献点 `canon.sidebar-items`（docs/specs/canon/author-ui.md 输出 1）：统一「故事」侧栏顶部的无框平铺总览入口。
 * 只有声明、不交实现（点击执行 `command`，由编辑器的公开 `activePageType` 匹配 `pageType` 高亮）。贡献方写在插件描述的顶层贡献里：
 * 入口贡献投给它会被拒绝，写在某个位置的定义顶层则生成清单时带不上。只有窗口有这个贡献点。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import {conventionCompleter} from "nbook/shared/convention-keys";
import {TextSchema} from "nbook/shared/text";

export const CANON_SIDEBAR_ITEMS_POINT = "canon.sidebar-items";

export const SidebarItemDeclarationSchema = Type.Object({
    /** 入口标题；不写时补约定键 `sidebarItems.<本地 id>.title`。 */
    title: Type.Optional(TextSchema),
    /** 入口图标：lucide 的类名（例如 `i-lucide-git-branch`）。 */
    icon: Type.String({minLength: 1, pattern: "^i-lucide-[a-z0-9-]+$"}),
    /** 顶栏先后，小的在前；一样时按贡献 id。 */
    order: Type.Optional(Type.Number()),
    /** 点击执行的命令 id。 */
    command: Type.String({minLength: 1, pattern: "\\S"}),
    /** 编辑器活动页类型等于该值时高亮。 */
    pageType: Type.Optional(Type.String({minLength: 1, pattern: "\\S"})),
}, {additionalProperties: false});

export type SidebarItemDeclaration = Static<typeof SidebarItemDeclarationSchema>;

export function validateSidebarItemContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${CANON_SIDEBAR_ITEMS_POINT} only accepts contributions from browser entries`;
    if (!Value.Check(SidebarItemDeclarationSchema, descriptor.declaration)) {
        const first = [...Value.Errors(SidebarItemDeclarationSchema, descriptor.declaration)][0];
        return `Sidebar item ${descriptor.id} has an invalid declaration: ${first === undefined ? "" : `${first.instancePath === "" ? "/" : first.instancePath}: ${first.message}`}`;
    }
    return null;
}

export const sidebarItemsPoint: ContributionPointDefinition<SidebarItemDeclaration> = {
    id: CANON_SIDEBAR_ITEMS_POINT,
    implementation: "none",
    idPrefix: "plugin",
    complete: conventionCompleter({name: "sidebarItems", fields: ["title"]}),
    validate: validateSidebarItemContribution,
};
