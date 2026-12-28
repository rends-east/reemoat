import { StrictMode, useState, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Checkbox, Inline, Text, watchBar } from "@reemoat/ui";
import "../index.css";

type Family = { default: ComponentType; title?: string };

// One file a family beside this one: `export default` draws it, `export const title` names it. Nobody edits a list.
const found = (import.meta as unknown as { glob: (pattern: string, options: { eager: true }) => Record<string, Family> }).glob("./*.tsx", { eager: true });
const families = Object.entries(found)
  .filter(([path]) => !path.endsWith("/main.tsx"))
  .sort(([a], [b]) => (a.endsWith("/Form.tsx") ? -1 : b.endsWith("/Form.tsx") ? 1 : a.endsWith("/Rules.tsx") ? -1 : b.endsWith("/Rules.tsx") ? 1 : a.localeCompare(b)))
  .map(([path, one]) => ({ id: path.replace(/^\.\/|\.tsx$/g, ""), title: one.title ?? path.replace(/^\.\/|\.tsx$/g, ""), Body: one.default }));

function Page(): ReactNode {
  const [dark, setDark] = useState(document.documentElement.dataset["theme"] === "dark");
  const [phone, setPhone] = useState(false);
  document.documentElement.dataset["theme"] = dark ? "dark" : "light";
  return (
    <div className="min-h-dvh bg-page text-fg">
      <header className="sticky top-0 z-30 flex flex-nowrap items-center gap-x-4 border-b border-edge bg-surface px-4 text-sm">
        <Text weight={600}>Kit</Text>
        <div className="shrink-0 whitespace-nowrap"><Inline gap="xs" controls="sm">
          <Checkbox label="Dark" checked={dark} onChange={setDark} />
          <Checkbox label="390px" checked={phone} onChange={setPhone} />
        </Inline></div>
        <nav className="flex min-w-0 flex-1 flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap text-muted">{families.map((one) => <a key={one.id} href={`#${one.id}`} className="py-2 hover:text-fg">{one.title}</a>)}</nav>
      </header>
      <main style={phone ? { width: 390 } : undefined} className="mx-auto flex max-w-7xl flex-col gap-10 p-4">
        {families.length === 0 && <p>No family yet.</p>}
        {families.map(({ id, title, Body }) => (
          <section key={id} id={id} className="flex flex-col gap-4">
            <div className="flex min-h-9 items-center border-b border-edge"><Text as="h2" role="title">{title}</Text></div>
            <Body />
          </section>
        ))}
      </main>
    </div>
  );
}

const root = document.getElementById("root");
if (root === null) throw new Error("no #root");
watchBar();
createRoot(root).render(<StrictMode><Page /></StrictMode>);
