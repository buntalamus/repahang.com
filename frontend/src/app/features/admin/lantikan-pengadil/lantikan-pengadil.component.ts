import { ActivatedRoute, type ParamMap } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { ChangeDetectorRef, Component, ElementRef, OnInit, OnDestroy, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../../environments/environment';
import { DatePipe, SlicePipe } from '@angular/common';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { ProfileModalService } from '../../../core/services/profile-modal.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';
import { C13ReportsComponent } from '../../../shared/components/c13-reports/c13-reports.component';
import { ConfirmModalComponent } from '../../../shared/components/confirm-modal/confirm-modal.component';
import { matchesJadualSearch } from './jadual-search';
import { JadualDayFilterComponent, type JadualDayOption } from './jadual-day-filter.component';
import { AppointmentStatisticsComponent } from './appointment-statistics.component';
import { AppointmentReportHeaderComponent } from './appointment-report-header.component';
import { teamRegionCaution, type RefereeOrigin, type MatchTeamOrigins } from './team-region-caution';
import * as XLSX from 'xlsx';

/**
 * Notification sends email and Telegram to each official in turn (~3 s each),
 * so a large match or a bulk batch outlasts the default request timeout.
 */
const NOTIFY_TIMEOUT_MS = 90_000;

type DirectLinkType = 'accept_url' | 'reject_url' | 'ra_form_url' | 'telegram_link_url';
type ManualDeliveryType = 'appointment' | 'ra_form' | 'telegram_link';
type RefereeFrequency = 'all' | 'unassigned' | 'low' | 'frequent' | 'recommended';

interface AppointmentPoolOfficial extends RefereeOrigin {
  pool_id: number;
  pengadil_id: number | null;
  pengadil_luar_id: number | null;
  nama_penuh: string | null;
  no_telefon: string | null;
  jenis_pengadil: string | null;
  jenis_sumber: 'Berdaftar' | 'Luar';
  inactive_official: number;
  contact_channel_required: number;
  app_linked: number;
  jumlah_lantikan_kejohanan: number;
  jadual_bertindih?: number;
  sejarah_lantikan_pasukan?: { pasukan: string; jumlah: number }[];
}

interface AssessmentFixture {
  jadual_id: number;
  no_perlawanan: string;
  tarikh: string;
  masa: string | null;
  pasukan_home: string;
  pasukan_away: string;
  nama_penilai: string | null;
  status: string;
}

interface SubmittedAssessment extends AssessmentFixture {
  id: number;
  pegawai: { id: number; jawatan: string; nama_pengadil: string; markah: number | string | null }[];
  pengesahan: { pengesahan_status?: string } | null;
}

interface PendingAssessment extends AssessmentFixture {
  lantikan_id: number | null;
  no_telefon: string;
  pegawai_luar: number;
  ra_form_url: string | null;
  boleh_sedia_pautan: boolean;
}

interface TournamentAssessmentOverview {
  ringkasan: { jumlah_perlawanan: number; dihantar: number; belum_dihantar: number };
  laporan: SubmittedAssessment[];
  tertunggak: PendingAssessment[];
}

interface LantikanAuditEvent {
  id: number;
  event_type: string;
  channel: string;
  event_status: string;
  link_url: string | null;
  details: Record<string, unknown>;
  actor_type: string;
  actor_user_id: number | null;
  created_at: string;
}

interface LantikanAuditData {
  lantikan: {
    id: number;
    status: string;
    is_external: boolean;
    email_available: boolean;
    telegram_linked: boolean;
    notif_hantar: number;
    tg_notif_hantar: number;
    tarikh_notif: string | null;
    can_admin_override_acceptance: boolean;
  };
  links: Record<DirectLinkType, string | null>;
  events: LantikanAuditEvent[];
}

type TelegramOnboardingStatus =
  | 'linked'
  | 'no_email'
  | 'invalid_email'
  | 'ready'
  | 'failed'
  | 'emailed_waiting';

interface TelegramOnboardingCounts {
  total_external: number;
  linked: number;
  no_email: number;
  invalid_email: number;
  ready: number;
  failed: number;
  emailed_waiting: number;
  initial_sendable: number;
  resendable: number;
}

interface TelegramOnboardingRecipient {
  id: number;
  nama: string;
  daerah: string | null;
  negeri: string;
  no_tel: string | null;
  emel: string;
  jenis_pengadil: string;
  attempts: number;
  first_sent_at: string | null;
  last_sent_at: string | null;
  last_failed_at: string | null;
  last_error: string | null;
  linked_at: string | null;
  telegram_linked: boolean;
  email_valid: boolean;
  onboarding_status: TelegramOnboardingStatus;
  link_url: string | null;
}

interface TelegramOnboardingBatch {
  id: number;
  attempt_mode: 'initial' | 'resend';
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  status: 'processing' | 'completed' | 'partial' | 'failed';
  started_at: string;
  completed_at: string | null;
}

interface TelegramOnboardingPreview {
  kejohanan: { id: number; nama: string; status: string };
  counts: TelegramOnboardingCounts;
  recipients: TelegramOnboardingRecipient[];
  recent_batches: TelegramOnboardingBatch[];
}

interface TelegramOnboardingResponse {
  error: boolean;
  message?: string;
  sent?: number;
  failed?: number;
  skipped?: number;
  data: TelegramOnboardingPreview;
}

interface PengerusiCandidate {
  source: 'Berdaftar' | 'Luar';
  official_id: number;
  nama: string;
  daerah: string | null;
  negeri: string | null;
  no_telefon: string | null;
  email: string | null;
  dalam_pool: boolean;
  telegram_linked: boolean;
}

@Component({
  selector: 'app-lantikan-pengadil',
  imports: [FormsModule, DatePipe, SlicePipe, LoadingComponent, ConfirmModalComponent, C13ReportsComponent, AppointmentReportHeaderComponent,
    JadualDayFilterComponent, AppointmentStatisticsComponent],
  templateUrl: './lantikan-pengadil.component.html',
  styles: [`
    .region-caution { background-color: #fee2e2; }
    .region-caution:hover { background-color: #fecaca; }
    tr.region-caution > td:not([rowspan]) { background-color: #fee2e2; }
    tr.region-caution:hover > td:not([rowspan]) { background-color: #fecaca; }
  `],
})
export class LantikanPengadilComponent implements OnInit, OnDestroy {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly auth = inject(AuthService);
  private readonly editTarget = signal<ParamMap | null>(inject(ActivatedRoute).snapshot.queryParamMap);
  readonly isDistrict = this.auth.currentUser?.role === 'PP Daerah';
  readonly districtName = this.auth.currentUser?.persatuan_nama || 'daerah anda';
  ownerFilter: string | null = this.isDistrict ? '' : null;
  get appointmentOwners(): string[] {
    return [...new Set<string>(this.kejohananList
      .filter(tournament => tournament.lantikan_persatuan_id != null)
      .map(tournament => tournament.lantikan_daerah_nama || 'PP Daerah'))].sort();
  }

  matchesOwnerFilter(tournament: { lantikan_persatuan_id?: number | null; lantikan_daerah_nama?: string | null }): boolean {
    if (this.isDistrict || this.ownerFilter === '') return true;
    if (tournament.lantikan_persatuan_id == null) return this.ownerFilter === null;
    return this.ownerFilter === (tournament.lantikan_daerah_nama || 'PP Daerah');
  }


  tabs = [
    { id: 'kejohanan',       label: 'Kejohanan' },
    { id: 'jadual',          label: 'Jadual Perlawanan' },
    { id: 'lantikan',        label: 'Lantikan Pengadil' },
    { id: 'jadual-lantikan', label: 'Jadual Lantikan' },
    { id: 'penilaian',       label: 'Laporan Penilaian' },
    { id: 'laporan-perlawanan',label:'Laporan Perlawanan' },
    { id: 'statistik-lantikan', label: 'Statistik Lantikan' },
  ].filter(tab=>!this.isDistrict || !['penilaian','laporan-perlawanan','statistik-lantikan'].includes(tab.id));
  activeTab = 'kejohanan';

  jawatanList = ['Pengadil', 'Penolong Pengadil 1', 'Penolong Pengadil 2', 'Pegawai ke4', 'Penilai Pengadil'];
  readonly requiredJawatan = ['Pengadil', 'Penolong Pengadil 1', 'Penolong Pengadil 2'];

  // Kejohanan
  loadingKejohanan = true;
  kejohananList: any[] = [];
  selectedKejohanan: any = null;
  selectedKejohananId: number | null = null;
  showKejohananModal = false;
  editingKejohanan: any = null;
  savingKejohanan = false;
  kejohananForm = { nama: '', jenis_kejohanan: 'Persahabatan', peringkat_kejohanan: 'Daerah', tarikh_mula: '', tarikh_akhir: '', tempat: '', anjuran: '', status: 'Draf' };
  kejohananSearch = '';
  kejohananStatusFilter = '';
  kejohananPage = 1;
  kejohananPerPage = 15;

  // Jadual Logo Upload
  uploadingJadualLogo: string | null = null;

  // Kejohanan Logo Upload
  uploadingKejohananLogo: string | null = null;

  // Pool Pengadil
  poolList: any[] = [];
  loadingPool = false;
  showPoolModal = false;
  poolTab: 'berdaftar' | 'luar' = 'berdaftar';
  availableBerdaftar: any[] = [];
  availableLuar: any[] = [];
  selectedBerdaftarIds = new Set<number>();
  selectedLuarIds = new Set<number>();
  poolSearchText = '';
  addingToPool = false;
  // Auto-tick dari Excel
  poolMatchSummary: { matched: number; berdaftar: number; luar: number; alreadyInPool: number; notFound: string[] } | null = null;
  showTelegramOnboardingModal = false;
  loadingTelegramOnboarding = false;
  sendingTelegramOnboarding = false;
  telegramOnboardingPreview: TelegramOnboardingPreview | null = null;
  telegramOnboardingResult: { message: string; sent: number; failed: number; skipped: number } | null = null;

  // Pengerusi Pengadil / pengesah laporan RA mengikut kejohanan
  loadingPengerusi = false;
  savingPengerusi = false;
  showPengerusiModal = false;
  pengerusiCurrent: any = null;
  pengerusiCandidates: PengerusiCandidate[] = [];
  pengerusiSearch = '';
  selectedPengerusiKey = '';
  pengerusiJawatan = 'Pengerusi Pengadil';

  // Jadual
  loadingJadual = false;
  jadualList: any[] = [];
  jadualSearch = '';
  readonly jadualDateFilter = signal('');

  get jadualDayOptions(): JadualDayOption[] {
    const matches: { tarikh?: string | null }[] = this.activeTab === 'jadual-lantikan'
      ? this.jadualLantikanData?.jadual ?? [] : this.jadualList;
    const counts = new Map<string, number>();
    for (const match of matches) {
      const date = match.tarikh?.slice(0, 10);
      if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
    }
    const formatter = new Intl.DateTimeFormat('ms-MY', {
      weekday: 'long', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur',
    });
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({
      date, count, label: formatter.format(new Date(`${date}T00:00:00+08:00`)),
    }));
  }

  changeJadualDate(date: string): void {
    this.jadualDateFilter.set(date);
    this.clearScheduleSelections();
  }

  clearScheduleSelections(): void {
    this.selectedJadualIds.clear();
    this.selectedMatchIds.clear();
  }
  selectedJadualIds = new Set<number>();
  showJadualModal = false;
  editingJadual: any = null;
  savingJadual = false;
  jadualForm = { no_perlawanan: '', tarikh: '', masa: '', kategori: '', peringkat: '', kumpulan: '', pasukan_home: '', pasukan_away: '', tempat: '', pasukan_home_daerah: '', pasukan_home_negeri: '', pasukan_away_daerah: '', pasukan_away_negeri: '' };
  readonly kategoriList = ['Terbuka', 'B11', 'B12', 'B14', 'B15', 'B16', 'B18', 'B19'];
  readonly peringkatList = ['Kumpulan', 'Liga', 'XY', 'Suku Akhir', 'Separuh Akhir', 'Ke 3/4', 'Akhir', 'Persahabatan'];

  getKategoriClass(kategori: string): string {
    switch (kategori?.toUpperCase()) {
      case 'B12': return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
      case 'B15': return 'bg-sky-50 text-sky-700 border border-sky-200';
      case 'B18': return 'bg-purple-50 text-purple-700 border border-purple-200';
      default: return 'bg-slate-100 text-slate-600 border border-slate-200';
    }
  }

  // Jadual Upload
  showJadualUploadModal = false;
  jadualUploadPreview: any[] = [];
  jadualUploadErrors: string[] = [];
  jadualUploading = false;
  jadualUploadFileName = '';
  jadualUploadDone = false;
  jadualUploadInserted = 0;

  // Lantikan
  selectedJadual: any = null;
  loadingLantikan = false;
  lantikanList: any[] = [];
  refereeList: AppointmentPoolOfficial[] = [];
  selectedReferee: Record<string, string> = {};
  sendingNotif = false;
  activeJawatan: string | null = null;
  refereeSearch = '';
  refereeJenisFilter = '';
  readonly refereeFrequency = signal<RefereeFrequency>('all');
  readonly frequencyOptions: { id: RefereeFrequency; label: string }[] = [
    { id: 'all', label: 'Semua' },
    { id: 'unassigned', label: 'Belum dilantik (0)' },
    { id: 'low', label: 'Kurang dilantik (1–2)' },
    { id: 'frequent', label: 'Kerap dilantik (3+)' },
  ];
  private readonly refereePoolScroller = viewChild<ElementRef<HTMLElement>>('refereePoolScroller');
  expandedAuditId: number | null = null;
  auditLoadingIds = new Set<number>();
  auditData = new Map<number, LantikanAuditData>();

  get filteredReferees(): AppointmentPoolOfficial[] {
    const frequency = this.refereeFrequency();
    let list = frequency === 'recommended' ? this.recommendedReferees : this.refereeList;
    const s = this.refereeSearch.trim().toLowerCase();
    if (s) {
      list = list.filter(r =>
        (r.nama_penuh || '').toLowerCase().includes(s) ||
        (r.daerah || '').toLowerCase().includes(s) ||
        (r.negeri || '').toLowerCase().includes(s) ||
        (r.no_telefon || '').includes(s)
      );
    }
    if (this.refereeJenisFilter) {
      list = list.filter(r => r.jenis_pengadil === this.refereeJenisFilter);
    }
    if (frequency === 'unassigned') return list.filter(r => r.jumlah_lantikan_kejohanan === 0);
    if (frequency === 'low') return list.filter(r => r.jumlah_lantikan_kejohanan >= 1 && r.jumlah_lantikan_kejohanan <= 2);
    if (frequency === 'frequent') {
      return list.filter(r => r.jumlah_lantikan_kejohanan >= 3)
        .sort((a, b) => b.jumlah_lantikan_kejohanan - a.jumlah_lantikan_kejohanan);
    }
    return list;
  }

  get recommendedReferees(): AppointmentPoolOfficial[] {
    const position = this.activeJawatan;
    if (!position || ['Dibatalkan', 'Ditangguhkan'].includes(this.selectedJadual?.status)) return [];
    const assessorSlot = position === 'Penilai Pengadil';
    return this.refereeList.filter(official =>
      (official.jenis_pengadil?.trim() === 'Penilai Pengadil') === assessorSlot
      && !official.inactive_official
      && !official.contact_channel_required
      && !official.jadual_bertindih
      && !official.sejarah_lantikan_pasukan?.length
      && !this.isAssignedToCurrentMatch(official))
      .sort((a, b) => a.jumlah_lantikan_kejohanan - b.jumlah_lantikan_kejohanan);
  }

  selectRefereeFrequency(frequency: RefereeFrequency): void {
    this.refereeFrequency.set(frequency);
    this.refereePoolScroller()?.nativeElement.scrollTo({ top: 0 });
  }

  get uniqueJenisList(): string[] {
    return [...new Set(this.refereeList.map(r => r.jenis_pengadil).filter((jenis): jenis is string => !!jenis))];
  }

  getRegionLabel(kejohanan: any = this.selectedKejohanan): string {
    return kejohanan?.peringkat_kejohanan === 'Negeri' ? 'Daerah' : 'Negeri';
  }

  getRegionValue(referee: any, kejohanan: any = this.selectedKejohanan): string {
    if (referee?.wilayah) return referee.wilayah;
    const value = this.getRegionLabel(kejohanan) === 'Daerah'
      ? referee?.daerah
      : referee?.negeri;
    return value || '-';
  }

  getJadualRegionLabel(): string {
    return this.jadualLantikanData?.region_label
      || this.getRegionLabel(this.jadualLantikanData?.kejohanan);
  }

  getRegionCaution(
    referee: RefereeOrigin | null | undefined,
    match: MatchTeamOrigins | null = this.selectedJadual,
    tournament: { peringkat_kejohanan?: string } | null = this.selectedKejohanan,
  ): string {
    return teamRegionCaution(referee, match, tournament?.peringkat_kejohanan || 'Daerah');
  }

  isAutoTolak(assignment: any): boolean {
    const status = assignment?.status_lantikan ?? assignment?.status;
    return status === 'Ditolak'
      && Number(assignment?.is_auto_tolak) === 1;
  }

  isKupAssignment(assignment: any): boolean {
    return [
      'Pengadil',
      'Penolong Pengadil 1',
      'Penolong Pengadil 2',
      'Pegawai ke4',
    ].includes(assignment?.jawatan);
  }

  canAdminOverrideAcceptance(assignment: any): boolean {
    const status = assignment?.status_lantikan ?? assignment?.status;
    return !this.isDistrict && status === 'Ditolak'
      && (this.isAutoTolak(assignment) || this.isKupAssignment(assignment));
  }

  isAssignedToCurrentMatch(ref: any): boolean {
    return this.lantikanList.some(a =>
      (ref.pengadil_id && a.pengadil_id === ref.pengadil_id) ||
      (ref.pengadil_luar_id && a.pengadil_luar_id === ref.pengadil_luar_id)
    );
  }

  selectJawatan(jawatan: string): void {
    this.activeJawatan = this.activeJawatan === jawatan ? null : jawatan;
    if (this.refereeFrequency() === 'recommended') {
      this.selectRefereeFrequency(this.activeJawatan ? 'recommended' : 'all');
    }
  }

  assignFromPool(ref: AppointmentPoolOfficial): void {
    if (!this.activeJawatan || !this.selectedJadual) return;
    const jawatan = this.activeJawatan;
    this.confirmTitle = 'Sahkan Lantikan';
    const history = ref.sejarah_lantikan_pasukan?.map(item => `${item.pasukan} · ${item.jumlah}×`).join(', ');
    this.confirmMessage = `Lantik ${ref.nama_penuh} sebagai ${jawatan}?`
      + (history ? ` Amaran lantikan berulang · ${history}.` : '');
    this.confirmType = 'warning';
    this.confirmBtnText = 'Lantik';
    this.confirmFn = () => {
      const body: any = { jadual_id: this.selectedJadual.id, jawatan };
      if (ref.pengadil_id) {
        body.pengadil_id = ref.pengadil_id;
      } else {
        body.pengadil_luar_id = ref.pengadil_luar_id;
      }
      this.api.post<any>('lantikan.php', body).subscribe({
        next: (res) => {
          this.toast.show(res.message, 'success');
          this.activeJawatan = null;
          this.loadLantikan(this.selectedJadual.id);
        },
        error: (err) => this.toast.apiError(err, 'Ralat melantik.'),
      });
    };
    this.showConfirmModal = true;
  }

  getJenisBadgeClass(jenis: string | null): string {
    if (jenis === 'Pengadil Kebangsaan') return 'bg-amber-50 text-amber-700 border-amber-200';
    if (jenis === 'Kelas 1') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (jenis === 'Kelas 2') return 'bg-sky-50 text-sky-700 border-sky-200';
    if (jenis === 'Kelas 3') return 'bg-slate-100 text-slate-600 border-slate-200';
    return 'bg-blue-50 text-blue-700 border-blue-200';
  }

  // Jadual Lantikan (report + pengesahan)
  readonly appointmentSource = signal<'all' | 'admin' | 'pp'>(this.isDistrict ? 'all' : 'admin');
  readonly appointmentViews = [
    {id:'admin',label:'Lantikan oleh Admin'}, {id:'pp',label:'PP sahaja'}, {id:'all',label:'Kedua-dua lantikan'},
  ] as const;
  private jadualLantikanRequest?: Subscription;
  private jadualRequest?: Subscription;
  private lantikanRequest?: Subscription;
  private poolRequest?: Subscription;
  private pengerusiRequest?: Subscription;
  readonly jadualError = signal('');
  readonly jadualLantikanError = signal('');
  private cancelTournamentRequests(): void {
    this.jadualLantikanRequest?.unsubscribe();
    this.jadualRequest?.unsubscribe();
    this.lantikanRequest?.unsubscribe();
    this.laporanRequest?.unsubscribe();
    this.poolRequest?.unsubscribe();
    this.pengerusiRequest?.unsubscribe();
    this.loadingJadualLantikan = false;
    this.loadingJadual = false;
    this.loadingLantikan = false;
    this.loadingLaporan = false;
    this.loadingPool = false;
    this.loadingPengerusi = false;
    this.jadualError.set('');
    this.jadualLantikanError.set('');
  }
  ngOnDestroy(): void { this.cancelTournamentRequests(); }
  changeAppointmentSource(source:'all' | 'admin' | 'pp'): void {
    if (this.appointmentSource()===source) return;
    this.appointmentSource.set(source);
    this.selectedMatchIds.clear();
    const available=this.reportTournaments;
    if (available.some(item=>item.id===this.selectedKejohananId)) this.loadJadualLantikan();
    else if (available.length) this.selectReportTournament(available[0].id);
    else {
      this.cancelTournamentRequests();
      this.selectedKejohanan=null;
      this.selectedKejohananId=null;
      this.jadualLantikanData=null;
      this.poolList=[];this.jadualList=[];
      this.resetPengerusiState();
      this.closeTelegramOnboardingModal();
    }
  }
  get reportTournaments(): typeof this.kejohananList {
    const source=this.appointmentSource();
    return this.kejohananList.filter(tournament=>source==='all'
      || (tournament.lantikan_persatuan_id==null ? 'admin' : 'pp')===source);
  }
  get selectedReportTournamentId(): number | null {
    return this.reportTournaments.some(tournament => tournament.id === this.selectedKejohananId)
      ? this.selectedKejohananId : null;
  }
  selectReportTournament(id:number): void {
    if (this.selectedKejohananId===id) return;
    const tournament=this.reportTournaments.find(item=>item.id===id);
    if (tournament) this.selectKejohanan(tournament);
  }
  loadingJadualLantikan = false;
  jadualLantikanData: any = null;
  jadualLantikanSearch = '';
  selectedMatchIds = new Set<number>();
  showMatchStatusModal = false;
  matchStatusForm: { jadualIds: number[]; status: 'Dibatalkan' | 'Ditangguhkan'; sebab: '' } = {
    jadualIds: [], status: 'Dibatalkan', sebab: '',
  };
  updatingMatchStatus = false;
  showPengesahanForm = false;
  submittingPengesahan = false;
  batallingPengesahan = false;
  renumbering = false;
  pengesahanForm = { nama_penyahkan: '', jawatan_penyahkan: '', nota: '' };

  private sortJadualBySchedule(jadual: any[]): any[] {
    const natural = new Intl.Collator('ms', { numeric: true, sensitivity: 'base' });
    return [...jadual].sort((a: any, b: any) =>
      natural.compare(String(a.kategori ?? ''), String(b.kategori ?? ''))
      || String(a.tarikh ?? '').localeCompare(String(b.tarikh ?? ''))
      || String(a.masa ?? '').localeCompare(String(b.masa ?? ''))
      || natural.compare(String(a.no_perlawanan ?? ''), String(b.no_perlawanan ?? ''))
    );
  }

  /** Group the (backend-sorted) report jadual by kategori for sectioned display. */
  get jadualLantikanGrouped(): { kategori: string; matches: any[] }[] {
    const jadual = (this.jadualLantikanData?.jadual ?? []).filter((j: any) =>
      (!this.jadualDateFilter() || j.tarikh?.slice(0, 10) === this.jadualDateFilter())
      && matchesJadualSearch(j, this.jadualLantikanSearch, true)
    );
    const groups: { kategori: string; matches: any[] }[] = [];
    for (const j of jadual) {
      const kat = (j.kategori || '').trim() || 'Lain-lain';
      let group = groups.length > 0 && groups[groups.length - 1].kategori === kat
        ? groups[groups.length - 1] : null;
      if (!group) {
        group = { kategori: kat, matches: [] };
        groups.push(group);
      }
      group.matches.push(j);
    }
    return groups;
  }

  get filteredJadualLantikanCount(): number {
    return this.jadualLantikanGrouped.reduce((total, group) => total + group.matches.length, 0);
  }

  loadJadualLantikan(): void {
    const tournamentId = this.selectedReportTournamentId;
    if (!tournamentId) return;
    this.jadualLantikanRequest?.unsubscribe();
    this.loadingJadualLantikan = true;
    this.jadualLantikanError.set('');
    this.jadualLantikanData = null;
    this.selectedMatchIds.clear();
    this.jadualLantikanRequest = this.api.get<ScheduleReportResponse>('jadual-lantikan-report.php', {
      kejohanan_id: tournamentId.toString(), appointment_source:this.appointmentSource(),
    }).subscribe({
      next: (res) => {
        this.cdr.markForCheck();
        this.loadingJadualLantikan = false;
        if (!res.error) {
          this.jadualLantikanData = {
            ...res,
            jadual: this.sortJadualBySchedule(res.jadual ?? []),
          };
          this.showPengesahanForm = false;
        } else {
          this.jadualLantikanError.set(res.message || 'Gagal memuatkan jadual lantikan.');
        }
      },
      error: (err: any) => { this.loadingJadualLantikan = false; this.cdr.markForCheck(); this.jadualLantikanError.set(err?.error?.message || 'Ralat memuatkan jadual lantikan.'); },
    });
  }

  openPengesahanForm(): void {
    this.pengesahanForm = { nama_penyahkan: '', jawatan_penyahkan: '', nota: '' };
    this.showPengesahanForm = true;
  }

  sahkanJadualLantikan(): void {
    if (!this.selectedKejohananId) return;
    const f = this.pengesahanForm;
    if (!f.nama_penyahkan.trim() || !f.jawatan_penyahkan.trim()) {
      this.toast.error('Nama dan jawatan wajib diisi.');
      return;
    }
    this.submittingPengesahan = true;
    this.api.post<any>('jadual-lantikan-report.php', {
      action: 'sahkan',
      kejohanan_id: this.selectedKejohananId,
      nama_penyahkan: f.nama_penyahkan.trim(),
      jawatan_penyahkan: f.jawatan_penyahkan.trim(),
      nota: f.nota.trim(),
    }).subscribe({
      next: (res) => {
        this.submittingPengesahan = false;
        if (!res.error) {
          this.toast.success('Jadual lantikan berjaya disahkan.');
          this.loadJadualLantikan();
        } else {
          this.toast.apiError(res, 'Gagal mengesahkan.');
        }
      },
      error: (err: any) => { this.submittingPengesahan = false; this.toast.apiError(err, 'Ralat semasa mengesahkan.'); },
    });
  }

  batalPengesahan(): void {
    if (!this.selectedKejohananId) return;
    this.confirmTitle = 'Batal Pengesahan?';
    this.confirmMessage = 'Tindakan ini akan membuang rekod pengesahan. Adakah anda pasti?';
    this.confirmFn = () => {
      this.batallingPengesahan = true;
      this.api.post<any>('jadual-lantikan-report.php', {
        action: 'batal',
        kejohanan_id: this.selectedKejohananId,
      }).subscribe({
        next: (res) => {
          this.batallingPengesahan = false;
          if (!res.error) {
            this.toast.success('Pengesahan dibatalkan.');
            this.loadJadualLantikan();
          } else {
            this.toast.apiError(res, 'Gagal membatalkan.');
          }
        },
        error: (err: any) => { this.batallingPengesahan = false; this.toast.apiError(err, 'Ralat semasa membatalkan.'); },
      });
    };
    this.showConfirmModal = true;
  }

  downloadJadualLantikanPDF(): void {
    if (!this.selectedKejohananId) return;
    window.open(`${environment.apiUrl}/download-jadual-lantikan.php?kejohanan_id=${this.selectedKejohananId}&appointment_source=${this.appointmentSource()}`, '_blank');
  }

  renumberJadual(): void {
    if (!this.selectedKejohananId) return;
    this.confirmTitle = 'Nombor Semula Perlawanan?';
    this.confirmMessage = 'Semua perlawanan akan dinomborkan semula mengikut kategori & masa (cth B12-01, B12-02 ...). Tindakan ini menukar nombor perlawanan sedia ada. Teruskan?';
    this.confirmType = 'warning';
    this.confirmBtnText = 'Nombor Semula';
    this.confirmFn = () => {
      this.renumbering = true;
      this.api.post<any>('jadual-perlawanan.php?action=renumber', {
        kejohanan_id: this.selectedKejohananId,
      }).subscribe({
        next: (res) => {
          this.renumbering = false;
          if (!res.error) {
            this.toast.success(res.message || 'Perlawanan dinomborkan semula.');
            this.loadJadualLantikan();
          } else {
            this.toast.apiError(res, 'Gagal menomborkan semula.');
          }
        },
        error: (err: any) => { this.renumbering = false; this.toast.apiError(err, 'Ralat semasa menomborkan semula.'); },
      });
    };
    this.showConfirmModal = true;
  }

  getJawatanShort(jawatan: string): string {
    const map: Record<string, string> = {
      'Pengadil':             'R',
      'Penolong Pengadil 1':  'AR1',
      'Penolong Pengadil 2':  'AR2',
      'Pegawai ke4':          'P4',
      'Penilai Pengadil':     'RA',
    };
    return map[jawatan] ?? jawatan;
  }

  getJawatanCode(jawatan: string): string {
    const map: Record<string, string> = {
      'Pengadil':             'R',
      'Penolong Pengadil 1':  'AR1',
      'Penolong Pengadil 2':  'AR2',
      'Pegawai ke4':          'P4',
      'Penilai Pengadil':     'RA',
    };
    return map[jawatan] ?? jawatan;
  }

  // Laporan
  loadingLaporan = false;
  laporanError = '';
  private laporanRequest?: Subscription;
  laporanRingkasan: TournamentAssessmentOverview['ringkasan'] | null = null;
  laporanList: SubmittedAssessment[] = [];
  laporanSearch = '';
  laporanStatusFilter = '';
  laporanView: 'laporan' | 'tertunggak' = 'laporan';
  tertunggakList: PendingAssessment[] = [];
  showLaporanModal = false;
  laporanDetail: any = null;
  loadingLaporanDetail = false;
  catatanAdmin = '';
  alasanOverride = '';
  submittingSahkan = false;

  // Confirm
  showConfirmModal = false;
  confirmTitle = '';
  confirmMessage = '';
  confirmType: 'danger' | 'warning' = 'danger';
  confirmBtnText = 'Ya';
  private confirmFn: (() => void) | null = null;

  constructor(private api: ApiService, private toast: ToastService, public profileModal: ProfileModalService) {}

  ngOnInit(): void {
    this.loadKejohanan();
  }

  // ===================== KEJOHANAN =====================

  get filteredKejohanan(): any[] {
    let list = this.kejohananList.filter(tournament => this.matchesOwnerFilter(tournament));
    if (this.kejohananSearch) {
      const s = this.kejohananSearch.toLowerCase();
      list = list.filter(k =>
        k.nama.toLowerCase().includes(s) ||
        (k.anjuran || '').toLowerCase().includes(s) ||
        (k.tempat || '').toLowerCase().includes(s)
      );
    }
    if (this.kejohananStatusFilter) {
      list = list.filter(k => k.status === this.kejohananStatusFilter);
    }
    return list;
  }

  get paginatedKejohanan(): any[] {
    const start = (this.kejohananPage - 1) * this.kejohananPerPage;
    return this.filteredKejohanan.slice(start, start + this.kejohananPerPage);
  }

  get totalKejohananPages(): number {
    return Math.ceil(this.filteredKejohanan.length / this.kejohananPerPage) || 1;
  }

  get kejohananPages(): number[] {
    return Array.from({ length: this.totalKejohananPages }, (_, i) => i + 1);
  }

  loadKejohanan(): void {
    this.loadingKejohanan = true;
    this.api.get<any>('kejohanan.php').subscribe({
      next: (res) => {
        this.kejohananList = res.data || [];
        this.loadingKejohanan = false;
        if (this.isReportingTab()) this.ensureReportingTournament();
        const target = this.editTarget();
        if (this.auth.currentUser?.role === 'Admin' && target?.has('ubah') && target.has('kejohanan')) {
          const tournament = this.filteredKejohanan.find(item => String(item.id) === target.get('kejohanan'));
          if (tournament) this.viewKejohananJadual(tournament);
          else {
            this.editTarget.set(null);
            this.toast.show('Kejohanan tidak ditemui dalam skop akaun ini.', 'error');
          }
        }
        this.cdr.markForCheck();
      },
      error: () => { this.loadingKejohanan = false; this.cdr.markForCheck(); },
    });
  }

  openAddKejohanan(): void {
    this.editingKejohanan = null;
    this.kejohananForm = { nama: '', jenis_kejohanan: 'Persahabatan', peringkat_kejohanan: 'Daerah', tarikh_mula: '', tarikh_akhir: '', tempat: '', anjuran: '', status: 'Draf' };
    this.showKejohananModal = true;
  }

  openEditKejohanan(k: any): void {
    this.editingKejohanan = k;
    this.kejohananForm = {
      nama: k.nama, jenis_kejohanan: k.jenis_kejohanan || 'Persahabatan',
      peringkat_kejohanan: k.peringkat_kejohanan || 'Daerah',
      tarikh_mula: k.tarikh_mula, tarikh_akhir: k.tarikh_akhir,
      tempat: k.tempat || '', anjuran: k.anjuran || '', status: k.status,
    };
    this.showKejohananModal = true;
  }

  saveKejohanan(): void {
    if (!this.kejohananForm.nama || !this.kejohananForm.tarikh_mula || !this.kejohananForm.tarikh_akhir) {
      this.toast.show('Nama, tarikh mula dan tarikh akhir diperlukan.', 'error'); return;
    }
    this.savingKejohanan = true;
    const obs = this.editingKejohanan
      ? this.api.put<any>('kejohanan.php', { id: this.editingKejohanan.id, ...this.kejohananForm })
      : this.api.post<any>('kejohanan.php', this.kejohananForm);
    obs.subscribe({
      next: (res) => {
        this.toast.show(res.message || 'Berjaya.', 'success');
        this.showKejohananModal = false;
        this.savingKejohanan = false;
        this.loadKejohanan();
      },
      error: (err) => { this.toast.apiError(err, 'Ralat.'); this.savingKejohanan = false; },
    });
  }

  deleteKejohanan(id: number, nama: string): void {
    this.confirmTitle = 'Padam Kejohanan';
    this.confirmMessage = `Padam "${nama}"? Semua jadual dan lantikan berkaitan akan dipadam.`;
    this.confirmFn = () => {
      this.api.delete<any>(`kejohanan.php?id=${id}`).subscribe({
        next: (res) => { this.toast.show(res.message, 'success'); this.loadKejohanan(); },
        error: (err) => this.toast.apiError(err, 'Ralat.'),
      });
    };
    this.showConfirmModal = true;
  }

  selectKejohanan(k: any): void {
    if (this.selectedKejohanan?.id === k.id) return;
    this.cancelTournamentRequests();
    this.jadualList = [];
    this.selectedJadual = null;
    this.poolList = [];
    this.jadualLantikanData = null;
    this.jadualSearch = '';
    this.changeJadualDate('');
    this.resetPengerusiState();
    this.selectedKejohanan = k;
    this.selectedKejohananId = k.id;
    this.clearLaporanFilters();
    this.jadualLantikanSearch = '';
    this.closeTelegramOnboardingModal();
    this.loadJadual(k.id);
    this.loadPool(k.id);
    this.loadPengerusi(k.id);
    if (this.activeTab === 'jadual-lantikan') {
      this.loadJadualLantikan();
    }
    if (this.activeTab === 'penilaian') {
      this.loadLaporan();
    }
  }

  get filteredPengerusiCandidates(): PengerusiCandidate[] {
    const search = this.pengerusiSearch.trim().toLowerCase();
    if (!search) return this.pengerusiCandidates;
    return this.pengerusiCandidates.filter((candidate) => [
      candidate.nama,
      candidate.daerah,
      candidate.negeri,
      candidate.email,
    ].filter(Boolean).join(' ').toLowerCase().includes(search));
  }

  loadPengerusi(kejohananId: number, openModal = false): void {
    if (this.isDistrict) return;
    this.loadingPengerusi = true;
    this.pengerusiRequest?.unsubscribe();
    this.pengerusiRequest = this.api.get<any>('kejohanan-pengesah-laporan.php', { kejohanan_id: String(kejohananId) }).subscribe({
      next: (res) => {
        this.cdr.markForCheck();
        this.loadingPengerusi = false;
        this.pengerusiCurrent = res.data?.current || null;
        this.pengerusiCandidates = res.data?.candidates || [];
        if (openModal) this.preparePengerusiModal();
      },
      error: (err) => {
        this.loadingPengerusi = false;
        this.cdr.markForCheck();
        this.toast.apiError(err, 'Gagal memuatkan tetapan Pengerusi Pengadil.');
      },
    });
  }

  openPengerusiModal(): void {
    if (!this.selectedKejohanan) return;
    if (this.pengerusiCandidates.length === 0) {
      this.loadPengerusi(this.selectedKejohanan.id, true);
      return;
    }
    this.preparePengerusiModal();
  }

  closePengerusiModal(): void {
    if (this.savingPengerusi) return;
    this.showPengerusiModal = false;
    this.pengerusiSearch = '';
    this.selectedPengerusiKey = '';
  }

  private preparePengerusiModal(): void {
    this.pengerusiSearch = '';
    this.pengerusiJawatan = this.pengerusiCurrent?.jawatan_snapshot || 'Pengerusi Pengadil';
    const source = this.pengerusiCurrent?.jenis_sumber;
    const officialId = source === 'Berdaftar'
      ? this.pengerusiCurrent?.pengesah_user_id
      : this.pengerusiCurrent?.pengesah_luar_id;
    this.selectedPengerusiKey = source && officialId ? `${source}:${officialId}` : '';
    this.showPengerusiModal = true;
  }

  requestSavePengerusi(): void {
    if (!this.selectedKejohanan || !this.selectedPengerusiKey) {
      this.toast.show('Pilih seorang Penilai Pengadil sebagai Pengerusi.', 'error');
      return;
    }
    const candidate = this.selectedPengerusiCandidate;
    if (!candidate) {
      this.toast.show('Pilihan Pengerusi tidak sah.', 'error');
      return;
    }
    if (this.pengerusiCurrent) {
      this.confirmTitle = 'Tukar Pengerusi Pengadil';
      this.confirmMessage = `Tetapkan ${candidate.nama} sebagai Pengerusi Pengadil untuk ${this.selectedKejohanan.nama}? Pautan laporan yang masih menunggu akan ditukar kepada Pengerusi baharu.`;
      this.confirmType = 'warning';
      this.confirmBtnText = 'Tetapkan';
      this.confirmFn = () => this.savePengerusi(candidate);
      this.showConfirmModal = true;
      return;
    }
    this.savePengerusi(candidate);
  }

  get selectedPengerusiCandidate(): PengerusiCandidate | null {
    const [source, id] = this.selectedPengerusiKey.split(':');
    return this.pengerusiCandidates.find((candidate) =>
      candidate.source === source && candidate.official_id === Number(id)
    ) || null;
  }

  private savePengerusi(candidate: PengerusiCandidate): void {
    if (!this.selectedKejohanan) return;
    this.savingPengerusi = true;
    this.api.post<any>('kejohanan-pengesah-laporan.php', {
      kejohanan_id: this.selectedKejohanan.id,
      source: candidate.source,
      official_id: candidate.official_id,
      jawatan: this.pengerusiJawatan.trim() || 'Pengerusi Pengadil',
    }).subscribe({
      next: (res) => {
        this.savingPengerusi = false;
        this.showPengerusiModal = false;
        this.toast.show(res.message || 'Pengerusi Pengadil berjaya ditetapkan.', 'success');
        this.loadPengerusi(this.selectedKejohanan!.id);
      },
      error: (err) => {
        this.savingPengerusi = false;
        this.toast.apiError(err, 'Gagal menetapkan Pengerusi Pengadil.');
      },
    });
  }

  private resetPengerusiState(): void {
    this.loadingPengerusi = false;
    this.showPengerusiModal = false;
    this.pengerusiCurrent = null;
    this.pengerusiCandidates = [];
    this.pengerusiSearch = '';
    this.selectedPengerusiKey = '';
  }

  // ===================== JADUAL LOGO =====================

  triggerJadualLogoUpload(jadualId: number, side: 'home' | 'away'): void {
    const input = document.getElementById(`jadual-logo-${jadualId}-${side}`) as HTMLInputElement;
    input?.click();
  }

  triggerKejohananLogoUpload(kejohananId: number, side: 'kiri' | 'kanan'): void {
    const input = document.getElementById(`kejohanan-logo-${kejohananId}-${side}`) as HTMLInputElement;
    input?.click();
  }

  onJadualLogoChange(event: Event, jadualId: number, side: 'home' | 'away'): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.uploadingJadualLogo = `${jadualId}-${side}`;
    const fd = new FormData();
    fd.append('logo', file);
    this.api.postFormData<any>(`jadual-perlawanan.php?action=logo&id=${jadualId}&side=${side}`, fd).subscribe({
      next: () => {
        this.toast.show('Logo berjaya dimuat naik.', 'success');
        this.uploadingJadualLogo = null;
        this.loadJadual(this.selectedKejohanan!.id);
      },
      error: (err) => { this.toast.apiError(err, 'Gagal muat naik logo.'); this.uploadingJadualLogo = null; },
    });
  }

  onKejohananLogoChange(event: Event, kejohananId: number, side: 'kiri' | 'kanan'): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.uploadingKejohananLogo = `${kejohananId}-${side}`;
    const fd = new FormData();
    fd.append('logo', file);
    this.api.postFormData<any>(`kejohanan.php?action=logo&id=${kejohananId}&side=${side}`, fd).subscribe({
      next: () => {
        this.toast.show('Logo kejohanan berjaya dimuat naik.', 'success');
        this.uploadingKejohananLogo = null;
        this.loadKejohanan();
      },
      error: (err) => { this.toast.apiError(err, 'Gagal muat naik logo.'); this.uploadingKejohananLogo = null; },
    });
  }

  viewKejohananJadual(k: any): void {
    this.selectKejohanan(k);
    this.activeTab = 'jadual';
  }

  // ===================== POOL PENGADIL =====================

  loadPool(kejohananId: number): void {
    this.poolRequest?.unsubscribe();
    this.loadingPool = true;
    this.poolRequest = this.api.get<any>('pool-pengadil.php', { kejohanan_id: kejohananId.toString() }).subscribe({
      next: (res) => { this.poolList = res.data || []; this.loadingPool = false; this.cdr.markForCheck(); },
      error: () => { this.loadingPool = false; this.cdr.markForCheck(); },
    });
  }

  get externalPoolCount(): number {
    return this.poolList.filter((member) => member.jenis_sumber === 'Luar').length;
  }

  get linkedExternalPoolCount(): number {
    return this.poolList.filter(
      (member) => member.jenis_sumber === 'Luar' && member.telegram_linked
    ).length;
  }

  openTelegramOnboardingModal(): void {
    if (!this.selectedKejohanan) return;
    this.showTelegramOnboardingModal = true;
    this.telegramOnboardingResult = null;
    this.loadTelegramOnboardingPreview();
  }

  closeTelegramOnboardingModal(): void {
    if (this.sendingTelegramOnboarding) return;
    this.showTelegramOnboardingModal = false;
    this.loadingTelegramOnboarding = false;
    this.sendingTelegramOnboarding = false;
    this.telegramOnboardingPreview = null;
    this.telegramOnboardingResult = null;
  }

  loadTelegramOnboardingPreview(): void {
    if (!this.selectedKejohanan) return;
    this.loadingTelegramOnboarding = true;
    this.api.get<TelegramOnboardingResponse>('pengadil-luar-telegram-blast.php', {
      kejohanan_id: String(this.selectedKejohanan.id),
    }).subscribe({
      next: (res) => {
        this.telegramOnboardingPreview = res.data;
        this.loadingTelegramOnboarding = false;
        this.loadPool(this.selectedKejohanan.id);
      },
      error: (err) => {
        this.loadingTelegramOnboarding = false;
        this.toast.apiError(err, 'Gagal memuatkan status onboarding Telegram.');
      },
    });
  }

  requestTelegramOnboardingBlast(mode: 'initial' | 'resend'): void {
    const preview = this.telegramOnboardingPreview;
    if (!preview || !this.selectedKejohanan) return;
    const recipientCount = mode === 'initial'
      ? preview.counts.initial_sendable
      : preview.counts.resendable;
    if (recipientCount === 0) {
      this.toast.show('Tiada pengadil luar yang layak menerima emel ini.', 'info');
      return;
    }

    this.confirmTitle = mode === 'initial'
      ? 'Blast Pautan Telegram'
      : 'Hantar Semula Pautan Telegram';
    this.confirmMessage = mode === 'initial'
      ? `Hantar emel pautan Telegram kepada ${recipientCount} pengadil luar yang belum pernah menerima emel onboarding bagi ${this.selectedKejohanan.nama}? Ini bukan lantikan dan tidak memulakan tempoh jawapan.`
      : `Hantar semula emel kepada ${recipientCount} pengadil luar yang masih belum memautkan Telegram bagi ${this.selectedKejohanan.nama}? Penerima yang pernah menerima emel akan menerima emel sekali lagi.`;
    this.confirmType = 'warning';
    this.confirmBtnText = mode === 'initial' ? 'Hantar Blast' : 'Hantar Semula';
    this.confirmFn = () => this.sendTelegramOnboardingBlast(mode);
    this.showConfirmModal = true;
  }

  telegramOnboardingStatusLabel(status: TelegramOnboardingStatus): string {
    const labels: Record<TelegramOnboardingStatus, string> = {
      linked: 'Sudah dipaut',
      no_email: 'Tiada emel',
      invalid_email: 'Emel tidak sah',
      ready: 'Sedia dihantar',
      failed: 'Penghantaran gagal',
      emailed_waiting: 'Emel dihantar, belum paut',
    };
    return labels[status];
  }

  telegramOnboardingStatusClass(status: TelegramOnboardingStatus): string {
    if (status === 'linked') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'ready') return 'bg-blue-50 text-blue-700 border-blue-200';
    if (status === 'emailed_waiting') return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-rose-50 text-rose-700 border-rose-200';
  }

  telegramOnboardingBatchStatusClass(status: TelegramOnboardingBatch['status']): string {
    if (status === 'completed') return 'text-emerald-700';
    if (status === 'partial') return 'text-amber-700';
    if (status === 'processing') return 'text-blue-700';
    return 'text-rose-700';
  }

  private sendTelegramOnboardingBlast(mode: 'initial' | 'resend'): void {
    if (!this.selectedKejohanan || this.sendingTelegramOnboarding) return;
    this.sendingTelegramOnboarding = true;
    this.telegramOnboardingResult = null;
    this.api.post<TelegramOnboardingResponse>('pengadil-luar-telegram-blast.php', {
      kejohanan_id: this.selectedKejohanan.id,
      mode,
    }, 600_000).subscribe({
      next: (res) => {
        this.sendingTelegramOnboarding = false;
        this.telegramOnboardingPreview = res.data;
        this.telegramOnboardingResult = {
          message: res.message || 'Blast onboarding selesai.',
          sent: res.sent || 0,
          failed: res.failed || 0,
          skipped: res.skipped || 0,
        };
        this.toast.show(
          this.telegramOnboardingResult.message,
          this.telegramOnboardingResult.failed > 0 ? 'error' : 'success'
        );
        this.loadPool(this.selectedKejohanan.id);
      },
      error: (err) => {
        this.sendingTelegramOnboarding = false;
        this.toast.apiError(err, 'Blast onboarding Telegram gagal.');
        this.loadTelegramOnboardingPreview();
      },
    });
  }

  openPoolModal(): void {
    this.poolTab = 'berdaftar';
    this.selectedBerdaftarIds = new Set();
    this.selectedLuarIds = new Set();
    this.poolSearchText = '';
    this.poolMatchSummary = null;
    this.showPoolModal = true;
    this.loadAvailableForPool();
  }

  loadAvailableForPool(): void {
    // Load pengadil luar not already in pool
    if (!this.isDistrict) this.api.get<any>('pengadil-luar.php').subscribe({
      next: (res) => {
        const luarInPool = new Set(this.poolList.filter(p => p.pengadil_luar_id).map(p => +p.pengadil_luar_id));
        this.availableLuar = (res.data || []).filter((p: any) => !luarInPool.has(p.id));
      },
    });
    // Load registered referees not already in pool
    this.api.get<any>('get-active-referees.php').subscribe({
      next: (res) => {
        const regInPool = new Set(this.poolList.filter(p => p.pengadil_id).map(p => +p.pengadil_id));
        this.availableBerdaftar = (res.data || []).filter((p: any) => !regInPool.has(p.id));
      },
      error: () => { this.availableBerdaftar = []; },
    });
  }

  get filteredAvailable(): any[] {
    const s = this.poolSearchText.toLowerCase();
    const list = this.poolTab === 'berdaftar' ? this.availableBerdaftar : this.availableLuar;
    if (!s) return list;
    return list.filter(p => {
      const nama = (p.nama_penuh || p.nama || '').toLowerCase();
      const wilayah = `${p.daerah || ''} ${p.negeri || ''}`.toLowerCase();
      return nama.includes(s) || wilayah.includes(s);
    });
  }

  private currentPoolSet(): Set<number> {
    return this.poolTab === 'berdaftar' ? this.selectedBerdaftarIds : this.selectedLuarIds;
  }

  isPoolSelected(id: number): boolean {
    return this.currentPoolSet().has(id);
  }

  togglePoolSelect(id: number): void {
    const set = this.currentPoolSet();
    if (set.has(id)) set.delete(id);
    else set.add(id);
  }

  get totalPoolSelected(): number {
    return this.selectedBerdaftarIds.size + this.selectedLuarIds.size;
  }

  addToPool(): void {
    const items = [
      ...Array.from(this.selectedBerdaftarIds).map(id => ({ pengadil_id: id })),
      ...Array.from(this.selectedLuarIds).map(id => ({ pengadil_luar_id: id })),
    ];
    if (items.length === 0) return;
    this.addingToPool = true;
    this.api.post<any>('pool-pengadil.php', { kejohanan_id: this.selectedKejohanan!.id, items }).subscribe({
      next: (res) => {
        this.toast.show(res.message, 'success');
        this.addingToPool = false;
        this.selectedBerdaftarIds = new Set();
        this.selectedLuarIds = new Set();
        this.poolMatchSummary = null;
        this.loadPool(this.selectedKejohanan!.id);
        this.loadAvailableForPool();
      },
      error: (err) => { this.toast.apiError(err, 'Ralat.'); this.addingToPool = false; },
    });
  }

  downloadPoolMatchTemplate(): void {
    const header = ['Nama', 'No IC', 'No Tel', 'Emel'];
    const sample = [
      ['Ahmad bin Ali', '880101015523', '0123456789', 'ahmad@email.com'],
      ['Muthu a/l Raju', '', '0198765432', ''],
    ];
    const ws = XLSX.utils.aoa_to_sheet([header, ...sample]);
    ws['!cols'] = [{ wch: 30 }, { wch: 16 }, { wch: 15 }, { wch: 25 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Senarai Pengadil');
    XLSX.writeFile(wb, 'template-pool-pengadil.xlsx');
  }

  /** Upload Excel → auto-tick padanan dalam senarai berdaftar & luar (client-side). */
  onPoolExcelSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const wb = XLSX.read(data, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
      if (rows.length < 2) {
        this.toast.show('Fail kosong atau tiada data selepas header.', 'error');
        return;
      }

      const headerRow = rows[0].map((h: any) => String(h).toLowerCase().trim());
      const col: Record<string, number> = {};
      headerRow.forEach((h: string, idx: number) => {
        if (h.includes('nama')) col['nama'] = idx;
        else if (h.includes('ic') || h.includes('kp')) col['ic'] = idx;
        else if (h.includes('tel') || h.includes('phone') || h.includes('telefon')) col['tel'] = idx;
        else if (h.includes('emel') || h.includes('email')) col['emel'] = idx;
      });
      if (!('nama' in col) && !('ic' in col)) {
        this.toast.show('Header "Nama" atau "No IC" diperlukan dalam fail.', 'error');
        return;
      }

      const digits = (s: any) => String(s ?? '').replace(/[^0-9]/g, '');
      const norm = (s: any) => String(s ?? '').toLowerCase().trim();

      // Indeks senarai tersedia (yang belum dalam pool)
      const regByIc = new Map<string, any>(), regByPhone = new Map<string, any>(), regByEmail = new Map<string, any>(), regByName = new Map<string, any>();
      for (const r of this.availableBerdaftar) {
        const ic = digits(r.no_kp ?? r.no_ic); if (ic) regByIc.set(ic, r);
        const ph = digits(r.no_telefon); if (ph) regByPhone.set(ph, r);
        const em = norm(r.email); if (em) regByEmail.set(em, r);
        const nm = norm(r.nama_penuh); if (nm) regByName.set(nm, r);
      }
      const luarByPhone = new Map<string, any>(), luarByEmail = new Map<string, any>(), luarByName = new Map<string, any>();
      for (const l of this.availableLuar) {
        const ph = digits(l.no_tel); if (ph) luarByPhone.set(ph, l);
        const em = norm(l.emel); if (em) luarByEmail.set(em, l);
        const nm = norm(l.nama); if (nm) luarByName.set(nm, l);
      }
      // Untuk kesan "sudah dalam pool" (dikecualikan dari senarai tersedia)
      const poolNames = new Set(this.poolList.map(p => norm(p.nama)));
      const poolPhones = new Set(this.poolList.map(p => digits(p.no_tel)).filter(Boolean));

      let berdaftar = 0, luar = 0, alreadyInPool = 0;
      const notFound: string[] = [];
      for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0) continue;
        const nama = 'nama' in col ? String(row[col['nama']] ?? '').trim() : '';
        const ic = 'ic' in col ? digits(row[col['ic']]) : '';
        const tel = 'tel' in col ? digits(row[col['tel']]) : '';
        const em = 'emel' in col ? norm(row[col['emel']]) : '';
        if (!nama && !ic && !tel && !em) continue;
        const nm = norm(nama);

        // Padan berdaftar: IC → telefon → emel → nama
        const reg = (ic && regByIc.get(ic)) || (tel && regByPhone.get(tel)) || (em && regByEmail.get(em)) || (nm && regByName.get(nm));
        if (reg) { this.selectedBerdaftarIds.add(reg.id); berdaftar++; continue; }
        // Padan luar: telefon → emel → nama
        const lr = (tel && luarByPhone.get(tel)) || (em && luarByEmail.get(em)) || (nm && luarByName.get(nm));
        if (lr) { this.selectedLuarIds.add(lr.id); luar++; continue; }
        // Tiada dalam senarai tersedia — mungkin sudah dalam pool
        if ((nm && poolNames.has(nm)) || (tel && poolPhones.has(tel))) { alreadyInPool++; continue; }
        notFound.push(nama || ic || tel || em);
      }

      this.poolMatchSummary = { matched: berdaftar + luar, berdaftar, luar, alreadyInPool, notFound };
      const parts = [`${berdaftar + luar} dipadan & ditanda (${berdaftar} Pahang, ${luar} luar).`];
      if (alreadyInPool > 0) parts.push(`${alreadyInPool} sudah dalam pool.`);
      if (notFound.length > 0) parts.push(`${notFound.length} tidak dijumpai.`);
      this.toast.show(parts.join(' '), notFound.length ? 'info' : 'success');
    };
    reader.readAsArrayBuffer(file);
    input.value = '';
  }

  removeFromPool(poolId: number): void {
    this.api.delete<any>(`pool-pengadil.php?id=${poolId}`).subscribe({
      next: (res) => {
        this.toast.show(res.message, 'success');
        this.loadPool(this.selectedKejohanan!.id);
      },
      error: (err) => this.toast.apiError(err, 'Ralat.'),
    });
  }

  switchPoolTab(tab: 'berdaftar' | 'luar'): void {
    // Kekalkan pilihan merentas tab (penting untuk auto-tick dari Excel)
    this.poolTab = tab;
  }

  // ===================== JADUAL =====================

  onKejohananSelect(id: number | null): void {
    if (!id) {
      this.cancelTournamentRequests();
      this.closeTelegramOnboardingModal();
      this.selectedKejohanan = null;
      this.selectedKejohananId = null;
      this.jadualList = [];
      this.jadualLantikanData = null;
      this.jadualSearch = '';
      this.changeJadualDate('');
      this.poolList = [];
      this.resetPengerusiState();
      return;
    }
    const k = this.kejohananList.find(x => x.id === id);
    if (k) this.selectKejohanan(k);
  }

  get filteredJadualList(): any[] {
    return this.jadualList.filter((j: any) =>
      (!this.jadualDateFilter() || j.tarikh?.slice(0, 10) === this.jadualDateFilter())
      && matchesJadualSearch(j, this.jadualSearch, true)
    );
  }

  loadJadual(kejohananId: number): void {
    this.jadualRequest?.unsubscribe();
    this.loadingJadual = true;
    this.jadualError.set('');
    this.selectedJadualIds.clear();
    this.jadualRequest = this.api.get<any>('jadual-perlawanan.php', { kejohanan_id: kejohananId.toString() }).subscribe({
      next: (res) => {
        this.jadualList = res.error ? [] : this.sortJadualBySchedule(res.data ?? []);
        const target = this.editTarget();
        if (!res.error && this.auth.currentUser?.role === 'Admin' && target?.get('kejohanan') === String(kejohananId) && target.has('ubah')) {
          this.editTarget.set(null);
          const fixture = this.jadualList.find(item => String(item.id) === target.get('ubah'));
          if (fixture) this.openEditJadual(fixture);
          else this.toast.show('Perlawanan tidak ditemui dalam kejohanan ini.', 'error');
        }
        if (res.error) this.jadualError.set(res.message || 'Gagal memuatkan jadual perlawanan.');
        this.loadingJadual = false;
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.loadingJadual = false;
        this.jadualList = [];
        this.jadualError.set(err?.error?.message || 'Ralat memuatkan jadual perlawanan.');
        this.cdr.markForCheck();
      },
    });
  }

  openAddJadual(): void {
    this.editingJadual = null;
    this.jadualForm = { no_perlawanan: '', tarikh: '', masa: '', kategori: '', peringkat: '', kumpulan: '', pasukan_home: '', pasukan_away: '', tempat: '', pasukan_home_daerah: '', pasukan_home_negeri: '', pasukan_away_daerah: '', pasukan_away_negeri: '' };
    this.showJadualModal = true;
  }

  openEditJadual(j: any): void {
    this.editingJadual = j;
    this.jadualForm = {
      no_perlawanan: j.no_perlawanan, tarikh: j.tarikh, masa: j.masa?.slice(0, 5) || '',
      kategori: j.kategori || '', peringkat: j.peringkat || '', kumpulan: j.kumpulan || '',
      pasukan_home: j.pasukan_home || '', pasukan_away: j.pasukan_away || '', tempat: j.tempat || '',
      pasukan_home_daerah: j.pasukan_home_daerah || '', pasukan_home_negeri: j.pasukan_home_negeri || '',
      pasukan_away_daerah: j.pasukan_away_daerah || '', pasukan_away_negeri: j.pasukan_away_negeri || '',
    };
    this.showJadualModal = true;
  }

  saveJadual(): void {
    if (!this.jadualForm.tarikh || !this.jadualForm.masa) {
      this.toast.show('Tarikh dan masa diperlukan.', 'error'); return;
    }
    this.savingJadual = true;
    const obs = this.editingJadual
      ? this.api.put<any>('jadual-perlawanan.php', { id: this.editingJadual.id, ...this.jadualForm })
      : this.api.post<any>('jadual-perlawanan.php', { kejohanan_id: this.selectedKejohanan!.id, ...this.jadualForm });
    obs.subscribe({
      next: (res) => {
        this.toast.show(res.message || 'Berjaya.', 'success');
        this.showJadualModal = false;
        this.savingJadual = false;
        if (this.editingJadual && this.selectedJadual?.id === this.editingJadual.id) {
          this.selectedJadual = { ...this.selectedJadual, ...this.jadualForm };
        }
        this.loadJadual(this.selectedKejohanan!.id);
      },
      error: (err) => { this.toast.apiError(err, 'Ralat.'); this.savingJadual = false; },
    });
  }

  deleteJadual(id: number, no: string): void {
    this.confirmTitle = 'Padam Perlawanan';
    this.confirmMessage = `Padam perlawanan ${no}? Perlawanan yang masih mempunyai lantikan atau laporan tidak boleh dipadam.`;
    this.confirmFn = () => {
      this.api.delete<any>(`jadual-perlawanan.php?id=${id}`).subscribe({
        next: (res) => { this.toast.show(res.message, 'success'); this.loadJadual(this.selectedKejohanan!.id); },
        error: (err) => this.toast.apiError(err, 'Ralat.'),
      });
    };
    this.showConfirmModal = true;
  }

  toggleJadual(id: number): void {
    if (this.selectedJadualIds.has(id)) this.selectedJadualIds.delete(id);
    else this.selectedJadualIds.add(id);
  }

  toggleAllJadual(): void {
    if (this.isAllJadualSelected()) {
      this.filteredJadualList.forEach(j => this.selectedJadualIds.delete(j.id));
    } else {
      this.filteredJadualList.forEach(j => this.selectedJadualIds.add(j.id));
    }
  }

  isAllJadualSelected(): boolean {
    return this.filteredJadualList.length > 0
      && this.filteredJadualList.every(j => this.selectedJadualIds.has(j.id));
  }

  bulkDeleteJadual(): void {
    const ids = Array.from(this.selectedJadualIds);
    if (ids.length === 0) return;
    this.confirmTitle = 'Padam Pukal';
    this.confirmMessage = `Padam ${ids.length} perlawanan yang dipilih?`;
    this.confirmType = 'danger';
    this.confirmBtnText = 'Padam';
    this.confirmFn = () => {
      this.api.post<any>('jadual-perlawanan.php?action=bulk_delete', { ids }).subscribe({
        next: (res) => {
          this.toast.show(res.message, 'success');
          this.selectedJadualIds.clear();
          this.loadJadual(this.selectedKejohanan!.id);
        },
        error: (err) => this.toast.apiError(err, 'Ralat memadam.'),
      });
    };
    this.showConfirmModal = true;
  }

  // ===================== JADUAL UPLOAD =====================

  openJadualUploadModal(): void {
    this.showJadualUploadModal = true;
    this.jadualUploadPreview = [];
    this.jadualUploadErrors = [];
    this.jadualUploadFileName = '';
    this.jadualUploadDone = false;
    this.jadualUploadInserted = 0;
  }

  downloadJadualTemplate(): void {
    const header = ['No Perlawanan', 'Tarikh', 'Masa', 'Kategori', 'Peringkat', 'Kumpulan', 'Pasukan Home', 'Pasukan Away', 'Padang', 'Daerah Home', 'Negeri Home', 'Daerah Away', 'Negeri Away'];
    const sample = [
      ['1', '2024-09-04', '08:00', 'B15', 'Kumpulan', 'A', 'MSS Pahang', 'MSS Selangor', 'Padang 1', '', 'Pahang', '', 'Selangor'],
      ['2', '2024-09-04', '09:15', 'B15', 'Kumpulan', 'B', 'MSS Johor', 'MSS Perak', 'Padang 2', '', 'Johor', '', 'Perak'],
      ['3', '2024-09-05', '15:30', 'B15', 'Suku Akhir', '', 'MSS Kedah', 'MSS Sabah', 'Padang 1', '', 'Kedah', '', 'Sabah'],
      ['4', '2024-09-06', '10:00', 'B18', 'Akhir', '', 'Kelab A', 'Kelab B', 'Padang 1', 'Kuantan', 'Pahang', 'Temerloh', 'Pahang'],
    ];
    const ws = XLSX.utils.aoa_to_sheet([header, ...sample]);
    ws['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 8 }, { wch: 10 }, { wch: 16 }, { wch: 10 }, { wch: 25 }, { wch: 25 }, { wch: 22 }, ...Array.from({ length: 4 }, () => ({ wch: 20 }))];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Jadual Perlawanan');
    XLSX.writeFile(wb, 'template-jadual-perlawanan.xlsx');
  }

  onJadualFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.jadualUploadFileName = file.name;
    this.jadualUploadPreview = [];
    this.jadualUploadErrors = [];
    this.jadualUploadDone = false;

    const reader = new FileReader();
    reader.onload = (e) => {
      const data = new Uint8Array(e.target?.result as ArrayBuffer);
      const wb = XLSX.read(data, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });

      if (rows.length < 2) {
        this.jadualUploadErrors = ['Fail kosong atau tiada data selepas header.'];
        return;
      }

      const headerRow = rows[0].map((h: any) => String(h).toLowerCase().trim());
      const colMap: Record<string, number> = {};
      headerRow.forEach((h: string, idx: number) => {
        const side = h.includes('home') || h.includes('tuan') ? 'home'
          : h.includes('away') || h.includes('tetamu') || h.includes('pelawat') ? 'away' : null;
        if (side && (h.includes('daerah') || h.includes('district'))) colMap[`pasukan_${side}_daerah`] = idx;
        else if (side && (h.includes('negeri') || h.includes('state'))) colMap[`pasukan_${side}_negeri`] = idx;
        else if (h.includes('no') && (h.includes('per') || h.includes('match'))) colMap['no_perlawanan'] = idx;
        else if (h.includes('tarikh') || h.includes('date')) colMap['tarikh'] = idx;
        else if (h.includes('masa') || h.includes('time')) colMap['masa'] = idx;
        else if (h.includes('kategori') || h.includes('category')) colMap['kategori'] = idx;
        else if (h.includes('peringkat') || h.includes('stage') || h.includes('round')) colMap['peringkat'] = idx;
        else if (h.includes('kump') && !h.includes('tahap')) colMap['kumpulan'] = idx;
        else if (h.includes('home') || h.includes('tuan')) colMap['pasukan_home'] = idx;
        else if (h.includes('away') || h.includes('tetamu') || h.includes('lawan')) colMap['pasukan_away'] = idx;
        else if (h.includes('padang') || h.includes('tempat') || h.includes('venue')) colMap['tempat'] = idx;
        else if (h.includes('perlawanan') || h.includes('match')) {
          if (!('pasukan_home' in colMap)) colMap['perlawanan'] = idx;
        }
      });

      if (!('tarikh' in colMap) || !('masa' in colMap)) {
        this.jadualUploadErrors = ['Header "Tarikh" dan "Masa" diperlukan dalam fail.'];
        return;
      }

      const parsed: any[] = [];
      for (let i = 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.length === 0) continue;

        let tarikh = String(r[colMap['tarikh']] ?? '').trim();
        let masa = String(r[colMap['masa']] ?? '').trim();
        if (!tarikh && !masa) continue;

        // Handle Excel serial dates
        const rawTarikh = r[colMap['tarikh']];
        if (typeof rawTarikh === 'number') {
          const d = XLSX.SSF.parse_date_code(rawTarikh);
          tarikh = `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
        }

        // Parse perlawanan column "Home LWN Away" if no separate home/away columns
        let home = 'pasukan_home' in colMap ? String(r[colMap['pasukan_home']] ?? '').trim() : '';
        let away = 'pasukan_away' in colMap ? String(r[colMap['pasukan_away']] ?? '').trim() : '';
        if (!home && !away && 'perlawanan' in colMap) {
          const pStr = String(r[colMap['perlawanan']] ?? '');
          const parts = pStr.split(/\s+(?:lwn|lawan|vs|v\.?s\.?)\s+/i);
          if (parts.length === 2) {
            home = parts[0].trim();
            away = parts[1].trim();
          }
        }

        parsed.push({
          no_perlawanan: 'no_perlawanan' in colMap ? String(r[colMap['no_perlawanan']] ?? '').trim() : '',
          tarikh,
          masa,
          kategori: 'kategori' in colMap ? String(r[colMap['kategori']] ?? '').trim() : '',
          peringkat: 'peringkat' in colMap ? String(r[colMap['peringkat']] ?? '').trim() : '',
          kumpulan: 'kumpulan' in colMap ? String(r[colMap['kumpulan']] ?? '').trim() : '',
          pasukan_home: home,
          pasukan_away: away,
          ...Object.fromEntries(['pasukan_home_daerah', 'pasukan_home_negeri', 'pasukan_away_daerah', 'pasukan_away_negeri']
            .map(field => [field, field in colMap ? String(r[colMap[field]] ?? '').trim() : ''])),
          tempat: 'tempat' in colMap ? String(r[colMap['tempat']] ?? '').trim() : '',
        });
      }

      this.jadualUploadPreview = parsed;
      if (parsed.length === 0) {
        this.jadualUploadErrors = ['Tiada data sah dijumpai dalam fail.'];
      }
    };
    reader.readAsArrayBuffer(file);
    input.value = '';
  }

  submitJadualUpload(): void {
    if (this.jadualUploadPreview.length === 0 || !this.selectedKejohanan) return;
    this.jadualUploading = true;
    this.api.post<any>('jadual-upload.php', {
      kejohanan_id: this.selectedKejohanan.id,
      data: this.jadualUploadPreview,
    }).subscribe({
      next: (res) => {
        this.jadualUploading = false;
        this.jadualUploadErrors = res.errors || [];
        this.jadualUploadDone = true;
        this.jadualUploadInserted = res.inserted || 0;
        this.jadualUploadPreview = [];
        if (res.inserted > 0) {
          this.toast.show(res.message, 'success');
          this.loadJadual(this.selectedKejohanan!.id);
        } else {
          this.toast.apiError(res, 'Tiada data ditambah.');
        }
      },
      error: (err) => {
        this.jadualUploading = false;
        this.toast.apiError(err, 'Ralat muat naik.');
      },
    });
  }

  // ===================== LANTIKAN =====================

  openLantikan(j: any): void {
    if (j.kejohanan_id && Number(j.kejohanan_id) !== Number(this.selectedKejohananId)) {
      this.onKejohananSelect(Number(j.kejohanan_id));
    }
    this.selectedJadual = j;
    this.activeTab = 'lantikan';
    this.loadLantikan(j.id);
  }

  loadLantikan(jadualId: number): void {
    this.lantikanRequest?.unsubscribe();
    this.loadingLantikan = true;
    this.lantikanList = [];
    this.refereeList = [];
    this.selectedReferee = {};
    this.activeJawatan = null;
    this.refereeSearch = '';
    this.refereeJenisFilter = '';
    this.refereeFrequency.set('all');
    this.expandedAuditId = null;
    this.auditData.clear();
    this.lantikanRequest = this.api.get<{ data: any[]; referees: AppointmentPoolOfficial[] }>(
      'lantikan.php', { jadual_id: jadualId.toString() },
    ).subscribe({
      next: (res) => {
        this.lantikanList = res.data || [];
        this.refereeList = res.referees || [];
        this.loadingLantikan = false;
      },
      error: () => this.loadingLantikan = false,
    });
  }

  getAssignment(jawatan: string): any {
    return this.lantikanList.find(a => a.jawatan === jawatan) || null;
  }

  toggleAppointmentAudit(lantikanId: number): void {
    if (this.expandedAuditId === lantikanId) {
      this.expandedAuditId = null;
      return;
    }
    this.expandedAuditId = lantikanId;
    this.loadAppointmentAudit(lantikanId);
  }

  loadAppointmentAudit(lantikanId: number): void {
    this.auditLoadingIds.add(lantikanId);
    this.api.get<{ data: LantikanAuditData }>('lantikan-audit.php', {
      lantikan_id: lantikanId.toString(),
    }).subscribe({
      next: (res) => {
        this.auditData.set(lantikanId, res.data);
        this.auditLoadingIds.delete(lantikanId);
      },
      error: (err) => {
        this.auditLoadingIds.delete(lantikanId);
        this.toast.apiError(err, 'Ralat memuatkan log lantikan.');
      },
    });
  }

  prepareDirectLinks(lantikanId: number): void {
    this.auditLoadingIds.add(lantikanId);
    this.api.post<{ message: string; data: LantikanAuditData }>('lantikan-audit.php', {
      action: 'prepare_links',
      lantikan_id: lantikanId,
    }).subscribe({
      next: (res) => {
        this.auditData.set(lantikanId, res.data);
        this.auditLoadingIds.delete(lantikanId);
        this.toast.show(res.message, 'success');
      },
      error: (err) => {
        this.auditLoadingIds.delete(lantikanId);
        this.toast.apiError(err, 'Ralat menyediakan pautan.');
      },
    });
  }

  async copyDirectLink(lantikanId: number, linkType: DirectLinkType, linkUrl: string): Promise<void> {
    try {
      await this.copyText(linkUrl);
    } catch {
      this.toast.show('Pautan tidak dapat disalin oleh pelayar.', 'error');
      return;
    }

    this.api.post<{ message: string }>('lantikan-audit.php', {
      action: 'record_copy',
      lantikan_id: lantikanId,
      link_type: linkType,
    }).subscribe({
      next: () => {
        this.toast.show('Pautan disalin dan direkodkan.', 'success');
        this.loadAppointmentAudit(lantikanId);
      },
      error: (err) => this.toast.apiError(err, 'Pautan disalin tetapi log salinan gagal direkodkan.'),
    });
  }

  confirmManualDelivery(lantikanId: number, deliveryType: ManualDeliveryType): void {
    const startsDeadline = deliveryType === 'appointment';
    this.confirmTitle = startsDeadline ? 'Sahkan Pautan Sudah Dihantar' : 'Rekod Penghantaran Manual';
    this.confirmMessage = startsDeadline
      ? 'Pastikan pautan Terima/Tolak benar-benar sudah dihantar kepada pegawai. Tempoh jawapan akan bermula sekarang.'
      : 'Tandakan bahawa pautan ini benar-benar sudah dihantar kepada pegawai?';
    this.confirmType = 'warning';
    this.confirmBtnText = 'Ya, Sudah Dihantar';
    this.confirmFn = () => this.markManualDelivery(lantikanId, deliveryType);
    this.showConfirmModal = true;
  }

  confirmAdminAcceptanceOverride(assignment: any): void {
    const wasAutoRejected = this.isAutoTolak(assignment);
    this.confirmTitle = wasAutoRejected
      ? 'Sahkan Penerimaan Lewat'
      : 'Betulkan Penolakan KUP';
    this.confirmMessage = wasAutoRejected
      ? `Gunakan hanya selepas ${assignment.nama_penuh} sendiri mengesahkan bahawa beliau menerima lantikan ${assignment.jawatan}. Status akan ditukar daripada Ditolak Automatik kepada Diterima dan tindakan Admin direkodkan dalam audit.`
      : `Gunakan hanya selepas ${assignment.nama_penuh} mengesahkan bahawa penolakan lantikan ${assignment.jawatan} dibuat secara tersilap dan beliau bersetuju bertugas. Sebab penolakan asal serta tindakan Admin akan dikekalkan dalam audit.`;
    this.confirmType = 'warning';
    this.confirmBtnText = 'Ya, Sahkan Terima';
    this.confirmFn = () => this.adminOverrideAcceptance(assignment.id);
    this.showConfirmModal = true;
  }

  auditEventLabel(eventType: string): string {
    const labels: Record<string, string> = {
      appointment_backfilled: 'Rekod awal dibawa masuk',
      appointment_created: 'Lantikan diwujudkan',
      appointment_reassigned: 'Pegawai diganti',
      appointment_reviewed: 'Lantikan disemak',
      appointment_links_prepared: 'Pautan lantikan disediakan',
      direct_links_prepared: 'Pautan terus disediakan Admin',
      direct_link_copied: 'Pautan disalin Admin',
      appointment_notification: 'Notifikasi lantikan',
      appointment_dispatched: 'Penghantaran lantikan',
      manual_delivery_confirmed: 'Penghantaran manual disahkan',
      appointment_auto_rejected: 'Ditolak automatik selepas tempoh tamat',
      appointment_response: 'Jawapan pegawai',
      appointment_admin_acceptance_override: 'Penerimaan disahkan Admin',
      ra_form_notification: 'Notifikasi borang Penilai Pengadil',
      ra_form_dispatched: 'Penghantaran borang Penilai Pengadil',
      appointment_status_changed: 'Status lantikan diubah',
      appointment_deleted: 'Lantikan dibuang',
      cancellation_notification: 'Notifikasi pembatalan',
      telegram_account_linked: 'Telegram berjaya dipaut',
    };
    return labels[eventType] || eventType.replaceAll('_', ' ');
  }

  auditStatusClass(status: string): string {
    if (status === 'success') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (status === 'failed') return 'bg-rose-50 text-rose-700 border-rose-200';
    if (status === 'skipped') return 'bg-amber-50 text-amber-700 border-amber-200';
    return 'bg-slate-50 text-slate-600 border-slate-200';
  }

  private markManualDelivery(lantikanId: number, deliveryType: ManualDeliveryType): void {
    this.auditLoadingIds.add(lantikanId);
    this.api.post<{ message: string; data: LantikanAuditData }>('lantikan-audit.php', {
      action: 'mark_manual_delivery',
      lantikan_id: lantikanId,
      delivery_type: deliveryType,
    }).subscribe({
      next: (res) => {
        this.auditData.set(lantikanId, res.data);
        this.auditLoadingIds.delete(lantikanId);
        this.toast.show(res.message, 'success');
        if (this.selectedJadual) this.loadLantikan(this.selectedJadual.id);
      },
      error: (err) => {
        this.auditLoadingIds.delete(lantikanId);
        this.toast.apiError(err, 'Ralat merekodkan penghantaran manual.');
      },
    });
  }

  private adminOverrideAcceptance(lantikanId: number): void {
    this.auditLoadingIds.add(lantikanId);
    this.api.post<{ message: string; data: LantikanAuditData }>('lantikan-audit.php', {
      action: 'admin_override_acceptance',
      lantikan_id: lantikanId,
    }).subscribe({
      next: (res) => {
        this.auditData.set(lantikanId, res.data);
        this.auditLoadingIds.delete(lantikanId);
        this.toast.show(res.message, 'success');
        if (this.selectedJadual) this.loadLantikan(this.selectedJadual.id);
      },
      error: (err) => {
        this.auditLoadingIds.delete(lantikanId);
        this.toast.apiError(err, 'Ralat mengesahkan penerimaan lewat.');
      },
    });
  }

  private async copyText(value: string): Promise<void> {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    if (!copied) throw new Error('Clipboard unavailable');
  }

  hasRequiredSlotsInCurrentMatch(): boolean {
    return this.requiredJawatan.every((jawatan) => {
      const assignment = this.getAssignment(jawatan);
      return assignment && ['Belum Jawab', 'Diterima'].includes(assignment.status);
    });
  }

  missingRequiredSlots(): string[] {
    return this.requiredJawatan.filter((jawatan) => {
      const assignment = this.getAssignment(jawatan);
      return !assignment || !['Belum Jawab', 'Diterima'].includes(assignment.status);
    });
  }

  activeSlotCountCurrentMatch(): number {
    return this.lantikanList.filter((assignment) =>
      ['Belum Jawab', 'Diterima'].includes(assignment.status)
    ).length;
  }

  hasRequiredSlots(assignments: Record<string, { status_lantikan?: string } | null | undefined>): boolean {
    return this.requiredJawatan.every((jawatan) => {
      const assignment = assignments[jawatan];
      return assignment && ['Belum Jawab', 'Diterima'].includes(assignment.status_lantikan || '');
    });
  }

  assignReferee(jawatan: string): void {
    const val = this.selectedReferee[jawatan];
    if (!val || !this.selectedJadual) return;

    // Parse composite key: "reg_123" or "luar_456"
    const body: any = { jadual_id: this.selectedJadual.id, jawatan };
    if (val.startsWith('reg_')) {
      body.pengadil_id = +val.substring(4);
    } else if (val.startsWith('luar_')) {
      body.pengadil_luar_id = +val.substring(5);
    } else {
      body.pengadil_id = +val;
    }

    this.api.post<any>('lantikan.php', body).subscribe({
      next: (res) => {
        this.toast.show(res.message, 'success');
        this.loadLantikan(this.selectedJadual.id);
        this.selectedReferee[jawatan] = '';
      },
      error: (err) => this.toast.apiError(err, 'Ralat melantik.'),
    });
  }

  removeLantikan(id: number, jawatan: string): void {
    this.confirmTitle = 'Buang Lantikan';
    this.confirmMessage = `Buang lantikan untuk ${jawatan}?`;
    this.confirmType = 'danger';
    this.confirmBtnText = 'Buang';
    this.confirmFn = () => {
      this.api.delete<any>(`lantikan.php?id=${id}`).subscribe({
        next: (res) => { this.toast.show(res.message, 'success'); this.loadLantikan(this.selectedJadual!.id); },
        error: (err) => this.toast.apiError(err, 'Ralat.'),
      });
    };
    this.showConfirmModal = true;
  }

  sendNotification(): void {
    if (!this.selectedJadual) return;
    const pending = this.lantikanList.filter(a => a.status === 'Belum Jawab');
    if (!this.hasRequiredSlotsInCurrentMatch()) {
      this.toast.show(`Slot wajib belum lengkap: ${this.missingRequiredSlots().join(', ')}.`, 'error');
      return;
    }
    if (pending.length === 0) {
      this.toast.show('Tiada pengadil dengan status Belum Jawab untuk dihantar notifikasi.', 'error');
      return;
    }
    this.confirmTitle = 'Hantar Notifikasi';
    this.confirmMessage = `Hantar notifikasi kepada ${pending.length} pegawai perlawanan (status Belum Jawab)?`;
    this.confirmType = 'warning';
    this.confirmBtnText = 'Hantar';
    this.confirmFn = () => {
      this.sendingNotif = true;
      this.api.post<any>('lantikan.php', { action: 'notify', jadual_id: this.selectedJadual.id }, NOTIFY_TIMEOUT_MS).subscribe({
        next: (res) => { this.toast.show(res.message, 'success'); this.sendingNotif = false; this.loadLantikan(this.selectedJadual!.id); },
        error: (err) => { this.toast.apiError(err, 'Ralat.'); this.sendingNotif = false; },
      });
    };
    this.showConfirmModal = true;
  }

  toggleMatch(id: number): void {
    if (this.selectedMatchIds.has(id)) this.selectedMatchIds.delete(id);
    else this.selectedMatchIds.add(id);
  }

  toggleAllMatches(): void {
    const selectable = this.getSelectableMatches();
    if (selectable.length === this.selectedMatchIds.size && selectable.every(j => this.selectedMatchIds.has(j.id))) {
      this.selectedMatchIds.clear();
    } else {
      selectable.forEach(j => this.selectedMatchIds.add(j.id));
    }
  }

  getSelectableMatches(): any[] {
    if (!this.jadualLantikanData?.jadual) return [];
    return this.jadualLantikanGrouped.flatMap(group => group.matches).filter((j: any) => {
      if (j.is_started) return false;
      const assignments = j.assignments || {};
      return this.hasRequiredSlots(assignments)
        && Object.values(assignments).some((a: any) => a && a.status_lantikan === 'Belum Jawab');
    });
  }

  isAllSelected(): boolean {
    const selectable = this.getSelectableMatches();
    return selectable.length > 0 && selectable.every(j => this.selectedMatchIds.has(j.id));
  }

  sendBulkNotification(): void {
    if (!this.selectedKejohananId || !this.jadualLantikanData) return;
    const ids = Array.from(this.selectedMatchIds);
    if (ids.length === 0) {
      this.toast.show('Sila pilih perlawanan yang ingin dihantar notifikasi.', 'error');
      return;
    }
    const matchLabel = ids.length === 1 ? '1 perlawanan' : `${ids.length} perlawanan`;
    this.confirmTitle = 'Hantar Notifikasi';
    this.confirmMessage = `Hantar notifikasi lantikan kepada semua pegawai (Belum Jawab) bagi ${matchLabel} yang dipilih?`;
    this.confirmType = 'warning';
    this.confirmBtnText = 'Hantar';
    this.confirmFn = () => {
      this.sendingNotif = true;
      this.sendNotificationBatch(ids, {});
    };
    this.showConfirmModal = true;
  }

  /** The server sends a limited number of officials per request and returns the rest. */
  private sendNotificationBatch(ids: number[], totals: Record<string, number>): void {
    this.api.post<any>('lantikan.php', {
      action: 'notify_all',
      kejohanan_id: this.selectedKejohananId,
      jadual_ids: ids,
    }, NOTIFY_TIMEOUT_MS).subscribe({
      next: (res) => {
        for (const key of ['total_assignments', 'matches_processed', 'email_sent', 'tg_sent', 'tg_skipped',
          'delivery_failed', 'matches_skipped_incomplete', 'matches_skipped_started', 'matches_skipped_channel', 'matches_skipped_inactive']) {
          totals[key] = (totals[key] || 0) + Number(res[key] || 0);
        }
        const remaining: number[] = res.remaining_jadual_ids || [];
        if (remaining.length) {
          this.toast.show(`Menghantar notifikasi... ${remaining.length} perlawanan lagi.`, 'info');
          this.sendNotificationBatch(remaining, totals);
          return;
        }
        this.toast.show(this.notificationSummary(totals), totals['delivery_failed'] ? 'warning' : 'success');
        this.sendingNotif = false;
        this.selectedMatchIds.clear();
        this.loadJadualLantikan();
      },
      error: (err) => {
        const sent = totals['total_assignments'] || 0;
        this.toast.apiError(err, `Penghantaran notifikasi terhenti selepas ${sent} lantikan diproses.`);
        this.sendingNotif = false;
        this.loadJadualLantikan();
      },
    });
  }

  private notificationSummary(t: Record<string, number>): string {
    const parts = [`${t['total_assignments'] || 0} notifikasi dihantar untuk ${t['matches_processed'] || 0} perlawanan.`];
    if (t['email_sent']) parts.push(`${t['email_sent']} emel dihantar.`);
    if (t['tg_sent']) parts.push(`${t['tg_sent']} Telegram dihantar.`);
    if (t['matches_skipped_started']) parts.push(`${t['matches_skipped_started']} perlawanan yang telah bermula dilangkau.`);
    if (t['matches_skipped_incomplete']) parts.push(`${t['matches_skipped_incomplete']} perlawanan tanpa Pengadil, AR1 dan AR2 lengkap dilangkau.`);
    if (t['matches_skipped_channel']) parts.push(`${t['matches_skipped_channel']} perlawanan dilangkau kerana pengadil belum menghubungkan Telegram atau aplikasi mudah alih.`);
    if (t['matches_skipped_inactive']) parts.push(`${t['matches_skipped_inactive']} perlawanan dilangkau kerana mempunyai pegawai tidak aktif.`);
    if (t['delivery_failed']) parts.push(`${t['delivery_failed']} lantikan gagal dihantar dan tempoh jawapannya belum bermula.`);
    return parts.join(' ');
  }

  hasUnnotified(j: any): boolean {
    const assignments = j.assignments || {};
    return this.hasRequiredSlots(assignments)
      && Object.values(assignments).some((a: any) => a && a.status_lantikan === 'Belum Jawab' && !a.notif_hantar);
  }

  sendMatchNotification(jadualId: number): void {
    const match = this.jadualLantikanGrouped
      .flatMap((group) => group.matches)
      .find((item: any) => item.id === jadualId);
    if (!match || !this.hasRequiredSlots(match.assignments || {})) {
      this.toast.show('Slot wajib Pengadil, AR1 dan AR2 mesti lengkap sebelum lantikan dihantar.', 'error');
      return;
    }
    this.confirmTitle = 'Hantar Notifikasi';
    this.confirmMessage = 'Hantar notifikasi kepada semua pegawai (Belum Jawab) untuk perlawanan ini?';
    this.confirmType = 'warning';
    this.confirmBtnText = 'Hantar';
    this.confirmFn = () => {
      this.sendingNotif = true;
      this.api.post<any>('lantikan.php', { action: 'notify', jadual_id: jadualId }, NOTIFY_TIMEOUT_MS).subscribe({
        next: (res) => {
          this.toast.show(res.message, 'success');
          this.sendingNotif = false;
          this.loadJadualLantikan();
        },
        error: (err) => {
          this.toast.apiError(err, 'Ralat.');
          this.sendingNotif = false;
        },
      });
    };
    this.showConfirmModal = true;
  }

  editMatchLantikan(jadualId: number): void {
    this.activeTab = 'lantikan';
    const j = this.jadualList.find((m: any) => m.id === jadualId);
    if (j) {
      this.selectedJadual = j;
      this.loadLantikan(jadualId);
    } else {
      this.loadJadual(this.selectedKejohananId!);
      setTimeout(() => {
        const found = this.jadualList.find((m: any) => m.id === jadualId);
        if (found) {
          this.selectedJadual = found;
          this.loadLantikan(jadualId);
        }
      }, 500);
    }
  }

  batalMatchLantikan(jadualId: number, noPer: string): void {
    this.openMatchStatusModal([jadualId], `Perlawanan ${noPer}`);
  }

  batalBulkLantikan(): void {
    const ids = Array.from(this.selectedMatchIds);
    if (ids.length === 0) return;
    this.openMatchStatusModal(ids, ids.length === 1 ? '1 perlawanan' : `${ids.length} perlawanan`);
  }

  openMatchStatusModal(jadualIds: number[], label: string): void {
    this.matchStatusForm = { jadualIds, status: 'Dibatalkan', sebab: '' };
    this.confirmMessage = label;
    this.showMatchStatusModal = true;
  }

  submitMatchStatus(): void {
    const { jadualIds, status, sebab } = this.matchStatusForm;
    if (!sebab.trim()) {
      this.toast.show('Sila nyatakan sebab pembatalan atau penangguhan.', 'error');
      return;
    }
    this.updatingMatchStatus = true;
    const action = jadualIds.length === 1 ? 'batal_jadual' : 'batal_bulk';
    const payload: any = { action, status, sebab: sebab.trim() };
    if (jadualIds.length === 1) payload.jadual_id = jadualIds[0];
    else payload.jadual_ids = jadualIds;
    this.api.post<any>('lantikan.php', payload).subscribe({
      next: (res) => {
        this.toast.show(res.message, 'success');
        this.showMatchStatusModal = false;
        this.updatingMatchStatus = false;
        this.selectedMatchIds.clear();
        this.loadJadualLantikan();
      },
      error: (err) => {
        this.toast.apiError(err, 'Ralat mengemaskini status perlawanan.');
        this.updatingMatchStatus = false;
      },
    });
  }

  gantiPengadil(id: number, jawatan: string): void {
    this.confirmTitle = 'Ganti Pengadil';
    this.confirmMessage = `Buang lantikan ${jawatan} yang ditolak dan pilih pengadil baharu?`;
    this.confirmType = 'warning';
    this.confirmBtnText = 'Ganti';
    this.confirmFn = () => {
      this.api.delete<any>(`lantikan.php?id=${id}`).subscribe({
        next: () => {
          this.toast.show('Lantikan dibuang. Sila pilih pengadil baharu.', 'success');
          this.loadLantikan(this.selectedJadual!.id);
          this.activeJawatan = jawatan;
        },
        error: (err) => this.toast.apiError(err, 'Ralat.'),
      });
    };
    this.showConfirmModal = true;
  }

  // ===================== LAPORAN =====================

  openTab(id: string): void {
    this.activeTab = id;
    if (id === 'jadual-lantikan') this.loadJadualLantikan();
    if (!this.isReportingTab()) return;
    if (this.selectedKejohananId) {
      if (id === 'penilaian') this.loadLaporan();
    } else {
      this.ensureReportingTournament();
    }
  }

  private isReportingTab(): boolean {
    return ['penilaian','laporan-perlawanan','statistik-lantikan'].includes(this.activeTab);
  }

  private ensureReportingTournament(): void {
    if (this.selectedKejohananId) return;
    const tournament = this.kejohananList.find(item => Number(item.jumlah_perlawanan) > 0) ?? this.kejohananList[0];
    if (tournament) this.selectKejohanan(tournament);
  }

  setAssessmentView(view: 'laporan' | 'tertunggak'): void {
    this.laporanView = view;
    this.laporanStatusFilter = '';
  }

  get laporanStatusOptions(): string[] {
    const statuses = this.laporanView === 'laporan'
      ? this.laporanList.map(laporan => this.getLaporanWorkflowLabel(laporan))
      : this.tertunggakList.map(laporan => laporan.status);
    return [...new Set(statuses)].sort((a, b) => a.localeCompare(b, 'ms'));
  }

  get filteredLaporan(): SubmittedAssessment[] {
    const search = this.laporanSearch.trim().toLowerCase();
    return this.laporanList.filter(laporan =>
      (!this.laporanStatusFilter || this.getLaporanWorkflowLabel(laporan) === this.laporanStatusFilter)
      && [laporan.no_perlawanan,laporan.pasukan_home,laporan.pasukan_away,laporan.nama_penilai,
        ...laporan.pegawai.map(pegawai => pegawai.nama_pengadil)]
        .join(' ').toLowerCase().includes(search));
  }

  get filteredTertunggak(): PendingAssessment[] {
    const search = this.laporanSearch.trim().toLowerCase();
    return this.tertunggakList.filter(row =>
      (!this.laporanStatusFilter || row.status === this.laporanStatusFilter)
      && [row.no_perlawanan,row.pasukan_home,row.pasukan_away,row.nama_penilai,row.no_telefon]
        .join(' ').toLowerCase().includes(search));
  }

  daysSinceMatch(tarikh: string): number {
    const match = new Date(`${tarikh}T00:00:00+08:00`).getTime();
    const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }) + 'T00:00:00+08:00').getTime();
    return Math.max(0, Math.round((today - match) / 86_400_000));
  }

  prepareRaFormLink(lantikanId: number): void {
    this.api.post<{ message: string }>('lantikan-audit.php', {
      action: 'prepare_links',
      lantikan_id: lantikanId,
    }).subscribe({
      next: (res) => {
        this.toast.show(res.message, 'success');
        this.loadLaporan();
      },
      error: (err) => this.toast.apiError(err, 'Ralat menyediakan pautan.'),
    });
  }

  clearLaporanFilters(): void {
    this.laporanSearch = '';
    this.laporanStatusFilter = '';
  }

  loadLaporan(): void {
    if (this.isDistrict || !this.selectedKejohananId) return;
    this.laporanRequest?.unsubscribe();
    this.laporanRingkasan = null;
    this.laporanList = [];
    this.tertunggakList = [];
    this.laporanError = '';
    this.loadingLaporan = true;
    this.laporanRequest = this.api.get<{ data: TournamentAssessmentOverview }>('laporan-penilaian.php', {
      kejohanan_id: String(this.selectedKejohananId),
    }).subscribe({
      next: ({data}) => {
        this.laporanRingkasan = data.ringkasan;
        this.laporanList = data.laporan;
        this.tertunggakList = data.tertunggak;
        this.loadingLaporan = false;
        this.cdr.markForCheck();
      },
      error: error => {
        this.laporanError = error?.error?.message || 'Laporan penilaian gagal dimuatkan.';
        this.loadingLaporan = false;
        this.cdr.markForCheck();
      },
    });
  }

  viewLaporan(id: number): void {
    this.laporanDetail = null;
    this.catatanAdmin = '';
    this.alasanOverride = '';
    this.loadingLaporanDetail = true;
    this.showLaporanModal = true;
    this.api.get<any>(`laporan-penilaian.php?id=${id}`).subscribe({
      next: (res) => {
        this.loadingLaporanDetail = false;
        if (!res.error) {
          this.laporanDetail = res.laporan;
          this.catatanAdmin = '';
        } else {
          this.toast.apiError(res, 'Gagal memuatkan laporan.');
          this.showLaporanModal = false;
        }
      },
      error: (err: any) => { this.loadingLaporanDetail = false; this.showLaporanModal = false; this.toast.apiError(err, 'Gagal memuatkan laporan.'); },
    });
  }

  sahkanLaporan(): void {
    if (!this.laporanDetail) return;
    if (!this.alasanOverride.trim()) {
      this.toast.error('Sebab override Admin diperlukan.');
      return;
    }
    this.submittingSahkan = true;
    this.api.put<any>('laporan-penilaian.php', {
      action: 'sahkan',
      id: this.laporanDetail.id,
      override_reason: this.alasanOverride.trim(),
      catatan_admin: this.catatanAdmin.trim(),
    }).subscribe({
      next: (res) => {
        this.submittingSahkan = false;
        if (!res.error) {
          this.toast.success('Override Admin direkodkan dan laporan disahkan.');
          this.showLaporanModal = false;
          this.loadLaporan();
        } else {
          this.toast.apiError(res, 'Gagal mengesahkan laporan.');
        }
      },
      error: (err: any) => { this.submittingSahkan = false; this.toast.apiError(err, 'Ralat semasa mengesahkan.'); },
    });
  }

  async copyPengerusiApprovalLink(): Promise<void> {
    const url = this.laporanDetail?.pengesahan?.approval_url;
    if (!url || !this.laporanDetail?.id) return;
    try {
      await this.copyText(url);
    } catch {
      this.toast.error('Pautan tidak dapat disalin oleh pelayar.');
      return;
    }
    this.api.put<any>('laporan-penilaian.php', {
      action: 'log_pengerusi_link_copy',
      id: this.laporanDetail.id,
    }).subscribe({
      next: () => {
        this.toast.success('Pautan pengesahan Pengerusi disalin dan direkodkan.');
        this.viewLaporan(this.laporanDetail.id);
      },
      error: (err: any) => this.toast.apiError(err, 'Pautan disalin tetapi log salinan gagal direkodkan.'),
    });
  }

  retryPengerusiNotification(): void {
    if (!this.laporanDetail?.id || this.submittingSahkan) return;
    this.submittingSahkan = true;
    this.api.put<any>('laporan-penilaian.php', {
      action: 'retry_pengerusi_notification',
      id: this.laporanDetail.id,
    }).subscribe({
      next: (res) => {
        this.submittingSahkan = false;
        this.toast.show(res.message || 'Percubaan penghantaran selesai.',
          res.pengesahan?.email_sent || res.pengesahan?.telegram_sent ? 'success' : 'error');
        this.viewLaporan(this.laporanDetail.id);
      },
      error: (err: any) => {
        this.submittingSahkan = false;
        this.toast.apiError(err, 'Gagal mencuba semula penghantaran.');
      },
    });
  }

  downloadLaporanPdf(id: number): void {
    window.open(`${environment.apiUrl}/download-laporan-penilaian.php?id=${id}`, '_blank');
  }

  // ===================== HELPERS =====================

  getStatusClass(status: string): string {
    if (status === 'Aktif') return 'bg-emerald-50 text-emerald-700';
    if (status === 'Selesai') return 'bg-slate-100 text-slate-600';
    return 'bg-amber-50 text-amber-700';
  }

  getJadualStatusClass(status: string): string {
    if (status === 'Selesai') return 'bg-slate-100 text-slate-600';
    if (status === 'Disahkan') return 'bg-emerald-50 text-emerald-700';
    if (status === 'Menunggu Pengesahan') return 'bg-blue-50 text-blue-700';
    return 'bg-amber-50 text-amber-700';
  }

  getAssignmentStatusClass(status: string): string {
    if (status === 'Diterima') return 'bg-emerald-50 text-emerald-700';
    if (status === 'Ditolak') return 'bg-rose-50 text-rose-700';
    return 'bg-slate-100 text-slate-600';
  }

  getLaporanStatusClass(status: string): string {
    if (status === 'Disahkan' || status === 'Disahkan Pengerusi') return 'bg-emerald-50 text-emerald-700';
    if (status === 'Override Admin') return 'bg-rose-50 text-rose-700';
    if (status === 'Dihantar' || status === 'Menunggu Pengerusi') return 'bg-blue-50 text-blue-700';
    return 'bg-amber-50 text-amber-700';
  }

  getLaporanWorkflowLabel(laporan: any): string {
    const approvalStatus = laporan?.pengesahan?.pengesahan_status;
    if (approvalStatus === 'Override Admin') return 'Override Admin';
    if (approvalStatus === 'Disahkan') return 'Disahkan Pengerusi';
    if (laporan?.status === 'Dihantar') return 'Menunggu Pengerusi';
    return laporan?.status || '-';
  }

  getMarkahClass(markah: any): string {
    const m = parseFloat(markah);
    if (isNaN(m)) return 'text-slate-600';
    if (m >= 8.3) return 'text-emerald-700';
    if (m >= 7.5) return 'text-amber-800';
    return 'text-rose-700';
  }

  onConfirmed(): void {
    this.showConfirmModal = false;
    this.confirmFn?.();
    this.confirmFn = null;
  }
}

interface ScheduleReportResponse {
  error:boolean;
  message?:string;
  jadual:LantikanPengadilComponent['jadualList'];
  [key:string]:unknown;
}
