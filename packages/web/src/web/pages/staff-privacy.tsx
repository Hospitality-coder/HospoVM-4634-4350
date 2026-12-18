import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { Card } from "@/components/ui/kit";

const CONTACT = "marlo@orientalteahouse.com.au";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 border-t border-line pt-5">
      <h2 className="font-display text-[25px] leading-tight font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

export default function StaffPrivacy() {
  const from = new URLSearchParams(useSearch()).get("from");
  const back = from === "account" ? { href: "/account", label: "My account" }
    : from === "login" ? { href: "/login", label: "Sign in" } : { href: "/", label: "Back to the app" };
  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-6 sm:px-8 sm:py-10">
      <Link href={back.href} className="mb-4 inline-flex items-center gap-2 rounded-lg px-2 py-2 text-[13px] font-medium text-ink hover:bg-paper-2">
        <ArrowLeft className="size-4" aria-hidden="true" /> {back.label}
      </Link>
      <Card className="space-y-5 p-5 text-[14px] leading-relaxed text-ink/85 sm:p-8">
        <header>
          <div className="eyebrow mb-2">Oriental Teahouse</div>
          <h1 className="font-display text-[38px] leading-none font-semibold text-ink sm:text-[46px]">Staff Privacy Notice</h1>
          <p className="mt-3">Oriental Teahouse uses this app to manage shifts, training, team communication and compliance. This notice explains how we use staff information in the app.</p>
        </header>
        <Section title="What we collect and why">
          <p>We use your name and work details to set up your account and manage venue access. The app may also hold roster and leave records, pay rates where recorded, work messages, training progress and compliance records. This information comes from you, managers or administrators, and your use of the app.</p>
        </Section>
        <Section title="RSA certificates">
          <p>If your role requires Responsible Service of Alcohol (RSA) training, we collect a copy of your current RSA Certificate of Completion and relevant details, such as the certificate number, issue date, refresher due date and verification status. We use these to verify your training and track when a refresher is due. If we cannot verify your RSA, you may not be assigned duties that require it. Upload only the required certificate, not separate ID documents.</p>
          <p>We keep current RSA evidence as needed to verify training and meet applicable licence obligations. Retention depends on why a record is needed and any legal requirements. The refresher cycle is not an automatic deletion date.</p>
        </Section>
        <Section title="How information is shared">
          <p>Information supports your work and the tasks of staff responsible for managing accounts, training and compliance. Service providers help host the app, store information and deliver features such as notifications. We may provide RSA evidence to liquor inspectors, Victoria Police or other authorised authorities where required.</p>
        </Section>
        <Section title="Cookies and browser storage">
          <p>Session cookies keep you signed in. Browser storage can remember settings or where you left off. If you turn on push notifications, the app registers your device or browser to receive alerts. You can turn alerts off or disconnect a device in <strong>My account</strong>.</p>
          <p>The app includes Runable analytics. If you view embedded content such as Google Drive files or videos, the provider may receive information about your visit and use its own cookies or sign-in session.</p>
        </Section>
        <Section title="Staff acceptable-use rules">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Use your own account, don’t share passwords or let others use your signed-in device, and sign out on shared devices.</li>
            <li>Use staff information only for work you’re authorised to do. Don’t share rosters, pay details or certificate files or links in group chats, personal email or public storage.</li>
            <li>Keep your details current. Upload only your own certificate if you’re submitting it as a staff member, and tell your manager when your training record needs updating.</li>
            <li>Report a lost device, unexpected access or information shown to the wrong person to your manager promptly.</li>
            <li>If you manage compliance records, access only what you need for your role. Keep required RSA evidence available for inspections and don’t keep extra copies on personal devices or in personal accounts.</li>
          </ol>
        </Section>
        <Section title="Access, corrections and complaints">
          <p>To ask for access to your information, request a correction or raise a privacy concern, email <a className="break-words font-medium text-ink underline underline-offset-4" href={`mailto:${CONTACT}`}>{CONTACT}</a>.</p>
        </Section>
      </Card>
    </main>
  );
}
