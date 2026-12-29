import styles from "./AuthFrame.module.css";

/** Thin segmented progress with one text line ("Step 2 of 3: Owner account"). `current` is 1-based. */
export function AuthSteps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <div className={styles.steps}>
      <div className={styles.stepBars} aria-hidden="true">
        {steps.map((name, i) => <span key={name} className={styles.stepBar} data-done={i < current ? "true" : "false"} />)}
      </div>
      <p>Step {current} of {steps.length}: {steps[current - 1]}</p>
    </div>
  );
}
