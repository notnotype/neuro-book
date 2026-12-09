/**
 * 只给应用的 Component Lab 用的入口：让场景拿到外壳组件的类型与实例。不是宿主接口，形状随时会变；
 * 宿主挂 `ReaderShell` 走 `@notnotype/nb-reader/vue`。
 */

export {default as ReaderShell} from "./ReaderShell.vue";
