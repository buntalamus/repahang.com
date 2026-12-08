import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-appointment-report-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  host: { class: 'block' },
  template: `
    <div class="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-pahang-black p-4 shadow-sm sm:p-5">
      <h2 [id]="headingId()" class="text-lg font-bold text-pahang-yellow">{{ heading() }}</h2>
      <label class="flex w-full min-w-0 flex-wrap items-center gap-2 text-sm font-semibold text-white sm:w-auto">
        Kejohanan
        <select [ngModel]="tournamentId()" (ngModelChange)="tournamentChange.emit($event)"
          class="w-full max-w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-medium text-slate-900 sm:w-80">
          <option [ngValue]="null" disabled>Pilih kejohanan</option>
          @for (tournament of tournaments(); track tournament.id) {
            <option [ngValue]="tournament.id">{{ tournament.nama }}</option>
          }
        </select>
      </label>
    </div>
  `,
})
export class AppointmentReportHeaderComponent {
  readonly headingId = input.required<string>();
  readonly heading = input.required<string>();
  readonly tournaments = input.required<readonly { id: number; nama: string }[]>();
  readonly tournamentId = input.required<number | null>();
  readonly tournamentChange = output<number>();
}
