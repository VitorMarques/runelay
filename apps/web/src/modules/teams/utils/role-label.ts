import { isBuiltInRole, ROLE_NAME_MAX, type RoleView, TEAM_PERMISSIONS } from "@runelay/shared";
import { type MessageKey, type PluralKey, translate, translatePlural } from "@/lib/i18n";

type MessageValues = Record<string, string | number>;

interface RoleTranslator {
  (key: MessageKey, values?: MessageValues): string;
  plural: (key: PluralKey, count: number) => string;
}

const GLOBAL_TRANSLATOR: RoleTranslator = Object.assign(
  (key: MessageKey, values?: MessageValues) => translate(key, values),
  {
    plural: (key: PluralKey, count: number) => translatePlural(key, count),
  },
);

export const roleLabel = (id: string, name: string, t: RoleTranslator = GLOBAL_TRANSLATOR) =>
  isBuiltInRole(id) ? t(`teams.roles.${id}`) : name;

export const roleInlineLabel = (id: string, name: string, t: RoleTranslator = GLOBAL_TRANSLATOR) =>
  isBuiltInRole(id) ? roleLabel(id, name, t).toLowerCase() : name;

export const permissionSummary = (count: number, t: RoleTranslator = GLOBAL_TRANSLATOR) => {
  if (count === 0) return t("teams.rolesPage.noPermissions");
  if (count >= TEAM_PERMISSIONS.length) return t("teams.rolesPage.allPermissions");
  return t.plural("teams.rolesPage.permissionCount", count);
};

export const copyRoleName = (role: RoleView, roles: RoleView[], t: RoleTranslator = GLOBAL_TRANSLATOR) => {
  const taken = new Set(
    roles.flatMap(({ id, name }) => [name, roleLabel(id, name, t)].map((item) => item.toLowerCase())),
  );
  const base = t("teams.rolesPage.copyOf", { name: roleLabel(role.id, role.name, t) }).slice(0, ROLE_NAME_MAX);
  if (!taken.has(base.toLowerCase())) return base;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base.slice(0, ROLE_NAME_MAX - String(suffix).length - 1).trimEnd()} ${suffix}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
};
