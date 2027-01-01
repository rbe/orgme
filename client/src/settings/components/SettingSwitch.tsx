import { useId, type ReactNode } from "react";

interface SwitchProps {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  describedBy?: string;
}

export function Switch({ on, onChange, label, describedBy }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-describedby={describedBy}
      className="settings-switch"
      onClick={() => onChange(!on)}
    />
  );
}

/** A setting that is on or off: its name, what it does, and the switch beside it. */
export function SettingSwitch({
  title,
  children,
  on,
  onChange,
}: {
  title: string;
  children: ReactNode;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <p className="settings-label">{title}</p>
        <p className="settings-hint" id={id}>
          {children}
        </p>
      </div>
      <Switch on={on} onChange={onChange} label={title} describedBy={id} />
    </div>
  );
}
