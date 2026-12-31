export { OPERATOR, operatorIncomplete, legalPublishable } from "./legal/operator";

export type LegalDoc = "terms" | "acceptable-use" | "privacy";

export const LEGAL_DOCS: readonly LegalDoc[] = ["terms", "acceptable-use", "privacy"];

export type LegalLang = "en" | "ka";

export const LEGAL_LANGS: readonly LegalLang[] = ["en"];

export type LegalBlock =
  | { kind: "para"; text: string }
  | { kind: "list"; items: readonly string[] }
  | { kind: "ref"; text: string; doc: LegalDoc; label: string }
  | { kind: "contact"; text: string; email: string };

export interface LegalSection {
  id: string;
  heading: string;
  blocks: readonly LegalBlock[];
}

export interface LegalCredit {
  work: string;
  author: string;
  licence: "CC BY 4.0" | "CC0 1.0";
  workUrl: string;
  licenceUrl: string;
}

export interface LegalDocument {
  doc: LegalDoc;
  lang: LegalLang;
  effective: string;
  lead: string;
  sections: readonly LegalSection[];
  credits: readonly LegalCredit[];
}

export function parseLegalDoc(segments: readonly (string | undefined)[]): LegalDoc | null {
  const first = segments[0];
  if (first === undefined) return null;
  return LEGAL_DOCS.find((doc) => doc === first) ?? null;
}

export function isLegalPath(pathname: string): boolean {
  return parseLegalDoc(pathname.split("/").filter((part) => part.length > 0)) !== null;
}

export function legalPath(doc: LegalDoc): string {
  return `/${doc}`;
}

export function legalTitle(doc: LegalDoc): string {
  switch (doc) {
    case "terms":
      return "Terms of Use";
    case "acceptable-use":
      return "Acceptable Use Policy";
    case "privacy":
      return "Privacy Policy";
  }
}

export function legalUpLabel(signedIn: boolean): string {
  return signedIn ? "Back to your machines" : "Back to sign in";
}
