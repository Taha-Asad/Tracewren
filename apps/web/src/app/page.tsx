import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { PageTurn } from "@/components/site/PageTurn";
import { ComicStrip } from "@/components/landing/comic/ComicStrip";
import { Hero } from "@/components/landing/Hero";
import { HowBad } from "@/components/landing/HowBad";
import { OpenPrograms } from "@/components/landing/OpenPrograms";
import { FromTheBlog } from "@/components/blog/Cards";
import { CheckIt } from "@/components/landing/Checks";
import { Invite, Questions } from "@/components/landing/Proof";
import { WhatWeHold } from "@/components/landing/Story";
import { Voices } from "@/components/landing/Voices";

export default function HomePage() {
  return (
    <PageTurn>
      <div id="top" className="u-public">
        <Navbar />
        <main id="content">
          <Hero />
          <ComicStrip />
          <HowBad />
          <WhatWeHold />
          <CheckIt />
          <Voices />
          <OpenPrograms />
          <FromTheBlog />
          <Questions />
          <Invite />
        </main>
        <Footer />
      </div>
    </PageTurn>
  );
}
