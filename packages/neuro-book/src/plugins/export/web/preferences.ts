/**
 * 作品导出的客户端本地偏好（docs/specs/export/export.md 的“副作用与数据”）：user/local 记录，记住作者上次选用的导出格式 id 与作者署名。
 */

import {Type} from "typebox";

import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";
import type {PersistedField} from "nbook/shared/store/store";

import {EXPORT_AUTHOR_MAX_LENGTH} from "../shared/contracts";

export interface ExportPreferences {
    readonly formatId: string;
    readonly author: string;
}

const ExportPreferencesSchema = Type.Object({
    formatId: Type.String({maxLength: 128}),
    author: Type.String({maxLength: EXPORT_AUTHOR_MAX_LENGTH}),
}, {additionalProperties: false});

export const EXPORT_PREFERENCES_RECORD = defineRecord({
    key: "export-preferences",
    scope: "user",
    locality: "local",
    version: 1,
    schema: ExportPreferencesSchema,
});

const DEFAULT_PREFERENCES: ExportPreferences = {formatId: "", author: ""};

const paused = (field: PersistedField<ExportPreferences>): boolean => field.save.state === "failed" || field.save.state === "unknown";

export const exportPreferencesStore = defineStore("export-preferences", ({persist}) => {
    const preferences = persist(EXPORT_PREFERENCES_RECORD, {initial: DEFAULT_PREFERENCES});
    const commit = (next: ExportPreferences): void => {
        if (next.formatId === preferences.display.formatId && next.author === preferences.display.author) return;
        if (paused(preferences)) {
            preferences.show(next);
            return;
        }
        void preferences.commit(() => next);
    };
    return {
        state: {preferences},
        actions: {
            remember: (patch: Partial<ExportPreferences>): void => {
                const current = preferences.display;
                commit({
                    formatId: patch.formatId ?? current.formatId,
                    author: (patch.author ?? current.author).slice(0, EXPORT_AUTHOR_MAX_LENGTH),
                });
            },
        },
    };
});

export type ExportPreferencesStore = ReturnType<typeof exportPreferencesStore.create>;
