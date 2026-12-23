/** What the save route accepts as an id. Any other address has no comparison. */
export const isSavedId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id);
