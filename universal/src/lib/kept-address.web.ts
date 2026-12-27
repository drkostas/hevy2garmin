const NAME = "server";
/** The pages are made once on a computer without a browser. */
const store = typeof localStorage === "undefined" ? null : localStorage;

export const readAddress = (): string | null => store?.getItem(NAME) ?? null;
export const keepAddress = (base: string): void => store?.setItem(NAME, base);
