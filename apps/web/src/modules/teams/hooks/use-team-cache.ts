import type { TeamEntryView } from "@runelay/shared";
import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import { TEAM_QUERY_KEY, type TeamFilter } from "@/modules/teams/api/teams.api";

export type TeamSnapshot = [QueryKey, TeamEntryView[] | undefined][];

const filterOf = (key: QueryKey) => key[1] as TeamFilter;

export const useTeamCache = () => {
  const queryClient = useQueryClient();

  const patchTeam = async (change: (entries: TeamEntryView[], filter: TeamFilter) => TeamEntryView[]) => {
    await queryClient.cancelQueries({ queryKey: TEAM_QUERY_KEY });
    const snapshot: TeamSnapshot = queryClient.getQueriesData<TeamEntryView[]>({ queryKey: TEAM_QUERY_KEY });
    for (const [key, entries] of snapshot) if (entries) queryClient.setQueryData(key, change(entries, filterOf(key)));
    return snapshot;
  };

  const restoreTeam = (snapshot: TeamSnapshot | undefined) => {
    for (const [key, entries] of snapshot ?? []) queryClient.setQueryData(key, entries);
  };

  const refreshTeam = () => queryClient.invalidateQueries({ queryKey: TEAM_QUERY_KEY });

  return { queryClient, patchTeam, restoreTeam, refreshTeam };
};
