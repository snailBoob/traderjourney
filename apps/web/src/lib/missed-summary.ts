export function missedSummary(
  rangeFilteredRows: {
    outcome: string | null;
    ruleReview: { assessed: number; followed: number };
  }[],
) {
  const total = rangeFilteredRows.length;
  const back = rangeFilteredRows.filter((row) => row.outcome === "back_to_entry").length;
  const extended = rangeFilteredRows.filter((row) => row.outcome === "extended_to_2r").length;
  const assessedRows = rangeFilteredRows.filter((row) => row.ruleReview.assessed > 0);
  const averageRulesFollowed = assessedRows.length
    ? Math.round(
        assessedRows.reduce(
          (sum, row) => sum + Math.round((row.ruleReview.followed / row.ruleReview.assessed) * 100),
          0,
        ) / assessedRows.length,
      )
    : null;
  return {
    total,
    backPercent: total ? Math.round((back / total) * 100) : 0,
    extendedPercent: total ? Math.round((extended / total) * 100) : 0,
    rulesFollowedPercent: averageRulesFollowed,
  };
}
