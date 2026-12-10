/**
 * 作者公开主页的页面路径。合同包的 `novelsPagePath` 只管 `/novels` 下的页面，作者主页挂在站点根的 `/authors/` 下，所以由前端自己拼。
 * 账号用户名注册后不能改（Spec `site.accounts`），所以这个地址稳定，书目、详情页与设置页都可以放心链到它。
 */
export function authorPath(username: string): string {
    return `/authors/${encodeURIComponent(username)}`;
}
