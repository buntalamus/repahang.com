/** Match identity shared by recorded-match lists and statistics. */
export function identifiedMatchKeySql(match: string, appointment: string): string {
  return `CASE
    WHEN NULLIF(${match}.match_group_id,'') IS NOT NULL THEN 'g:' || ${match}.match_group_id
    WHEN ${appointment}.jadual_id IS NOT NULL THEN 'j:' || ${appointment}.jadual_id
  END`;
}
