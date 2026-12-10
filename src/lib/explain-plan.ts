export interface PostgresPlanSummary {
  topNodeType: string;
  scanNodes: string[];
  indexNames: string[];
  executionTimeMs: number;
  planningTimeMs: number;
  sharedHitBlocks: number;
  sharedReadBlocks: number;
}

function walkPlan(
  node: Record<string, unknown> | undefined,
  scans: string[],
  indexes: string[],
) {
  if (!node) return;
  const nodeType = String(node["Node Type"] ?? "");
  if (
    nodeType.includes("Scan") ||
    nodeType.includes("Index") ||
    nodeType === "Sort"
  ) {
    scans.push(nodeType);
  }
  if (node["Index Name"]) {
    indexes.push(String(node["Index Name"]));
  }
  if (Array.isArray(node.Plans)) {
    for (const child of node.Plans) {
      if (child && typeof child === "object") {
        walkPlan(child as Record<string, unknown>, scans, indexes);
      }
    }
  }
}

export function extractPostgresPlanSummary(rawExplainResult: unknown): PostgresPlanSummary {
  const root = Array.isArray(rawExplainResult)
    ? (rawExplainResult[0] as Record<string, unknown> | undefined)
    : undefined;
  const plan = (root?.Plan as Record<string, unknown> | undefined) ?? {};

  const scanNodes: string[] = [];
  const indexNames: string[] = [];
  walkPlan(plan, scanNodes, indexNames);

  return {
    topNodeType: String(plan["Node Type"] ?? "Unknown"),
    scanNodes: Array.from(new Set(scanNodes)),
    indexNames: Array.from(new Set(indexNames)),
    executionTimeMs: Number(root?.["Execution Time"] ?? 0),
    planningTimeMs: Number(root?.["Planning Time"] ?? 0),
    sharedHitBlocks: Number(plan["Shared Hit Blocks"] ?? 0),
    sharedReadBlocks: Number(plan["Shared Read Blocks"] ?? 0),
  };
}
