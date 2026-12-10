<script setup lang="ts">
import {appearanceMenuItem, selectedAppearance} from "@notnotype/nb-site-shell/appearance";
import {AvatarMenu} from "@notnotype/nb-site-shell/shell";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed, shallowRef} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";
import {useLogout} from "./account-actions";

/** `compact` 见 `AvatarMenu`：写作工作台的顶栏只放头像。 */
const props = defineProps<{compact?: boolean}>();

const ctx = useAppContext();
const t = useNovelsText();
const router = useRouter();
const logout = useLogout();

const leaving = shallowRef(false);
// 登录信息里没有头像，菜单按钮只画名字首字。
const name = computed(() => ctx.user.value?.displayName.trim() ?? "");

const items = computed<DropdownMenuItemData[]>(() => [
    {id: "me", label: t("brand.me"), iconClass: "i-lucide-user-round"},
    {id: "history", label: t("brand.history"), iconClass: "i-lucide-history"},
    {id: "studio", label: t("brand.studio"), iconClass: "i-lucide-pen-line"},
    ...(ctx.user.value?.role === "admin" ? [{id: "admin", label: t("brand.admin"), iconClass: "i-lucide-shield-alert"}] : []),
    appearanceMenuItem(
        {title: t("brand.appearance"), system: t("brand.appearanceSystem"), light: t("brand.appearanceLight"), dark: t("brand.appearanceDark")},
        ctx.theme.appearance.value,
    ),
    {id: "logout", label: t("brand.logout")},
]);

async function onSelect(id: string): Promise<void> {
    const appearance = selectedAppearance(id);
    if (appearance !== undefined) {
        ctx.theme.setAppearance(appearance);
    } else if (id === "studio" || id === "admin") {
        await router.push(`/${id}`);
    } else if (id === "me") {
        await router.push("/me");
    } else if (id === "history") {
        await router.push("/me/history");
    } else if (id === "logout") {
        leaving.value = true;
        await logout();
        leaving.value = false;
    }
}
</script>

<template>
    <AvatarMenu
        :name="name"
        :label="t('header.accountMenu', {name})"
        :items="items"
        :loading="leaving"
        placement="top-bar"
        :compact="props.compact"
        data-novels-user-menu
        @select="onSelect"
    />
</template>
