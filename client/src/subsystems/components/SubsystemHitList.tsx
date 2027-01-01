import { Link } from "react-router-dom";
import { Badge } from "@rbe/orgme-ui";
import { useLanguage } from "../../core/lib/language.ts";
import { subsystemPagePath, subsystemTitle } from "../lib/uiPackages.ts";

export interface SubsystemHit {
  subsystem: string;
  title: string;
  text: string;
  href: string;
}

/** Records of the subsystems. Each links to the page of its UI package. */
export function SubsystemHitList({
  hits,
  label,
}: {
  hits: readonly SubsystemHit[];
  label: string;
}) {
  const language = useLanguage();
  if (hits.length === 0) return null;
  return (
    <ul className="subsystem-hits" aria-label={label}>
      {hits.map((hit, place) => (
        // Two records can have the same page.
        <li
          key={`${hit.subsystem}:${hit.href}:${place}`}
          className="subsystem-hit"
        >
          <Link to={subsystemPagePath(hit.subsystem, hit.href)}>
            {hit.title}
          </Link>
          <Badge>{subsystemTitle(hit.subsystem, language)}</Badge>
          <p>{hit.text}</p>
        </li>
      ))}
    </ul>
  );
}
