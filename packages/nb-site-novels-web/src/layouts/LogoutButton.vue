<script setup lang="ts">
/** 账号菜单下载不到时顶上它的位置（`user-menu.ts`）：登录用户至少还能退出。 */
import {IconButton} from "@notnotype/nb-ui/components";

import {useNovelsText} from "../text";
import {useLogout} from "./account-actions";

// `defineAsyncComponent` 把加载错误当 prop 传给替身，不让它落到按钮上。
defineOptions({inheritAttrs: false});

const t = useNovelsText();
const logout = useLogout();
</script>

<template>
    <IconButton icon-class="i-lucide-log-out" :title="t('brand.logout')" :aria-label="t('brand.logout')" data-novels-logout @click="logout" />
</template>
