import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { map, timer } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { filterMatchReports, groupMatchReports, monitorMatchReports, REPORT_MONITORING_HOURS,
  type MatchFixture, type Report, type ReportFilter } from './match-reports';

@Component({
  selector: 'app-c13-reports',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe],
  templateUrl: './c13-reports.component.html',
})
export class C13ReportsComponent {
  private readonly api = inject(ApiService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly previewDialog = viewChild.required<ElementRef<HTMLDialogElement>>('previewDialog');
  readonly preview = signal<{ report: Report; title: string; url: SafeResourceUrl } | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly query = signal('');
  readonly filter = signal<ReportFilter>('all');
  readonly reports = signal<Report[]>([]);
  readonly fixtures = signal<MatchFixture[] | null>(null);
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
  private readonly groups = computed(() => groupMatchReports(this.reports(), this.fixtures() ?? []));
  readonly rows = computed(() => {
    const now = this.now();
    return this.groups().map(group => monitorMatchReports(group, now));
  });
  readonly summary = computed(() => [
    { id: 'all', label: 'Bilangan perlawanan', count: this.rows().length },
    { id: 'sentC12', label: 'C12 dihantar', count: this.rows().filter(row => row.c12.length).length },
    { id: 'sentC13', label: 'C13 dihantar', count: this.rows().filter(row => row.c13.length).length },
    { id: 'attention', label: 'Perlu perhatian', count: this.rows().filter(row => row.attention).length },
  ] as const);
  readonly filtered = computed(() => filterMatchReports(this.rows(), this.query(), this.filter()));

  constructor() { this.load(); }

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
    this.loading.set(true);
    this.error.set('');
    this.api.get<{ data: { records: Report[]; c12Records?: Report[]; matches?: MatchFixture[] } }>(
      'jfa-c13.php', { view: 'admin' },
    ).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: body => {
        this.reports.set([...body.data.records, ...(body.data.c12Records ?? [])]);
        this.fixtures.set(body.data.matches ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.error.set('Laporan perlawanan tidak dapat dimuatkan. Tekan Muat semula untuk mencuba lagi.');
        this.loading.set(false);
      },
    });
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
