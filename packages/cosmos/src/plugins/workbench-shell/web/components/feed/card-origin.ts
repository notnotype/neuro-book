/** 事件发生处所在卡片在视口里的位置；精读弹层从这里展开。 */
export function cardOrigin(event: Event): {left: number; top: number; width: number; height: number} | null {
    const card = event.currentTarget instanceof Element ? event.currentTarget.closest("[data-cosmos-card]") : null;
    if (card === null) return null;
    const {left, top, width, height} = card.getBoundingClientRect();
    return {left, top, width, height};
}
