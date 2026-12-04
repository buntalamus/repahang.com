import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';
import { environment } from '../../../../environments/environment';
import { compressProfileImage } from '../../../shared/utils/profile-image';

@Component({
  selector: 'app-pengadil-application',
  standalone: true,
  imports: [FormsModule, LoadingComponent, RouterLink],
  templateUrl: './application.component.html',
})
export class PengadilApplicationComponent implements OnInit {
  loading = true;
  submitting = false;
  type = 'berdaftar';
  history: any[] = [];
  currentApp: any = null;
  appSettings: any = {};
  /** Opening windows computed by the server in Malaysia time. */
  windows: Record<string, { state: string; open_date: string; close_date: string }> = {};
  /** Session year each form is recorded under, keyed like the windows. */
  sessionYears: Record<string, number> = {};
  profile: any = {};
  profileMissing: string[] = [];

  form: any = { nama_waris: '', hubungan_waris: '', telefon_waris: '', saiz_baju: '' };
  declare1 = false;
  declare2 = false;
  declare3 = false;
  // Health declarations (for berdaftar/kecergasan bundled form)
  declareHealth1 = false; // Status kesihatan
  declareHealth2 = false; // Pemeriksaan perubatan
  declareHealth3 = false; // Risiko
  declareHealth4 = false; // Pelepasan tanggungan
  declareHealth5 = false; // Kebenaran rawatan
  selectedResit: File | null = null;
  selectedGambar: File | null = null;
  compressingGambar = false;
  gambarSizeKb = 0;

  hubunganOptions = ['Ibu Bapa', 'Pasangan', 'Anak', 'Adik-beradik', 'Lain-lain'];
  saizBajuOptions = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'];

  typeLabels: Record<string, string> = {
    berdaftar:          'Pendaftaran Tahunan Pengadil (R1+R2+R4)',
    pengadil_berdaftar: 'Pendaftaran Tahunan Pengadil (R1+R2+R4)',
    kelas3:             'Peperiksaan Kelas III FAM',
    kelas3_fam:         'Peperiksaan Kelas III FAM',
    kelas1:             'Ujian Kelas I FAM',
    ujian_kelas1_fam:   'Ujian Kelas I FAM',
    penilai_berdaftar:  'Pendaftaran Tahunan Penilai Pengadil (R1)',
    pp_berdaftar:       'Pendaftaran Tahunan Pegawai Pembangunan Daerah (R1)',
  };

  constructor(
    private api: ApiService,
    private toast: ToastService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    this.route.data.subscribe((data) => {
      this.type = data['type'] || 'berdaftar';
      this.loadData();
    });
  }

  get typeLabel(): string { return this.typeLabels[this.type] || this.type; }
  get formWindow(): { state: string; open_date: string; close_date: string } | null {
    const name = this.isBerdaftar || this.isPpBerdaftar ? 'berdaftar' : this.isPenilai ? 'penilai'
      : this.isKelas3 ? 'bertulis' : this.isKelas1 ? 'kelas1' : '';
    return this.windows[name] || null;
  }
  get applicationsOpen(): boolean { return this.formWindow?.state === 'open'; }
  get closedTitle(): string {
    return this.formWindow?.state === 'closed' ? 'Permohonan Telah Ditutup' : 'Permohonan Belum Dibuka';
  }
  get closedText(): string {
    const w = this.formWindow;
    const base = `Permohonan ${this.typeLabel} untuk sesi ${this.applicationYear}`;
    if (w?.state === 'not_yet') return `${base} akan dibuka pada ${this.displayDate(w.open_date)}.`;
    if (w?.state === 'closed') return `${base} telah ditutup pada ${this.displayDate(w.close_date)}.`;
    return `${base} belum dibuka. Sila semak semula kemudian.`;
  }
  private displayDate(value: string): string {
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
  // Pendaftaran Tahunan registers for the coming session (application_year);
  // Kelas III / Kelas I FAM are for the current year. The server sends each form's year.
  get applicationYear(): string {
    const name = this.isBerdaftar || this.isPpBerdaftar ? 'berdaftar' : this.isPenilai ? 'penilai'
      : this.isKelas3 ? 'bertulis' : this.isKelas1 ? 'kelas1' : '';
    const year = this.sessionYears[name];
    return year ? String(year) : this.appSettings.application_year || String(new Date().getFullYear());
  }
  get paymentAmount(): string { return this.appSettings.payment_amount || '80.00'; }
  get bankName(): string { return this.appSettings.payment_bank_name || '-'; }
  get accountName(): string { return this.appSettings.payment_account_name || '-'; }
  get accountNo(): string { return this.appSettings.payment_account_no || '-'; }
  get isBerdaftar(): boolean { return this.type === 'berdaftar'; }
  get isKelas3(): boolean { return this.type === 'kelas3'; }
  get isKelas1(): boolean { return this.type === 'kelas1'; }
  get isPenilai(): boolean { return this.type === 'penilai_berdaftar'; }
  get isPpBerdaftar(): boolean { return this.type === 'pp_berdaftar'; }
  get isAnnualReg(): boolean { return this.isBerdaftar || this.isPenilai || this.isPpBerdaftar; }
  get needsPayment(): boolean { return this.isBerdaftar; }
  // FAM payment info
  get famBankName(): string { return this.appSettings.fam_bank_name || 'Bank Islam Persatuan Bolasepak Malaysia'; }
  get famAccountNo(): string { return this.appSettings.fam_account_no || '1213 1010 0061 21'; }
  get bertulisFee(): string { return this.appSettings.bertulis_fee || '50.00'; }
  get kelas1Fee(): string { return this.appSettings.kelas1_fee || '300.00'; }
  // FAM eligibility
  get bertulisMinAge(): number { return +(this.appSettings.bertulis_min_age || 15); }
  get bertulisMaxAge(): number { return +(this.appSettings.bertulis_max_age || 40); }
  get kelas1MaxAge(): number { return +(this.appSettings.kelas1_max_age || 32); }
  get kelas1MinFitnessRounds(): number { return +(this.appSettings.kelas1_min_fitness_rounds || 7); }
  get showForm(): boolean {
    if (!this.applicationsOpen) return false;
    return !this.currentApp && !(this.isBerdaftar && this.profileMissing.length > 0);
  }

  loadData(): void {
    this.loading = true;
    forkJoin({
      history:  this.api.get<any>('pengadil-application-history.php', { type: this.type }),
      settings: this.api.get<any>('application-settings.php'),
      profile:  this.api.get<any>('get-user-profile.php'),
    }).subscribe({
      next: ({ history, settings, profile }) => {
        if (!history.error) {
          this.history = history.data || [];
        }
        if (!settings.error) {
          this.appSettings = settings.settings || {};
          this.windows = settings.windows || {};
          this.sessionYears = settings.years || {};
        }
        this.currentApp = this.history.find((a: any) =>
          +a.tahun_permohonan === +this.applicationYear) || null;
        if (!profile.error) {
          this.profile = profile.user || profile.data || {};
          this.profileMissing = profile.profile_missing_labels || [];
          this.form.nama_waris = this.profile.nama_waris || '';
          this.form.hubungan_waris = this.profile.hubungan_waris || '';
          this.form.telefon_waris = this.profile.telefon_waris || '';
          this.form.saiz_baju = this.profile.saiz_baju || '';
        }
        this.loading = false;
      },
      error: () => (this.loading = false),
    });
  }

  onResitSelected(e: Event): void {
    this.selectedResit = (e.target as HTMLInputElement).files?.[0] ?? null;
  }
  async onGambarSelected(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    this.selectedGambar = null;
    this.gambarSizeKb = 0;
    if (!file) return;
    this.compressingGambar = true;
    try {
      this.selectedGambar = await compressProfileImage(file);
      this.gambarSizeKb = Math.ceil(this.selectedGambar.size / 1024);
    } catch (error) {
      this.toast.error(error instanceof Error ? error.message : 'Gambar tidak dapat diproses.');
    } finally {
      this.compressingGambar = false;
    }
  }

  submit(): void {
    if (this.compressingGambar) return;
    // Validate
    if (this.isBerdaftar && this.profileMissing.length) {
      this.toast.error('Lengkapkan profil sebelum memohon.'); return;
    }
    if (!this.form.nama_waris || !this.form.hubungan_waris || !this.form.telefon_waris) {
      this.toast.error('Sila lengkapkan maklumat waris.'); return;
    }
    if (this.isAnnualReg) {
      if (!this.form.saiz_baju) { this.toast.error('Sila pilih saiz baju rasmi.'); return; }
      if (!this.selectedResit) { this.toast.error('Sila muat naik resit bayaran.'); return; }
      if (!this.selectedGambar) { this.toast.error('Sila muat naik gambar profil.'); return; }
      if (!this.declare1 || !this.declare2 || !this.declare3) {
        this.toast.error('Sila tandakan semua perakuan am.'); return;
      }
      if (this.isBerdaftar && (!this.declareHealth1 || !this.declareHealth2 || !this.declareHealth3 || !this.declareHealth4 || !this.declareHealth5)) {
        this.toast.error('Sila tandakan semua perakuan kesihatan.'); return;
      }
    } else if (this.isKelas3 || this.isKelas1) {
      if (!this.selectedResit) { this.toast.error('Sila muat naik resit bayaran FAM.'); return; }
      if (!this.declare1 || !this.declare2) {
        this.toast.error('Sila tandakan semua perakuan.'); return;
      }
    } else {
      if (!this.declare1 || !this.declare2) {
        this.toast.error('Sila tandakan semua perakuan.'); return;
      }
    }

    this.submitting = true;
    const jenisBorangMap: Record<string, string> = {
      berdaftar:         'pengadil_berdaftar',
      kelas3:            'kelas3_fam',
      kelas1:            'ujian_kelas1_fam',
      penilai_berdaftar: 'penilai_berdaftar',
      pp_berdaftar:      'pp_berdaftar',
    };

    const fd = new FormData();
    fd.append('jenis_borang', jenisBorangMap[this.type] || this.type);
    Object.keys(this.form).forEach((k) => { if (this.form[k]) fd.append(k, this.form[k]); });
    fd.append('declare1', this.declare1 ? '1' : '0');
    fd.append('declare2', this.declare2 ? '1' : '0');
    if (this.isAnnualReg) fd.append('declare3', this.declare3 ? '1' : '0');
    if (this.isBerdaftar) {
      [this.declareHealth1, this.declareHealth2, this.declareHealth3, this.declareHealth4, this.declareHealth5]
        .forEach((checked, index) => fd.append(`declareHealth${index + 1}`, checked ? '1' : '0'));
    }
    if (this.selectedResit)  fd.append('resit',  this.selectedResit);
    if (this.selectedGambar) fd.append('gambar', this.selectedGambar);

    this.api.postFormData<any>('pengadil-application.php', fd).subscribe({
      next: (res) => {
        this.submitting = false;
        if (!res.error) {
          this.toast.success('Permohonan berjaya dihantar!');
          if (res.email_sent === false && res.email_message) {
            this.toast.error(res.email_message);
          }
          this.form = { nama_waris: '', hubungan_waris: '', telefon_waris: '', saiz_baju: '' };
          this.declare1 = this.declare2 = this.declare3 = false;
          this.declareHealth1 = this.declareHealth2 = this.declareHealth3 = this.declareHealth4 = this.declareHealth5 = false;
          this.selectedResit = this.selectedGambar = null;
          this.loadData();
        } else {
          this.toast.apiError(res, 'Gagal menghantar permohonan.');
        }
      },
      error: (err) => {
        this.submitting = false;
        this.toast.apiError(err, 'Gagal menghantar permohonan.');
      },
    });
  }

  statusClass(status: string): string {
    switch (status) {
      case 'Lengkap': case 'Bayaran Diterima': case 'Approved':
        return 'bg-green-100 text-green-700';
      case 'Ditolak': case 'Rejected':
        return 'bg-red-100 text-red-700';
      case 'Menunggu PP Daerah': case 'Menunggu Admin': case 'Menunggu Bayaran':
      case 'PP Daerah Disahkan': case 'Pending': case 'Admin Diluluskan':
        return 'bg-yellow-100 text-yellow-700';
      case 'Draf': return 'bg-gray-100 text-gray-600';
      default: return 'bg-gray-100 text-gray-700';
    }
  }

  downloadPdf(app: any): void {
    const t = app.jenis_borang || this.type;
    let endpoint = 'download-borang-pendaftaran.php';
    let typeParam = 'pengadil_berdaftar';
    switch (t) {
      case 'berdaftar': case 'pengadil_berdaftar':
        endpoint = 'download-borang-pendaftaran.php'; typeParam = 'pengadil_berdaftar'; break;
      case 'penilai_berdaftar':
        endpoint = 'download-borang-pendaftaran.php'; typeParam = 'penilai_berdaftar'; break;
      case 'pp_berdaftar':
        endpoint = 'download-borang-pendaftaran.php'; typeParam = 'pp_berdaftar'; break;
      case 'kelas3': case 'kelas3_fam':
        endpoint = 'download-borang-pendaftaran.php'; typeParam = 'kelas3_fam'; break;
      case 'kelas1': case 'ujian_kelas1': case 'ujian_kelas1_fam':
        endpoint = 'download-borang-pendaftaran.php'; typeParam = 'ujian_kelas1'; break;
    }
    window.open(`${environment.apiUrl}/${endpoint}?type=${typeParam}&application_id=${app.id}`, '_blank');
  }
}
