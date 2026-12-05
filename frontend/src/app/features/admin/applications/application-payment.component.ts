import { CurrencyPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, inject, input, output, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';

export interface ApplicationPaymentReview {
  payment_review_id: number | null;
  payment_received_sen: number | null;
  payment_paid_on: string | null;
  payment_reviewed_at: string | null;
}

interface ApplicationPayment extends ApplicationPaymentReview {
  id: number;
  nama_penuh: string;
  payment_amount: string | number | null;
  url_resit: string | null;
}

@Component({
  selector: 'app-application-payment',
  imports: [CurrencyPipe, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let app = application();
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      @if (app.payment_amount != null) {
        <span class="text-slate-700">Yuran {{ app.payment_amount | currency:'MYR':'RM ' }}</span>
      }
      @if (app.payment_received_sen != null) {
        <span class="font-semibold text-emerald-800">
          Disahkan {{ app.payment_received_sen / 100 | currency:'MYR':'RM ' }} · {{ app.payment_paid_on }}
        </span>
      } @else {
        <span class="text-slate-600">Bayaran belum disahkan</span>
      }
      <button type="button" class="rounded-md border border-blue-700 px-3 py-1.5 font-semibold text-blue-800 hover:bg-blue-50"
        (click)="open()">Semak Bayaran</button>
    </div>

    <dialog #dialog aria-label="Semak Bayaran" class="m-auto w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-950/50"
      (cancel)="saving() && $event.preventDefault()">
      <h3 class="text-lg font-semibold text-slate-900">Semak Bayaran</h3>
      <p class="mt-1 text-sm text-slate-700">{{ app.nama_penuh }} · #{{ app.id }}</p>
      @if (app.url_resit) {
        <a [href]="app.url_resit" target="_blank" rel="noopener" class="mt-3 inline-block text-sm font-semibold text-blue-800 underline">Lihat Resit Bayaran</a>
      } @else {
        <p class="mt-3 text-sm text-slate-600">Tiada resit dalam sistem.</p>
      }
      <form [formGroup]="form" (ngSubmit)="save()" class="mt-4 space-y-4">
        <label class="block text-sm font-medium text-slate-800">
          Amaun diterima (RM)
          <input formControlName="amount" inputmode="decimal" placeholder="0.00"
            class="mt-1 block w-full rounded-md border border-slate-400 px-3 py-2" />
        </label>
        <label class="block text-sm font-medium text-slate-800">
          Tarikh bayaran
          <input type="date" formControlName="date" class="mt-1 block w-full rounded-md border border-slate-400 px-3 py-2" />
        </label>
        @if (error()) {
          <p class="text-sm text-red-700" role="alert">{{ error() }}</p>
        }
        @if (confirmingRemoval()) {
          <p class="text-sm text-slate-700">Batal semakan ini dan keluarkan amaunnya daripada ringkasan bayaran?</p>
        }
        <div class="flex flex-wrap justify-end gap-2">
          <button type="button" (click)="close()" [disabled]="saving()"
            class="rounded-md border border-slate-400 px-3 py-2 text-sm font-semibold text-slate-800">Tutup</button>
          @if (app.payment_received_sen != null && !confirmingRemoval()) {
            <button type="button" (click)="confirmingRemoval.set(true)" [disabled]="saving()"
              class="rounded-md px-3 py-2 text-sm font-semibold text-red-700">Batal Pengesahan</button>
          }
          @if (confirmingRemoval()) {
            <button type="button" (click)="save(true)" [disabled]="saving()"
              class="rounded-md bg-red-700 px-3 py-2 text-sm font-semibold text-white">Sahkan Batal</button>
          } @else {
            <button type="submit" [disabled]="saving() || form.invalid"
              class="rounded-md bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {{ saving() ? 'Menyimpan…' : 'Simpan Pengesahan' }}
            </button>
          }
        </div>
      </form>
    </dialog>
  `,
})
export class ApplicationPaymentComponent {
  readonly application = input.required<ApplicationPayment>();
  readonly saved = output<{ id: number; review: ApplicationPaymentReview }>();
  readonly saving = signal(false);
  readonly confirmingRemoval = signal(false);
  readonly error = signal('');
  readonly form = new FormGroup({
    amount: new FormControl('', { nonNullable: true, validators: Validators.required }),
    date: new FormControl('', { nonNullable: true, validators: Validators.required }),
  });

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly api = inject(ApiService);
  private readonly toast = inject(ToastService);

  open(): void {
    const { payment_received_sen, payment_paid_on } = this.application();
    this.form.reset({
      amount: payment_received_sen == null ? '' : (payment_received_sen / 100).toFixed(2),
      date: payment_paid_on ?? '',
    });
    this.error.set('');
    this.confirmingRemoval.set(false);
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  save(remove = false): void {
    if (this.saving() || (!remove && this.form.invalid) || (!remove && this.confirmingRemoval())) return;
    const { amount, date } = this.form.getRawValue();
    const match = /^(\d{1,6})(?:[.,](\d{1,2}))?$/.exec(amount.trim());
    const cents = match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : 0;
    if (!remove && !cents) {
      this.error.set('Masukkan amaun yang lebih daripada RM 0.00 dengan maksimum dua tempat perpuluhan.');
      return;
    }
    const app = this.application();
    this.saving.set(true);
    this.error.set('');
    this.api.post<{ data: ApplicationPaymentReview }>('admin-application-payments.php', {
      id: app.id, review_id: app.payment_review_id ?? 0, amount_sen: remove ? null : cents, paid_on: remove ? null : date,
    }).pipe(finalize(() => this.saving.set(false))).subscribe({
      next: ({ data }) => {
        this.close();
        this.toast.success(remove ? 'Pengesahan bayaran dibatalkan.' : 'Bayaran disahkan.');
        this.saved.emit({ id: app.id, review: data });
      },
      error: err => this.error.set(err.error?.message || 'Semakan bayaran tidak dapat disimpan.'),
    });
  }
}
