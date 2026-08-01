import { LegalPage, LegalSection } from '../components/LegalPage';

const LAST_UPDATED = 'July 25, 2026';

export function Terms() {
  return (
    <LegalPage title="Terms of Service" lastUpdated={LAST_UPDATED}>
      <LegalSection title="Agreement">
        <p>
          By creating an account or using Focus, you agree to these terms. If you do not agree,
          please don't use the service.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <p>
          You are responsible for keeping your login credentials secure and for the activity
          that happens under your account. You must be at least 13 years old to use Focus. Give
          us accurate information when signing up.
        </p>
      </LegalSection>

      <LegalSection title="Your content">
        <p>
          Everything you record and write in Focus stays yours. You grant us only the permission
          needed to operate the service — to store your content, transcribe your recordings, and
          process your text through the AI providers described in our{' '}
          <a href="/privacy">Privacy Policy</a>, so the app can clean up transcripts, detect
          completed steps, and generate summaries.
        </p>
        <p>
          You are responsible for what you record. Don't use Focus to store content that is
          unlawful, or that you don't have the right to record — including recordings of other
          people made without the consent their jurisdiction requires.
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>You agree not to:</p>
        <ul>
          <li>Attempt to access another user's account or data.</li>
          <li>
            Probe, scan, or otherwise attempt to breach the security of the service, or bypass
            usage limits.
          </li>
          <li>
            Automate or script use of the service in a way that places an unreasonable load on
            it, or resell access to it.
          </li>
          <li>Use the service to break the law.</li>
        </ul>
        <p>
          We apply rate limits to the transcription and AI features to keep the service
          available and affordable for everyone.
        </p>
      </LegalSection>

      <LegalSection title="AI-generated output">
        <p>
          Focus uses automated speech recognition and language models. Transcripts, suggested
          sub-steps, completion detection and summaries can be inaccurate or incomplete. Treat
          them as a helpful draft rather than a system of record, and review anything you rely
          on.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          We aim to keep Focus running, but we don't guarantee uninterrupted or error-free
          service. We may change, suspend, or discontinue features. If we discontinue the
          service entirely, we'll give reasonable notice so you can export or delete your data.
        </p>
      </LegalSection>

      <LegalSection title="Ending your use">
        <p>
          You can stop using Focus and delete your account at any time from Settings. We may
          suspend or terminate an account that violates these terms or that we're required to
          act on by law. Deleting your account permanently removes your data as described in
          the <a href="/privacy">Privacy Policy</a>.
        </p>
      </LegalSection>

      <LegalSection title="Disclaimers and liability">
        <p>
          Focus is provided “as is,” without warranties of any kind, to the fullest extent
          permitted by law. To the extent permitted by law, we are not liable for indirect,
          incidental, or consequential damages, or for lost data or lost profits arising from
          your use of the service.
        </p>
        <p>
          Nothing in these terms limits rights that cannot be limited under the law that applies
          to you.
        </p>
      </LegalSection>

      <LegalSection title="Changes to these terms">
        <p>
          We may update these terms. If a change is material, we'll update the date at the top
          of this page and, where appropriate, notify you in the app. Continuing to use Focus
          after a change means you accept the updated terms.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these terms: <a href="mailto:contact@example.com">contact@example.com</a>
        </p>
      </LegalSection>
    </LegalPage>
  );
}
