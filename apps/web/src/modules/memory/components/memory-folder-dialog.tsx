import { createMemoryFolderSchema, type MemoryFolderColor, type MemoryFolderView } from "@runelay/shared";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { Input } from "@/components/ui/form/input";
import { Dialog } from "@/components/ui/overlay/dialog";
import { translateMessage, useT } from "@/lib/i18n";
import { meQuery } from "@/modules/auth/api/session.api";
import { useMemoryFolderActions } from "@/modules/memory/hooks/use-memory-folder-actions";
import { assignableRoleIds, isRestrictedRoot, sameRoleIds } from "@/modules/memory/utils/memory-folders";
import { rolesQuery } from "@/modules/teams/api/teams.api";
import { useCan } from "@/modules/teams/hooks/use-can";
import { MemoryFolderAccessControl } from "./memory-folder-access-control";
import { MemoryFolderColorPicker } from "./memory-folder-color-picker";
import { MemoryFolderPicker } from "./memory-folder-picker";
import { MemoryFolderSetting } from "./memory-folder-setting";

interface MemoryFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folders: MemoryFolderView[];
  folder?: MemoryFolderView;
}

interface FolderDraft {
  name: string;
  color: MemoryFolderColor;
  parentId: string | null;
  roleIds: string[] | null;
}

const draftOf = (folder?: MemoryFolderView): FolderDraft => ({
  name: folder?.name ?? "",
  color: folder?.color ?? "blue",
  parentId: folder?.parentId ?? null,
  roleIds: folder?.roleIds ?? null,
});

export function MemoryFolderDialog({ open, onOpenChange, folders, folder }: MemoryFolderDialogProps) {
  const t = useT();
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const { create, update } = useMemoryFolderActions();
  const canManage = useCan("folders.manage");
  const canRestrict = useCan("roles.manage");
  const { data: me } = useQuery(meQuery);
  const {
    data: roles,
    isError: rolesFailed,
    refetch: retryRoles,
  } = useQuery({ ...rolesQuery, enabled: open && canRestrict });
  const [edits, setEdits] = useState<Partial<FolderDraft>>({});
  const draft = { ...draftOf(folder), ...edits };
  const [submitted, setSubmitted] = useState(false);
  const parsed = createMemoryFolderSchema.safeParse(draft);
  const nameIssue = submitted && !parsed.success ? parsed.error.issues[0]?.message : undefined;
  const parents = folders.filter((item) => item.parentId === null && item.id !== folder?.id);
  const hasChildren = Boolean(folder && folders.some((item) => item.parentId === folder.id));
  const restrictedRoot = isRestrictedRoot(folder);
  const rootOnly = Boolean(folder?.parentId && folder.roleIds && !canRestrict);
  const parentOptions =
    folder && !canRestrict
      ? parents.filter((item) => item.id === folder.parentId || (!rootOnly && item.roleIds === null))
      : parents;
  const parentHint = () => {
    if (restrictedRoot) return t("memory.folders.access.nestLocked");
    return rootOnly ? t("memory.folders.access.moveLocked") : undefined;
  };
  const edit = (change: Partial<FolderDraft>) => setEdits((current) => ({ ...current, ...change }));

  const close = (next: boolean) => {
    onOpenChange(next);
    if (next) return;
    setEdits({});
    setSubmitted(false);
  };

  const focusName = (event: Event) => {
    if (!nameRef.current) return;
    event.preventDefault();
    nameRef.current.focus();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!parsed.success) return;
    const accessChanged =
      canRestrict && draft.parentId === null && !sameRoleIds(draft.roleIds, folder?.roleIds ?? null);
    const roleIds = accessChanged ? assignableRoleIds(draft.roleIds, roles) : undefined;
    close(false);
    if (!folder) {
      create.mutate({ input: parsed.data, roleIds });
      return;
    }
    const { parentId, ...look } = parsed.data;
    const moved = parentId !== folder.parentId;
    const fieldsChanged = moved || look.name !== folder.name || look.color !== folder.color;
    if (!fieldsChanged && !accessChanged) return;
    const input = fieldsChanged ? { ...look, ...(moved && { parentId }) } : undefined;
    update.mutate({ id: folder.id, input, roleIds });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t(folder ? "memory.folders.edit" : "memory.folders.create")}
      description={t("memory.folders.dialogDescription")}
      contentClassName="sm:max-w-md"
      onOpenAutoFocus={focusName}
      footer={
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="glass" onClick={() => close(false)} className="h-11 sm:h-8">
            {t("common.actions.cancel")}
          </Button>
          <Button type="submit" form={id} className="h-11 sm:h-8">
            {t(folder ? "memory.folders.save" : "memory.folders.submit")}
          </Button>
        </div>
      }
    >
      <form id={id} onSubmit={submit} className="flex flex-col gap-4">
        {canManage && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-name`} className="w-fit text-[13px] font-medium">
              {t("memory.folders.name")}
            </label>
            <div className="flex gap-2">
              <MemoryFolderColorPicker value={draft.color} onChange={(color) => edit({ color })} />
              <Input
                ref={nameRef}
                id={`${id}-name`}
                value={draft.name}
                onChange={(event) => edit({ name: event.target.value })}
                placeholder={t("memory.folders.namePlaceholder")}
                maxLength={60}
                aria-invalid={Boolean(nameIssue)}
                aria-describedby={nameIssue ? `${id}-name-error` : undefined}
                className="h-11 sm:h-9"
              />
            </div>
            {nameIssue && (
              <p id={`${id}-name-error`} className="text-xs text-destructive">
                {translateMessage(nameIssue)}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2">
          {canManage && !hasChildren && (restrictedRoot ? parents : parentOptions).length > 0 && (
            <MemoryFolderSetting label={t("memory.folders.parent")} hint={parentHint()}>
              {restrictedRoot ? (
                <span className="text-[13px] text-muted-foreground">{t("memory.folders.root")}</span>
              ) : (
                <MemoryFolderPicker
                  folders={parentOptions}
                  value={draft.parentId}
                  noneLabel={t("memory.folders.root")}
                  onChange={(parentId) => edit({ parentId })}
                  align="end"
                  className="h-11 min-w-0 sm:h-9"
                />
              )}
            </MemoryFolderSetting>
          )}
          {canRestrict && draft.parentId === null && (
            <MemoryFolderAccessControl
              value={draft.roleIds}
              onChange={(roleIds) => edit({ roleIds })}
              roles={roles}
              rolesFailed={rolesFailed}
              onRetryRoles={() => retryRoles()}
              ownRoleId={me?.organization.role}
            />
          )}
        </div>
      </form>
    </Dialog>
  );
}
