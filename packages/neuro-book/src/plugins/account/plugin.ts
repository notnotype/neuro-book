import type {PluginDescriptor} from "nbook/manifest";
import {SETTINGS_SECTIONS_POINT} from "nbook/plugins/settings/shared/contracts";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {ACCOUNT_SECTION, ACCOUNT_SECTION_DECLARATION, clientIdSetting, issuerSetting} from "./shared/contracts";

/**
 * 主应用的官方站账号登录（docs/specs/runtime/account-login.md）：可选、可跳过的 OpenID Connect 登录。服务端入口持有登录状态与令牌，
 * 经远程服务给界面账号状态；令牌不发往浏览器。客户端 id 与签发者地址是用户层设置。
 */
export const descriptor: PluginDescriptor = {
    id: "nbook.account",
    version: PRODUCT_VERSION,
    locations: ["server", "browser"],
    contributions: [
        {capability: SETTINGS_SECTIONS_POINT, id: ACCOUNT_SECTION, declaration: ACCOUNT_SECTION_DECLARATION},
        issuerSetting.contribution,
        clientIdSetting.contribution,
    ],
};
