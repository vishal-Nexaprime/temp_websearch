import type { ReactNode } from "react";

// turns **bold** and links into real formatting
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|https?:\/\/\S+)/).map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={i} className="font-semibold text-slate-900">{p.slice(2, -2)}</strong>;
    if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-700 underline">{p}</a>;
    return p.replace(/\*\*|`/g, "");
  });

export default function ReportView({ markdown }: { markdown: string }) {
  return (
    <article className="break-words rounded-2xl border border-slate-200 bg-white p-6 text-[15px] leading-7 text-slate-700 shadow-sm sm:p-10">
      {markdown.split("\n").map((line, i) => {
        const l = line.trim();
        const h = l.match(/^(#{1,4})\s+(.*)/);
        const item = l.match(/^([-*•]|\d+\.)\s+(.*)/);
        if (!l || /^[-*_]{3,}$/.test(l)) return null;
        if (h) {
          const text = inline(h[2]);
          if (h[1].length === 1) return <h1 key={i} className="border-b-2 border-indigo-600 pb-3 text-2xl font-bold text-slate-900">{text}</h1>;
          if (h[1].length === 2) return <h2 key={i} className="mb-2 mt-8 border-b border-slate-200 pb-1 text-xl font-bold text-slate-900">{text}</h2>;
          return <h3 key={i} className="mb-1 mt-4 text-base font-semibold text-slate-900">{text}</h3>;
        }
        if (item)
          return (
            <div key={i} className="ml-2 mt-1 flex gap-2">
              <span className="shrink-0 text-indigo-600">{/\d/.test(item[1]) ? item[1] : "•"}</span>
              <p className="min-w-0">{inline(item[2])}</p>
            </div>
          );
        return <p key={i} className="mt-3">{inline(l)}</p>;
      })}
    </article>
  );
}