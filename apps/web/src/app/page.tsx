import { Footer } from "@/components/layout/Footer";
import { Navbar } from "@/components/layout/Navbar";
import { ComicStrip } from "@/components/landing/comic/ComicStrip";
import { Hero } from "@/components/landing/Hero";
import { HowBad } from "@/components/landing/HowBad";
import styles from "@/components/landing/landing.module.css";
import { OpenPrograms } from "@/components/landing/OpenPrograms";
import { FromTheBlog } from "@/components/blog/Cards";
import { CheckIt } from "@/components/landing/Checks";
import { Invite, Questions } from "@/components/landing/Proof";
import { WhatWeHold } from "@/components/landing/Story";
import { Voices } from "@/components/landing/Voices";

export default function HomePage() {
  return (
    <div id="top" className="u-public">
      <div className={styles.night}><Navbar /></div>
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
  );
}
