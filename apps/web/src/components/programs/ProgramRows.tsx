import Link from "next/link";
import { AssetApi } from "@/components/art/AssetApi";
import { AssetDesktop } from "@/components/art/AssetDesktop";
import { AssetMobile } from "@/components/art/AssetMobile";
import { AssetWeb } from "@/components/art/AssetWeb";
import { Icon } from "@/components/ui/Icon";
import { assetKind, type AssetKind, type PublicProgram } from "@/lib/public-programs";
import styles from "@/components/landing/landing.module.css";

const ART = { web: AssetWeb, api: AssetApi, mobile: AssetMobile, desktop: AssetDesktop };

export function AssetArt({ kind, width }: { kind: AssetKind; width: number }) {
  const Art = ART[kind];
  return <Art width={width} />;
}

export function ProgramRows({ programs }: { programs: PublicProgram[] }) {
  return (
    <ul className={styles.programs}>
      {programs.map((p) => {
        const scope = p.inScope ?? [];
        return (
          <li key={p.id}>
            <Link href={`/programs/${encodeURIComponent(p.slug)}`}>
              <AssetArt kind={assetKind(p)} width={112} />
              <h3>{p.name}</h3>
              <span className="u-soft u-break">{p.organization?.name && p.organization.name !== p.name ? `${p.organization.name}. ` : ""}{scope.slice(0, 2).join(", ") || "Scope not listed yet"}{scope.length > 2 ? ` and ${scope.length - 2} more` : ""}</span>
              <span>{p.organization?.domainVerified ? <><small>Domain</small>Proven</> : <><small>Domain</small>Not proven yet</>}</span>
              <Icon name="arrow" size={22} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
