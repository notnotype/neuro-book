import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";

/**
 * 退出登录。在要登录才能用的页面上（工作台、管理页、用户中心），先离开再退出：工作台离开前要带着会话存草稿，用户在“还有未保存内容”的确认里选了留下时，
 * 这次退出也不做。
 */
export function useLogout(): () => Promise<void> {
    const ctx = useAppContext();
    const router = useRouter();
    return async () => {
        const {path} = router.currentRoute.value;
        if (path.startsWith("/studio") || path.startsWith("/admin") || path.startsWith("/me")) {
            try {
                // 离开守卫拦下时 `push` 以返回值报告，不抛错。
                if (await router.push("/")) return;
            } catch {
                // 首页的代码块下载不到时 `push` 会 reject。路由先跑离开守卫再下载目标页，草稿到这里已经处理过：照常退出，页面停在原处。
            }
        }
        await ctx.logout();
    };
}
