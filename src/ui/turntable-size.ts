/** Layout of assets/headphones.png, shared by the script that draws it and the widget that plays it. */
export const FRAMES = 128;
export const COLUMNS = 16;
/** Pixels; shown at half this size, so it stays sharp on high-density screens. */
export const FRAME_SIZE = 176;

/**
 * How the turn is spread over the frames: gently towards the end, so that no step is large enough to notice.
 * The widget adds the rest of the slowing down when it plays them.
 */
export const EASING = 1.8;
