import type { ReactNode } from "react";
import "./pageEdges.css";

export function PageEdges(): ReactNode {
  return (
    <>
      <i className="sc-page-edge sc-page-edge-left" data-n="edge.left" />
      <i className="sc-page-edge sc-page-edge-right" data-n="edge.right" />
    </>
  );
}
