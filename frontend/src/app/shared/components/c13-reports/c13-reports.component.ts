import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed,
  effect, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, timer } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { filterMatchReports, groupMatchReports, monitorMatchReports, REPORT_MONITORING_HOURS,
  type MatchFixture, type Report, type ReportFilter } from './match-reports';

@Component({
  selector: 'app-c13-reports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  host: { class: 'block min-w-0' },
  templateUrl: './c13-reports.component.html',
})
export class C13ReportsComponent {
  private readonly api = inject(ApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly injector = inject(Injector);
  private readonly previewDialog = viewChild.required<ElementRef<HTMLDialogElement>>('previewDialog');
  readonly tournamentId = input.required<number>();
  private readonly refresh = signal(0);
  readonly preview = signal<{ report: Report; title: string; url: SafeResourceUrl } | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly query = linkedSignal({ source: this.tournamentId, computation: () => '' });
  readonly filter = linkedSignal<number, ReportFilter>({ source: this.tournamentId, computation: () => 'all' });
  readonly reports = signal<Report[]>([]);
  readonly fixtures = signal<MatchFixture[]>([]);
  readonly sourceAvailable = signal(true);
  readonly monitoringHours = REPORT_MONITORING_HOURS;
  readonly filterOptions: { id: ReportFilter; label: string }[] = [
    { id: 'all', label: 'Semua perlawanan' },
    { id: 'attention', label: 'Perlu perhatian' },
    { id: 'overdue', label: 'Lewat penghantaran' },
    { id: 'missingC12', label: 'Belum C12' },
    { id: 'missingC13', label: 'Belum C13' },
    { id: 'complete', label: 'Kedua-dua lengkap' },
    { id: 'sentC12', label: 'C12 dihantar' },
    { id: 'sentC13', label: 'C13 dihantar' },
  ];
  private readonly now = toSignal(timer(0, 60_000).pipe(map(() => Date.now() / 1000)), {
    initialValue: Date.now() / 1000,
  });
  private readonly groups = computed(() => groupMatchReports(this.reports(), this.fixtures()));
  readonly hasDocumentSource = computed(() => this.rows().some(row => row.match.document_source === 'connected'
    || row.c12.length || row.c13.length));
  readonly rows = computed(() => {
    const now = this.now();
    return this.groups().map(group => monitorMatchReports(group, now));
  });
  readonly summary = computed(() => [
    { id: 'all', label: 'Bilangan perlawanan', count: this.rows().length,
      tone: 'border-yellow-200 bg-yellow-50 text-yellow-950' },
    { id: 'sentC12', label: 'C12 dihantar', count: this.rows().filter(row => row.c12.length).length,
      tone: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
    { id: 'sentC13', label: 'C13 dihantar', count: this.rows().filter(row => row.c13.length).length,
      tone: 'border-blue-200 bg-blue-50 text-blue-900' },
    { id: 'attention', label: 'Perlu perhatian', count: this.rows().filter(row => row.attention).length,
      tone: 'border-amber-200 bg-amber-50 text-amber-950' },
  ] as const);
  readonly filtered = computed(() => filterMatchReports(this.rows(), this.query(), this.filter()));

  constructor() {
    effect(onCleanup => {
      const tournamentId = this.tournamentId();
      this.refresh();
      this.loading.set(true);
      this.error.set('');
      const request = this.api.get<{ data: {
        records: Report[]; c12Records: Report[]; matches: MatchFixture[]; document_source_available: boolean;
      } }>('jfa-c13.php', {
        view: 'admin', kejohanan_id: String(tournamentId),
      }).subscribe({
        next: ({ data }) => {
          this.reports.set([...data.records, ...data.c12Records]);
          this.fixtures.set(data.matches);
          this.sourceAvailable.set(data.document_source_available);
          if (!data.document_source_available) this.filter.set('all');
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Laporan perlawanan tidak dapat dimuatkan. Tekan Muat semula untuk mencuba lagi.');
          this.loading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  openPreview(report: Report): void {
    const form = report.form_type === 'MATCH_SUMMARY_C12' ? 'C12' : 'C13';
    this.preview.set({
      report,
      title: `Preview ${form} · ${report.home_name} lwn ${report.away_name}`,
      // Only this component's same-origin, authenticated PDF route is trusted.
      url: this.sanitizer.bypassSecurityTrustResourceUrl(this.pdf(report, 'preview')),
    });
    afterNextRender(() => {
      if (this.preview()) this.previewDialog().nativeElement.showModal();
    }, { injector: this.injector });
  }

  closePreview(): void {
    this.previewDialog().nativeElement.close();
    this.preview.set(null);
  }

  load(): void {
    this.refresh.update(value => value + 1);
  }

  selectFilter(value: string): void {
    const option = this.filterOptions.find(item => item.id === value);
    if (option) this.filter.set(option.id);
  }

  pdf(report: Report, mode: 'preview' | 'download'): string {
    const params = new URLSearchParams({ view: 'admin', match: report.match_id, mode });
    if (report.form_type === 'MATCH_SUMMARY_C12') {
      params.set('form', 'C12');
      params.set('document', report.id);
    } else params.set('record', report.id);
    return '/api/jfa-c13.php?' + params.toString();
  }
}
