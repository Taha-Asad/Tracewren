"use client";

import { Autocomplete, Select, Textarea, TextInput } from "@mantine/core";
import Link from "next/link";
import { Figure } from "@/components/figures/Figure";
import { Note, Pairs, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { NewSecret } from "@/components/ui/NewSecret";
import { teamHref } from "@/lib/own-team";
import { secretNeeds } from "@/lib/secret-needs";
import { withNext } from "@/lib/next-path";
import { PROBLEM_KINDS } from "@/lib/report-words";
import { TurnstileWidget } from "./TurnstileWidget";
import { BRAND } from "@/lib/brand";
import { downloadJson, SEVERITY_DEFAULT_VECTORS, useSubmission, type SeverityChoice } from "./use-submission";
import styles from "./intake.module.css";
import { Loading } from "@/components/ui/Loading";

const STAGES = {
  keys: { title: "Finding the right locks.", text: "We fetch the public keys of the people who may open this.", part: 0.3, art: "unseal" },
  sealing: { title: "Almost sealed.", text: "Your title and report are encrypted here, in your browser.", part: 0.65, art: "seal" },
  sending: { title: "Sealed. Sending now.", text: "Only ciphertext leaves this device, plus the facts listed as readable.", part: 0.92, art: "sent" },
} as const;

export function ProgramMissing() {
  return (
    <StatePanel as="h1" art={<Figure name="empty" width={260} />} title="Program not found." actions={<><ButtonLink href="/programs">Search programs</ButtonLink><ButtonLink kind="quiet" href="/auth/login">Sign in</ButtonLink></>}>
      It is private, or the address is wrong. If a private program invited you, sign in with that account.
    </StatePanel>
  );
}

export function ReportForm({ slug }: { slug: string }) {
  const s = useSubmission(slug);
  const { program, researcher, signedIn } = s;

  if (s.loading) return <Loading>Opening the report form</Loading>;
  if (!program) return <ProgramMissing />;
  const here = `/programs/${encodeURIComponent(program.slug)}/report`;
  const team = program.organization?.name || program.name;

  if (s.team) {
    return (
      <StatePanel as="h1" art={<Figure name="queue" width={260} />} title="This is your own program." actions={<><ButtonLink href={teamHref(s.team)}>Open reports</ButtonLink><ButtonLink kind="quiet" href={`/programs/${encodeURIComponent(program.slug)}`}>Program page</ButtonLink></>}>
        Researchers report here. Members of {team} cannot report to their own organization.
      </StatePanel>
    );
  }

  if (program.submissionsPaused && !s.submittedId) {
    return (
      <StatePanel as="h1" art={<Figure name="queue" width={260} />} title={`${team} is not taking new reports right now.`} actions={<><ButtonLink href={`/programs/${encodeURIComponent(program.slug)}`}>Rules and scope</ButtonLink><ButtonLink kind="quiet" href="/programs">Search programs</ButtonLink></>}>
        They paused it. Reports already sent are still being handled.{program.contactEmail ? ` If it cannot wait, write to ${program.contactEmail}, without details of the problem.` : ""}
      </StatePanel>
    );
  }

  if (s.submitting) {
    const { title, text, part, art } = STAGES[s.stage];
    return (
      <div className={styles.sealing} role="status">
        <Figure name={art} width={400} />
        <div><h1>{title}</h1><p className="u-lead u-soft">{text}</p><div className={styles.bar}><i style={{ transform: `scaleX(${part})` }} /></div></div>
      </div>
    );
  }

  if (s.submittedId) {
    const guest = Boolean(s.recoveryFile);
    return (
      <>
        <section className={`${styles.sent} u-enter`} aria-live="polite">
          {guest ? <Figure name="recovery" width={400} /> : <Figure name="sent" width={400} />}
          <div>
            <h1 style={{ fontSize: "var(--type-h1)" }}>{guest ? "Your report is sent. Keep your way back." : "Your report is sent."}</h1>
            <p className="u-body u-soft">{guest ? "We downloaded a recovery file. With your passphrase it is the only thing that opens this report again. We do not have a copy and cannot make another." : "It is sealed to your own key, so you can open it from your account."}</p>
            <Pairs rows={[["Report", <span key="i" className="u-mono">{s.submittedId}</span>], ["Sent to", team]]} />
            <div className="u-row">
              {s.recoveryFile && <Button size="lg" icon="download" onClick={() => downloadJson(s.recoveryFile!)}>Download it again</Button>}
              <ButtonLink size="lg" kind={guest ? "quiet" : "primary"} href={guest ? "/report/restore" : s.reportPath}>{guest ? "Open my report" : "Open the report"}</ButtonLink>
            </div>
          </div>
        </section>
        <p className="u-body u-soft" style={{ marginTop: 28 }}>Have a screenshot or a log? Open the report to add files. You do not need to keep this page open.</p>
      </>
    );
  }

  return (
    <div className={styles.cols}>
      <form className={`u-panel ${styles.form}`} onSubmit={s.handleSubmit} noValidate>
        <div><ButtonLink href={`/programs/${encodeURIComponent(program.slug)}`} kind="plain" icon="back">Rules and scope</ButtonLink><h1 style={{ fontSize: "var(--type-h1)" }}>Report to {team}</h1></div>

        {researcher.status === "ready" && <Note kind="lock" title={`Submitting as ${researcher.email}`}>Sealed to your own key as well, so no recovery file is needed.</Note>}
        {researcher.status === "no-key" && <Note kind="wait" title="Add an encryption key first">You are signed in as {researcher.email}, but this account has no active key. <Link href="/settings">Make one in Settings</Link>, or sign out to report without an account.</Note>}

        <div className={styles.pair}>
          <Autocomplete label="Affected system" required value={s.targetAsset} onChange={s.setTargetAsset} data={program.inScope ?? []} description={program.inScope?.length ? "Pick one, or type the exact address." : "Type the exact address."} />
          <Select label="Kind of problem" description="Readable, so the right person is told." value={s.operationalLabel} onChange={(v) => s.setOperationalLabel(v || "UNSPECIFIED_SECURITY_DEFECT")} data={Object.entries(PROBLEM_KINDS).map(([value, label]) => ({ value, label }))} allowDeselect={false} />
        </div>
        <Select label="How serious do you think it is?" description="The team can read this and sets the final score." value={s.severity} onChange={(v) => s.chooseSeverity((v || "Medium") as SeverityChoice)} data={Object.keys(SEVERITY_DEFAULT_VECTORS)} allowDeselect={false} />
        <TextInput label="Title" required description="Sealed. One line about the result." value={s.title} onChange={(e) => s.setTitle(e.currentTarget.value)} />
        <Textarea label="What happens, and how to repeat it" required autosize minRows={9} description="Sealed. Say why it matters, then number the steps and name the test accounts you used." value={s.summary} onChange={(e) => s.setSummary(e.currentTarget.value)} />

        <details className={styles.more}>
          <summary>Add your name, or an exact score</summary>
          <div className={styles.form}>
            <div className={styles.pair}>
              <TextInput label="Your name or handle (optional)" description="Sealed." value={s.reporterName} onChange={(e) => s.setReporterName(e.currentTarget.value)} autoComplete="nickname" />
              <TextInput label="Contact email (optional)" description="Sealed." type="email" value={s.reporterEmail} onChange={(e) => s.setReporterEmail(e.currentTarget.value)} autoComplete="email" />
            </div>
            <TextInput label="CVSS 3.1 vector" description={<>Readable. Work one out with the <Link href="/cvss" target="_blank">severity calculator</Link>.</>} value={s.cvssVector} onChange={(e) => s.setCvssVector(e.currentTarget.value)} spellCheck={false} />
          </div>
        </details>

        {!signedIn && (
          <NewSecret
            needs={secretNeeds(s.recoveryPassphrase)}
            label="Recovery passphrase"
            description={s.hasPendingRetry ? "Locked while we retry, so your recovery file still matches." : "It opens the recovery file you get after sending."}
            disabled={s.hasPendingRetry}
            required
            value={s.recoveryPassphrase}
            onChange={(e) => s.setRecoveryPassphrase(e.currentTarget.value)}
            autoComplete="new-password"
          />
        )}
        <TurnstileWidget siteKey={s.turnstileSiteKey || undefined} resetCounter={s.turnstileResetCounter} onToken={s.setTurnstileToken} />
        {s.errorMsg && <Note kind="bad" title={s.hasPendingRetry ? "Not sent yet. Your report is still here." : "Not sent"}>{s.errorMsg}</Note>}
        <div className="u-row"><Button type="submit" size="lg" icon="lock">{s.hasPendingRetry ? "Try sending again" : "Seal and send"}</Button><span className="u-sm u-soft">Your draft stays in this tab until you send it.</span></div>
      </form>

      <aside className={styles.aside}>
        <section className={`on-deep ${styles.who}`}>
          <h2 style={{ fontSize: "var(--type-h4)" }}>Who will be able to open this</h2>
          <ul>
            <li><Icon name="key" />Defenders at {team}</li>
            <li><Icon name="archive" />Their offline recovery key</li>
            <li><Icon name="user" />{signedIn ? "You, with your key" : "You, with your recovery file"}</li>
          </ul>
          <p>{BRAND} is not on this list. We store it and cannot read it.</p>
        </section>
        <section className={styles.see}><h2 style={{ fontSize: "var(--type-ui)" }}>What we can see</h2><p className="u-sm u-soft">The program, the affected system, the kind of problem, your suggested severity, and dates.</p></section>
        {!signedIn && <section className={styles.see}><h2 style={{ fontSize: "var(--type-ui)" }}>Reporting often?</h2><p className="u-sm u-soft">An account keeps your reports in one list. <Link href={withNext("/auth/login", here)}>Sign in</Link> or <Link href={withNext("/auth/register", here)}>create one</Link> before you start.</p></section>}
      </aside>
    </div>
  );
}
