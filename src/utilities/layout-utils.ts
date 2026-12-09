// The extent of a box along one axis, relative to its container
export interface ISpan {
  start: number;
  end: number;
}

function fitsIn(span: ISpan, containerSize: number) {
  return span.start >= 0 && span.end <= containerSize;
}

interface IAlternatePlacementArgs {
  // where the box goes by default, e.g. to the right of or above its anchor point
  preferred: ISpan;
  // where the box goes instead, e.g. to the left of or below its anchor point
  alternate: ISpan;
  containerSize: number;
}

/**
 * Chooses between two placements of a box, such as a popup, along one axis. Returns true if the
 * alternate placement should be used: the preferred one extends outside the container and the
 * alternate one fits inside it.
 */
export function shouldUseAlternatePlacement({ preferred, alternate, containerSize }: IAlternatePlacementArgs) {
  return !fitsIn(preferred, containerSize) && fitsIn(alternate, containerSize);
}
