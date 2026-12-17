export function PhasePlaceholderPage(props: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8">
      <span className="rounded bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-300">
        Scheduled for {props.phase}
      </span>
      <h1 className="mt-3 text-2xl font-semibold text-white">{props.title}</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-400">{props.description}</p>
    </div>
  );
}
