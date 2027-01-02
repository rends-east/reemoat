import { ProseTable, ProseTd, ProseTh, Tabs } from "@reemoat/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { delimitedRows, delimiterOf, ROWS_MOST } from "./delimited";
import { LANGUAGES, resolveLanguage } from "./fenceLanguage";
import { TEXT_MOST } from "./fileKind";
import { Markdown } from "./Markdown";

const COLOURED_MOST = 200_000;

export async function readText(url: string, size: number): Promise<string> {
  const response = await fetch(url, size > TEXT_MOST ? { headers: { range: `bytes=0-${TEXT_MOST - 1}` } } : {});
  if (!response.ok) throw new Error("The file could not be read. Try again.");
  const bytes = (await response.arrayBuffer()).slice(0, TEXT_MOST);
  const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  const coding = head[0] === 0xff && head[1] === 0xfe ? "utf-16le" : head[0] === 0xfe && head[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(coding).decode(bytes).replace(/\r\n?/g, "\n");
}

async function coloured(name: string, source: string): Promise<string | null> {
  const extension = /\.([\w+-]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";
  const language = resolveLanguage(extension);
  if (language === null || language === undefined || LANGUAGES[language] === undefined || source.length > COLOURED_MOST) return null;
  const [{ default: highlight }, found] = await Promise.all([import("highlight.js/lib/core"), LANGUAGES[language]!()]);
  highlight.registerLanguage(language, found.default as never);
  return highlight.highlight(source, { language, ignoreIllegals: true }).value;
}

function Source({ name, text }: { name: string; text: string }): ReactNode {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setHtml(null);
    coloured(name, text).then(
      (found) => live && setHtml(found),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [name, text]);
  const lines = text.replace(/\n$/, "").split("\n").length;
  return (
    <div className="fv-source">
      <pre aria-hidden="true" className="fv-numbers">{Array.from({ length: lines }, (_one, index) => index + 1).join("\n")}</pre>
      <pre className="fv-code">{html === null ? <code>{text}</code> : <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} />}</pre>
    </div>
  );
}

function Rows({ name, text }: { name: string; text: string }): ReactNode {
  const { rows, more } = useMemo(() => delimitedRows(text, delimiterOf(name, text)), [name, text]);
  const [head = [], ...body] = rows;
  const wide = rows.reduce((most, row) => Math.max(most, row.length), 0);
  const columns = Array.from({ length: wide }, (_one, index) => index);
  return (
    <div className="fv-table">
      <ProseTable>
        <thead>
          <tr>{columns.map((at) => <ProseTh key={at}>{head[at]}</ProseTh>)}</tr>
        </thead>
        <tbody>
          {body.map((row, index) => (
            <tr key={index}>{columns.map((at) => <ProseTd key={at}>{row[at]}</ProseTd>)}</tr>
          ))}
        </tbody>
      </ProseTable>
      {more > 0 && <p className="fv-more">Only the first {ROWS_MOST} rows are shown, {more} more are in Source.</p>}
    </div>
  );
}

export function TextView({ name, text, preview, cut }: { name: string; text: string; preview: "markdown" | "table" | null; cut: ReactNode }): ReactNode {
  const [way, setWay] = useState<"preview" | "source">("preview");
  return (
    <div className="fv-sheet">
      {preview !== null && (
        <div className="fv-ways">
          <Tabs bare label="How to show it" items={[{ value: "preview", label: "Preview" }, { value: "source", label: "Source" }]} value={way} onChange={(next) => setWay(next as "preview" | "source")} />
        </div>
      )}
      <div className="fv-scroll overflow-auto" tabIndex={0}>
        {preview !== null && way === "preview" ? (
          preview === "table" ? <Rows name={name} text={text} /> : (
          <div className="fv-page">
            <Markdown text={text} finished />
          </div>
          )
        ) : (
          <Source name={name} text={text} />
        )}
      </div>
      {cut}
    </div>
  );
}
