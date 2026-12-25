"use client";

import { Suspense } from "react";
import { BrandLogo } from "@/components/layout/BrandLogo";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { DomainStep, GithubStep, OpenStep, PeopleStep, PersonalKeyStep, RecoveryKeyStep, TwoStepStep, WorkspaceStep } from "@/components/onboarding/OnboardingSteps";
import { SETUP_STEPS } from "@/components/onboarding/onboarding-shared";
import styles from "@/components/onboarding/onboarding.module.css";
import { useOnboardingFlow } from "@/components/onboarding/use-onboarding-flow";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Note } from "@/components/ui/Bits";
import { Icon } from "@/components/ui/Icon";
import { Loading } from "@/components/ui/Loading";

const SCREENS = [WorkspaceStep, TwoStepStep, DomainStep, PersonalKeyStep, RecoveryKeyStep, PeopleStep, GithubStep, OpenStep];

const Opening = () => <div className={styles.page}><Loading>Opening setup</Loading></div>;

function OnboardingContent() {
  const flow = useOnboardingFlow();
  const { loading, loadError, retryLoad, activeStep, setActiveStep, maxUnlockedStep, isStepCompleted } = flow;
  if (loading) return <Opening />;
  if (loadError) {
    return (
      <div className={styles.page}>
        <header className={styles.top}>
          <BrandLogo />
          <div className={styles.side}>
            <ThemeToggle />
            <ButtonLink href="/workspace" kind="plain">Leave setup</ButtonLink>
          </div>
        </header>
        <main className={styles.sheet}>
          <div className={styles.body}>
            <Note kind="bad" title="Setup could not load">{loadError}</Note>
            <div className="u-row">
              <Button type="button" onClick={retryLoad}>Try again</Button>
            </div>
          </div>
        </main>
      </div>
    );
  }
  const Screen = SCREENS[activeStep - 1];
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <BrandLogo />
        <ol className={styles.steps} aria-label="Setup steps">
          {SETUP_STEPS.map((name, i) => {
            const id = i + 1;
            const now = id === activeStep;
            const done = isStepCompleted(id);
            return (
              <li key={name} data-now={now ? "" : undefined} data-done={done ? "" : undefined}>
                <button type="button" disabled={id > maxUnlockedStep} aria-current={now ? "step" : undefined} aria-label={`Step ${id}, ${name}${done ? ", done" : ""}`} onClick={() => setActiveStep(id)}>
                  <i>{done && <Icon name="check" size={14} weight={2.6} />}</i>
                  {now && <span>{name}</span>}
                </button>
              </li>
            );
          })}
        </ol>
        <div className={styles.side}><ThemeToggle /><ButtonLink href="/workspace" kind="plain">Leave setup</ButtonLink></div>
      </header>
      <main className={styles.sheet} key={activeStep}><Screen flow={flow} /></main>
    </div>
  );
}

export default function OnboardingPage() {
  return <Suspense fallback={<Opening />}><OnboardingContent /></Suspense>;
}
