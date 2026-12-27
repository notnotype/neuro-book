/**
 * 书架给别的插件的两样东西（docs/specs/workbench/bookshelf.md 输出 1）：
 * - `projects.shelf-entry`：书架顶栏里一个别处功能的入口位；声明与实现同账号头像位（`nbook/shared/component-slot`）；
 * - `bookshelfKey`：在书架之外建了作品的插件，用它让书架立刻重取、让作者打开那一部。
 */

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import {componentSlotPoint} from "nbook/shared/component-slot";

export const PROJECTS_SHELF_ENTRY_POINT = "projects.shelf-entry";

export const shelfEntryPoint = componentSlotPoint(PROJECTS_SHELF_ENTRY_POINT);

export interface Bookshelf {
    /** 画着的书架立刻重取一次；没画着时什么都不做（下次画出来本来就会取）。 */
    refresh(): void;
    /** 整页导航到这部作品。 */
    open(id: string): void;
}

export const bookshelfKey: ServiceKey<Bookshelf> = defineServiceKey<Bookshelf>("nbook.projects/bookshelf");
