import { redirect } from "next/navigation";
import { currentUser } from "@/lib/core/auth";
import { AuthForm } from "@/components/AuthForm";

export default async function Home({ searchParams }: { searchParams: Promise<{ invite?: string; email?: string }> }) {
  if (await currentUser()) redirect("/dashboard");
  // An invite link carries the person's email and code, so the form opens ready to create the account.
  const { invite, email } = await searchParams;
  const fromLink = typeof invite === "string" && typeof email === "string" ? { email: email.slice(0, 254), code: invite.slice(0, 40) } : undefined;
  return (
    <div className="grid items-center gap-12 py-6 md:grid-cols-[1.1fr_1fr]">
      <section>
        <p className="mb-3 inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-900">
          Private beta
        </p>
        <h1 className="text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
          The jobs that fit you, without the endless scrolling.
        </h1>
        <p className="mt-4 max-w-xl text-lg text-slate-600">
          LeoPad watches the career pages of 88 companies, scores every opening against your experience, and keeps a
          record of where you&apos;ve applied so you never send the same application twice.
        </p>
        <ul className="mt-8 space-y-3 text-slate-700">
          {[
            "Upload your resume and LeoPad picks out your skills.",
            "Filters out roles that won't sponsor a visa, if you need one.",
            "Tracks every application from saved to offer, and flags reposted roles.",
          ].map((item) => (
            <li key={item} className="flex gap-3">
              <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-100 text-xs text-emerald-700">
                ✓
              </span>
              {item}
            </li>
          ))}
        </ul>
      </section>
      <AuthForm invite={fromLink} />
    </div>
  );
}
