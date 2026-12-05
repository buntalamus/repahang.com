import { AsyncPipe, CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';

type PaymentBasis = 'session' | 'payment';
interface PaymentTotals {
  fees_sen: number;
  received_sen: number;
  confirmed: number;
  receipts_unreviewed: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  pengadil_berdaftar: 'Pengadil Berdaftar',
  penilai_berdaftar: 'Penilai Pengadil Berdaftar',
  pegawai_pembangunan: 'Permohonan PP',
  kelas3_fam: 'Kelas III FAM',
  ujian_kelas1_fam: 'Ujian Kelas I FAM',
  ujian_kecergasan: 'Ujian Kecergasan (Rekod Lama)',
  pengadil_futsal: 'Pengadil Futsal',
  lain_lain: 'Lain-lain',
};

@Component({
  selector: 'app-payment-summary',
  imports: [AsyncPipe, CurrencyPipe, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mb-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="payment-summary-title">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <h2 id="payment-summary-title" class="text-lg font-semibold text-slate-900">Ringkasan Bayaran {{ year() }}</h2>
        <label class="text-sm font-medium text-slate-700">
          Kira mengikut
          <select [ngModel]="basis()" (ngModelChange)="basis.set($event)"
            class="ml-2 rounded-md border border-slate-400 bg-white px-3 py-2">
            <option value="session">Sesi permohonan</option>
            <option value="payment">Tahun bayaran</option>
          </select>
        </label>
      </div>
      @if (state$ | async; as state) {
        @if (state.kind === 'loading') {
          <p class="mt-3 text-sm text-slate-700" role="status">Memuatkan ringkasan bayaran…</p>
        } @else if (state.kind === 'error') {
          <p class="mt-3 text-sm text-red-700" role="alert">{{ state.message }}</p>
          <button type="button" class="mt-2 text-sm font-semibold text-blue-800 underline" (click)="retry.update(n => n + 1)">Cuba Semula</button>
        } @else {
          <p class="mt-2 text-sm text-slate-700">Jumlah bayaran disahkan
            <strong class="ml-1 text-lg text-emerald-800">{{ state.total / 100 | currency:'MYR':'RM ' }}</strong>
          </p>
          @if (state.rows.length) {
            <div class="mt-3 overflow-x-auto" role="region" aria-label="Jadual ringkasan bayaran" tabindex="0">
              <table class="w-full min-w-max text-sm">
                <thead class="border-b border-slate-200 text-slate-700">
                  <tr>
                    <th class="px-3 py-2 text-left" scope="col">Jenis Permohonan</th>
                    @if (state.basis === 'session') {
                      <th class="px-3 py-2 text-right" scope="col">Yuran Direkodkan</th>
                      <th class="px-3 py-2 text-right" scope="col">Resit Belum Disemak</th>
                    }
                    <th class="px-3 py-2 text-right" scope="col">Bil. Disahkan</th>
                    <th class="px-3 py-2 text-right" scope="col">Bayaran Disahkan</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  @for (row of state.rows; track row.category) {
                    <tr>
                      <th class="px-3 py-2 text-left font-medium text-slate-800" scope="row">{{ row.label }}</th>
                      @if (state.basis === 'session') {
                        <td class="px-3 py-2 text-right">{{ row.fees_sen / 100 | currency:'MYR':'RM ' }}</td>
                        <td class="px-3 py-2 text-right">{{ row.receipts_unreviewed }}</td>
                      }
                      <td class="px-3 py-2 text-right">{{ row.confirmed }}</td>
                      <td class="px-3 py-2 text-right font-semibold">{{ row.received_sen / 100 | currency:'MYR':'RM ' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="mt-2 text-sm text-slate-600">Tiada rekod untuk tahun dan asas kiraan ini.</p>
          }
        }
      }
    </section>
  `,
})
export class PaymentSummaryComponent {
  readonly year = input.required<string>();
  readonly refresh = input(0);
  readonly basis = signal<PaymentBasis>('session');
  readonly retry = signal(0);
  private readonly api = inject(ApiService);
  private readonly query = computed(() => ({
    year: this.year(), basis: this.basis(), refresh: this.refresh(), retry: this.retry(),
  }));
  readonly state$ = toObservable(this.query).pipe(
    switchMap(({ year, basis }) => this.api.get<{ data: { byCategory: Record<string, PaymentTotals> } }>(
      'admin-application-payments.php', { year, basis },
    ).pipe(
      map(({ data }) => {
        const rows = Object.entries(data.byCategory)
          .map(([category, totals]) => ({ category, label: CATEGORY_LABELS[category] ?? category, ...totals }))
          .sort((first, second) => first.label.localeCompare(second.label, 'ms'));
        return { kind: 'ready' as const, basis, rows, total: rows.reduce((sum, row) => sum + row.received_sen, 0) };
      }),
      startWith({ kind: 'loading' as const }),
      catchError(() => of({ kind: 'error' as const, message: 'Ringkasan bayaran tidak dapat dimuatkan.' })),
    )),
  );
}
