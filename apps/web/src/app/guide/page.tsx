import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { GuideBook } from "@/components/guide/GuideBook";
import night from "@/components/landing/landing.module.css";

export const metadata = { title: "The field guide", description: "A short illustrated book: how to report a security problem, and how to receive one." };

export default function Page() {
  return (
    <div id="top" className="u-public">
      <div className={night.night}><Navbar /></div>
      <main id="content"><GuideBook /></main>
      <Footer />
    </div>
  );
}
