/**
 * 账号页换节时旧的一节离开的时刻，由账号页告诉站点外壳：滚动位置在外壳手里（`SiteShell.vue`），过渡在账号页里。
 * 单独一个文件：两边在各自的懒加载块里，只共用这个键。
 */

import type {InjectionKey} from "vue";

export const SECTION_GONE: InjectionKey<() => void> = Symbol("site-section-gone");
