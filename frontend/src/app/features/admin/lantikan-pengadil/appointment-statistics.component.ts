import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';

interface OfficialStatistics {
  id: string;
  nama_penuh: string;
  daerah: string | null;
  jumlah: number;
  diterima: number;
  belum_jawab: number;
  pasukan_berulang: { pasukan: string; kategori: string; jumlah: number }[];
}

interface AppointmentStatistics {
  ringkasan: {
    jumlah: number;
    diterima: number;
    belum_jawab: number;
    perlawanan: number;
    pegawai_belum_dilantik: number;
    padanan_berulang: number;
  };
  pegawai: OfficialStatistics[];
}

type StatisticsState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: AppointmentStatistics };

@Component({
  selector: 'app-appointment-statistics',
  imports: [FormsModule, LoadingComponent],
  templateUrl: './appointment-statistics.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppointmentStatisticsComponent {
  private readonly api = inject(ApiService);
  readonly tournaments = input.required<{ id: number; nama: string }[]>();
  readonly initialTournamentId = input<number | null>(null);
  readonly selectedId = signal<number | null>(null);
  readonly tournamentId = computed(() => this.selectedId() ?? this.initialTournamentId());
  readonly search = signal('');
  readonly filter = signal<'all' | 'repeated' | 'unassigned'>('all');

  readonly state = toSignal(toObservable(this.tournamentId).pipe(
    switchMap(id => id === null ? of<StatisticsState>({ status: 'idle' }) :
      this.api.get<{ data: AppointmentStatistics }>('statistik-lantikan.php', {
        kejohanan_id: String(id),
      }).pipe(
        map((response): StatisticsState => ({ status: 'ready', data: response.data })),
        startWith<StatisticsState>({ status: 'loading' }),
        catchError(error => of<StatisticsState>({
          status: 'error',
          message: error?.error?.message || 'Statistik lantikan gagal dimuatkan.',
        })),
      )),
  ), { initialValue: { status: 'idle' } as StatisticsState });

  readonly visibleOfficials = computed(() => {
    const state = this.state();
    if (state.status !== 'ready') return [];
    const query = this.search().trim().toLowerCase();
    const filter = this.filter();
    return state.data.pegawai.filter(official => {
      if (filter === 'repeated' && !official.pasukan_berulang.length) return false;
      if (filter === 'unassigned' && official.jumlah) return false;
      return [official.nama_penuh, official.daerah, ...official.pasukan_berulang.map(team => team.pasukan)]
        .some(value => value?.toLowerCase().includes(query));
    });
  });
}
