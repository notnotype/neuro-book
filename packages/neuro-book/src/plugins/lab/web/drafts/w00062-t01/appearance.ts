/**
 * Lab 草稿共用的外观切换同步（改 Lab 外层 colorway host，卸载时还原），
 * 供 NovelsShell 与 SiteAccountShell 共用。
 */
import {applyColorwayVars, NB_UI_COLORWAY_HOST_CLASS} from "@notnotype/nb-ui";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {onBeforeUnmount, onMounted, ref} from "vue";
import type {Ref} from "vue";

import type {ShellAppearance} from "./samples";

interface SavedHost {
    readonly host: HTMLElement;
    readonly appearance: string | undefined;
    readonly vars: ReadonlyMap<string, string>;
}

export function useLabAppearanceSync(rootRef: Ref<HTMLElement | null>) {
    const appearance = ref<ShellAppearance>("system");
    let savedHosts: SavedHost[] = [];
    let userChanged = false;

    function colorwayHosts(): HTMLElement[] {
        const hosts = new Set<HTMLElement>([document.documentElement]);
        for (let node = rootRef.value?.parentElement ?? null; node !== null; node = node.parentElement) {
            if (node.classList.contains(NB_UI_COLORWAY_HOST_CLASS)) hosts.add(node);
        }
        if (document.body.classList.contains(NB_UI_COLORWAY_HOST_CLASS)) {
            hosts.add(document.body);
        }
        return [...hosts];
    }

    function applyToHost(next: ShellAppearance): void {
        if (typeof document === "undefined") return;
        const isDark =
            next === "dark"
                ? true
                : next === "light"
                  ? false
                  : window.matchMedia("(prefers-color-scheme: dark)").matches;
        const vars = nbookTheme.colorways?.[isDark ? "nbook-dark" : "nbook-light"];
        if (vars === undefined) return;
        if (savedHosts.length === 0) {
            savedHosts = colorwayHosts().map((host) => ({
                host,
                appearance: host.dataset.nbAppearance,
                vars: new Map(Object.keys(vars).map((key) => [key, host.style.getPropertyValue(key)])),
            }));
        }
        for (const {host} of savedHosts) {
            if (host === document.documentElement || host.dataset.nbAppearance !== undefined) {
                host.dataset.nbAppearance = isDark ? "dark" : "light";
            }
            applyColorwayVars(host, vars);
        }
    }

    function restore(): void {
        if (!userChanged || savedHosts.length === 0) return;
        for (const {host, appearance: saved, vars} of savedHosts) {
            for (const [key, value] of vars) {
                if (value === "") host.style.removeProperty(key);
                else host.style.setProperty(key, value);
            }
            if (saved === undefined) delete host.dataset.nbAppearance;
            else host.dataset.nbAppearance = saved;
        }
        savedHosts = [];
        userChanged = false;
    }

    function setAppearance(next: ShellAppearance): void {
        appearance.value = next;
        userChanged = true;
        applyToHost(next);
    }

    onMounted(() => {
        if (typeof document !== "undefined") {
            const current = document.documentElement.dataset.nbAppearance;
            if (current === "dark" || current === "light") {
                appearance.value = current;
            }
        }
    });

    onBeforeUnmount(restore);

    return {appearance, setAppearance};
}
