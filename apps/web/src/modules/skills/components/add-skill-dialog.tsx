import {
  Add01Icon,
  Cancel01Icon,
  File01Icon,
  Link01Icon,
  MagicWand01Icon,
  Upload04Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  appError,
  GITHUB_INSTALL_BATCH,
  SKILL_DOCUMENT_LIMIT,
  type SkillInstallFailure,
  skillDocumentFilenameSchema,
  type Visibility,
} from "@runelay/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { m, useReducedMotion } from "motion/react";
import { type FormEvent, useId, useState } from "react";
import { Button } from "@/components/ui/action/button";
import { IconAction } from "@/components/ui/action/icon-action";
import { SegmentedControl } from "@/components/ui/display/segmented-control";
import { UI_REDUCED_MOTION, UI_SPRING } from "@/components/ui/display/spring";
import { Field } from "@/components/ui/form/field";
import { Input } from "@/components/ui/form/input";
import { Dialog } from "@/components/ui/overlay/dialog";
import { ApiError } from "@/lib/api-client";
import { translateError, useT } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  discoverGithubSkills,
  installGithubSkills,
  skillQuery,
  updateSkill,
  uploadSkill,
} from "@/modules/skills/api/skills.api";
import { SkillCandidateList } from "@/modules/skills/components/skill-candidate-list";
import { VisibilityControl } from "@/modules/teams/components/visibility-control";

interface RepositoryInstall {
  repository: string;
  paths: string[];
}

const NONE_SELECTED: ReadonlySet<string> = new Set();
const PANEL_MOTION = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
};

export function AddSkillDialog() {
  const t = useT();
  const formId = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"file" | "link">("file");
  const [dragging, setDragging] = useState(false);
  const reducedMotion = useReducedMotion();
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState(NONE_SELECTED);
  const [done, setDone] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>("shared");

  const discover = useMutation({
    mutationFn: discoverGithubSkills,
    onSuccess: (skills) => setSelected(new Set(skills.map(({ path }) => path))),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["skills", "list"] });

  const finish = () => {
    setOpen(false);
    setMode("file");
    setSource("");
    setSelected(NONE_SELECTED);
    setFile(null);
    setVisibility("shared");
    discover.reset();
    installMany.reset();
  };

  const upload = useMutation({
    mutationFn: async (input: File) => {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(await input.arrayBuffer());
      const skill = await uploadSkill(input.name, content);
      return visibility === "private" ? updateSkill(skill.slug, { visibility }) : skill;
    },
    onSuccess: (skill) => {
      queryClient.setQueryData(skillQuery(skill.slug).queryKey, skill);
      refresh();
      toast(t("skills.add.installed", { name: skill.name }));
      finish();
      navigate({ to: "/skills/$slug", params: { slug: skill.slug } });
    },
  });

  const installMany = useMutation({
    mutationFn: async ({ repository, paths }: RepositoryInstall) => {
      const installed: string[] = [];
      const failed: SkillInstallFailure[] = [];
      setDone(0);
      for (let start = 0; start < paths.length; start += GITHUB_INSTALL_BATCH) {
        try {
          const outcome = await installGithubSkills({
            source: repository,
            skills: paths.slice(start, start + GITHUB_INSTALL_BATCH),
            visibility,
          });
          installed.push(...outcome.installed);
          failed.push(...outcome.failed);
        } catch (error) {
          if (start === 0) throw error;
          const { code, message } = error instanceof ApiError ? error : appError("INTERNAL");
          failed.push(...paths.slice(start).map((path) => ({ path, code, message })));
          break;
        }
        setDone(Math.min(start + GITHUB_INSTALL_BATCH, paths.length));
      }
      return { installed, failed };
    },
    onSuccess: ({ installed, failed }) => {
      if (installed.length) {
        refresh();
        toast(t.plural("skills.add.installedMany", installed.length));
      }
      const retryable = failed.filter(({ code }) => code !== "ALREADY_EXISTS");
      if (retryable.length || !installed.length) {
        setSelected(new Set(retryable.map(({ path }) => path)));
        return;
      }
      if (failed.length) toast(t.plural("skills.add.skipped", failed.length), "info");
      finish();
      const [slug] = installed;
      if (slug && installed.length === 1) navigate({ to: "/skills/$slug", params: { slug } });
    },
  });

  const installing = upload.isPending || installMany.isPending;
  const busy = discover.isPending || installing;
  const candidates = discover.data ?? [];
  const paths = candidates.map(({ path }) => path).filter((path) => selected.has(path));
  const failed = installMany.data?.failed ?? [];
  const existing = new Set(failed.filter(({ code }) => code === "ALREADY_EXISTS").map(({ path }) => path));
  const failures = new Map(
    failed
      .filter(({ path }) => !existing.has(path))
      .map(({ path, code, message }) => [path, translateError(new ApiError(appError(code, message)))]),
  );
  const ready = mode === "file" ? file !== null : candidates.length > 0;
  const count = mode === "file" ? 1 : paths.length;
  const installError = mode === "file" ? upload.error : installMany.error;
  const resetInstall = () => {
    upload.reset();
    installMany.reset();
  };
  const search = () => {
    setSelected(NONE_SELECTED);
    resetInstall();
    discover.mutate(source.trim());
  };
  const chooseFile = (next: File) => {
    if (busy) return;
    const invalid =
      !skillDocumentFilenameSchema.safeParse(next.name).success || !next.size || next.size > SKILL_DOCUMENT_LIMIT;
    setFileError(invalid);
    if (invalid) return;
    setFile(next);
    resetInstall();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (mode === "file") {
      if (file) upload.mutate(file);
    } else if (paths.length) {
      installMany.mutate({ repository: source.trim(), paths });
    } else if (source.trim() && !discover.data) {
      search();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={t("skills.add.action")}
      description={t("skills.add.description")}
      icon={MagicWand01Icon}
      contentClassName="sm:max-w-[30rem] sm:p-6"
      bodyClassName={cn("sm:-mx-6 sm:px-6", !ready && "sm:-mb-6 sm:pb-6")}
      footer={
        ready && (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
            <div className="flex shrink-0 flex-col gap-1.5">
              <span className="text-[13px] font-medium">{t("teams.visibility.label")}</span>
              <VisibilityControl value={visibility} onChange={setVisibility} />
            </div>
            <Button
              type="submit"
              form={formId}
              loading={installing}
              disabled={!count || discover.isPending}
              className="w-full sm:ml-auto sm:w-auto"
              loadingText={
                mode === "link" && count > GITHUB_INSTALL_BATCH
                  ? t("skills.add.progress", { done, total: count })
                  : t("skills.add.installing")
              }
            >
              {count ? t.plural("skills.add.submit", count) : t("skills.add.action")}
            </Button>
          </div>
        )
      }
      overlayClassName="bg-background/65 backdrop-blur-[3px]"
      trigger={
        <Button size="sm">
          <HugeiconsIcon icon={Add01Icon} strokeWidth={1.8} />
          {t("skills.add.action")}
        </Button>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4">
        <SegmentedControl
          fullWidth
          label={t("skills.add.method")}
          value={mode}
          onChange={(next) => {
            if (busy || next === mode) return;
            setMode(next);
            setFileError(false);
            resetInstall();
          }}
          options={[
            { value: "file", label: t("skills.add.fileTab"), icon: File01Icon },
            { value: "link", label: t("skills.add.linkTab"), icon: Link01Icon },
          ]}
        />
        {mode === "file" ? (
          file ? (
            <div className="flex items-center gap-3 rounded-xl bg-muted/65 p-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <HugeiconsIcon icon={File01Icon} size={18} strokeWidth={1.6} aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">{file.name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{Math.max(1, Math.ceil(file.size / 1000))} KB</p>
              </div>
              <IconAction
                type="button"
                icon={Cancel01Icon}
                label={t("skills.add.removeFile")}
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setFileError(false);
                  resetInstall();
                }}
              />
            </div>
          ) : (
            <label
              className={cn(
                "flex min-h-44 cursor-pointer flex-col items-center justify-center gap-3 rounded-xl bg-muted/45 px-4 py-5 text-center ring-1 ring-border/80 ring-inset transition-[background-color,box-shadow] duration-200 hover:bg-muted/65 focus-within:ring-2 focus-within:ring-ring/30",
                dragging && "bg-primary/10 ring-2 ring-primary/50",
              )}
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy && event.dataTransfer.types.includes("Files")) setDragging(true);
              }}
              onDragLeave={(event) => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const next = event.dataTransfer.files[0];
                if (next) chooseFile(next);
              }}
            >
              <input
                type="file"
                accept=".md,.markdown,.txt"
                className="sr-only"
                disabled={busy}
                onChange={(event) => {
                  const next = event.target.files?.[0];
                  if (next) chooseFile(next);
                  event.target.value = "";
                }}
              />
              <m.span
                className="grid size-11 place-items-center rounded-xl bg-background/75 text-foreground shadow-sm ring-1 ring-border/75 ring-inset"
                animate={{ scale: dragging ? 1.1 : 1, y: dragging ? -2 : 0 }}
                transition={reducedMotion ? UI_REDUCED_MOTION : UI_SPRING}
              >
                <HugeiconsIcon icon={Upload04Icon} size={20} strokeWidth={1.6} aria-hidden />
              </m.span>
              <span className="flex flex-col gap-1">
                <span className="text-sm font-medium">{t(dragging ? "skills.add.dropNow" : "skills.add.upload")}</span>
                <span className="text-xs text-muted-foreground">{t("skills.add.uploadHint")}</span>
              </span>
            </label>
          )
        ) : (
          <>
            <div className="flex items-end gap-2">
              <Field label={t("skills.add.source")} className="min-w-0 flex-1">
                <Input
                  value={source}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={500}
                  placeholder="https://github.com/owner/repo"
                  className="h-10 rounded-lg"
                  disabled={busy}
                  onChange={(event) => {
                    setSource(event.target.value);
                    setSelected(NONE_SELECTED);
                    discover.reset();
                    resetInstall();
                  }}
                />
              </Field>
              <Button
                type="button"
                size="lg"
                variant={candidates.length ? "glass" : "default"}
                className="px-3 sm:px-4"
                disabled={!source.trim() || installing}
                loading={discover.isPending}
                onClick={search}
              >
                {t("skills.add.discover")}
              </Button>
            </div>
            {discover.error && (
              <p role="alert" className="text-[13px] text-destructive">
                {translateError(discover.error)}
              </p>
            )}
            {candidates.length ? (
              <m.div {...PANEL_MOTION} transition={reducedMotion ? UI_REDUCED_MOTION : UI_SPRING}>
                <SkillCandidateList
                  candidates={candidates}
                  selected={selected}
                  existing={existing}
                  failures={failures}
                  disabled={installing}
                  onChange={setSelected}
                />
              </m.div>
            ) : discover.data ? (
              <p role="status" className="text-[13px] text-muted-foreground">
                {t("skills.add.empty")}
              </p>
            ) : null}
          </>
        )}
        {mode === "file" && fileError && (
          <p role="alert" className="text-[13px] text-destructive">
            {t("skills.add.invalidFile")}
          </p>
        )}
        {installError && (
          <p role="alert" className="text-[13px] text-destructive">
            {translateError(installError)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
