<script setup lang="ts">
import {computed, onScopeDispose, shallowRef} from "vue";
import {Button, SegmentedControl} from "@notnotype/nb-ui/components";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import type {FilesService} from "nbook/plugins/files/shared/contracts";

import type {PlotAuthorClient} from "../author";
import {readBinderMap} from "../content-map-binder";
import type {ContentMapNode, ContentMapTarget} from "../content-map";
import {createIdeaBoard} from "../idea-board";
import type {IdeaBoard} from "../idea-board";
import type {RelationDrafts, createRelationDrafts} from "../relation-drafts";
import RelationMap from "./RelationMap.vue";
import {usePlotText} from "../text";
import ContentMapTree from "./ContentMapTree.vue";
import PlotLineMap from "./PlotLineMap.vue";

const props = defineProps<{reads: CanonReads; client: PlotAuthorClient; files: Pick<FilesService, "read" | "list" | "watch"> | null; getRelations?: (create: typeof createRelationDrafts) => RelationDrafts; getIdeas?: (create: typeof createIdeaBoard) => IdeaBoard; open: (target: ContentMapTarget) => Promise<boolean>; state?: object}>();
const text = usePlotText();
const mode = shallowRef("chapters");
const revision = shallowRef(0);
const lineLimit = shallowRef(100);
const openFailed = shallowRef(false);
const binder = props.reads.useExternal("content-map-binder", () => ({revision: revision.value}), async () => props.files === null ? {ok: false, failure: {code: "unavailable"}} : readBinderMap(props.files));
const lines = props.reads.useExternal("plotLines", () => mode.value === "lines" ? {} : null, (input) => props.client.call("plotLines", input));
const options = computed(() => [{value: "chapters", label: text("map.chapters")}, {value: "relations", label: text("relations.title")}, {value: "lines", label: text("sidebar.lines")}]);
const ideas = computed(() => mode.value === "relations" ? props.getIdeas?.(createIdeaBoard) : undefined);
const chapters = computed(() => {
    const result = new Map<string, ContentMapNode>();
    const map = binder.value?.data;
    if (!map) return result;
    const byFile = new Map(map.chapters.flatMap(n => n.target?.kind === "file" ? [[n.target.address, n.id] as const] : []));
    function walk(nodes: readonly ContentMapNode[]) {
        for (const n of nodes) {
            if (n.kind === "chapter") result.set(n.target?.kind === "file" ? byFile.get(n.target.address) ?? n.id : n.id, n);
            walk(n.children);
        }
    }
    walk(map.nodes);
    return result;
});
const open = async (target: ContentMapTarget): Promise<void> => {
    openFailed.value = false;
    try {
        openFailed.value = !await props.open(target);
    } catch {
        openFailed.value = true;
    }
};
if (props.files !== null) {
    const isBinder = (path: string): boolean => path === "manuscripts.binder" || path.startsWith("manuscripts.binder/");
    onScopeDispose(props.files.watch({kind: "local", scheme: "project"}, (message) => {
        if (message.kind !== "batch" || message.events.some((event) => isBinder(event.path) || event.type === "renamed" && isBinder(event.from))) revision.value++;
    }));
}
</script>

<template>
    <div class="mx-auto min-h-full w-full max-w-[1100px] px-8 py-5 max-[480px]:px-4" data-plot-page="map">
        <header class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <h1 class="text-[length:var(--text-lg)] font-medium">{{ text('editorPages.map.title') }}</h1>
            <SegmentedControl v-if="props.reads.connection.value !== 'no-project'" size="sm" wrap :aria-label="text('map.mode')" :options="options" v-model="mode" />
        </header>
        <p v-if="props.reads.connection.value === 'no-project'" role="status" class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text('page.unbound') }}</p>
        <template v-else>
            <p v-if="openFailed" role="alert" class="mb-3 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text('map.openFailed') }}</p>
            <p v-if="binder?.error" role="alert" class="mb-3 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text('map.binderFailed') }} <Button size="sm" variant="ghost" @click="props.reads.retry()">{{ text('page.retry') }}</Button></p>
            <RelationMap v-if="mode === 'relations'" :reads="reads" :client="client" :chapters="chapters" :ideas="ideas" :get-drafts="props.getRelations" @open="open" />
            <p v-else-if="binder === null || binder.loading" role="status" aria-busy="true" class="py-8 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text('page.loading') }}</p>
            <div v-else-if="binder.data && !binder.error" class="max-w-full overflow-x-auto pb-3" data-map-canvas>
                <template v-if="mode === 'chapters'">
                    <div v-if="binder.data.nodes.length === 0" class="py-8 text-[length:var(--text-sm)] text-[var(--text-muted)]">
                        <p>{{ text('map.noChapters') }}</p>
                        <Button class="mt-2" size="sm" variant="ghost" @click="mode = 'lines'">{{ text('map.showLines') }}</Button>
                    </div>
                    <ContentMapTree v-else :nodes="binder.data.nodes" @open="open" />
                </template>
                <template v-else>
                    <p v-if="lines?.error" role="alert" class="py-2 text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text('map.linesFailed') }} <Button size="sm" variant="ghost" @click="props.reads.retry()">{{ text('page.retry') }}</Button></p>
                    <p v-if="lines === null || lines.loading" role="status" aria-busy="true" class="py-8 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text('page.loading') }}</p>
                    <template v-else-if="lines.data">
                        <div v-if="lines.data.items.length === 0" class="py-8 text-[length:var(--text-sm)] text-[var(--text-muted)]">
                            <p>{{ text('sidebar.noLines') }}</p>
                            <Button class="mt-2" size="sm" variant="ghost" @click="mode = 'chapters'">{{ text('map.showChapters') }}</Button>
                        </div>
                        <ul v-else>
                            <PlotLineMap v-for="line in lines.data.items.slice(0, lineLimit)" :key="line" :id="line" :name="lines.data.names[line]?.name ?? line" :binder="binder.data" :reads="props.reads" @open="open" />
                        </ul>
                        <Button v-if="lines.data.items.length > lineLimit" size="sm" variant="ghost" @click="lineLimit += 100">{{ text('page.more', {count: lines.data.items.length - lineLimit}) }}</Button>
                    </template>
                </template>
            </div>
        </template>
    </div>
</template>
