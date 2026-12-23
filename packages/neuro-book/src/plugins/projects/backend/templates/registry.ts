/**
 * 贡献点 `projects.template-sections` 的接收者与模板的建作品初始化（docs/specs/runtime/projects.md 输出 31 到 34）：
 * 收下各插件的段实现，列出“每一段都有实现”的模板，并把一个模板的各段按声明顺序串行执行。
 * 只收已发布的；插件停用后它的段随贡献撤回，依赖这些段的模板立即不可选，正在跑的那次初始化拿的是自己的实现引用。
 */

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import {availableTemplates, resolveTemplateOptions} from "nbook/plugins/projects/shared/templates";
import type {ExtraSection, SectionDeclaration, SectionImplementation, TemplateEntry, TemplateOptionProblem, TemplateOptionValues} from "nbook/plugins/projects/shared/templates";

type Handle = ContributionHandle<SectionDeclaration, SectionImplementation>;

export type TemplateRun =
    | {readonly ok: true; readonly template: TemplateEntry}
    | {readonly ok: false; readonly reason: "unknown-template"}
    | {readonly ok: false; readonly reason: "template-unavailable"; readonly missing: readonly string[]}
    | {readonly ok: false; readonly reason: "invalid-template-options"; readonly problems: readonly TemplateOptionProblem[]};

export interface SectionRunContext {
    readonly root: string;
    readonly title: string;
    readonly signal: AbortSignal | undefined;
}

export type SectionRunOutcome = {readonly ok: true} | {readonly ok: false; readonly detail: string};

export class TemplateRegistry {
    readonly #sections = new Map<Handle, SectionImplementation>();

    readonly receiver: ContributionReceiver<SectionDeclaration, SectionImplementation, undefined> = {
        published: (handle) => {
            this.#sections.set(handle, handle.implementation());
        },
        revoke: (handle) => {
            this.#sections.delete(handle);
        },
    };

    /** 当前有实现的段 id。 */
    #sectionIds(): Map<string, SectionImplementation> {
        return new Map([...this.#sections].map(([handle, implementation]) => [handle.id, implementation]));
    }

    /** 当前可选的模板：每一段都有实现的才列。 */
    available(templates: ReadonlyArray<TemplateEntry>): TemplateEntry[] {
        return availableTemplates(templates, new Set(this.#sectionIds().keys()));
    }

    /**
     * 核对一次新建要用的模板：存在、段齐全、选项合规。通过时返回模板与补上缺省值后的选项；
     * 段缺实现与未知模板分开报（前者是装了一半的插件，后者是调用方写错了 id）。
     */
    check(templates: ReadonlyArray<TemplateEntry>, id: string, given: Readonly<Record<string, unknown>> | undefined):
        | {readonly ok: true; readonly template: TemplateEntry; readonly options: TemplateOptionValues}
        | Exclude<TemplateRun, {readonly ok: true}> {
        const template = templates.find((entry) => entry.id === id);
        if (template === undefined) return {ok: false, reason: "unknown-template"};
        const known = this.#sectionIds();
        const missing = template.declaration.sections.map((section) => section.id).filter((section) => !known.has(section));
        if (missing.length > 0) return {ok: false, reason: "template-unavailable", missing};
        const resolved = resolveTemplateOptions(template.declaration, given);
        if (!resolved.ok) return {ok: false, reason: "invalid-template-options", problems: resolved.problems};
        return {ok: true, template, options: resolved.values};
    }

    /**
     * 按声明顺序串行执行模板的各段；某段抛错或取消就停下，失败带“第几段”。每段的选项是模板固定的、用户的两层合并（用户的覆盖）。
     * 失败后的清理不在这里：整个作品目录由新建流程的初始化阶段删除（输出 14）。
     */
    run(template: TemplateEntry, userOptions: TemplateOptionValues, context: SectionRunContext): Promise<SectionRunOutcome> {
        return this.runSections(template.declaration.sections.map((section) => ({id: section.id, options: {...section.options, ...userOptions}})), context);
    }

    /** 这些段里当前没有实现的 id。 */
    missingSections(sections: ReadonlyArray<ExtraSection>): string[] {
        const known = this.#sectionIds();
        return sections.map((section) => section.id).filter((id) => !known.has(id));
    }

    /** 串行执行一组段；模板的段与新建时附加的段（输出 35）走同一条路，失败与取消的处理相同。 */
    async runSections(sections: ReadonlyArray<ExtraSection>, context: SectionRunContext): Promise<SectionRunOutcome> {
        const known = this.#sectionIds();
        for (const section of sections) {
            context.signal?.throwIfAborted();
            const implementation = known.get(section.id);
            if (implementation === undefined) return {ok: false, detail: `Section ${section.id} has no implementation any more (its plugin was disabled)`};
            try {
                await implementation.run({...context, options: section.options ?? {}});
            } catch (error) {
                if (context.signal?.aborted === true && error === context.signal.reason) throw error;
                return {ok: false, detail: `Section ${section.id} failed: ${error instanceof Error ? error.message : String(error)}`};
            }
        }
        return {ok: true};
    }
}
