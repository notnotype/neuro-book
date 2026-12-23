/**
 * 书架的“一起开书”入口位（docs/specs/workbench/bookshelf.md 输出 29）：开书插件交来一个铺满窗口的组件，书架只负责开合、把可选模板交给它、
 * 替它建书。声明是纯数据，前后端都能引用；实现（`load()` 交回组件）是 `nbook/shared/component-slot` 的 `ComponentSlotImplementation`。
 * 书架不认识贡献方，依赖方向是“贡献方 → 书架插件”；没有贡献时书架上没有这个入口，“新建作品”照旧。
 *
 * 交来的组件收 `OpeningProps`，发两个事件：`close`（回到书架）与 `open`（带作品 id，进写作景）。建书统一走书架的 `create`：目录、模板、
 * 附加段与登记在服务端是一次原子的新建，组件自己不写任何作品文件。
 */

import {componentSlotPoint} from "nbook/shared/component-slot";

import type {TemplateInfo} from "./contracts";
import type {ExtraSection} from "./templates";

export const PROJECTS_OPENING_POINT = "projects.opening";

export const openingPoint = componentSlotPoint(PROJECTS_OPENING_POINT);

export interface OpeningCreateInput {
    readonly title: string;
    readonly description: string;
    /** 模板 id；null 为不带模板。 */
    readonly template: string | null;
    /** 模板之外再跑的初始化段（docs/specs/runtime/projects.md 输出 35）。 */
    readonly sections: ReadonlyArray<ExtraSection>;
}

/** 失败时 `message` 已按当前语言写好；`field` 是能在书名上改的失败（例如同名目录已存在）。 */
export type OpeningCreateOutcome = {readonly ok: true; readonly id: string} | {readonly ok: false; readonly field: "title" | null; readonly message: string};

export interface OpeningProps {
    /** 当前可选的模板；null 为还没取到。 */
    readonly templates: ReadonlyArray<TemplateInfo> | null;
    readonly create: (input: OpeningCreateInput) => Promise<OpeningCreateOutcome>;
}
