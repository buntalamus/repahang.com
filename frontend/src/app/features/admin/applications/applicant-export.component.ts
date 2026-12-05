import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { ToastService } from '../../../core/services/toast.service';
import type { ApplicantExportRow } from './applicant-workbook';

@Component({
  selector: 'app-applicant-export',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" (click)="download()" [disabled]="exporting() || !applicants().length"
      [attr.aria-busy]="exporting()"
      class="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
      {{ exporting() ? 'Menjana fail…' : 'Muat Turun Senarai Pemohon' }}
    </button>
  `,
})
export class ApplicantExportComponent {
  readonly applicants = input.required<readonly ApplicantExportRow[]>();
  readonly year = input.required<string>();
  readonly category = input.required<string>();
  readonly exporting = signal(false);
  private readonly toast = inject(ToastService);

  async download(): Promise<void> {
    if (this.exporting() || !this.applicants().length) return;
    const rows = this.applicants();
    const year = this.year();
    const category = this.category();
    this.exporting.set(true);
    try {
      const { buildApplicantWorkbook } = await import('./applicant-workbook');
      const workbook = buildApplicantWorkbook(rows, year, category);
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([Uint8Array.from(new Uint8Array(buffer))], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Senarai_Pemohon_${category.replaceAll(' ', '_')}_${year}.xlsx`;
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      this.toast.success(`Senarai ${rows.length} permohonan dimuat turun.`);
    } catch {
      this.toast.error('Senarai pemohon tidak dapat dijana. Sila cuba semula.');
    } finally {
      this.exporting.set(false);
    }
  }
}
