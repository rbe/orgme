import { useQuery } from "@tanstack/react-query";
import { api } from "../../core/lib/api.ts";
import { useLanguage } from "../../core/lib/language.ts";
import { subsystemTitle } from "../../subsystems/lib/uiPackages.ts";
import { useSubsystems } from "../../subsystems/lib/useSubsystems.ts";

export interface AssistantSubsystems {
  /** The subsystems whose data the assistant can use, by the title of the sidebar. */
  on: string[];
  /** The started subsystems with tools whose switch is off. */
  off: string[];
}

/**
 * Which subsystems the assistant can use (ADR-0025 decision 10), or null while
 * the switches are not known. A subsystem with its switch on counts unless it
 * runs without tools: its state here can be older than the one that the server
 * finds, and the receiver line must never leave out data that can go to the AI.
 */
export function useAssistantSubsystems(): AssistantSubsystems | null {
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.settings.get,
  });
  const { data } = useSubsystems();
  const language = useLanguage();
  const titleOf = (name: string) => subsystemTitle(name, language);
  if (!settings) return null;
  const switches = settings.aiSubsystemTools ?? {};
  const subsystems = data?.subsystems ?? [];
  const runsWithoutTools = (name: string) =>
    subsystems.some(
      (s) => s.name === name && s.state === "started" && !s.tools,
    );
  return {
    on: Object.keys(switches)
      .filter((name) => switches[name] && !runsWithoutTools(name))
      .map(titleOf),
    off: subsystems
      .filter((s) => s.tools && !switches[s.name])
      .map((s) => titleOf(s.name)),
  };
}
