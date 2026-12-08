import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';
import { AppointmentReportHeaderComponent } from './appointment-report-header.component';

interface OfficialStatistics {
  id: string;
  nama_penuh: string;
  daerah: string | null;
  jumlah: number;
  diterima: number;
  belum_jawab: number;
  jawatan: Partial<Record<string, number>>;
  pasukan_berulang: { pasukan: string; kategori: string; jumlah: number }[];
}

interface AppointmentStatistics {
  ringkasan: {
    jumlah: number;
    diterima: number;
    belum_jawab: number;
    perlawanan: number;
    jumlah_perlawanan: number;
    pegawai_belum_dilantik: number;
    jawatan: Partial<Record<string, number>>;
  };
  pegawai: OfficialStatistics[];
}

type StatisticsState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; id: number; group: AppointmentGroup; data: AppointmentStatistics };
type AppointmentGroup = 'kup' | 'ra';

@Component({
  selector: 'app-appointment-statistics',
  imports: [FormsModule, LoadingComponent, AppointmentReportHeaderComponent],
  templateUrl: './appointment-statistics.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppointmentStatisticsComponent {
  private readonly api = inject(ApiService);
  readonly tournaments = input.required<{ id: number; nama: string }[]>();
  readonly tournamentId = input.required<number | null>();
  readonly tournamentChange = output<number>();
  readonly groups: { id: AppointmentGroup; label: string }[] = [
    { id: 'kup', label: 'Pengadil (KUP)' },
    { id: 'ra', label: 'Penilai Pengadil (RA)' },
  ];
  readonly group = signal<AppointmentGroup>('kup');
  readonly search = signal('');
  readonly filter = signal<'all' | 'repeated' | 'unassigned'>('all');
  readonly position = signal('');
  readonly expandedOfficial = signal<string | null>(null);
  private readonly positions = [
    { key: 'Pengadil', short: 'R', label: 'Pengadil', tone: 'bg-yellow-100 text-yellow-950' },
    { key: 'Penolong Pengadil 1', short: 'AR1', label: 'Penolong Pengadil 1', tone: 'bg-blue-50 text-blue-800' },
    { key: 'Penolong Pengadil 2', short: 'AR2', label: 'Penolong Pengadil 2', tone: 'bg-cyan-50 text-cyan-800' },
    { key: 'Pegawai ke4', short: 'P4', label: 'Pegawai Ke-4', tone: 'bg-orange-50 text-orange-800' },
  ];
  readonly visiblePositions = computed(() => this.group() === 'ra' ? [] : this.positions);

  private readonly selection = computed(() => ({ id: this.tournamentId(), group: this.group() }));
  readonly state = toSignal(toObservable(this.selection).pipe(
    switchMap(({ id, group }) => id === null ? of<StatisticsState>({ status: 'idle' }) :
      this.api.get<{ data: AppointmentStatistics }>('statistik-lantikan.php', {
        kejohanan_id: String(id),
        kumpulan: group,
      }).pipe(
        map((response): StatisticsState => ({ status: 'ready', id, group, data: response.data })),
        startWith<StatisticsState>({ status: 'loading' }),
        catchError(error => of<StatisticsState>({
          status: 'error',
          message: error?.error?.message || 'Statistik lantikan gagal dimuatkan.',
        })),
      )),
  ), { initialValue: { status: 'idle' } as StatisticsState });

  readonly visibleOfficials = computed(() => {
    const state = this.state();
    if (state.status !== 'ready' || state.id !== this.tournamentId() || state.group !== this.group()) return [];
    const query = this.search().trim().toLowerCase();
    const filter = this.filter();
    const position = this.position();
    const officials = state.data.pegawai.filter(official => {
      if (filter === 'repeated' && !official.pasukan_berulang.length) return false;
      if (filter === 'unassigned' && official.jumlah) return false;
      if (position && !official.jawatan[position]) return false;
      return [official.nama_penuh, official.daerah, ...official.pasukan_berulang.map(team => team.pasukan)]
        .some(value => value?.toLowerCase().includes(query));
    });
    return position ? officials.sort((a, b) => (b.jawatan[position] ?? 0) - (a.jawatan[position] ?? 0)) : officials;
  });

  selectTournament(id: number): void {
    this.tournamentChange.emit(id);
    this.resetFilters();
  }

  selectGroup(group: AppointmentGroup): void {
    if (group === this.group()) return;
    this.group.set(group);
    this.resetFilters();
  }

  private resetFilters(): void {
    this.search.set('');
    this.filter.set('all');
    this.position.set('');
    this.expandedOfficial.set(null);
  }

  selectStatus(status: 'all' | 'repeated' | 'unassigned'): void {
    this.filter.set(status);
    if (status === 'unassigned') this.position.set('');
  }

  selectPosition(position: string): void {
    this.position.set(position);
    if (position && this.filter() === 'unassigned') this.filter.set('all');
  }
}
