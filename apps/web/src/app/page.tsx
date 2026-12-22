import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { Hero } from "@/components/landing/Hero";
import { OpenPrograms } from "@/components/landing/OpenPrograms";
import { CheckIt, Invite, Questions } from "@/components/landing/Proof";
import { ResponseTargets } from "@/components/landing/ResponseTargets";
import { Handovers, LoopBand, WhatWeHold } from "@/components/landing/Story";

export default function HomePage() {
  return (
    <div id="top">
      <Navbar />
      <main id="content">
        <Hero />
        <LoopBand />
        <Handovers />
        <WhatWeHold />
        <ResponseTargets />
        <CheckIt />
        <OpenPrograms />
        <Questions />
        <Invite />
      </main>
      <Footer />
    </div>
  );
}
