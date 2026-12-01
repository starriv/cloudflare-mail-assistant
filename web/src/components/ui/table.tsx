import { cn } from "cn";
import * as React from "react";

export type TableDensity = "compact" | "comfortable" | "spacious";

const DENSITY_CELL_PADDING: Record<TableDensity, string> = {
  compact: "py-2 px-3",
  comfortable: "py-3 px-3.5",
  spacious: "py-4 px-4",
};

const DENSITY_HEAD_PADDING: Record<TableDensity, string> = {
  compact: "py-2 px-3",
  comfortable: "py-2.5 px-3.5",
  spacious: "py-3 px-4",
};

const TableDensityContext = React.createContext<TableDensity>("comfortable");

export interface TableProps extends React.TableHTMLAttributes<HTMLTableElement> {
  density?: TableDensity;
  stickyHeader?: boolean;
  containerClassName?: string;
  regionLabel?: string;
}

export const Table = React.forwardRef<HTMLTableElement, TableProps>(function Table(
  {
    density = "comfortable",
    stickyHeader = false,
    containerClassName,
    regionLabel,
    className,
    ...props
  },
  ref,
) {
  return (
    <TableDensityContext.Provider value={density}>
      <div
        tabIndex={regionLabel ? 0 : undefined}
        role={regionLabel ? "region" : undefined}
        aria-label={regionLabel}
        className={cn(
          "w-full overflow-x-auto rounded-inner outline-none focus-visible:ring-2 focus-visible:ring-glaze-accent",
          stickyHeader && "max-h-[580px] overflow-y-auto",
          containerClassName,
        )}
      >
        <table
          ref={ref}
          data-density={density}
          className={cn(
            "w-full border-separate border-spacing-0 text-left text-[13.5px] text-glaze-ink tabular-nums",
            className,
          )}
          {...props}
        />
      </div>
    </TableDensityContext.Provider>
  );
});

export interface TableHeaderProps extends React.HTMLAttributes<HTMLTableSectionElement> {}

export const TableHeader = React.forwardRef<HTMLTableSectionElement, TableHeaderProps>(
  function TableHeader({ className, ...props }, ref) {
    return (
      <thead
        ref={ref}
        className={cn(
          "text-[12px] font-semibold text-glaze-muted [&_tr]:hover:bg-transparent",
          className,
        )}
        {...props}
      />
    );
  },
);

export interface TableBodyProps extends React.HTMLAttributes<HTMLTableSectionElement> {}

export const TableBody = React.forwardRef<HTMLTableSectionElement, TableBodyProps>(
  function TableBody({ className, ...props }, ref) {
    return (
      <tbody
        ref={ref}
        className={cn("[&_tr:not(:last-child)_td]:border-b [&_tr:not(:last-child)_td]:border-glaze-divider [&_tr:not(:last-child)_th]:border-b [&_tr:not(:last-child)_th]:border-glaze-divider", className)}
        {...props}
      />
    );
  },
);

export interface TableFooterProps extends React.HTMLAttributes<HTMLTableSectionElement> {}

export const TableFooter = React.forwardRef<HTMLTableSectionElement, TableFooterProps>(
  function TableFooter({ className, ...props }, ref) {
    return (
      <tfoot
        ref={ref}
        className={cn(
          "border-t border-glaze-line bg-glaze-soft/70 font-semibold text-glaze-ink [&_tr]:hover:bg-transparent",
          className,
        )}
        {...props}
      />
    );
  },
);

export interface TableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  selected?: boolean;
  interactive?: boolean;
}

export const TableRow = React.forwardRef<HTMLTableRowElement, TableRowProps>(function TableRow(
  { selected = false, interactive = false, className, ...props },
  ref,
) {
  return (
    <tr
      ref={ref}
      data-selected={selected ? "" : undefined}
      className={cn(
        "transition-colors duration-150 ease-[cubic-bezier(0.2,0,0,1)]",
        selected ? "bg-glaze-active-bg hover:bg-glaze-active-bg" : "hover:bg-glaze-soft/85",
        interactive && "cursor-pointer",
        className,
      )}
      {...props}
    />
  );
});

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "center" | "right";
  sticky?: boolean;
}

export const TableHead = React.forwardRef<HTMLTableCellElement, TableHeadProps>(function TableHead(
  { align = "left", sticky = false, className, ...props },
  ref,
) {
  const density = React.useContext(TableDensityContext);
  return (
    <th
      ref={ref}
      className={cn(
        "border-b border-glaze-divider font-semibold whitespace-nowrap text-glaze-muted select-none",
        DENSITY_HEAD_PADDING[density],
        align === "center" && "text-center",
        align === "right" && "text-right",
        sticky && "sticky top-0 z-10 bg-glaze-card",
        className,
      )}
      {...props}
    />
  );
});

export interface TableRowHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {}

export const TableRowHead = React.forwardRef<HTMLTableCellElement, TableRowHeadProps>(
  function TableRowHead({ className, ...props }, ref) {
    const density = React.useContext(TableDensityContext);
    return (
      <th
        ref={ref}
        scope="row"
        className={cn(
          "align-middle font-normal text-glaze-ink",
          DENSITY_CELL_PADDING[density],
          className,
        )}
        {...props}
      />
    );
  },
);

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "center" | "right";
}

export const TableCell = React.forwardRef<HTMLTableCellElement, TableCellProps>(function TableCell(
  { align = "left", className, ...props },
  ref,
) {
  const density = React.useContext(TableDensityContext);
  return (
    <td
      ref={ref}
      className={cn(
        "align-middle text-glaze-ink",
        DENSITY_CELL_PADDING[density],
        align === "center" && "text-center",
        align === "right" && "text-right",
        className,
      )}
      {...props}
    />
  );
});

export interface TableCaptionProps extends React.HTMLAttributes<HTMLTableCaptionElement> {}

export const TableCaption = React.forwardRef<HTMLTableCaptionElement, TableCaptionProps>(
  function TableCaption({ className, ...props }, ref) {
    return (
      <caption ref={ref} className={cn("mt-3 text-[12px] text-glaze-subtle", className)} {...props} />
    );
  },
);
