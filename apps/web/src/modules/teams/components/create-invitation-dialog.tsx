import {
  type CreatedInvitationView,
  createInvitationSchema,
  DEFAULT_ROLE,
  INVITATION_LABEL_MAX,
} from "@runelay/shared";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { CommandBlock } from "@/components/ui/display/command-block";
import { Field } from "@/components/ui/form/field";
import { Input } from "@/components/ui/form/input";
import { Select } from "@/components/ui/form/select";
import { Dialog } from "@/components/ui/overlay/dialog";
import { translateMessage, useT } from "@/lib/i18n";
import { useCreateInvitation } from "@/modules/teams/hooks/use-invitation-actions";
import { useRoleOptions } from "@/modules/teams/hooks/use-role-options";

const BLOCK_NOTICES = {
  email: "teams.invitations.nameNeedsAccount",
  organization: "teams.invitations.teamNeedsAccount",
} as const;

interface CreateInvitationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreateInvitationDialog({ open, onOpenChange }: CreateInvitationDialogProps) {
  const t = useT();
  const options = useRoleOptions();
  const [role, setRole] = useState<string>(DEFAULT_ROLE);
  const [label, setLabel] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [created, setCreated] = useState<CreatedInvitationView | null>(null);
  const create = useCreateInvitation(setCreated);
  const value = label.trim();
  const parsed = createInvitationSchema.safeParse({
    role,
    label: value || undefined,
    email: value.includes("@") ? value : undefined,
  });
  const labelIssue = submitted ? parsed.error?.issues.find((issue) => issue.path[0] === "label")?.message : undefined;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (next) return;
    setRole(DEFAULT_ROLE);
    setLabel("");
    setSubmitted(false);
    setCreated(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (parsed.success) create.mutate(parsed.data);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={created ? t("teams.invitations.createdTitle") : t("teams.invitations.createTitle")}
      description={created ? t("teams.invitations.createdDescription") : t("teams.invitations.createDescription")}
    >
      {created ? (
        <div className="flex flex-col gap-3">
          <CommandBlock value={created.link} label={t("teams.invitations.copy")} />
          {created.signUpBlockedBy && (
            <p className="text-[13px] text-pretty text-warning">{t(BLOCK_NOTICES[created.signUpBlockedBy])}</p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label={t("teams.invitations.label")} error={labelIssue && translateMessage(labelIssue)}>
            <Input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder={t("teams.invitations.labelPlaceholder")}
              maxLength={INVITATION_LABEL_MAX}
              autoComplete="off"
              autoFocus
            />
          </Field>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium">{t("teams.invitations.role")}</span>
            <Select label={t("teams.invitations.role")} value={role} onChange={setRole} options={options} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={create.isPending}>
              {t("teams.invitations.submit")}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
