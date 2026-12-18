/**
 * 模板建书台的模型（docs/specs/workbench/bookshelf.md 输出 23 到 28）：纯函数，组件与测试共用。
 * 模板来自远程合同的 `templates()`；这里只做筛选、封面色板、选项的缺省值与启程方式的映射，不碰界面与网络。
 */

import type {TemplateInfo} from "../shared/contracts";
import {BOOK_PALETTE} from "./shelf-format";
import type {LaunchScene} from "./shelf-page";

/** 步骤 1 的分类标签：全部，加模板声明里的三个分组。 */
export const STUDIO_FILTERS = ["all", "novel", "sample", "extension"] as const;
export type StudioFilter = typeof STUDIO_FILTERS[number];

/** 按分类标签筛模板；`all` 不筛，其余按声明里的分组。顺序沿用服务端给的（分组再按 id）。 */
export function filterTemplates(templates: ReadonlyArray<TemplateInfo>, filter: StudioFilter): ReadonlyArray<TemplateInfo> {
    return filter === "all" ? templates : templates.filter((template) => template.group === filter);
}

/** 只列实际有模板的分类标签，`all` 总在；没装扩展时不放一个点进去什么都没有的“插件扩展”。 */
export function availableFilters(templates: ReadonlyArray<TemplateInfo>): ReadonlyArray<StudioFilter> {
    return STUDIO_FILTERS.filter((filter) => filter === "all" || templates.some((template) => template.group === filter));
}

/** 色板档数：模板自己的封面预设色加几档作品色板里的色，共六档；“自定义…”另算。 */
export const STUDIO_SWATCH_COUNT = 6;

/** 选模板后的色板：第一档是模板的封面预设色（默认选中），后面按作品色板的次序补足，跳过与预设色相同的。 */
export function studioSwatches(accent: string): ReadonlyArray<string> {
    const rest = BOOK_PALETTE.filter((color) => color.toLowerCase() !== accent.toLowerCase());
    return [accent, ...rest].slice(0, STUDIO_SWATCH_COUNT);
}

/** 模板声明的选项补上缺省值后的初值；没缺省值的文字为空串、开关为 false、几选一取第一项，保证控件总有值。 */
export function initialOptionValues(template: TemplateInfo): Record<string, string | boolean> {
    const values: Record<string, string | boolean> = {};
    for (const [key, option] of Object.entries(template.options ?? {})) {
        if (option.kind === "boolean") values[key] = option.default ?? false;
        else if (option.kind === "text") values[key] = option.default ?? "";
        else values[key] = option.default ?? option.choices[0]?.value ?? "";
    }
    return values;
}

/**
 * 提交给服务端的选项：只带用户改过的键（与缺省不同），没改的让服务端补缺省，这样模板以后改了缺省值，没动过的选项跟着变。
 * 空串的文字选项不带，不把“没填”写成一个值。
 */
export function changedOptionValues(template: TemplateInfo, values: Readonly<Record<string, string | boolean>>): Record<string, string | boolean> | undefined {
    const initial = initialOptionValues(template);
    const changed: Record<string, string | boolean> = {};
    for (const [key, value] of Object.entries(values)) {
        if (value === initial[key]) continue;
        if (value === "") continue;
        changed[key] = value;
    }
    return Object.keys(changed).length === 0 ? undefined : changed;
}

/** 步骤 3 的三种启程方式，值就是地址参数的名字。 */
export const START_MODES: readonly LaunchScene[] = ["writing", "world", "agent"];

/**
 * 模板声明的起始场景对应的缺省启程方式：`world` 先逛设定，其余（含声明里有、内置场景里没有的 `plot`）落笔写作。
 * 声明没写时落笔写作。
 */
export function defaultStartMode(template: TemplateInfo | null): LaunchScene {
    return template?.initialScene === "world" ? "world" : "writing";
}

/** 用户没动封面也没改书名等输入时，建书台算没改过：关闭不问放弃。 */
export function studioDirty(state: {readonly step: number; readonly title: string; readonly description: string; readonly colorChanged: boolean; readonly coverChanged: boolean; readonly optionsChanged: boolean; readonly locationChanged: boolean}): boolean {
    return state.step > 1 || state.title !== "" || state.description !== "" || state.colorChanged || state.coverChanged || state.optionsChanged || state.locationChanged;
}

/**
 * 示例书一键装入时的书名：取模板标题里引号或书名号括起来的部分（“示例书《星瑕》”得“星瑕”），没有括号就用整个标题。
 * 一键装入没有表单，书名只能从模板声明里来；目录名由书名生成，所以不能带“示例书”这类前缀。
 */
export function sampleBookTitle(templateTitle: string): string {
    const quoted = /[《“"]([^》”"]+)[》”"]/u.exec(templateTitle);
    return (quoted?.[1] ?? templateTitle).trim();
}
