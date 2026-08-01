import { LegalPage, LegalSection } from '../components/LegalPage';

const LAST_UPDATED = 'July 25, 2026';

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy" lastUpdated={LAST_UPDATED}>
      <LegalSection title="Summary">
        <p>
          Focus records your voice, turns it into text, and stores that text so you can see
          what you worked on. We do not sell your data, we do not use it for advertising, and
          we do not run any analytics or tracking software in the app.
        </p>
      </LegalSection>

      <LegalSection title="What we collect">
        <ul>
          <li>
            <strong>Your email address</strong>, so you can sign in and recover your account.
          </li>
          <li>
            <strong>Voice recordings</strong>, at the moment you record them, in order to
            transcribe them. See “How voice recordings are handled” below.
          </li>
          <li>
            <strong>Your work content</strong> — task titles and descriptions, sub-steps, and
            the transcripts of your voice logs.
          </li>
          <li>
            <strong>An account identifier</strong>, used to make sure you only ever see your
            own data.
          </li>
        </ul>
        <p>
          We do not collect your location, contacts, photos, advertising identifiers, or
          device identifiers. Focus contains no analytics, crash-reporting, or advertising
          SDKs.
        </p>
      </LegalSection>

      <LegalSection title="How voice recordings are handled">
        <p>
          When you record a voice log, the audio is sent to OpenAI's Whisper API to be
          converted to text. Once the transcript comes back, the audio file is deleted and is
          never stored on our servers. On iOS the recording is written to the operating
          system's temporary directory and removed after transcription completes, whether or
          not it succeeded.
        </p>
        <p>
          The resulting <em>transcript</em> is stored in your account, and is what you see in
          your activity log. You can delete any log entry at any time.
        </p>
      </LegalSection>

      <LegalSection title="Who we share data with">
        <p>We use the following processors, and only for the purposes listed:</p>
        <ul>
          <li>
            <strong>Supabase</strong> — hosts the database that stores your account and your
            work content, and handles sign-in.
          </li>
          <li>
            <strong>OpenAI</strong> — receives voice audio in order to transcribe it. Audio is
            sent for processing only; we do not retain it.
          </li>
          <li>
            <strong>Anthropic</strong> — receives transcript text, task titles and sub-step
            text in order to clean up transcripts, detect completed steps, and generate
            summaries.
          </li>
          <li>
            <strong>Vercel</strong> — hosts the web application. Like any web host, it
            processes standard request information such as IP address and browser type.
          </li>
        </ul>
        <p>
          We do not sell your personal information, and we do not share it with advertisers or
          data brokers.
        </p>
      </LegalSection>

      <LegalSection title="How long we keep it">
        <p>
          Your tasks, sub-steps and transcripts are kept until you delete them or delete your
          account. Voice audio is not retained after transcription. When you delete your
          account, your data is removed from our database.
        </p>
      </LegalSection>

      <LegalSection title="Deleting your account">
        <p>
          You can permanently delete your account and everything in it from{' '}
          <strong>Settings → Danger Zone → Delete Account</strong>, in the app or on the web.
          This removes your voice log entries, sub-steps, tasks, groups, settings and login
          credentials. It cannot be undone.
        </p>
      </LegalSection>

      <LegalSection title="Security">
        <p>
          Your data is scoped to your account at the database level, so one account cannot read
          another's. Traffic is encrypted in transit. Sign-in sessions are stored using the
          secure storage provided by your platform — the system keychain on iOS, and browser
          storage on the web.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          Focus is not directed at children under 13, and we do not knowingly collect personal
          information from them.
        </p>
      </LegalSection>

      <LegalSection title="Your rights">
        <p>
          Depending on where you live, you may have the right to access, correct, export or
          delete your personal data. You can delete everything yourself using the account
          deletion described above. For any other request, contact us.
        </p>
      </LegalSection>

      <LegalSection title="Changes">
        <p>
          If this policy changes in a way that materially affects how your data is handled, we
          will update the date at the top of this page and, where appropriate, notify you in
          the app.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about this policy or your data: <a href="mailto:contact@example.com">contact@example.com</a>
        </p>
      </LegalSection>
    </LegalPage>
  );
}
