import type { BuiltInRole } from "@runelay/shared";

export const CUSTOM_ROLE_PREFIX = "role_";

export const BUILT_IN_ROLE_NAMES: Record<BuiltInRole, string> = {
  owner: "Dono",
  admin: "Admin",
  member: "Membro",
  viewer: "Só leitura",
};

export const UNRESTRICTED_ROLES: readonly BuiltInRole[] = ["owner", "admin"];

export const ROLE_FORBIDDEN_MESSAGE = "Seu cargo não tem permissão para isso.";

export const ROLE_MANAGE_FORBIDDEN_MESSAGE = "Seu cargo não permite gerenciar cargos.";

export const MEMBER_INVITE_FORBIDDEN_MESSAGE = "Seu cargo não permite convidar pessoas.";

export const ROLE_ESCALATION_MESSAGE = "Você não pode dar um cargo com permissões que você não tem.";

export const ROLE_FOLDER_ESCALATION_MESSAGE = "Você não pode mexer em um cargo com acesso a pastas que você não vê.";

export const BUILT_IN_ROLE_LOCKED_MESSAGE =
  "Os cargos padrão (Dono, Admin, Membro e Só leitura) não podem ser alterados.";

export const ROLE_NAME_TAKEN_MESSAGE = "Já existe um cargo com esse nome.";

export const API_KEY_MANAGE_FORBIDDEN_MESSAGE = "Seu cargo não permite gerenciar chaves de outras pessoas.";

export const ORGANIZATION_SETTINGS_FORBIDDEN_MESSAGE = "Seu cargo não permite alterar a organização.";
