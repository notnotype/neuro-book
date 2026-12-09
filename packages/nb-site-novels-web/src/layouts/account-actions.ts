import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";

/**
 * 退出登录。在要登录才能用的页面上，先离开再退出：工作台离开前要带着会话存草稿，用户在“还有未保存内容”的确认里选了留下时，
 * 这次退出也不做。
 */
export function useLogout(): () => Promise<void> {
    const ctx = useAppContext();
    const router = useRouter();
    return async () => {
        const {path} = router.currentRoute.value;
        if (path.startsWith("/studio") || path.startsWith("/admin")) {
            if (await router.push("/")) return;
        }
        await ctx.logout();
    };
}
