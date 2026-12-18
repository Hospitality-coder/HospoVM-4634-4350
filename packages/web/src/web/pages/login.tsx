import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { ArrowRight, Lock } from "lucide-react";
import { signIn } from "@/lib/auth";
import { orpc } from "@/lib/api";
import { Button, Field, Input } from "@/components/ui/kit";

export default function Login() {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await signIn(name, password);
      if (window.location.pathname === "/login") window.history.replaceState(null, "", "/");
      await qc.resetQueries({ queryKey: orpc.me.key() });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Sign in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="ink-panel relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <svg className="pointer-events-none absolute -right-24 -bottom-24 size-[520px] opacity-[0.08]" viewBox="0 0 200 200" fill="none">
          {[90, 74, 58, 42, 26].map((r) => (
            <circle key={r} cx="100" cy="100" r={r} stroke="#B8924A" strokeWidth="0.6" />
          ))}
        </svg>
        <img src="/images/ot-logo.png" alt="Oriental Teahouse" className="h-11 w-auto self-start" />
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
          <div className="mb-4 flex items-center gap-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-[.2em] text-gold">Group Management</span>
            <span className="h-px w-10 bg-gold" />
          </div>
          <h1 className="font-display max-w-md text-[56px] leading-[1] font-semibold text-[#f6efe4]">
            Three venues.
            <br />
            One quiet command.
          </h1>
          <p className="mt-5 max-w-sm text-[14px] leading-relaxed text-[#c9bcaa]">
            Rosters, stock, training and the numbers that matter across South Yarra, CBD and David's — in one place.
          </p>
        </motion.div>
        <div className="flex items-center gap-6">
          <img src="/images/ot-emblem.png" alt="" className="h-9 w-auto opacity-90" />
          <span className="h-8 w-px bg-white/15" />
          <img src="/images/davids-logo.png" alt="David's" className="h-10 w-auto opacity-90" />
        </div>
      </div>

      <div className="paper-texture flex items-center justify-center px-6 py-12">
        <motion.form
          onSubmit={submit}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: 0.1 }}
          className="w-full max-w-sm"
        >
          <div className="mb-8 rounded-[12px] bg-ink p-4 lg:hidden">
            <img src="/images/ot-logo.png" alt="Oriental Teahouse" className="h-8 w-auto" />
          </div>
          <div className="eyebrow mb-2">Staff sign in</div>
          <h2 className="font-display text-[38px] leading-tight font-semibold">Welcome back</h2>
          <p className="mt-1 text-[13px] text-mute">Accounts are created by your administrator.</p>
          <div className="mt-8 space-y-4">
            <Field label="Full legal name" hint="First and last name, exactly as on your employment paperwork.">
              <Input type="text" autoComplete="username" autoCapitalize="words" spellCheck={false} required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Grace Liu" className="h-11" />
            </Field>
            <Field label="Password">
              <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
            </Field>
            {err && <div className="rounded-[10px] bg-cinnabar-soft px-3 py-2 text-[12.5px] text-cinnabar">{err}</div>}
            <Button type="submit" size="lg" className="w-full" loading={busy} icon={!busy && <ArrowRight className="size-4" />}>
              Sign in
            </Button>
          </div>
          <p className="mt-8 flex items-center gap-2 text-[11.5px] text-mute">
            <Lock className="size-3.5" /> Forgotten your password? Ask your manager or admin to reset it.
          </p>
          <Link href="/staff-privacy?from=login" className="mt-3 inline-block text-[12px] font-medium text-ink underline underline-offset-4">Staff Privacy Notice</Link>
        </motion.form>
      </div>
    </div>
  );
}
