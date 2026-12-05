import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';
import { PaginationComponent } from '../../../shared/components/pagination/pagination.component';
import { environment } from '../../../../environments/environment';
import { FamClassOneExportComponent } from './fam-class-one-export.component';
import type { ShirtSizeApplication } from './shirt-size-workbook';
import { ApplicantExportComponent } from './applicant-export.component';
import { ApplicationPaymentComponent, type ApplicationPaymentReview } from './application-payment.component';

@Component({
  selector: 'app-admin-applications',
  standalone: true,
  imports: [CommonModule, FormsModule, LoadingComponent, PaginationComponent, FamClassOneExportComponent,
    ApplicantExportComponent, ApplicationPaymentComponent],
  templateUrl: './applications.component.html',
})
export class AdminApplicationsComponent implements OnInit {
  loading = true;
  applications: any[] = [];
  filtered: any[] = [];
  paged: any[] = [];
  activeTab = 'berdaftar';
  statusFilter = 'all';
  districtFilter = 'all';
  searchQuery = '';
  yearFilter = new Date().getFullYear().toString();
  years = Array.from({ length: Math.max(new Date().getFullYear() + 1, 2027) - 2023 }, (_, i) => 2024 + i);
  // Default session per tab: Pengadil/Penilai Berdaftar = application_year (the coming
  // season), Kelas III / Kelas I FAM = the current year. Set from application-settings.
  private sessionYears: Record<string, number> = {};
  private yearChosen = false;
  private readonly tabWindow: Record<string, string> = {
    berdaftar: 'berdaftar', pp: 'berdaftar', penilai: 'penilai', kelas3: 'bertulis', kelas1: 'kelas1',
  };
  currentPage = 1;
  pageSize = 10;
  group = 'pengadil';
  readonly exportingShirtSizes = signal(false);
  private applicationsRequest?: Subscription;

  // Expand row
  expandedId: number | null = null;

  // Reject modal
  showRejectModal = false;
  rejectTargetId = 0;
  rejectTargetName = '';
  rejectReason = '';

  // Approve modal
  showApproveModal = false;
  approveTargetId = 0;
  approveTargetName = '';
  approveNotes = '';

  // Delete modal
  showDeleteModal = false;
  deleteTargetId = 0;
  deleteTargetName = '';

  // Status change modal (for registration tabs)
  showStatusChangeModal = false;
  statusChangeApp: any = null;

  persatuanList: any[] = [];

  allTabs = [
    { key: 'berdaftar', label: 'Pengadil Berdaftar', group: 'pengadil' },
    { key: 'pp', label: 'Permohonan PP', group: 'pp' },
    { key: 'penilai', label: 'Penilai Pengadil Berdaftar', group: 'penilai' },
    { key: 'kelas3', label: 'Kelas III FAM', group: 'pengadil' },
    { key: 'kelas1', label: 'Ujian Kelas I FAM', group: 'pengadil' },
  ];

  tabs: { key: string; label: string; group: string }[] = [];

  stats = { total: 0, pending: 0, approved: 0, rejected: 0 };

  constructor(
    private api: ApiService,
    private toast: ToastService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    this.group = this.route.snapshot.data['group'] || 'pengadil';
    this.tabs = this.allTabs.filter(t => t.group === this.group);
    const requestedType = this.route.snapshot.queryParamMap.get('type');
    this.activeTab = this.tabs.some(tab => tab.key === requestedType)
      ? requestedType! : this.tabs[0]?.key || 'berdaftar';
    const requestedYear = this.route.snapshot.queryParamMap.get('year');
    if (requestedYear && this.years.includes(Number(requestedYear))) {
      this.yearFilter = requestedYear;
      this.yearChosen = true;
    }
    this.api.get<any>('application-settings.php').subscribe({
      next: (res) => {
        this.sessionYears = res?.years || {};
        this.applyDefaultYear();
        this.loadApplications();
      },
      error: () => this.loadApplications(),
    });
    this.api.get<any>('admin-users.php').subscribe({
      next: (res) => { this.persatuanList = res.persatuan || []; },
    });
  }

  get pageTitle(): string {
    if (this.group === 'pp') return 'Permohonan PP';
    return this.group === 'penilai' ? 'Permohonan Penilai Pengadil' : 'Permohonan Pengadil';
  }

  loadApplications(): void {
    this.applicationsRequest?.unsubscribe();
    this.loading = true;
    this.applications = [];
    this.updateStats();
    this.applyFilter();
    const year = this.yearFilter;
    this.applicationsRequest = this.api.get<any>('admin-applications.php', {
      type: this.activeTab,
      status: 'all',
      year,
    }).subscribe({
      next: (res) => {
        this.applications = (res.data || res.applications || []).filter((a: any) =>
          String(a.tahun_permohonan) === year);
        this.updateStats();
        this.applyFilter();
        this.loading = false;
      },
      error: () => (this.loading = false),
    });
  }

  switchTab(tab: string): void {
    this.activeTab = tab;
    this.statusFilter = 'all';
    this.applyDefaultYear();
    this.loadApplications();
  }

  onYearChange(): void {
    this.yearChosen = true;
    this.loadApplications();
  }

  /** Show the tab's own session unless the Admin picked a year. */
  private applyDefaultYear(): void {
    if (this.yearChosen) return;
    const year = this.sessionYears[this.tabWindow[this.activeTab]];
    if (!year) return;
    if (!this.years.includes(year)) this.years = [...this.years, year].sort((a, b) => a - b);
    this.yearFilter = String(year);
  }

  /** Preserve the review stage instead of collapsing both queues to "Menunggu". */
  applicationStatusLabel(app: any): string {
    if (app.status === 'Menunggu Admin') return 'Menunggu Admin';
    if (app.status === 'Menunggu PP Daerah') return 'Menunggu PP Daerah';
    return this.getDisplayStatus(app);
  }

  applicationStatusClass(app: any): string {
    const status = this.getDisplayStatus(app);
    return status === 'Diluluskan' ? 'text-emerald-700' : status === 'Ditolak' ? 'text-rose-700' : 'text-amber-700';
  }

  formCopyUrl(app: { id: number; jenis_borang?: string; application_category?: string }): string | null {
    const type = this.activeTab === 'kelas1' ? 'ujian_kelas1'
      : this.activeTab === 'kelas3' ? 'kelas3_fam'
      : app.application_category === 'penilai_berdaftar' ? 'penilai_berdaftar' : app.jenis_borang;
    if (type === undefined || type === 'pp_berdaftar') return null;
    return `${environment.apiUrl}/download-borang-pendaftaran.php?type=${type}&application_id=${app.id}`;
  }

  resendingId = 0;

  /** The submission email reads "awaiting review", so it is resent only before a decision. */
  canResendReceipt(app: any): boolean {
    return app.status === 'Menunggu Admin' || app.status === 'Menunggu PP Daerah';
  }

  resendReceipt(app: any): void {
    if (this.resendingId) return;
    this.resendingId = app.id;
    this.api.post<any>('admin-applications.php', { action: 'resend_receipt', id: app.id }).subscribe({
      next: (res) => {
        this.resendingId = 0;
        if (!res.error) this.toast.success(res.message);
        else this.toast.apiError(res);
      },
      error: (err: any) => {
        this.resendingId = 0;
        this.toast.apiError(err, 'Emel permohonan tidak berjaya dihantar.');
      },
    });
  }

  ujianButtonTitle(app: any): string {
    return this.isUjianButtonDisabled(app)
      ? 'Luluskan permohonan dahulu sebelum merekod keputusan ujian'
      : 'Rekod keputusan ujian (Lulus / Tidak Lulus / Tidak Hadir)';
  }

  /** Kelas III / Kelas I awaiting Admin can be approved or rejected from their tab. */
  canDecideExamApp(app: any): boolean {
    return this.isUjianTab && this.canDecideApplication(app);
  }

  canDecideApplication(app: { status?: string }): boolean {
    return app.status === 'Menunggu Admin';
  }

  decisionTitle(app: { status?: string }): string {
    return app.status === 'Menunggu PP Daerah'
      ? 'Menunggu pengesahan PP Daerah sebelum kelulusan Admin'
      : this.canDecideApplication(app) ? 'Lulus atau tolak permohonan'
        : `Keputusan Admin hanya untuk status Menunggu Admin. Status semasa: ${app.status || 'Tidak diketahui'}.`;
  }

  getUjianDisplayStatus(app: any): string {
    return app.status_ujian || 'Menunggu';
  }

  applyFilter(): void {
    let data = [...this.applications];
    if (this.statusFilter !== 'all') {
      if (this.isUjianTab) {
        data = data.filter((a) => this.getUjianDisplayStatus(a) === this.statusFilter);
      } else {
        data = data.filter((a) => this.getDisplayStatus(a) === this.statusFilter || a.status === this.statusFilter);
      }
    }
    if (this.districtFilter !== 'all') {
      data = data.filter((a) => (a.district_nama || '').includes(this.districtFilter));
    }
    if (this.searchQuery) {
      const q = this.searchQuery.toLowerCase();
      data = data.filter((a) =>
        (a.nama_penuh || '').toLowerCase().includes(q) ||
        (a.no_kp || '').includes(q) ||
        (a.email || a.emel || '').toLowerCase().includes(q) ||
        (a.daerah || '').toLowerCase().includes(q) ||
        (a.district_nama || '').toLowerCase().includes(q) ||
        (this.activeTab === 'pp' && (a.jenis_permohonan || '').toLowerCase().includes(q))
      );
    }
    this.filtered = data;
    this.currentPage = 1;
    this.updatePaged();
  }

  updatePaged(): void {
    const start = (this.currentPage - 1) * this.pageSize;
    this.paged = this.filtered.slice(start, start + this.pageSize);
  }

  onPageChange(page: number): void {
    this.currentPage = page;
    this.updatePaged();
  }

  onPageSizeChange(size: number): void {
    this.pageSize = size;
    this.currentPage = 1;
    this.updatePaged();
  }

  getGlobalIndex(i: number): number {
    return (this.currentPage - 1) * this.pageSize + i + 1;
  }

  private updateStats(): void {
    this.stats.total = this.applications.length;
    if (this.isUjianTab) {
      this.stats.pending = this.applications.filter((a) => !a.status_ujian).length;
      this.stats.approved = this.applications.filter((a) => a.status_ujian === 'Lulus').length;
      this.stats.rejected = this.applications.filter((a) => a.status_ujian === 'Tidak Lulus' || a.status_ujian === 'Tidak Hadir').length;
    } else {
      this.stats.pending = this.applications.filter((a) => this.getDisplayStatus(a) === 'Menunggu').length;
      this.stats.approved = this.applications.filter((a) => this.getDisplayStatus(a) === 'Diluluskan').length;
      this.stats.rejected = this.applications.filter((a) => this.getDisplayStatus(a) === 'Ditolak').length;
    }
  }

  getDisplayStatus(app: any): string {
    const s = app.status || '';
    if (s === 'Menunggu Admin' || s === 'Menunggu PP Daerah' || s === 'Pembayaran' || s === 'Draf') {
      return 'Menunggu';
    }
    if (s === 'Lengkap' || s === 'Admin Diluluskan' || s === 'Approved') {
      return 'Diluluskan';
    }
    if (s === 'Ditolak' || s === 'Rejected') {
      return 'Ditolak';
    }
    return s || 'Menunggu';
  }

  approve(app: any): void {
    if (!this.canDecideApplication(app)) {
      this.toast.error(this.decisionTitle(app));
      return;
    }
    this.approveTargetId = app.permohonan_id || app.id;
    this.approveTargetName = app.nama_penuh || '';
    this.approveNotes = '';
    this.showApproveModal = true;
  }

  confirmApprove(): void {
    this.api.post<any>('admin-approve.php', {
      permohonan_id: this.approveTargetId,
      action: 'approve',
      notes: this.approveNotes || '',
    }).subscribe({
      next: (res) => {
        if (!res.error) {
          this.toast.success('Permohonan diluluskan.');
          this.showApproveModal = false;
          this.loadApplications();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: { error?: { message?: string } }) =>
        this.toast.apiError(err, 'Gagal meluluskan permohonan.'),
    });
  }

  cancelApprove(): void {
    this.showApproveModal = false;
    this.approveNotes = '';
  }

  toggleExpand(id: number): void {
    this.expandedId = this.expandedId === id ? null : id;
  }

  reject(app: any): void {
    if (!this.canDecideApplication(app)) {
      this.toast.error(this.decisionTitle(app));
      return;
    }
    this.rejectTargetId = app.permohonan_id || app.id;
    this.rejectTargetName = app.nama_penuh || '';
    this.rejectReason = '';
    this.showRejectModal = true;
  }

  confirmReject(): void {
    if (!this.rejectReason.trim()) {
      this.toast.error('Sila masukkan sebab penolakan.');
      return;
    }
    this.api.post<any>('admin-approve.php', {
      permohonan_id: this.rejectTargetId,
      action: 'reject',
      notes: this.rejectReason,
    }).subscribe({
      next: (res) => {
        if (!res.error) {
          this.toast.success('Permohonan ditolak.');
          this.showRejectModal = false;
          this.loadApplications();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: { error?: { message?: string } }) =>
        this.toast.apiError(err, 'Gagal menolak permohonan.'),
    });
  }

  cancelReject(): void {
    this.showRejectModal = false;
    this.rejectReason = '';
  }

  // Status Ujian (for kecergasan/bertulis tabs)
  showStatusUjianModal = false;
  statusUjianAppId = 0;

  get isUjianTab(): boolean {
    return this.activeTab === 'kelas3' || this.activeTab === 'kelas1';
  }

  isAnnualFitnessApp(app: any): boolean {
    return this.isAnnualRefereeApp(app) && +app.tahun_permohonan >= 2027;
  }

  isAnnualRefereeApp(app: any): boolean {
    return app.application_category === 'pengadil_berdaftar';
  }

  canRecordAnnualFitness(app: any): boolean {
    return this.isAnnualRefereeApp(app) && ['Admin Diluluskan', 'Lengkap'].includes(app.status);
  }

  get ujianModalTitle(): string {
    return this.activeTab === 'kelas1' ? 'Keputusan Ujian Kelas I FAM'
      : this.activeTab === 'kelas3' ? 'Keputusan Peperiksaan Kelas III FAM' : 'Keputusan Ujian Kecergasan';
  }

  get isUjianButtonAlwaysEnabled(): boolean {
    return this.activeTab === 'kelas3';
  }

  isUjianButtonDisabled(app: any): boolean {
    if (this.isUjianButtonAlwaysEnabled) return false;
    return app.status !== 'Lengkap' && app.status !== 'Admin Diluluskan' && !app.status_ujian;
  }

  openStatusUjian(appId: number): void {
    this.statusUjianAppId = appId;
    this.showStatusUjianModal = true;
  }

  closeStatusUjian(): void {
    this.showStatusUjianModal = false;
    this.statusUjianAppId = 0;
  }

  selectStatusUjian(status: string): void {
    const appId = this.statusUjianAppId;
    this.closeStatusUjian();
    this.api.post<any>('admin-applications.php', {
      action: 'update_status_ujian',
      id: appId,
      status_ujian: status,
    }).subscribe({
      next: (res) => {
        if (!res.error) {
          this.toast.success(`Status ujian dikemaskini: ${status}`);
          this.loadApplications();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: any) => this.toast.apiError(err, 'Gagal mengemaskini status ujian.'),
    });
  }

  showStatusSeminarModal = false;
  statusSeminarAppId = 0;

  openStatusSeminar(appId: number): void {
    this.statusSeminarAppId = appId;
    this.showStatusSeminarModal = true;
  }

  closeStatusSeminar(): void {
    this.showStatusSeminarModal = false;
    this.statusSeminarAppId = 0;
  }

  selectStatusSeminar(status: 'Hadir' | 'Tidak Hadir' | null): void {
    const appId = this.statusSeminarAppId;
    this.closeStatusSeminar();
    this.api.post<any>('admin-applications.php', {
      action: 'update_status_seminar',
      id: appId,
      status_seminar: status,
    }).subscribe({
      next: (res) => {
        if (!res.error) {
          this.toast.success(res.message || 'Kehadiran seminar dikemaskini.');
          this.loadApplications();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: any) => this.toast.apiError(err, 'Gagal mengemaskini kehadiran seminar.'),
    });
  }

  openStatusChange(app: any): void {
    if (!this.canDecideApplication(app)) {
      this.toast.error(this.decisionTitle(app));
      return;
    }
    this.statusChangeApp = app;
    this.showStatusChangeModal = true;
  }

  selectStatusLulus(): void {
    this.showStatusChangeModal = false;
    if (this.statusChangeApp) {
      this.approve(this.statusChangeApp);
    }
  }

  selectStatusTolak(): void {
    this.showStatusChangeModal = false;
    if (this.statusChangeApp) {
      this.reject(this.statusChangeApp);
    }
  }

  closeStatusChange(): void {
    this.showStatusChangeModal = false;
    this.statusChangeApp = null;
  }

  deleteApplication(app: any): void {
    this.deleteTargetId = app.id;
    this.deleteTargetName = app.nama_penuh;
    this.showDeleteModal = true;
  }

  confirmDelete(): void {
    this.api.post<any>('admin-applications.php', {
      action: 'delete_application',
      id: this.deleteTargetId,
    }).subscribe({
      next: (res) => {
        if (!res.error) {
          this.toast.success(res.message || 'Permohonan berjaya dipadam; rekod perlawanan dikekalkan.');
          this.showDeleteModal = false;
          this.loadApplications();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: any) => this.toast.apiError(err, 'Gagal memadam permohonan.'),
    });
  }

  cancelDelete(): void {
    this.showDeleteModal = false;
    this.deleteTargetId = 0;
    this.deleteTargetName = '';
  }

  get activeTabLabel(): string {
    return this.tabs.find(tab => tab.key === this.activeTab)?.label ?? 'Permohonan';
  }

  applyPayment({ id, review }: { id: number; review: ApplicationPaymentReview }): void {
    const update = (app: { id: number }) => app.id === id ? { ...app, ...review } : app;
    this.applications = this.applications.map(update);
    this.filtered = this.filtered.map(update);
    this.updatePaged();
  }

  async downloadShirtSizes(): Promise<void> {
    if (this.loading || this.exportingShirtSizes()) return;
    const tab = this.allTabs.find(item => item.key === this.activeTab);
    if (!tab) return;
    const year = this.yearFilter;
    const applications: ShirtSizeApplication[] = this.filtered
      .filter(app => String(app.tahun_permohonan) === year)
      .map(app => ({
        id: Number(app.id),
        name: String(app.nama_penuh ?? ''),
        district: String(app.district_nama || app.daerah || ''),
        size: String(app.saiz_baju ?? ''),
        status: this.applicationStatusLabel(app),
        type: String(app.jenis_permohonan ?? tab.label),
      }));
    if (!applications.length) return;

    this.exportingShirtSizes.set(true);
    try {
      const { buildShirtSizeWorkbook } = await import('./shirt-size-workbook');
      const workbook = buildShirtSizeWorkbook(applications, year, tab.label);
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([Uint8Array.from(new Uint8Array(buffer))], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        link.download = `Senarai_Saiz_Baju_${tab.label.replaceAll(' ', '_')}_${year}.xlsx`;
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      this.toast.success(`Senarai saiz baju bagi ${applications.length} permohonan tahun ${year} telah dimuat turun.`);
    } catch {
      this.toast.error('Fail saiz baju tidak dapat dijana. Sila cuba semula.');
    } finally {
      this.exportingShirtSizes.set(false);
    }
  }
}
