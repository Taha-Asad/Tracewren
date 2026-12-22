import Link from "next/link";
import { Status } from "@/components/ui/Bits";
import { Icon } from "@/components/ui/Icon";
import { assetKind, type PublicProgram } from "@/lib/public-programs";
import { AssetGlyph } from "./AssetGlyph";
import styles from "./programs.module.css";

export function ProgramRows({ programs }: { programs: PublicProgram[] }) {
  return (
    <ul className={styles.rows}>
      {programs.map((p) => {
        const scope = p.inScope ?? [];
        return (
          <li key={p.id}>
            <Link href={`/programs/${encodeURIComponent(p.slug)}`}>
              <AssetGlyph kind={assetKind(p)} />
              <div><h3>{p.name}</h3>{p.organization?.name && p.organization.name !== p.name && <small>{p.organization.name}</small>}</div>
              <span className="u-soft u-break">{scope.slice(0, 2).join(", ") || "Scope not listed yet"}{scope.length > 2 ? ` and ${scope.length - 2} more` : ""}</span>
              <Status kind={p.organization?.domainVerified ? "good" : undefined}>{p.organization?.domainVerified ? "Domain proven" : "Domain not proven yet"}</Status>
              <Icon name="arrow" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
