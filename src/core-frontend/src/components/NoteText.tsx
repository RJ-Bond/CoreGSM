/** a line of «Что нового»: `code` between backticks (commands, files, settings) is shown as code, not with the backticks */
export default function NoteText({ text }: { text: string }) {
  const parts = text.split(/`([^`\n]+)`/);
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <code key={i} className="rounded bg-soft px-1 py-0.5 font-mono text-[0.9em] wrap-anywhere">{p}</code> : p))}
    </>
  );
}
