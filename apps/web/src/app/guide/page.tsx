import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageTurn } from "@/components/site/PageTurn";
import { GuideBook } from "@/components/guide/GuideBook";

export const metadata = { title: "The field guide", description: "A short illustrated book: how to report a security problem, and how to receive one." };

export default function Page() {
  return (
    <PageTurn>
      <div id="top" className="u-public">
        <Navbar />
        <main id="content"><GuideBook /></main>
        <Footer />
      </div>
    </PageTurn>
  );
}
