import {applyColorway} from "@notnotype/nb-ui/colorway";
import {installTheme} from "@notnotype/nb-ui/theme";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";
import {readonly, shallowRef, type Ref} from "vue";

export const APPEARANCES = ["system", "light", "dark"] as const;
export type Appearance = (typeof APPEARANCES)[number];
export type ResolvedAppearance = "light" | "dark";

export const APPEARANCE_KEY = "nb-site-novels.appearance";

export function isAppearance(value: unknown): value is Appearance {
    return (APPEARANCES as readonly unknown[]).includes(value);
}

const THEME_ID = "nbook";
const COLORWAYS = {light: "nbook-light", dark: "nbook-dark"} as const satisfies Record<ResolvedAppearance, string>;

export interface NovelsThemeOptions {
    readonly root: HTMLElement;
    readonly systemDark: MediaQueryList;
    readonly appearance?: Appearance;
    readonly onPersist?: (next: Appearance) => void;
}

export interface NovelsTheme {
    readonly appearance: Readonly<Ref<Appearance>>;
    readonly resolved: Readonly<Ref<ResolvedAppearance>>;
    setAppearance(next: Appearance): void;
    cycleAppearance(): void;
    dispose(): void;
}

let installed = false;

function colorwayVars(resolved: ResolvedAppearance) {
    const id = COLORWAYS[resolved];
    const vars = nbookTheme.colorways?.[id];
    if (vars === undefined) throw new Error(`主题 ${THEME_ID} 里没有配色 ${id}`);
    return vars;
}

export function createNovelsTheme(options: NovelsThemeOptions): NovelsTheme {
    if (!installed) {
        installTheme(nbookTheme);
        installed = true;
    }

    const appearance = shallowRef<Appearance>(options.appearance ?? "system");
    const resolved = shallowRef<ResolvedAppearance>("light");

    function apply(): void {
        const next: ResolvedAppearance =
            appearance.value === "system" ? (options.systemDark.matches ? "dark" : "light") : appearance.value;
        const root = options.root;
        root.dataset.nbTheme = THEME_ID;
        root.dataset.nbAppearance = next;
        root.style.colorScheme = next;
        applyColorway(root, colorwayVars(next));
        resolved.value = next;
    }

    const onSystemChange = (): void => {
        if (appearance.value === "system") apply();
    };
    options.systemDark.addEventListener("change", onSystemChange);
    apply();

    function setAppearance(next: Appearance): void {
        appearance.value = next;
        options.onPersist?.(next);
        apply();
    }

    function cycleAppearance(): void {
        const order: readonly Appearance[] = ["system", "light", "dark"];
        const idx = order.indexOf(appearance.value);
        setAppearance(order[(idx + 1) % order.length]!);
    }

    return {
        appearance: readonly(appearance) as Readonly<Ref<Appearance>>,
        resolved: readonly(resolved) as Readonly<Ref<ResolvedAppearance>>,
        setAppearance,
        cycleAppearance,
        dispose(): void {
            options.systemDark.removeEventListener("change", onSystemChange);
        },
    };
}
