import { Btn, Card } from "@rbe/orgme-ui";
import { X } from "lucide-react";
import type { MCPServerConfig } from "../../core/lib/api.ts";
import { useLanguage, useTexts } from "../../core/lib/language.ts";
import {
  MCP_CATALOG,
  isCompleteServer,
  newPresetServer,
  presetPath,
  withPresetPath,
  type McpPreset,
} from "../lib/mcpCatalog.ts";
import { SETTINGS_TEXTS } from "../lib/settingsTexts.ts";
import { useMcpServerRows } from "../lib/useMcpServerRows.ts";
import { Switch } from "./SettingSwitch.tsx";

type OnServer = (server: MCPServerConfig) => void;

function NotStoredYet({ server }: { server: MCPServerConfig }) {
  const t = useTexts(SETTINGS_TEXTS);
  return isCompleteServer(server) ? null : (
    <p className="settings-hint">{t("notStoredYet")}</p>
  );
}

/** The path and the keys that a server of the catalog needs. */
function PresetFields({
  preset,
  server,
  onType,
}: {
  preset: McpPreset;
  server: MCPServerConfig;
  onType: OnServer;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  if (!preset.hasPath && !preset.envKeys) return null;
  return (
    <>
      <div className="design-view-fields">
        {preset.hasPath && (
          <label className="design-view-field">
            {t("allowedPath")}
            <input
              value={presetPath(server)}
              onChange={(e) =>
                onType(withPresetPath(preset, server, e.target.value))
              }
              placeholder="~/Documents"
            />
          </label>
        )}
        {preset.envKeys?.map(({ key, label, placeholder }) => (
          <label key={key} className="design-view-field">
            {label[language]}
            <input
              type="password"
              value={server.env?.[key] ?? ""}
              onChange={(e) =>
                onType({
                  ...server,
                  env: { ...server.env, [key]: e.target.value },
                })
              }
              placeholder={placeholder}
              autoComplete="off"
            />
          </label>
        ))}
      </div>
      <NotStoredYet server={server} />
    </>
  );
}

function CatalogServer({
  preset,
  server,
  onSwitch,
  onType,
}: {
  preset: McpPreset;
  server: MCPServerConfig | undefined;
  onSwitch: (on: boolean) => void;
  onType: OnServer;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const language = useLanguage();
  const on = server?.enabled ?? false;
  return (
    <li className="settings-server">
      <div className="settings-row">
        <span className="settings-server-icon" aria-hidden="true">
          {preset.icon}
        </span>
        <div className="settings-row-text">
          <p className="settings-label">{preset.name}</p>
          <p className="settings-hint">{preset.description[language]}</p>
        </div>
        <Switch
          on={on}
          onChange={onSwitch}
          label={t("serverOn", { name: preset.name })}
        />
      </div>
      {on && server && (
        <PresetFields preset={preset} server={server} onType={onType} />
      )}
    </li>
  );
}

function CommandFields({
  server,
  onType,
}: {
  server: MCPServerConfig;
  onType: OnServer;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  if (server.transport !== "stdio")
    return (
      <label className="design-view-field">
        {t("url")}
        <input
          value={server.url ?? ""}
          onChange={(e) => onType({ ...server, url: e.target.value })}
          placeholder="http://localhost:3100/sse"
        />
      </label>
    );
  return (
    <>
      <label className="design-view-field">
        {t("command")}
        <input
          value={server.command ?? ""}
          onChange={(e) => onType({ ...server, command: e.target.value })}
          placeholder="npx"
        />
      </label>
      <label className="design-view-field">
        {t("args")}
        <input
          value={(server.args ?? []).join(" ")}
          onChange={(e) =>
            onType({ ...server, args: e.target.value.split(" ") })
          }
        />
      </label>
    </>
  );
}

function OwnServer({
  server,
  onType,
  onChange,
  onRemove,
}: {
  server: MCPServerConfig;
  /** A letter in a text field. */
  onType: OnServer;
  /** A switch or a choice, which is stored at once. */
  onChange: OnServer;
  onRemove: () => void;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const name = server.name || t("newServer");
  return (
    <li className="settings-server">
      <div className="settings-row">
        <p className="settings-label settings-row-text">{name}</p>
        <Switch
          on={server.enabled}
          onChange={(enabled) => onChange({ ...server, enabled })}
          label={t("serverOn", { name })}
        />
        <button
          type="button"
          className="ui-btn ui-btn--ghost ui-btn--sm"
          onClick={onRemove}
          aria-label={t("removeServer", { name })}
          title={t("removeServer", { name })}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="design-view-fields">
        <label className="design-view-field">
          {t("serverName")}
          <input
            value={server.name}
            onChange={(e) => onType({ ...server, name: e.target.value })}
          />
        </label>
        <label className="design-view-field">
          {t("transport")}
          <select
            value={server.transport}
            onChange={(e) =>
              onChange({
                ...server,
                transport: e.target.value as MCPServerConfig["transport"],
              })
            }
          >
            <option value="stdio">stdio</option>
            <option value="sse">sse</option>
            <option value="http">http</option>
          </select>
        </label>
        <CommandFields server={server} onType={onType} />
      </div>
      <NotStoredYet server={server} />
    </li>
  );
}

const EMPTY_SERVER: MCPServerConfig = {
  name: "",
  transport: "stdio",
  command: "",
  args: [],
  enabled: true,
};

/** The programs that the assistant may call: the catalog, and the owner's own servers. */
export function McpServers({
  stored,
  onSave,
}: {
  stored: MCPServerConfig[] | undefined;
  onSave: (servers: MCPServerConfig[]) => void;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const mcp = useMcpServerRows(stored, isCompleteServer, onSave);
  const own = mcp.rows.filter(({ draft }) => !draft.presetId);
  return (
    <div
      onBlur={mcp.commitTyped}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement)
          mcp.commitTyped();
      }}
    >
      <Card title={t("mcp")}>
        <p className="settings-hint">{t("mcpIntro")}</p>
        <ul className="settings-servers">
          {MCP_CATALOG.map((preset) => {
            const row = mcp.rows.find(
              ({ draft }) => draft.presetId === preset.id,
            );
            return (
              <CatalogServer
                key={preset.id}
                preset={preset}
                server={row?.draft}
                onSwitch={(enabled) => {
                  if (row) mcp.change(row.id, { ...row.draft, enabled });
                  else mcp.add(newPresetServer(preset));
                }}
                onType={(draft) => row && mcp.edit(row.id, draft)}
              />
            );
          })}
        </ul>
        <h3 className="settings-label">{t("ownServers")}</h3>
        {own.length > 0 && (
          <ul className="settings-servers">
            {own.map(({ id, draft }) => (
              <OwnServer
                key={id}
                server={draft}
                onType={(next) => mcp.edit(id, next)}
                onChange={(next) => mcp.change(id, next)}
                onRemove={() => mcp.remove(id)}
              />
            ))}
          </ul>
        )}
        <Btn variant="secondary" onClick={() => mcp.add(EMPTY_SERVER)}>
          {t("addServer")}
        </Btn>
      </Card>
    </div>
  );
}
