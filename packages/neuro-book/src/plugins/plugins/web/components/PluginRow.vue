<script setup lang="ts">
/**
 * “装着的插件”里的一行（同名 .md）：名字、版本与来源、启用开关、“更多”；点名字就地展开 `PluginDetail`。不发请求，操作都经事件
 * 交给页面。
 */
import {Badge, DropdownMenu, IconButton, Switch} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import SettingsDisclosureRow from "nbook/ui/settings/SettingsDisclosureRow.vue";

import type {PluginListEntry} from "../../shared/contracts";
import {isBanned as isBannedItem, isUninstalling, originLineOf, pluginIconOf} from "../plugin-status";
import type {MarketIdentity, StatusView} from "../plugin-status";
import {usePluginsText} from "../text";
import PluginDetail from "./PluginDetail.vue";
import type {ProblemLine} from "./PluginDetail.vue";

const props = defineProps<{
    item: PluginListEntry;
    name: string;
    description: string | null;
    status: StatusView;
    open: boolean;
    problems: ReadonlyArray<ProblemLine>;
    snapshotAt: number | null;
    /** 进行中的写操作（页面的 `busy`）：只有正在操作的控件保持可聚焦，别的停用。 */
    busyKey: string | null;
    checking: boolean;
    join: (parts: ReadonlyArray<string>) => string;
    timeText: (at: number) => string;
    marketNameOf: (key: string) => string;
    originMarket: (url: string) => MarketIdentity | null;
}>();

const emit = defineEmits<{
    (event: "toggle-open"): void;
    (event: "toggle", enabled: boolean): void;
    (event: "pin", pinned: boolean): void;
    (event: "uninstall"): void;
    (event: "update"): void;
    (event: "check-updates"): void;
}>();

const text = usePluginsText();
/** 开关停用的原因给读屏用。 */
const bannedToggleId = computed(() => `plugin-row-banned-toggle-${props.item.id.replace(/[^a-z0-9-]/giu, "-")}`);

const uninstalling = computed(() => isUninstalling(props.item));
const banned = computed(() => isBannedItem(props.item));
const pinned = computed(() => props.item.pinned === true);
const isLocal = computed(() => props.item.origin?.kind === "local");
const toggleBlocked = computed(() => banned.value || (props.busyKey !== null && props.busyKey !== `toggle:${props.item.id}`));

const summary = computed(() => {
    const origin = originLineOf(text, props.item, props.originMarket);
    return origin === null ? props.item.version : text("row.summary", {version: props.item.version, origin});
});

const menuItems = computed<DropdownMenuItemData[]>(() => [
    {
        id: pinned.value ? "unpin" : "pin",
        label: text(pinned.value ? "detail.unpin" : "detail.pin"),
        iconClass: pinned.value ? "i-lucide-pin-off" : "i-lucide-pin",
        disabled: isLocal.value || banned.value,
        title: isLocal.value ? text("detail.localState") : banned.value ? text("detail.bannedPin") : undefined,
    },
    {id: "sep", label: "", separator: true},
    {id: "uninstall", label: text("row.uninstall"), iconClass: "i-lucide-trash-2", tone: "danger"},
]);

function onMenuSelect(id: string): void {
    if (props.busyKey !== null) return;
    if (id === "pin") emit("pin", true);
    else if (id === "unpin") emit("pin", false);
    else if (id === "uninstall") emit("uninstall");
}
</script>

<template>
    <SettingsDisclosureRow
        :title="name"
        :description="summary"
        :open="open"
        :toggle-attrs="{'data-plugin-row': item.id, ...(status.primary === null ? {} : {'data-plugin-status': status.primary.kind})}"
        @toggle="emit('toggle-open')"
    >
        <template #leading>
            <span class="plugin-row__tile" :data-tone="status.primary?.tone" aria-hidden="true"><span :class="pluginIconOf(item)" class="plugin-row__glyph" /></span>
        </template>
        <template v-if="status.primary !== null" #badge>
            <Badge size="sm" :variant="status.primary.variant" :tone="status.primary.tone" :title="status.primary.longText" :data-plugin-primary-badge="status.primary.kind">{{ status.primary.text }}</Badge>
        </template>
        <template v-if="item.source !== 'builtin' && !uninstalling" #actions>
            <!-- 封禁的插件开关停用：停用的控件自己收不到悬停，提示文字挂在外面这一层。 -->
            <span class="plugin-row__switch" :title="banned ? text('detail.bannedToggle') : undefined">
                <Switch
                    :model-value="item.state === 'enabled'"
                    :disabled="toggleBlocked"
                    :aria-label="text('row.toggle', {id: name})"
                    :aria-describedby="banned ? bannedToggleId : undefined"
                    :data-plugin-toggle="item.id"
                    @update:model-value="(value: boolean) => emit('toggle', value)"
                />
                <span v-if="banned" :id="bannedToggleId" hidden>{{ text("detail.bannedToggle") }}</span>
            </span>
            <DropdownMenu align="end" :items="menuItems" :disabled="busyKey !== null" @select="onMenuSelect">
                <IconButton size="sm" icon-class="i-lucide-ellipsis" :disabled="busyKey !== null" :aria-label="text('detail.moreLabel', {id: name})" :data-plugin-more="item.id" />
                <template #item="{item: menu}">
                    <span
                        class="nb-ui-menu-item__label"
                        :data-plugin-pin="menu.id === 'pin' ? '' : undefined"
                        :data-plugin-unpin="menu.id === 'unpin' ? '' : undefined"
                        :data-plugin-uninstall="menu.id === 'uninstall' ? '' : undefined"
                    >{{ menu.label }}</span>
                </template>
            </DropdownMenu>
        </template>
        <PluginDetail
            :item="item"
            :description="description"
            :status="status"
            :problems="problems"
            :snapshot-at="snapshotAt"
            :busy-key="busyKey"
            :checking="checking"
            :join="join"
            :time-text="timeText"
            :market-name-of="marketNameOf"
            :origin-market="originMarket"
            @pin="(value: boolean) => emit('pin', value)"
            @uninstall="emit('uninstall')"
            @update="emit('update')"
            @check-updates="emit('check-updates')"
        />
    </SettingsDisclosureRow>
</template>

<style scoped>
.plugin-row__tile {
    --plugin-row-tone: var(--accent-main);
    display: grid;
    width: 30px;
    height: 30px;
    flex: none;
    place-items: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--plugin-row-tone) 13%, transparent);
    color: var(--plugin-row-tone);
}

.plugin-row__tile[data-tone="danger"] {
    --plugin-row-tone: var(--status-danger);
}

.plugin-row__tile[data-tone="warning"] {
    --plugin-row-tone: var(--status-warning);
}

.plugin-row__glyph {
    width: 16px;
    height: 16px;
}

.plugin-row__switch {
    display: inline-flex;
    align-items: center;
}
</style>
