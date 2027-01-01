import { useEffect, useId, useState } from "react";
import { Card } from "@rbe/orgme-ui";
import { useTexts } from "../../core/lib/language.ts";
import { SETTINGS_TEXTS } from "../lib/settingsTexts.ts";

function NameField({
  stored,
  onSave,
}: {
  stored: string;
  onSave: (name: string) => void;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  const id = useId();
  const [name, setName] = useState(stored);
  useEffect(() => setName(stored), [stored]);

  /** The owner left the field. An empty name is no name, so the stored one comes back. */
  function save() {
    const typed = name.trim();
    if (!typed) setName(stored);
    else if (typed !== stored) onSave(typed);
  }

  return (
    <div className="settings-field">
      <label className="settings-label" htmlFor={id}>
        {t("meName")}
      </label>
      <p className="settings-hint" id={`${id}-hint`}>
        {t("meNameHint")}
      </p>
      <input
        id={id}
        aria-describedby={`${id}-hint`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
        placeholder={t("meNameExample")}
      />
    </div>
  );
}

/** A value that the page shows and does not change. */
function FixedValue({
  title,
  hint,
  value,
}: {
  title: string;
  hint: string;
  value: string;
}) {
  return (
    <div className="settings-field">
      <p className="settings-label">{title}</p>
      <p className="settings-hint">{hint}</p>
      <p className="ui-source">{value || "—"}</p>
    </div>
  );
}

export function GeneralSettings({
  meName,
  dataDir,
  onSaveName,
}: {
  meName: string;
  dataDir: string;
  onSaveName: (name: string) => void;
}) {
  const t = useTexts(SETTINGS_TEXTS);
  return (
    <Card title={t("general")}>
      <NameField stored={meName} onSave={onSaveName} />
      <FixedValue
        title={t("dataDir")}
        hint={t("dataDirHint")}
        value={dataDir}
      />
    </Card>
  );
}
