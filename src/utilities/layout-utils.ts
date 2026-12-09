// The extent of a box along one axis, relative to its container
export interface ISpan {
  start: number;
  end: number;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

// how far the span extends outside the container, in total
function overflow(span: ISpan, containerSize: number) {
  return Math.max(0, -span.start) + Math.max(0, span.end - containerSize);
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
 * alternate placement should be used because it extends less far outside the container than the
 * preferred one, e.g. because the preferred one overflows and the alternate one fits.
 */
export function shouldUseAlternatePlacement({ preferred, alternate, containerSize }: IAlternatePlacementArgs) {
  return overflow(alternate, containerSize) < overflow(preferred, containerSize);
}
