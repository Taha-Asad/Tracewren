import Link from "next/link";
import { BRAND } from "@/lib/brand";
import { Mark } from "@/components/ui/Icon";
import styles from "@/components/site/site.module.css";

export function BrandLogo() {
  return <Link href="/" className={styles.brand}><Mark />{BRAND}</Link>;
}
