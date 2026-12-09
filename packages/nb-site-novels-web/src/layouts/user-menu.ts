import {defineAsyncComponent} from "vue";

import LogoutButton from "./LogoutButton.vue";

/** 账号菜单只给登录用户：按需加载，访客不下载下拉菜单。替身要静态导入：菜单下载不到时，再按需加载的东西同样下载不到。 */
export const UserMenu = defineAsyncComponent({loader: () => import("./UserMenu.vue"), errorComponent: LogoutButton});
