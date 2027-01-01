import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type AppSettings } from "../../core/lib/api.ts";

export type SettingsChange = Partial<Omit<AppSettings, "dataDir" | "meId">>;

/** The parts that a view reads from the query. Names and MCP servers are drafts of the page. */
export type SwitchChange = Pick<
  SettingsChange,
  "aiThinking" | "aiCaptureClassify" | "aiSubsystemTools"
>;

const SETTINGS = ["settings"] as const;

/**
 * Saves one change of Einstellungen at once. Only the changed part goes to
 * the server, and the changes go one after the other, so a quick second change
 * never loses the first. A failure shows in the alert of the app, and the
 * switches then show again what is stored.
 */
export function useSettingsSave() {
  const qc = useQueryClient();
  const mutation = useMutation({
    mutationKey: SETTINGS,
    scope: { id: "settings" },
    mutationFn: (change: SettingsChange) => api.settings.update(change),
    onSettled: (_saved, _error, change) => {
      if (change.meName) void qc.invalidateQueries({ queryKey: ["entities"] });
      // While another change waits, the server does not know it yet.
      if (qc.isMutating({ mutationKey: SETTINGS }) === 1)
        void qc.invalidateQueries({ queryKey: SETTINGS });
    },
  });

  return {
    save: (change: SettingsChange) => mutation.mutate(change),
    /** Saves a switch, and shows its new state before the server answers. */
    saveSwitch: (change: SwitchChange) => {
      void qc.cancelQueries({ queryKey: SETTINGS });
      qc.setQueryData<AppSettings>(
        SETTINGS,
        (now) => now && { ...now, ...change },
      );
      mutation.mutate(change);
    },
    isSaving: mutation.isPending,
    isSaved: mutation.isSuccess,
  };
}
