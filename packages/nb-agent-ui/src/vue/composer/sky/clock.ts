/**
 * 思考星空的时钟：什么时候起动画循环、什么时候停、什么时候发光波。三套画共用，画什么由 `SkyScene` 决定。
 *
 * 不碰 DOM：循环、页面是否可见、是否减弱动效都由调用方给，测试里换成手动推进的。
 */

export type SkyInput = {
    /** 要去的位置，以档为单位；拖动时是小数，可以略微超出两头。 */
    readonly target: number;
    readonly dragging: boolean;
    /** 用户自己改过档（不是跟随默认）：默认档上留一颗空心星。 */
    readonly own: boolean;
};

export interface SkyScene {
    /** 直接到位，把余波、惯性都清掉。 */
    rest(input: SkyInput): void;
    /** 推进这么多秒；还有东西没停稳时返回 true。 */
    advance(seconds: number, input: SkyInput): boolean;
    /** 现在画在哪个位置，以档为单位。 */
    position(): number;
    /** 真正到了某一档。`wave` 只在最高那一档为真，这时才发光波。 */
    land(index: number, wave: boolean): void;
    /** 画一帧；`seconds` 是离上一次画过了多久，静帧为 0。 */
    draw(seconds: number): void;
}

export interface SkyClockOptions {
    readonly scene: SkyScene;
    /** 档位名，从低到高。 */
    readonly levels: readonly string[];
    readonly index: number;
    readonly own: boolean;
    readonly request: (callback: (now: number) => void) => number;
    readonly cancel: (handle: number) => void;
    readonly now: () => number;
    readonly visible: () => boolean;
    readonly reduced: () => boolean;
}

export interface SkyClock {
    /** 换到某一档。`wave` 为假时到了最高档也不发光波（宿主改的、保存失败退回的，不是用户拨到的）。 */
    settle(index: number, own: boolean, wave: boolean): void;
    drag(position: number): void;
    release(index: number): void;
    /** 页面可见性或减弱动效变了，或画布重建过。 */
    refresh(): void;
    /** 动画循环正开着。 */
    running(): boolean;
    /** 发过几次光波。 */
    waves(): number;
    stop(): void;
}

/** 停在这几档时画面是静物，一帧都不跑。 */
const STILL_LEVELS: ReadonlySet<string> = new Set(["off", "minimal", "low"]);
/** 这一档只是缓缓地流，停稳后一直按半速画。 */
const CALM_LEVEL = "medium";
/** 高档停稳这么久之后降到半速，一操作就回满速。 */
const CALM_AFTER_MS = 4000;
/** 半速：两次画之间至少隔这么久（60 赫兹屏幕上正好隔一帧，约每秒 30 次）。 */
const CALM_FRAME_MS = 30;
/** 一帧最多推进这么多秒：掉帧之后画面接着走，不跳。 */
const MAX_STEP = 0.05;
/** 离目标档这么近就算到了。 */
const LANDED = 0.05;

export function createSkyClock(options: SkyClockOptions): SkyClock {
    const {scene, levels} = options;
    const top = levels.length - 1;
    let target = options.index;
    let own = options.own;
    let dragging = false;
    /** 换了档、还没到位：到位那一刻算“落位”。 */
    let landing = false;
    let wave = false;
    let handle: number | null = null;
    let last = 0;
    let lastDraw = 0;
    let lastBusy = 0;
    let waves = 0;
    let stopped = false;

    const input = (): SkyInput => ({target, dragging, own});
    const nearest = (position: number): number => Math.max(0, Math.min(top, Math.round(position)));
    const levelAt = (position: number): string => levels[nearest(position)] ?? "";
    const alive = (): boolean => !STILL_LEVELS.has(levelAt(target));

    function halt(): void {
        if (handle !== null) options.cancel(handle);
        handle = null;
    }
    function rest(): void {
        halt();
        landing = false;
        scene.rest(input());
        scene.draw(0);
    }
    function wake(): void {
        if (stopped || handle !== null) return;
        if (!options.visible() || options.reduced()) {
            rest();
            return;
        }
        last = options.now();
        lastBusy = last;
        handle = options.request(frame);
    }
    function frame(now: number): void {
        handle = null;
        if (stopped) return;
        if (!options.visible() || options.reduced()) {
            rest();
            return;
        }
        const seconds = Math.max(0, Math.min(MAX_STEP, (now - last) / 1000));
        last = now;
        let moving = scene.advance(seconds, input());
        if (landing && !dragging && Math.abs(scene.position() - target) < LANDED) {
            landing = false;
            const celebrate = wave && target === top && top > 0;
            // 一次拨动只算一次：留着的话，之后在最高档上再往外拖一下松手又会发。
            wave = false;
            if (celebrate) waves += 1;
            scene.land(target, celebrate);
            moving = true;
        }
        if (!moving && !landing && !alive()) {
            // 按着不动时不清状态，指针再动一下由 `drag` 重新起循环。
            if (dragging) scene.draw(0);
            else rest();
            return;
        }
        const busy = moving || dragging || landing;
        if (busy) lastBusy = now;
        const calm = !busy && (levelAt(target) === CALM_LEVEL || now - lastBusy > CALM_AFTER_MS);
        if (!calm || now - lastDraw > CALM_FRAME_MS) {
            scene.draw(Math.max(0.001, Math.min(MAX_STEP, (now - lastDraw) / 1000)));
            lastDraw = now;
        }
        handle = options.request(frame);
    }

    rest();
    if (alive()) wake();

    return {
        settle(index, isOwn, celebrate) {
            const changed = index !== target;
            own = isOwn;
            // 拖动中跨过一档只换颜色，画面仍贴着指针。
            if (!dragging) {
                target = index;
                if (changed) landing = true;
            }
            if (dragging) wave ||= celebrate;
            else if (changed) wave = celebrate;
            wake();
        },
        drag(position) {
            dragging = true;
            // 按夹回两头之后的档比：拖出头再弹回来，还是同一档。
            if (nearest(position) !== nearest(target)) landing = true;
            target = position < 0 ? position / 4 : position > top ? top + (position - top) / 4 : position;
            wake();
        },
        release(index) {
            if (!dragging) return;
            dragging = false;
            target = index;
            wake();
        },
        refresh() {
            halt();
            if (stopped) return;
            if (!options.visible() || options.reduced()) rest();
            else {
                scene.draw(0);
                wake();
            }
        },
        running: () => handle !== null,
        waves: () => waves,
        stop() {
            stopped = true;
            halt();
        },
    };
}
