export interface MatchFixture {
  match_id: string;
  match_number: string;
  scheduled_start: number | null;
  tournament_name: string;
  home_name: string | null;
  away_name: string | null;
  venue_name?: string | null;
  status?: string;
  finished?: 0 | 1;
  c12_ready_at?: number | null;
  c13_ready_at?: number | null;
  document_source?: 'connected' | 'unlinked' | 'unavailable';
}

export interface Report extends MatchFixture {
  id: string;
  recorded_at: number;
  referee_name?: string;
  form_type?: string;
  revision?: number;
  amendment_number?: number;
}

export interface MatchReports {
  match: MatchFixture;
  c12: Report[];
  c13: Report[];
}

export type ReportFilter = 'all' | 'attention' | 'overdue' | 'missingC12' | 'missingC13' | 'complete' | 'sentC12' | 'sentC13';

export const REPORT_MONITORING_HOURS = 24;
const day = 24 * 60 * 60;
const graceSeconds = REPORT_MONITORING_HOURS * 60 * 60;

export function groupMatchReports(reports: Report[], fixtures: MatchFixture[]): MatchReports[] {
  const groups = new Map<string, MatchReports>(
    fixtures.map(match => [match.match_id, { match, c12: [], c13: [] }]),
  );
  for (const report of [...reports].sort((a, b) => b.recorded_at - a.recorded_at)) {
    let group = groups.get(report.match_id);
    if (!group) {
      group = { match: report, c12: [], c13: [] };
      groups.set(report.match_id, group);
    }
    const documents = report.form_type === 'MATCH_SUMMARY_C12' ? group.c12 : group.c13;
    if (!documents.some(document => document.id === report.id)) documents.push(report);
    if (!group.match.venue_name && report.venue_name) group.match = { ...group.match, venue_name: report.venue_name };
  }
  return [...groups.values()];
}

export function monitorMatchReports(group: MatchReports, now: number) {
  const { match, c12, c13 } = group;
  const excluded = ['DIBATALKAN', 'DITUNDA', 'WALKOVER'].includes(match.status ?? '');
  const finished = !excluded && match.finished === 1;
  const c12Late = finished && !c12.length && match.c12_ready_at
    ? Math.max(0, now - match.c12_ready_at - graceSeconds) : 0;
  const c13Late = finished && !c13.length && match.c13_ready_at
    ? Math.max(0, now - match.c13_ready_at - graceSeconds) : 0;
  const matchLabel = match.status === 'DIBATALKAN' ? 'Dibatalkan'
    : match.status === 'DITUNDA' ? 'Ditangguhkan'
    : match.status === 'WALKOVER' ? 'Walkover'
    : match.document_source === 'unlinked' ? 'Tiada sumber C12/C13'
    : match.document_source === 'unavailable' ? 'Semakan dokumen tergendala'
    : match.finished === 0 ? 'Perlawanan belum tamat' : 'Belum tersedia';
  return {
    ...group, attention: finished && (!c12.length || !c13.length), late: Math.max(c12Late, c13Late),
    c12Late: overdueLabel(c12Late), c13Late: overdueLabel(c13Late),
    c12Label: finished ? (match.c12_ready_at ? 'Belum dihantar' : 'Menunggu keputusan rasmi') : matchLabel,
    c13Label: finished ? (match.c13_ready_at ? 'Belum dihantar' : 'Menunggu pengesahan tamat') : matchLabel,
  };
}

function overdueLabel(seconds: number): string {
  if (seconds <= 0) return '';
  const days = Math.floor(seconds / day);
  return days ? `Lewat ${days} hari` : 'Lewat kurang 1 hari';
}

export function filterMatchReports(rows: ReturnType<typeof monitorMatchReports>[], query: string, filter: ReportFilter) {
  const search = query.trim().toLocaleLowerCase('ms');
  return rows.filter(group => {
    const included = {
      all: true, attention: group.attention, overdue: group.late > 0,
      missingC12: group.attention && !group.c12.length,
      missingC13: group.attention && !group.c13.length,
      complete: !!(group.c12.length && group.c13.length),
      sentC12: !!group.c12.length, sentC13: !!group.c13.length,
    }[filter];
    if (!included) return false;
    const report = group.match;
    return [report.tournament_name, report.match_number, report.home_name, report.away_name,
      report.venue_name, ...group.c13.map(document => document.referee_name),
      group.c12.length ? 'C12' : '', group.c13.length ? 'C13' : '']
      .join(' ').toLocaleLowerCase('ms').includes(search);
  }).sort((a, b) => b.late - a.late
    || Number(b.attention) - Number(a.attention)
    || (b.match.scheduled_start ?? 0) - (a.match.scheduled_start ?? 0)
    || a.match.match_number.localeCompare(b.match.match_number, 'ms', { numeric: true }));
}
