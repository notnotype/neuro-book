import {defineAsyncComponent} from "vue";

/** 账号菜单只给登录用户：按需加载，访客不下载下拉菜单。 */
export const UserMenu = defineAsyncComponent(() => import("./UserMenu.vue"));
