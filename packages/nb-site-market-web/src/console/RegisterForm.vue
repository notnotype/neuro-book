<script setup lang="ts">
/** 登记插件：填插件 id 与 GitHub 仓库。成功后进入这个插件的页面（登记即排队首次检查）。 */
import {Button, Field, Input} from "@notnotype/nb-ui/components";
import {computed, ref} from "vue";
import {useRouter} from "vue-router";

import {useAppContext} from "../app-context";
import {pluginPath} from "../catalog/paths";
import {useMarketText} from "../text";
import {useWrite} from "./use-write";
import {pluginIdProblem, repositoryProblem} from "./validate";
import WriteStatus from "./WriteStatus.vue";
import SectionHeading from "./SectionHeading.vue";

const props = defineProps<{readonly publishers: readonly string[]}>();
const ctx = useAppContext();
const router = useRouter();
const t = useMarketText();
const write = useWrite();

const id = ref("");
const repository = ref("");
const touched = ref(false);

const problems = computed(() => {
    if (!touched.value) return {id: null, repository: null};
    const idProblem = pluginIdProblem(id.value.trim(), props.publishers);
    const repoProblem = repositoryProblem(repository.value.trim());
    return {id: idProblem === null ? null : t(`console.problem.${idProblem}`), repository: repoProblem === null ? null : t(`console.problem.${repoProblem}`)};
});
const firstProblem = computed(() => problems.value.id ?? problems.value.repository);

async function submit(): Promise<void> {
    touched.value = true;
    const pluginId = id.value.trim();
    const repo = repository.value.trim();
    if (pluginIdProblem(pluginId, props.publishers) !== null || repositoryProblem(repo) !== null) return;
    const result = await write.run(() => ctx.api.registerPlugin(pluginId, repo));
    if (!result.ok) return;
    await ctx.refreshSession();
    await router.push(`/console${pluginPath(result.value.id)}`);
}
</script>

<template>
    <section class="market-register" data-console-block="register" :aria-label="t('console.register.title')">
        <SectionHeading>{{ t("console.register.title") }}</SectionHeading>
        <p v-if="publishers.length === 0" class="market-register__hint" data-register-need-publisher>{{ t("console.register.needPublisher") }}</p>
        <form v-else class="market-register__form" data-register-form @submit.prevent="submit">
            <Field :label="t('console.register.idLabel')" :error="problems.id ?? ''" class="market-register__field">
                <Input v-model="id" :placeholder="t('console.register.idPlaceholder')" autocomplete="off" data-register-id />
            </Field>
            <Field :label="t('console.register.repoLabel')" :error="problems.repository ?? ''" class="market-register__field">
                <Input v-model="repository" :placeholder="t('console.register.repoPlaceholder')" autocomplete="off" data-register-repo />
            </Field>
            <Button type="submit" variant="primary" :disabled="write.pending.value" data-register-submit>{{ t("console.register.submit") }}</Button>
        </form>
        <WriteStatus v-if="publishers.length > 0" :write="write" :problem="firstProblem" />
    </section>
</template>

<style scoped>
.market-register__form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
    align-items: end;
    gap: var(--space-4);
}

.market-register__hint {
    margin: 0;
    color: var(--text-muted);
}

@media (max-width: 720px) {
    .market-register__form {
        grid-template-columns: minmax(0, 1fr);
    }
}
</style>
