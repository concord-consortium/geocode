interface IFlipLeftArgs {
  // horizontal position of the point the popup is anchored to, relative to the container
  anchorX: number;
  // the widest the popup can be in its current mode
  popupWidth: number;
  containerWidth: number;
}

/**
 * The popup normally extends to the right of its anchor point. Returns true if it should
 * extend to the left instead, because it would overflow the right edge of the container
 * and there is room for it on the left.
 */
export function shouldFlipPopupLeft({ anchorX, popupWidth, containerWidth }: IFlipLeftArgs) {
  return anchorX + popupWidth > containerWidth && anchorX - popupWidth >= 0;
}

interface IFlipDownArgs {
  // vertical position of the point the popup is anchored to, relative to the container
  anchorY: number;
  popupHeight: number;
  containerHeight: number;
}

/**
 * The popup normally sits above its anchor point. Returns true if it should go below instead,
 * because it would overflow the top edge of the container and there is room for it below.
 */
export function shouldFlipPopupDown({ anchorY, popupHeight, containerHeight }: IFlipDownArgs) {
  return anchorY - popupHeight < 0 && anchorY + popupHeight <= containerHeight;
}
