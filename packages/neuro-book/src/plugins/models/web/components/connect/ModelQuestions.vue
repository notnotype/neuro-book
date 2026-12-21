<script setup lang="ts">
import {computed} from "vue";

import {modelCost} from "../../../shared/contracts";
import {useModelsText} from "../../text";
import {priceText} from "../../connect/format";

/** “模型是什么？”（同名 .md，connect.md 输出 1）：三段问答；价钱的例子取推荐那家的单价，取不到时不举例。 */
const props = defineProps<{recommendedPrice: readonly [number, number, number, number] | null}>();
const text = useModelsText();
const example = computed(() => {
    const price = props.recommendedPrice === null ? null : priceText(text, modelCost(props.recommendedPrice).read);
    return price === null ? "" : text("connect.ask.costExample", {price});
});
</script>

<template>
    <div class="qa">
        <p>{{ text("connect.ask.intro") }}</p>
        <h3>{{ text("connect.ask.costQ") }}</h3>
        <p>{{ text("connect.ask.cost", {example}) }}</p>
        <h3>{{ text("connect.ask.keyQ") }}</h3>
        <p>{{ text("connect.ask.key") }}</p>
    </div>
</template>

<style scoped>
.qa h3 {
    margin: 24px 0 4px;
    font-size: var(--text-sm);
    font-weight: 600;
    line-height: 22px;
    color: var(--text-main);
}
.qa p {
    line-height: 24px;
    color: var(--text-secondary);
    text-wrap: pretty;
}
</style>
