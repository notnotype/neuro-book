import {APPEARANCE_KEY, isAppearance, type Appearance} from "./theme";

export function readStoredAppearance(storage: Storage | null): Appearance {
    if (storage === null) return "system";
    try {
        const raw = storage.getItem(APPEARANCE_KEY);
        return isAppearance(raw) ? raw : "system";
    } catch {
        return "system";
    }
}

export function writeStoredAppearance(storage: Storage | null, next: Appearance): void {
    if (storage === null) return;
    try {
        if (next === "system") storage.removeItem(APPEARANCE_KEY);
        else storage.setItem(APPEARANCE_KEY, next);
    } catch {
        // 浏览器禁用存储时静默降级
    }
}
