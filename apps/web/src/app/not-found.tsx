import { Figure } from "@/components/figures/Figure";
import { PlainPage } from "@/components/site/SitePage";
import { ButtonLink } from "@/components/ui/Button";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <PlainPage
      title="The track stops here."
      art={<Figure name="lost" width={400} />}
      actions={<><ButtonLink href="/" size="lg">Go to the start</ButtonLink><ButtonLink href="/report/restore" size="lg" kind="quiet">Get back to a report</ButtonLink></>}
    >
      This page does not exist, or the link was cut short (error 404). If it came from an email about a report, copy the whole address, including the part after #.
    </PlainPage>
  );
}
