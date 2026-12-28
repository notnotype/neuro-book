// `tsconfig.web-tests.json` 走 `tsc-native` 而不是 `vue-tsc`；给 `tests/web-review-flow.test.ts` 动态导入的 `.vue` 模块补最小声明，
// 让前端测试的类型检查照常过，而生产前端仍由 `vue-tsc -p tsconfig.web.json` 做完整模板与组件类型检查。
declare module "*.vue" {
    import type {Component} from "vue";
    const component: Component;
    export default component;
    export type StatusLine = {label: string; value: string; tone?: string};
    export type ShellNotice = {id: string; text: string; tone?: string; href?: string; actionLabel?: string; onDismiss?: () => void};
}
