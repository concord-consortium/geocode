const searchParams = () => new URLSearchParams(window.location.search);

/**
 * Returns the value of the query parameter `prop`, or `undefined` if it is absent or empty.
 * Throws if the parameter appears more than once.
 */
export const queryValue = (prop: string): string | undefined => {
  const values = searchParams().getAll(prop);
  if (values.length > 1) {
    throw new Error(`May only have one query parameter for ${prop}. Found: ${values}`);
  }
  return values[0] || undefined;
};

/**
 * Returns `true` if `prop` is present, with or without a value, unless its only value is "false".
 */
export const queryValueBoolean = (prop: string): boolean => {
  const values = searchParams().getAll(prop);
  if (values.length === 0) return false;
  return !(values.length === 1 && values[0] === "false");
};
