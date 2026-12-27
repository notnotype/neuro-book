/**
 * 书架页交给工作台首页贡献点的组件（docs/specs/ui/workbench-shell.md 输出 36）：每次挂载建一份页面模型，交给
 * `BookshelfHost.vue` 渲染；卸载时释放模型（定时刷新停止，在途的响应作废）。用渲染函数写：插件的合同测试在 bun test
 * 里导入插件，bun 不能加载 `.vue`。
 */

import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component, Ref, ShallowRef} from "vue";

import type {ShelfPage} from "./shelf-page";

export interface BookshelfHomeOptions {
    /** `components/BookshelfHost.vue`。 */
    readonly component: Component;
    /** 本页的设置窗口开着（公开状态 `nbook.settings/windowOpen`）：齿轮画成按下。 */
    readonly settingsOpen: Readonly<Ref<boolean>>;
    readonly createPage: () => ShelfPage;
    /** 书架页画出来时登记它，返回撤销登记（`bookshelfKey.refresh` 要找到画着的那些）。 */
    readonly mounted: (page: ShelfPage) => () => void;
    /** 案头的贡献位（`desk.ts`）：书架画出来时才要组件。 */
    readonly desk: {readonly companion: Readonly<ShallowRef<Component | null>>; want(): void};
    /** 右上角头像位的贡献位（`shared/component-slot.ts`）：同样书架画出来时才要组件。 */
    readonly account: {readonly component: Readonly<ShallowRef<Component | null>>; want(): void};
    /** “一起开书”的贡献位（`shared/opening.ts`）：书架画出来时就要组件，点开时不用再等。 */
    readonly opening: {readonly component: Readonly<ShallowRef<Component | null>>; want(): void};
    /** 顶栏里别处功能的入口位（`shared/shelf-entry.ts`）。 */
    readonly shelfEntry: {readonly component: Readonly<ShallowRef<Component | null>>; want(): void};
}

export function createBookshelfHome(options: BookshelfHomeOptions): Component {
    return defineComponent({
        name: "BookshelfHome",
        setup() {
            const page = options.createPage();
            options.desk.want();
            options.account.want();
            options.opening.want();
            options.shelfEntry.want();
            const unmounted = options.mounted(page);
            onBeforeUnmount(() => {
                unmounted();
                page.dispose();
            });
            return () => h(options.component, {page, settingsOpen: options.settingsOpen.value, companion: options.desk.companion.value, account: options.account.component.value, opening: options.opening.component.value, entry: options.shelfEntry.component.value});
        },
    });
}
