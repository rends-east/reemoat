import type { MouseEvent, ReactNode } from "react";
import { Table as UiTable, type Column, type TableGroup } from "@reemoat/ui";
import type { MenuItem } from "./menuModel";
import { RowActions } from "./RowActions";

export type { Column, TableGroup };

export function Table<Row>({
  actions,
  rowName,
  ...rest
}: {
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  onOpen?: (row: Row) => void;
  href?: (row: Row) => string | null;
  groups?: readonly TableGroup[];
  groupOf?: (row: Row) => string;
  actions?: (row: Row) => MenuItem[];
  onRowMenu?: (row: Row, event: MouseEvent) => void;
  headless?: boolean;
  lead?: (row: Row) => ReactNode;
  current?: (row: Row) => boolean;
  rowName?: (row: Row) => string;
  empty?: ReactNode;
  bare?: boolean | "inset";
}): ReactNode {
  return (
    <UiTable
      {...rest}
      {...(actions !== undefined && {
        menu: (row: Row) => (actions(row).length === 0 ? null : <RowActions label={rowName === undefined ? "More actions" : `Actions for ${rowName(row)}`} items={() => actions(row)} />),
      })}
    />
  );
}
