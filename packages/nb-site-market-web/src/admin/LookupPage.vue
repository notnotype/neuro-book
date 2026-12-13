<script setup lang="ts">
/** 管理区：按 id 查插件。查到就进控制台的插件页（管理员在那里撤下、下架、恢复、释放），查不到在输入旁说明。 */
import {Button, Field, Input} from "@notnotype/nb-ui/components";
import {ref} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {pluginPath} from "../catalog/paths";
import SectionHeading from "../console/SectionHeading.vue";
import {useWrite} from "../console/use-write";
import WriteStatus from "../console/WriteStatus.vue";
import {useDocumentTitle} from "../document-title";
import {useMarketText} from "../text";

const ctx = useAppContext();
const router = useRouter();
const t = useMarketText();
useDocumentTitle(() => t("admin.lookup.title"));

const id = ref("");
const notFound = ref(false);
const write = useWrite();

async function lookup(): Promise<void> {
    const value = id.value.trim();
    if (value === "") return;
    notFound.value = false;
    const result = await write.run(() => ctx.api.getManagedPlugin(value));
    if (result.ok) {
        await router.push(`/console${pluginPath(result.value.id)}`);
        return;
    }
    if (result.failure.kind === "code" && result.failure.code === "not_found") {
        notFound.value = true;
        write.clear();
    }
}
</script>

<template>
    <section data-block="lookup">
        <SectionHeading>{{ t("admin.lookup.title") }}</SectionHeading>
        <form class="market-lookup" @submit.prevent="lookup">
            <Field :label="t('admin.lookup.label')" class="market-lookup__field">
                <Input v-model="id" :placeholder="t('admin.lookup.placeholder')" autocomplete="off" data-lookup-id />
            </Field>
            <Button type="submit" variant="primary" :disabled="write.pending.value" data-lookup-submit>{{ t("admin.lookup.submit") }}</Button>
        </form>
        <WriteStatus :write="write" :problem="notFound ? t('admin.lookup.notFound') : null" />
    </section>
</template>

<style scoped>
.market-lookup {
    display: flex;
    align-items: end;
    gap: var(--space-3);
}

.market-lookup__field {
    flex: 1;
    max-width: 420px;
}
</style>
