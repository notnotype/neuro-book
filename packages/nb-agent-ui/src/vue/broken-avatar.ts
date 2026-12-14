/**
 * 头像读不出来（404、坏图）时退回图标、首字或徽章，不留一个破图。
 *
 * 失败只算那一次加载：地址换了就清掉，之后换回同一个地址（头像地址按内容定，恢复预设头像时会回到原来那个）照样重新取。
 * 顶栏、联系人列表与第一屏三处共用，各自只管出错时画什么。
 */
import {computed, ref, watch, type ComputedRef} from "vue";

type AvatarSource = readonly [key: string, src: string | null | undefined];

/**
 * 一批头像（按 key 分开记）。`sources` 交回此刻每个 key 的地址；它是响应式 getter，地址变了才重新核对已记下的失败。
 * 调用方在 `<img>` 上绑 `@error="onError(key, $event)"`，显示时过一遍 `usable`。
 */
export function useBrokenAvatars(sources: () => ReadonlyArray<AvatarSource>): {
    /** 此刻能用的地址：没有地址或已知读不出来时为 null。 */
    usable(key: string, src: string | null | undefined): string | null;
    /** 记下出错的那个 `<img>` 的地址：出错晚于地址换掉才到时（它不是此刻的地址）不记。 */
    onError(key: string, event: Event): void;
} {
    /** key → 失败的那个地址。 */
    const broken = ref<ReadonlyMap<string, string>>(new Map());
    const current = () => new Map(sources());

    // getter 交回拼好的字符串：只在某个地址真变了时才跑，不随数组的新引用触发。
    watch(() => sources().map(([key, src]) => `${key}\n${src ?? ""}`).join("\n"), () => {
        const now = current();
        const kept = [...broken.value].filter(([key, src]) => now.get(key) === src);
        if (kept.length !== broken.value.size) broken.value = new Map(kept);
    });

    return {
        usable: (key, src) => (src === null || src === undefined || broken.value.get(key) === src ? null : src),
        onError(key, event) {
            const src = (event.target as HTMLImageElement).getAttribute("src");
            if (src === null || src !== current().get(key)) return;
            broken.value = new Map([...broken.value, [key, src]]);
        },
    };
}

/** 只有一个头像的地方：`useBrokenAvatars` 加一个固定 key。 */
export function useBrokenAvatar(source: () => string | null | undefined): {
    src: ComputedRef<string | null>;
    onError(event: Event): void;
} {
    const KEY = "";
    const avatars = useBrokenAvatars(() => [[KEY, source()]]);
    return {
        src: computed(() => avatars.usable(KEY, source())),
        onError: (event) => avatars.onError(KEY, event),
    };
}
