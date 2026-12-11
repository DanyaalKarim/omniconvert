/**
 * Security & privacy — OC-UXD-001 §7.11, SRS FR-NAV-07. An editorial page (max 720 px) that
 * explains, in plain words, what happens to a file from upload to deletion.
 */
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Ban,
  Bot,
  Cpu,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  MapPin,
  ShieldAlert,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react';
import { ButtonLink } from '@/components/ui/Button';

export const metadata: Metadata = {
  title: 'Security & privacy',
  alternates: { canonical: '/security' },
  description:
    'How OmniConvert protects your files: encrypted transfer, automatic processing, private download links and deletion within 2 hours.',
};

const LIFECYCLE = [
  {
    Icon: Upload,
    title: 'Upload, encrypted',
    text: 'Your file travels to us over an encrypted HTTPS connection and is kept in private storage under a random name. It is never public, and its name never appears in a web address.',
  },
  {
    Icon: Cpu,
    title: 'Processed automatically',
    text: 'Software does the work in a private, temporary folder that is wiped when the task ends, whether it succeeds or fails. No person opens your documents.',
  },
  {
    Icon: Link2,
    title: 'Only you get the link',
    text: 'Downloads check that the request comes from the session or account that uploaded the file. Anyone else gets “not found”, as if it never existed.',
  },
  {
    Icon: Timer,
    title: 'Deleted within 2 hours',
    text: 'Uploads and results are deleted automatically 2 hours after the task. A check runs every few minutes, with a second sweep every hour as a safety net.',
  },
];

const NEVER = [
  { Icon: EyeOff, title: 'Never read', text: 'Your documents are handled by machines only.' },
  {
    Icon: Ban,
    title: 'Never sold',
    text: 'We do not sell or rent your files or data, and share them only with the services listed below that a tool needs.',
  },
  {
    Icon: Bot,
    title: 'Never used for AI training',
    text: 'Your files are not used to train any model, ours or anyone else’s — including by the AI and translation services below.',
  },
];

function Section({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="border-t border-line pt-12">
      <p className="type-overline text-ink-subtle">{eyebrow}</p>
      <h2 id={id} className="mt-2 type-h2 text-ink">
        {title}
      </h2>
      <div className="mt-6 space-y-4 text-lg leading-8 text-ink-muted">{children}</div>
    </section>
  );
}

export default function SecurityPage() {
  return (
    <>
      <header className="aurora grain -mt-15 px-4 pt-27 pb-16 md:-mt-18 md:pt-34 md:pb-20">
        <div className="mx-auto max-w-[720px] text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-success-bg text-success-fg shadow-e1">
            <Lock aria-hidden="true" size={26} strokeWidth={1.75} />
          </span>
          <p className="mt-6 type-overline text-success-fg">Security & privacy</p>
          <h1 className="mt-3 type-display text-ink">Your documents stay yours</h1>
          <p className="mx-auto mt-5 max-w-xl type-body-lg text-ink-muted">
            OmniConvert exists to change files, not to keep them. Here is exactly what happens to a
            file, from the moment you add it to the moment it is gone.
          </p>
        </div>
      </header>

      <article className="mx-auto max-w-[720px] space-y-14 px-4 pt-4 pb-24">
        {/* Lifecycle */}
        <section aria-labelledby="lifecycle-heading">
          <h2 id="lifecycle-heading" className="sr-only">
            The life of a file
          </h2>
          <ol className="relative space-y-8 before:absolute before:top-6 before:bottom-6 before:left-6 before:w-px before:bg-line">
            {LIFECYCLE.map(({ Icon, title, text }, index) => (
              <li key={title} className="relative flex gap-5">
                <span className="relative z-10 grid size-12 shrink-0 place-items-center rounded-full bg-surface text-link shadow-e2 ring-1 ring-line dark:bg-raised">
                  <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
                </span>
                <div className="pt-1">
                  <p className="type-caption font-semibold text-ink-subtle tabular">
                    Step {index + 1}
                  </p>
                  <h3 className="mt-0.5 type-h4 text-ink">{title}</h3>
                  <p className="mt-1.5 leading-7 text-ink-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Commitments */}
        <section aria-labelledby="never-heading">
          <h2 id="never-heading" className="type-h3 text-ink">
            Three things we will never do
          </h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-3">
            {NEVER.map(({ Icon, title, text }) => (
              <li
                key={title}
                className="rounded-lg bg-surface p-5 shadow-e1 ring-1 ring-line hairline-top dark:bg-raised"
              >
                <Icon aria-hidden="true" className="size-6 text-success-fg" strokeWidth={1.75} />
                <h3 className="mt-3 font-semibold text-ink">{title}</h3>
                <p className="mt-1 text-sm leading-6 text-ink-muted">{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <Section id="delete-now-heading" eyebrow="You are in control" title="“Delete now”">
          <p>
            You don’t have to wait 2 hours. On every result there is a{' '}
            <strong className="font-semibold text-ink">Delete now</strong> button. It removes the
            files you uploaded and the result from our servers straight away, and confirms when they
            are gone.
          </p>
          <p>
            With an account you can also delete any task from your{' '}
            <Link href="/dashboard" className="font-semibold text-link hover:underline">
              dashboard
            </Link>
            , or delete the whole account, history included, from{' '}
            <Link href="/account" className="font-semibold text-link hover:underline">
              account settings
            </Link>
            .
          </p>
        </Section>

        <Section id="kept-heading" eyebrow="What we keep" title="Only what the service needs">
          <ul className="space-y-3">
            <li className="flex gap-3">
              <Trash2 aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
              <span>
                <strong className="font-semibold text-ink">Your files:</strong> 2 hours at most.
              </span>
            </li>
            <li className="flex gap-3">
              <Timer aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
              <span>
                <strong className="font-semibold text-ink">Task history</strong> (tool, file names,
                status) for signed-in users: 30 days on Free, a year on Premium. Guests have no
                saved history.
              </span>
            </li>
            <li className="flex gap-3">
              <KeyRound aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
              <span>
                <strong className="font-semibold text-ink">Your account:</strong> email, optional
                name and appearance choice. Passwords are stored only as a strong one-way hash
                (bcrypt), never in readable form.
              </span>
            </li>
            <li className="flex gap-3">
              <EyeOff aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
              <span>
                <strong className="font-semibold text-ink">Guests:</strong> a temporary session
                cookie and a scrambled form of your network address for fair-use limits, never the
                address itself.
              </span>
            </li>
          </ul>
        </Section>

        <Section id="region-heading" eyebrow="Where" title="Where your files are processed">
          <p className="flex gap-3">
            <MapPin aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
            <span>
              Files are stored with an S3-compatible storage provider in data centres in the eastern
              United States, and processed on our own servers. Sign-in cookies are protected from
              scripts and sent only to OmniConvert.
            </span>
          </p>
        </Section>

        <Section
          id="outside-services-heading"
          eyebrow="Outside services"
          title="When a tool needs help"
        >
          <p>
            Two tools send the <strong className="text-ink">text</strong> of your PDF, not the file,
            to an outside service, for that one task only:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong className="text-ink">AI Summarizer</strong> — to the AI service that writes
              the summary.
            </li>
            <li>
              <strong className="text-ink">Translate PDF</strong> — to the translation service.
            </li>
          </ul>
          <p>
            We use these services only on terms that do not let them keep your text or train on it.
            Every other tool runs entirely on our own servers. Sign PDF adds your signature on our
            servers; the signature picture is never stored with your task history.
          </p>
        </Section>

        <Section id="report-heading" eyebrow="Responsible disclosure" title="Found a problem?">
          <p className="flex gap-3">
            <ShieldAlert aria-hidden="true" className="mt-1.5 size-5 shrink-0 text-ink-subtle" />
            <span>
              If you believe you have found a security weakness, please tell us privately before
              sharing it anywhere else, and give us reasonable time to fix it. We will not take
              action against good-faith research. A dedicated security contact address will be
              published here before public launch.
            </span>
          </p>
        </Section>

        <div className="rounded-xl bg-surface p-8 text-center shadow-e2 ring-1 ring-line dark:bg-raised">
          <h2 className="type-h3 text-ink">Ready when you are</h2>
          <p className="mt-2 text-ink-muted">No sign-up needed. Your files are gone in 2 hours.</p>
          <ButtonLink href="/#tools" variant="hero" className="mt-6">
            Choose a tool
          </ButtonLink>
        </div>
      </article>
    </>
  );
}
