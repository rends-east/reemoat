// Declares Vite's side-effect CSS imports (TS2882 otherwise); deliberately not vite/client, which the empty types list keeps out.
declare module "*.css";

// A stylesheet as text, for the one sheet installed at runtime: the side terminal's (Q3.757).
declare module "*.css?inline" {
  const css: string;
  export default css;
}
