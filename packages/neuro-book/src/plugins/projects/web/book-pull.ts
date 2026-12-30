/**
 * 打开书籍信息窗口的动画“抽书”（同名组件 `BookInfoDialog.md` 的“打开与关闭”）：封面从标题栏的小书那里飞到屏幕中间，内容从它身后往右抽
 * 出来，封面再缩进左栏那张小封面。关闭不倒放，由 `ModalDialog` 的 `originTarget` 直接缩回书名处。
 *
 * 一条 0 到 1 的时间线推着五样东西走，所以各写成“进度到样子”的函数，采成关键帧交给 Web Animations：盖得过窗口自己的入场关键帧，播完
 * 一起撤掉，窗口回到没有内联动画的样子。封面与投影是临时插在窗口旁边的元素（窗口会裁掉画到外面的部分）。
 */

/** 设计稿定的整段时长；比 `--motion-dialog` 长，因为中间有封面停在屏幕中央的一拍。 */
const PULL_MS = 600;
const FRAMES = 48;

const clamp = (value: number): number => Math.max(0, Math.min(1, value));
const smooth = (value: number): number => {
    const x = clamp(value);
    return x * x * (3 - 2 * x);
};

export interface BookPullOptions {
    readonly panel: HTMLElement;
    /** 标题栏里的那本小书。 */
    readonly from: Element;
    /** 左栏的小封面。 */
    readonly to: HTMLElement;
    /** 画好的整面封面（撑满父元素），`scale` 是相对 110px 宽那一档的倍数。 */
    readonly cover: (host: HTMLElement, scale: number) => () => void;
    readonly partClass: string;
}

/** 开始播放，返回“立刻播完”；没有 Web Animations 时什么都不做。 */
export function playBookPull(options: BookPullOptions): () => void {
    const {panel} = options;
    const parent = panel.parentElement;
    if (parent === null || typeof panel.animate !== "function") return () => undefined;
    const [width, height] = [panel.offsetWidth, panel.offsetHeight];
    const coverWidth = Math.round(height * 110 / 156);
    const aside = (width - coverWidth) / 2;

    const layer = (name: string): HTMLElement => {
        const element = document.createElement("div");
        element.className = `${options.partClass} ${options.partClass}--${name}`;
        element.setAttribute("aria-hidden", "true");
        Object.assign(element.style, {left: `${String(panel.offsetLeft)}px`, top: `${String(panel.offsetTop)}px`, width: `${String(width)}px`, height: `${String(height)}px`, zIndex: panel.style.zIndex});
        return element;
    };
    const shadow = layer("shadow");
    const flight = layer("flight");
    const book = document.createElement("div");
    book.className = `${options.partClass}__case`;
    book.style.width = `${String(coverWidth)}px`;
    const face = document.createElement("div");
    face.className = `${options.partClass}__face`;
    const rim = document.createElement("i");
    rim.className = `${options.partClass}__rim`;
    const cast = document.createElement("i");
    cast.className = `${options.partClass}__cast`;
    book.append(face, rim, cast);
    flight.append(book);
    parent.insertBefore(shadow, panel);
    panel.after(flight);
    const dropCover = options.cover(face, coverWidth / 110);

    // 窗口落定时的矩形从刚插进去的层上量：窗口自己可能正带着入场的变换。
    const box = flight.getBoundingClientRect();
    const source = options.from.getBoundingClientRect();
    const mini = {left: 0, top: 0};
    for (let node: HTMLElement | null = options.to; node !== null && node !== panel; node = node.offsetParent as HTMLElement | null) {
        mini.left += node.offsetLeft;
        mini.top += node.offsetTop;
    }
    const end = {width: options.to.offsetWidth / coverWidth, height: options.to.offsetHeight / height};
    const scale = source.height / height;
    const dx = source.left + source.width / 2 - (box.left + box.width / 2);
    const dy = source.top + source.height / 2 - (box.top + box.height / 2);

    /** 整本书飞过来：横向先走，纵向与放大略慢，中途朝里侧转一点。 */
    const fly = (t: number): string => {
        const p = smooth(clamp(t / 0.46) ** 0.72);
        const q = p ** 1.35;
        const tilt = Math.sin(Math.PI * p) * 0.8;
        return `translate(${String(dx * (1 - p))}px, ${String(dy * (1 - q))}px) perspective(1800px) rotateY(${String(-26 * tilt)}deg) rotateZ(${String(-5 * tilt)}deg) scale(${String(scale + (1 - scale) * q)})`;
    };
    /** 内容抽出来多少。 */
    const drawn = (t: number): number => smooth(clamp((t - 0.3) / 0.46) ** 0.85);
    /** 封面缩进左栏多少。 */
    const tucked = (t: number): number => smooth(clamp((t - 0.58) / 0.42) ** 0.8);

    const animations: Animation[] = [];
    const run = (element: Element, at: (t: number) => Keyframe): void => {
        const frames = Array.from({length: FRAMES + 1}, (_, index) => at(index / FRAMES));
        animations.push(element.animate(frames, {duration: PULL_MS, fill: "both"}));
    };
    run(panel, (t) => {
        const hidden = aside * (1 - drawn(t));
        return {opacity: 1, transform: `${fly(t)} translateX(${String(-hidden)}px)`, clipPath: `inset(0px 0px 0px ${String(2 * hidden)}px round 16px)`};
    });
    run(flight, (t) => ({transform: fly(t)}));
    run(shadow, (t) => ({opacity: smooth((t - 0.7) / 0.3)}));
    run(book, (t) => {
        const z = tucked(t);
        return {
            transform: `translate(${String(aside * (1 - drawn(t)) * (1 - z) + mini.left * z)}px, ${String(mini.top * z)}px) scale(${String(1 + (end.width - 1) * z)}, ${String(1 + (end.height - 1) * z)})`,
            opacity: 1 - smooth((t - 0.94) / 0.06),
        };
    });
    run(cast, (t) => ({opacity: smooth((t - 0.32) / 0.16) * (1 - tucked(t))}));
    run(rim, (t) => ({opacity: 1 - smooth((tucked(t) - 0.4) / 0.6)}));

    panel.toggleAttribute("data-pulling", true);
    let done = false;
    const finish = (): void => {
        if (done) return;
        done = true;
        window.removeEventListener("resize", finish);
        panel.removeEventListener("pointerdown", finish, true);
        for (const animation of animations) animation.cancel();
        panel.removeAttribute("data-pulling");
        dropCover();
        shadow.remove();
        flight.remove();
    };
    // 量好的位置只对这个窗口大小成立；播到一半点进窗口里，立刻落定，这一下照样算数。
    window.addEventListener("resize", finish);
    panel.addEventListener("pointerdown", finish, true);
    animations[0]!.onfinish = finish;
    return finish;
}
