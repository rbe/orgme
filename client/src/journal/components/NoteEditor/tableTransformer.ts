/**
 * GFM (GitHub-Flavored Markdown) table transformer for Lexical.
 *
 * Supports bidirectional conversion between Lexical TableNode and GFM pipe tables:
 *
 *   | Col A | Col B |
 *   | ----- | ----- |
 *   | cell  | cell  |
 */

import type { MultilineElementTransformer } from "@lexical/markdown";
import {
  $createTableNode,
  $createTableRowNode,
  $createTableCellNode,
  $isTableNode,
  $isTableRowNode,
  $isTableCellNode,
  TableCellHeaderStates,
  TableNode,
  TableRowNode,
  TableCellNode,
} from "@lexical/table";
import {
  $createParagraphNode,
  $createTextNode,
  ElementNode,
  LexicalNode,
} from "lexical";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Parse a GFM table row into trimmed cell strings. */
function parseCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\||\|$/g, "") // strip leading/trailing pipe
    .split("|")
    .map((c) => c.trim());
}

/** True for separator rows like `| --- | :---: | ---: |` */
function isSeparatorRow(row: string): boolean {
  return /^\|?[\s:|-]+\|$/.test(row.trim());
}

/** True for any line that looks like part of a GFM table. */
function isTableLine(line: string): boolean {
  return /^\|/.test(line.trim());
}

/** Build a Lexical table from an array of GFM lines, appending to rootNode. */
function createTableFromLines(lines: string[], rootNode: ElementNode): boolean {
  // Need at least: header row + separator row
  if (lines.length < 2) return false;
  if (!isSeparatorRow(lines[1])) return false;

  const tableNode = $createTableNode();
  const dataRows = lines.filter((_, i) => i !== 1); // drop separator

  dataRows.forEach((line, rowIndex) => {
    const cells = parseCells(line);
    const rowNode = $createTableRowNode();
    const isHeader = rowIndex === 0;

    cells.forEach((cellText) => {
      const cellNode = $createTableCellNode(
        isHeader ? TableCellHeaderStates.ROW : TableCellHeaderStates.NO_STATUS,
      );
      const para = $createParagraphNode();
      para.append($createTextNode(cellText));
      cellNode.append(para);
      rowNode.append(cellNode);
    });

    tableNode.append(rowNode);
  });

  rootNode.append(tableNode);
  return true;
}

// ── Transformer ───────────────────────────────────────────────────────────────

export const GFM_TABLE: MultilineElementTransformer = {
  dependencies: [TableNode, TableRowNode, TableCellNode],

  // ── Export: TableNode → GFM markdown ──────────────────────────────────────
  export: (node: LexicalNode): string | null => {
    if (!$isTableNode(node)) return null;

    const rows = node.getChildren();
    if (!rows.length) return null;

    const lines: string[] = [];
    let isFirst = true;

    for (const row of rows) {
      if (!$isTableRowNode(row)) continue;
      const cells = row.getChildren();
      const cellTexts = cells.map((cell) => {
        if (!$isTableCellNode(cell)) return "";
        return cell.getTextContent().trim().replace(/\|/g, "\\|");
      });
      lines.push(`| ${cellTexts.join(" | ")} |`);
      if (isFirst) {
        lines.push(`| ${cells.map(() => "---").join(" | ")} |`);
        isFirst = false;
      }
    }

    return lines.join("\n");
  },

  // ── Import: GFM markdown → TableNode ──────────────────────────────────────
  // Use handleImportAfterStartMatch to collect all consecutive table lines.
  handleImportAfterStartMatch: ({ lines, rootNode, startLineIndex }) => {
    // Collect all consecutive pipe-table lines
    const tableLines: string[] = [];
    let i = startLineIndex;
    while (i < lines.length && isTableLine(lines[i])) {
      tableLines.push(lines[i]);
      i++;
    }

    // Must have at least header + separator to be a valid GFM table
    if (tableLines.length < 2 || !isSeparatorRow(tableLines[1])) {
      return null; // Not a table — try next transformer
    }

    const ok = createTableFromLines(tableLines, rootNode as ElementNode);
    if (!ok) return null;

    return [true, i - 1]; // consumed lines [startLineIndex … i-1]
  },

  // regExpStart must match the first line of a table row
  regExpStart: /^\|.+\|/,

  // replace is called only by the default handling path (not our handleImportAfterStartMatch)
  replace: () => {
    // Intentionally unused — handleImportAfterStartMatch handles import
  },

  type: "multiline-element",
};
