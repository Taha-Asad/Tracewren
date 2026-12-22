import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { Hero } from "@/components/landing/Hero";
import { LearnStairs } from "@/components/landing/LearnStairs";
import { OpenPrograms } from "@/components/landing/OpenPrograms";
import { CheckIt, Invite, Questions, Quote, ShippedProven } from "@/components/landing/Proof";
import { ResponseClock } from "@/components/landing/ResponseClock";
import { BothChairs, LoopBand, WhatWeHold, WhoseMove } from "@/components/landing/Story";

export default function HomePage() {
  return (
    <div id="top">
      <Navbar open />
      <main>
        <Hero />
        <LoopBand />
        <BothChairs />
        <WhoseMove />
        <WhatWeHold />
        <LearnStairs />
        <OpenPrograms />
        <ResponseClock />
        <CheckIt />
        <Questions />
        <Quote />
        <ShippedProven />
        <Invite />
      </main>
      <Footer />
    </div>
  );
}
