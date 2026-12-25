export const createStableKeys = () => {
  const aliases = new Map<string, string>();
  const keyOf = (id: string) => aliases.get(id) ?? id;
  const alias = (id: string, draftId: string) => aliases.set(id, keyOf(draftId));
  return { keyOf, alias };
};
