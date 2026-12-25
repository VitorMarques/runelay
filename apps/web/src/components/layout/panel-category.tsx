import { MemoryFolderSection } from "@/modules/memory/components/memory-folder-section";
import { usePermissions } from "@/modules/teams/hooks/use-can";
import { InstalledSources } from "./installed-sources";
import type { NavCategory } from "./nav.types";
import { PanelLink } from "./panel-link";
import { PanelSection } from "./panel-section";

interface PanelCategoryProps {
  category: NavCategory;
  scope: string;
  onNavigate?: () => void;
}

export function PanelCategory({ category, scope, onNavigate }: PanelCategoryProps) {
  const permissions = usePermissions();

  return (
    <div className="flex flex-col gap-5">
      {category.sections.map((section) => (
        <PanelSection key={section.label} label={section.label} collapsible>
          {section.items
            .filter((item) => !item.permission || permissions.includes(item.permission))
            .map((item) => (
              <PanelLink key={item.label} item={item} scope={scope} onNavigate={onNavigate} />
            ))}
        </PanelSection>
      ))}
      {category.showInstalled && <InstalledSources onNavigate={onNavigate} />}
      {category.showMemoryFolders && <MemoryFolderSection scope={scope} onNavigate={onNavigate} />}
    </div>
  );
}
