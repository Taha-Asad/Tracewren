"use client";

import { useState, type ReactNode } from "react";
import { PasswordInput, Textarea, TextInput } from "@mantine/core";
import { NewSecret } from "@/components/ui/NewSecret";
import { secretNeeds } from "@/lib/secret-needs";
import { Figure } from "@/components/figures/Figure";
import frame from "@/components/auth/AuthFrame.module.css";
import { AuthenticatorPairing } from "@/components/auth/AuthenticatorPairing";
import { GithubSettings } from "@/components/settings/GithubSettings";
import { Note, Pairs } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { OnboardingFlow } from "./use-onboarding-flow";
import styles from "./onboarding.module.css";

interface StepProps {
  flow: OnboardingFlow;
}

function Step({ title, text, art, problem, children, actions }: { title: string; text: ReactNode; art: ReactNode; problem?: string | null; children?: ReactNode; actions: ReactNode }) {
  return (
    <>
      <div className={`${styles.body} u-enter`}>
        <div className={styles.words}><h1>{title}</h1><p>{text}</p></div>
        {problem && <Note kind="bad" title={problem} />}
        {children}
        <div className="u-row">{actions}</div>
      </div>
      <div className={styles.scene}>{art}</div>
    </>
  );
}

function Back({ flow, to, disabled }: StepProps & { to: number; disabled?: boolean }) {
  return <Button kind="quiet" size="lg" disabled={disabled} onClick={() => flow.setActiveStep(to)}>Back</Button>;
}

function Next({ flow, to, children = "Continue" }: StepProps & { to: number; children?: ReactNode }) {
  return <Button size="lg" onClick={() => { flow.setMaxUnlockedStep((prev) => Math.max(prev, to)); flow.setActiveStep(to); }}>{children}</Button>;
}

const grouped = (fingerprint: string) => <span className="u-mono">{fingerprint.match(/.{1,4}/g)?.join(" ")}</span>;

export function WorkspaceStep({ flow }: StepProps) {
  return (
    <Step title="This is your workspace." text="Researchers see this name on your program page." art={<Figure name="queue" width={400} />} problem={flow.step1Error} actions={<Button size="lg" onClick={flow.handleSaveStep1}>Continue</Button>}>
      <Pairs rows={[["Name", flow.orgName], ["Program address", <span key="a" className="u-mono">/programs/{flow.orgSlug}</span>]]} />
    </Step>
  );
}

export function TwoStepStep({ flow }: StepProps) {
  const { mfaVerified, mfaError, mfaCode, setMfaCode, qrCodeDataUrl, mfaSecret, handleVerifyMfa } = flow;
  return (
    <Step
      title={mfaVerified ? "Two-step sign-in is on." : "Turn on two-step sign-in."}
      text="Owners always sign in with two steps. We ask for a new code again before sensitive changes."
      art={mfaError ? <Figure name="authenticatorWrong" width={400} /> : <Figure name="authenticator" width={400} />}
      problem={mfaError}
      actions={<><Button size="lg" onClick={() => void handleVerifyMfa()}>{mfaVerified ? "Continue" : "Check the code"}</Button><Back flow={flow} to={1} /></>}
    >
      {!mfaVerified && (
        <>
          <AuthenticatorPairing qr={qrCodeDataUrl} secret={mfaSecret} />
          <TextInput label="Six-digit code" required inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.currentTarget.value)} className={frame.code} />
        </>
      )}
    </Step>
  );
}

function RecordLine({ name, value }: { name: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <dt>{name}</dt>
      <dd className="u-mono">{value}</dd>
      <button
        type="button"
        className="u-iconbtn"
        aria-label={copied ? `${name} copied` : `Copy ${name.toLowerCase()}`}
        onClick={() => {
          void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => setCopied(false));
        }}
      >
        <Icon name={copied ? "check" : "copy"} size={18} />
      </button>
    </div>
  );
}

export function DomainStep({ flow }: StepProps) {
  const { domainInput, setDomainInput, domainVerified, domainVerifying, domainCheckedTime, domainError, dnsTxtRecordName, dnsTxtRecordValue, handleVerifyDomain } = flow;
  if (domainVerified) {
    return (
      <Step title={`${domainInput || "Your domain"} is yours.`} text="The record matches. Leave it in place, because we check it again later." art={<Figure name="domain" width={400} />} actions={<><Next flow={flow} to={4} /><Back flow={flow} to={2} /></>}>
        <Pairs rows={[["Domain", domainInput], ["Checked", domainCheckedTime]]} />
      </Step>
    );
  }
  return (
    <Step
      title="Prove the domain is yours."
      text={`Add this TXT record where you manage ${domainInput.trim() || "your domain"}. It stops anyone else opening a program in your name.`}
      art={domainError ? <Figure name="domainWaiting" width={400} /> : <Figure name="domain" width={400} />}
      actions={<><Button size="lg" disabled={domainVerifying || !domainInput.trim()} onClick={() => void handleVerifyDomain()}>{domainVerifying ? "Checking" : "Check the record"}</Button><Back flow={flow} to={2} /></>}
    >
      {domainError && <Note kind="wait" title="We cannot see the record yet.">{domainError} New records can take up to an hour to appear.</Note>}
      <TextInput label="Your domain" required value={domainInput} onChange={(e) => setDomainInput(e.currentTarget.value)} autoComplete="off" spellCheck={false} />
      {dnsTxtRecordValue && (
        <dl className={styles.record}>
          <RecordLine name="Type" value="TXT" />
          <RecordLine name="Name" value={dnsTxtRecordName} />
          <RecordLine name="Value" value={dnsTxtRecordValue} />
        </dl>
      )}
    </Step>
  );
}

export function PersonalKeyStep({ flow }: StepProps) {
  const { personalPassphrase, setPersonalPassphrase, confirmPersonalPassphrase, setConfirmPersonalPassphrase, personalKeyGenerated, personalKeyFingerprint, personalKeyError, handleGeneratePersonalKey } = flow;
  if (personalKeyGenerated) {
    return (
      <Step title="Your key is ready." text="A copy was downloaded. Keep it somewhere other than this device." art={<Figure name="seal" width={400} />} actions={<><Next flow={flow} to={5} /><Back flow={flow} to={3} /></>}>
        <Pairs rows={[["Fingerprint", grouped(personalKeyFingerprint)], ["Backup file", ".bbt-user-keys.json"]]} />
      </Step>
    );
  }
  return (
    <Step title="Make the key that opens reports." text="It is created in this browser and never leaves it unprotected. Pick a passphrase you do not use anywhere else." art={<Figure name="seal" width={400} />} problem={personalKeyError} actions={<><Button size="lg" icon="download" onClick={() => void handleGeneratePersonalKey()}>Create my key</Button><Back flow={flow} to={3} /></>}>
      <NewSecret needs={secretNeeds(personalPassphrase, { again: confirmPersonalPassphrase })} label="Key passphrase" description="Four or more unrelated words is ideal." required value={personalPassphrase} onChange={(e) => setPersonalPassphrase(e.currentTarget.value)} autoComplete="new-password" />
      <PasswordInput label="Repeat key passphrase" required value={confirmPersonalPassphrase} onChange={(e) => setConfirmPersonalPassphrase(e.currentTarget.value)} autoComplete="new-password" />
    </Step>
  );
}

export function RecoveryKeyStep({ flow }: StepProps) {
  const { recoveryPassphrase, setRecoveryPassphrase, personalPassphrase, confirmRecoveryPassphrase, setConfirmRecoveryPassphrase, recoveryDownloaded, recoveryFingerprint, testPassphrase, setTestPassphrase, recoveryChallengePassed, recoveryError, handleDownloadRecoveryKey, handleRunRecoveryTest } = flow;
  if (recoveryChallengePassed) {
    return (
      <Step title="The recovery key works." text="Store the file offline, away from the people who hold everyday keys." art={<Figure name="recovery" width={400} />} actions={<><Next flow={flow} to={6} /><Back flow={flow} to={4} /></>}>
        <Pairs rows={[["Fingerprint", grouped(recoveryFingerprint)], ["Tested", "Opened a sealed test message on this device"]]} />
      </Step>
    );
  }
  return (
    <Step
      title={recoveryDownloaded ? "Now check that it opens." : "Save the recovery key."}
      text={recoveryDownloaded ? "Type the recovery passphrase once more. We seal a test message and open it here, on your device." : "If every defender loses their key, this file is the only way back into your reports. We do not keep a copy."}
      art={recoveryError && recoveryDownloaded ? <Figure name="recoveryWrong" width={400} /> : <Figure name="recovery" width={400} />}
      problem={recoveryError}
      actions={
        <>
          {recoveryDownloaded && <Button size="lg" onClick={() => void handleRunRecoveryTest()}>Test the key</Button>}
          <Button size="lg" kind={recoveryDownloaded ? "quiet" : "primary"} icon="download" onClick={() => void handleDownloadRecoveryKey()}>{recoveryDownloaded ? "Download a new one" : "Download recovery key"}</Button>
          <Back flow={flow} to={4} />
        </>
      }
    >
      {recoveryDownloaded ? (
        <PasswordInput label="Type the recovery passphrase again" required value={testPassphrase} onChange={(e) => setTestPassphrase(e.currentTarget.value)} autoComplete="off" />
      ) : (
        <>
          <NewSecret needs={secretNeeds(recoveryPassphrase, { unlike: personalPassphrase ? { value: personalPassphrase, name: "key passphrase" } : undefined, again: confirmRecoveryPassphrase })} label="Recovery passphrase" description="Not the one of your key." required value={recoveryPassphrase} onChange={(e) => setRecoveryPassphrase(e.currentTarget.value)} autoComplete="new-password" />
          <PasswordInput label="Repeat recovery passphrase" required value={confirmRecoveryPassphrase} onChange={(e) => setConfirmRecoveryPassphrase(e.currentTarget.value)} autoComplete="new-password" />
        </>
      )}
    </Step>
  );
}

export function PeopleStep({ flow }: StepProps) {
  const { user, personalKeyGenerated, handleConfirmDefenders } = flow;
  return (
    <Step title="You can open reports. Who else should?" text="Each defender makes a key of their own. Invite a second one soon, so one lost laptop never blocks you." art={<Figure name="keys" width={400} />} actions={<><Button size="lg" onClick={handleConfirmDefenders}>Continue</Button><Back flow={flow} to={5} /></>}>
      <Pairs rows={[[user?.fullName || user?.email || "You", personalKeyGenerated ? "Owner. Can open reports." : "Owner. No key made in this setup."]]} />
      <Note title="Invite people after setup.">They each make an account first. Then you add them by email, under People.</Note>
    </Step>
  );
}

/** DEC-048: one GitHub account for the workspace. Each program then names its own repository from it (DEC-047). */
export function GithubStep({ flow }: StepProps) {
  const { activeOrg, githubConnected, setGithubConnected } = flow;
  return (
    <Step
      title={githubConnected ? "GitHub is connected." : "Connect your main GitHub account."}
      text="When you link a fix, we ask GitHub whether that commit is really on your release branch. Without this, nobody can check a commit, so you can only link configuration changes."
      art={<Figure name="commit" width={400} />}
      actions={<>{githubConnected ? <Next flow={flow} to={8} /> : <Button size="lg" kind="quiet" onClick={() => { flow.setMaxUnlockedStep((prev) => Math.max(prev, 8)); flow.setActiveStep(8); }}>Do this later</Button>}<Back flow={flow} to={6} /></>}
    >
      <Note title="One account, many repositories.">Enter the repository you use most. Each program you add later can use its own repository from the same account.</Note>
      {activeOrg && <GithubSettings organizationId={activeOrg.organizationId} isOwner={activeOrg.role === "ORG_OWNER"} onConnected={setGithubConnected} />}
    </Step>
  );
}

export function OpenStep({ flow }: StepProps) {
  const { orgName, orgSlug, domainInput, domainVerified, mfaVerified, personalKeyGenerated, recoveryChallengePassed, githubConnected, activating, activationError, activatedSuccess, handleSignAndActivate, programDetails, setProgramDetails, user } = flow;
  const edit = (field: keyof typeof programDetails) => (e: { currentTarget: { value: string } }) => { const { value } = e.currentTarget; setProgramDetails((d) => ({ ...d, [field]: value })); };
  const facts: Array<[boolean, string]> = [
    [true, `${orgName} has the address /programs/${orgSlug}`],
    [mfaVerified, "Two-step sign-in is on"],
    [domainVerified, `${domainInput || "Your domain"} is proven`],
    [personalKeyGenerated, "Your key is made and backed up"],
    [recoveryChallengePassed, "The recovery key was tested"],
    [githubConnected, "GitHub is connected"],
  ];
  return (
    <Step
      title={activatedSuccess ? "Your program is open." : "Ready to open your program."}
      text={activatedSuccess ? "Researchers can now report to you privately. Opening your workspace." : "After this, researchers can send you sealed reports. Sign your security.txt next, from Programs."}
      art={<Figure name="verified" width={400} />}
      problem={activationError}
      actions={<><Button size="lg" disabled={activating || activatedSuccess} onClick={() => void handleSignAndActivate()}>{activating ? "Opening" : "Open my program"}</Button><Back flow={flow} to={7} disabled={activating || activatedSuccess} /></>}
    >
      {!activatedSuccess && (
        <div className={styles.words}>
          <strong>What researchers will see</strong>
          <TextInput label="Program name" placeholder={orgName} value={programDetails.name} onChange={edit("name")} maxLength={120} disabled={activating} />
          <TextInput label="Contact email (optional)" description="For questions about the rules. Public." type="email" placeholder={user?.email} value={programDetails.contactEmail} onChange={edit("contactEmail")} disabled={activating} />
          <Textarea label="They may test" description="One address or app per line." autosize minRows={2} placeholder={domainInput ? `app.${domainInput}` : undefined} value={programDetails.inScope} onChange={edit("inScope")} disabled={activating} />
          <Textarea label="They must leave alone (optional)" description="One per line." autosize minRows={2} value={programDetails.outOfScope} onChange={edit("outOfScope")} disabled={activating} />
          <p className="u-sm">You can change all of this later, under Programs.</p>
        </div>
      )}
      <ul className={styles.done}>
        {facts.map(([ok, text]) => <li key={text}><Icon name={ok ? "check" : "clock"} weight={2} />{text}{!ok && <span className="u-soft u-sm">Not done in this session</span>}</li>)}
      </ul>
    </Step>
  );
}
