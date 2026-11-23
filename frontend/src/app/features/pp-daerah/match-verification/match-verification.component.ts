import { Component, OnInit, HostListener } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { DatePipe } from '@angular/common';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';

@Component({
  selector: 'app-pp-match-verification',
  standalone: true,
  imports: [FormsModule, DatePipe, LoadingComponent],
  template: `
    @if (loading) {
      <app-loading message="Memuatkan senarai perlawanan..." />
    } @else {
      <!-- Stats -->
      <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        <div class="bg-white rounded-xl p-4 border border-slate-200">
          <p class="text-2xl font-bold text-slate-900">{{ stats.total || 0 }}</p>
          <p class="text-xs text-slate-500">Jumlah</p>
        </div>
        <button (click)="setFilter('pending')" class="bg-white rounded-xl p-4 border text-left transition"
          [class]="filterStatus === 'pending' ? 'border-amber-400 ring-1 ring-amber-200' : 'border-slate-200 hover:border-amber-300'">
          <p class="text-2xl font-bold text-amber-600">{{ stats.pending || 0 }}</p>
          <p class="text-xs text-amber-600">Menunggu PP Daerah</p>
        </button>
        <button (click)="setFilter('admin_review')" class="bg-white rounded-xl p-4 border text-left transition"
          [class]="filterStatus === 'admin_review' ? 'border-blue-400 ring-1 ring-blue-200' : 'border-slate-200 hover:border-blue-300'">
          <p class="text-2xl font-bold text-blue-700">{{ stats.admin_pending || 0 }}</p>
          <p class="text-xs text-blue-700">Menunggu Admin</p>
        </button>
        <button (click)="setFilter('verified')" class="bg-white rounded-xl p-4 border text-left transition"
          [class]="filterStatus === 'verified' ? 'border-green-400 ring-1 ring-green-200' : 'border-slate-200 hover:border-green-300'">
          <p class="text-2xl font-bold text-green-600">{{ stats.verified || 0 }}</p>
          <p class="text-xs text-green-600">Disahkan</p>
        </button>
        <button (click)="setFilter('rejected')" class="bg-white rounded-xl p-4 border text-left transition"
          [class]="filterStatus === 'rejected' ? 'border-red-400 ring-1 ring-red-200' : 'border-slate-200 hover:border-red-300'">
          <p class="text-2xl font-bold text-red-600">{{ stats.rejected || 0 }}</p>
          <p class="text-xs text-red-600">Ditolak</p>
        </button>
        <button (click)="setFilter('doubtful')" class="bg-white rounded-xl p-4 border text-left transition"
          [class]="filterStatus === 'doubtful' ? 'border-orange-400 ring-1 ring-orange-200' : 'border-slate-200 hover:border-orange-300'">
          <p class="text-2xl font-bold text-orange-700">{{ stats.doubtful || 0 }}</p>
          <p class="text-xs text-orange-700">Meragukan</p>
        </button>
      </div>
      @if (filterStatus === 'doubtful') {
        <p class="text-xs text-slate-600 mb-4">Rekod menunggu yang <b>berganda</b> (tarikh dan kedua-dua pasukan sama dengan rekod lain) atau <b>bertembung</b> (pegawai sama pada masa yang sama di perlawanan lain). Buka rekod untuk melihat rekod yang bertindih dan ambil tindakan.</p>
      }

      <!-- Filter Bar -->
      <div class="flex flex-col sm:flex-row gap-3 mb-4">
        <input type="text" [(ngModel)]="searchQuery" (ngModelChange)="applySearch()"
          placeholder="Cari pengadil, pasukan, tempat..."
          class="px-4 py-2 border border-slate-300 rounded-lg text-sm flex-1 focus:ring-2 focus:ring-pahang-yellow/30 focus:border-pahang-yellow outline-none" />
        <button (click)="setFilter('')"
          class="px-4 py-2 text-sm font-medium rounded-lg border transition"
          [class]="!filterStatus ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'">
          Semua
        </button>
      </div>

      <!-- Table -->
      <div class="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 border-b border-slate-200">
              <tr>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">#</th>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Perlawanan</th>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide hidden sm:table-cell">Tarikh</th>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide hidden md:table-cell">Jenis</th>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide hidden lg:table-cell">Pegawai</th>
                <th class="px-4 py-3 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100">
              @for (match of filtered; track trackMatch(match); let i = $index) {
                <tr class="hover:bg-slate-50 cursor-pointer transition" (click)="openModal(match)">
                  <td class="px-4 py-3 text-slate-400 text-xs">{{ i + 1 }}</td>
                  <td class="px-4 py-3">
                    <p class="font-semibold text-slate-900 text-sm">{{ match.home_team }} vs {{ match.away_team }}</p>
                    <p class="text-xs text-slate-400 mt-0.5">{{ match.tempat }}@if (match.daerah_perlawanan_nama) { · {{ match.daerah_perlawanan_nama }}}</p>
                  </td>
                  <td class="px-4 py-3 hidden sm:table-cell">
                    <p class="text-slate-700 text-xs">{{ match.tarikh | date:'d MMM yyyy' }}</p>
                    @if (match.masa) {<p class="text-slate-400 text-xs">{{ match.masa }}</p>}
                  </td>
                  <td class="px-4 py-3 hidden md:table-cell text-xs text-slate-600">{{ match.jenis || '-' }}</td>
                  <td class="px-4 py-3 hidden lg:table-cell">
                    @if (match.is_grouped) {
                      <span class="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-purple-50 text-purple-700">
                        <span class="material-icons text-[10px]">group</span>{{ match.officials.length }}
                      </span>
                    } @else {
                      <span class="text-xs text-slate-600">{{ match.officials[0]?.nama || '-' }}</span>
                    }
                  </td>
                  <td class="px-4 py-3">
                    <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium" [class]="getStatusClass(match.status_pp)">
                      {{ getStatusLabel(match.status_pp, match.admin_review_required) }}
                    </span>
                    @if (match.pertindihan?.length) {
                      <span class="ml-1 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-800">
                        <span class="material-icons text-[12px]" aria-hidden="true">warning</span>Meragukan
                      </span>
                    }
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="6" class="px-4 py-12 text-center text-slate-400">
                    <span class="material-icons text-4xl mb-2 block">sports_soccer</span>
                    @if (filterStatus === 'pending') { Tiada perlawanan menunggu pengesahan. }
                    @else if (filterStatus === 'verified') { Tiada perlawanan yang disahkan. }
                    @else if (filterStatus === 'rejected') { Tiada perlawanan yang ditolak. }
                    @else if (filterStatus === 'doubtful') { Tiada perlawanan meragukan. }
                    @else { Tiada rekod perlawanan ditemui. }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <!-- Pagination -->
      @if (pagination.total_pages > 1) {
        <div class="flex items-center justify-center gap-2 mt-4">
          <button (click)="goToPage(pagination.page - 1)" [disabled]="pagination.page <= 1"
            class="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition">
            Sebelum
          </button>
          <span class="text-xs text-slate-500">{{ pagination.page }} / {{ pagination.total_pages }}</span>
          <button (click)="goToPage(pagination.page + 1)" [disabled]="pagination.page >= pagination.total_pages"
            class="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 transition">
            Seterusnya
          </button>
        </div>
      }
    }

    <!-- Match Detail Modal -->
    @if (selectedMatch) {
      <div class="fixed inset-0 z-50 flex items-center justify-center p-4"
           (click)="closeModal($event)" role="dialog" aria-modal="true">
        <div class="absolute inset-0 bg-black/40"></div>

        <div class="relative bg-white w-full max-w-lg rounded-xl shadow-xl" (click)="$event.stopPropagation()">

          <!-- Header -->
          <div class="flex items-start justify-between px-4 pt-4 pb-3 border-b border-slate-100">
            <div class="flex-1 min-w-0 pr-3">
              <p class="font-bold text-slate-900 text-sm leading-snug">{{ selectedMatch.home_team }} vs {{ selectedMatch.away_team }}</p>
              <p class="text-xs text-slate-400 mt-0.5">
                {{ selectedMatch.tarikh | date:'d MMM yyyy' }}
                @if (selectedMatch.masa) { · {{ selectedMatch.masa }}}
                · {{ selectedMatch.tempat }}
              </p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="px-2 py-0.5 rounded-full text-xs font-semibold" [class]="getStatusClass(selectedMatch.status_pp)">
                {{ getStatusLabel(selectedMatch.status_pp, selectedMatch.admin_review_required) }}
              </span>
              <button (click)="closeModal()" class="text-slate-400 hover:text-slate-600 transition" aria-label="Tutup">
                <span class="material-icons text-lg">close</span>
              </button>
            </div>
          </div>

          <!-- Body -->
          <div class="px-4 py-3 space-y-3">

            <!-- Info rows -->
            <div class="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              <div class="flex justify-between border-b border-slate-100 pb-1.5">
                <span class="text-slate-400">Jenis</span>
                <span class="font-medium text-slate-700">{{ selectedMatch.jenis || '-' }}</span>
              </div>
              <div class="flex justify-between border-b border-slate-100 pb-1.5">
                <span class="text-slate-400">Daerah</span>
                <span class="font-medium text-slate-700">{{ selectedMatch.daerah_perlawanan_nama || '-' }}</span>
              </div>
              @if (selectedMatch.nama_kejohanan) {
                <div class="flex justify-between border-b border-slate-100 pb-1.5 col-span-2">
                  <span class="text-slate-400">Kejohanan</span>
                  <span class="font-medium text-slate-700">{{ selectedMatch.nama_kejohanan }}</span>
                </div>
              }
              @if (selectedMatch.cuaca) {
                <div class="flex justify-between border-b border-slate-100 pb-1.5">
                  <span class="text-slate-400">Cuaca</span>
                  <span class="font-medium text-slate-700">{{ selectedMatch.cuaca }}</span>
                </div>
              }
              @if (selectedMatch.submitter_name) {
                <div class="flex justify-between border-b border-slate-100 pb-1.5">
                  <span class="text-slate-400">Dihantar oleh</span>
                  <span class="font-medium text-slate-700">{{ selectedMatch.submitter_name }}</span>
                </div>
              }
              <!-- Score inline -->
              @if (selectedMatch.skor_ft_home !== null && selectedMatch.skor_ft_away !== null) {
                <div class="flex justify-between border-b border-slate-100 pb-1.5">
                  <span class="text-slate-400">Keputusan (FT)</span>
                  <span class="font-bold text-slate-800">{{ selectedMatch.skor_ft_home }} – {{ selectedMatch.skor_ft_away }}</span>
                </div>
              }
              @if (selectedMatch.skor_ht_home !== null) {
                <div class="flex justify-between border-b border-slate-100 pb-1.5">
                  <span class="text-slate-400">Separuh Masa (HT)</span>
                  <span class="font-medium text-slate-700">{{ selectedMatch.skor_ht_home }} – {{ selectedMatch.skor_ht_away }}</span>
                </div>
              }
            </div>

            <!-- Officials compact table -->
            <div>
              <p class="text-[10px] font-semibold text-slate-400 uppercase tracking-wide mb-1">Pegawai Perlawanan</p>
              <table class="w-full text-xs">
                <tbody>
                  @for (o of selectedMatch.officials; track o.id) {
                    <tr class="border-b border-slate-100 last:border-0">
                      <td class="py-1 text-slate-500 w-1/2">{{ o.jawatan }}</td>
                      <td class="py-1 font-medium text-slate-800">
                        {{ o.nama }}
                        @if (selectedMatch.admin_review_required && o.daerah) {
                          <span class="font-normal text-slate-600"> · {{ o.daerah }}</span>
                        }
                        @if (o.jenis_pengadil) {<span class="text-slate-400 font-normal"> ({{ o.jenis_pengadil }})</span>}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>

            <!-- Notes -->
            @if (selectedMatch.catatan_pp) {
              <p class="text-xs text-slate-500 italic border-l-2 border-amber-300 pl-2">{{ selectedMatch.catatan_pp }}</p>
            }

            <!-- Doubtful record: other records at the same date and time -->
            @if (!selectedMatch.admin_review_required && isPending(selectedMatch) && selectedMatch.pertindihan?.length) {
              <div class="rounded-lg border border-orange-300 bg-orange-50 p-3 space-y-2" role="alert">
                <p class="text-xs font-bold text-orange-900 flex items-center gap-1">
                  <span class="material-icons text-sm" aria-hidden="true">warning</span>
                  {{ hasDuplicate(selectedMatch) ? 'Rekod berganda' : 'Pegawai bertembung' }}
                </p>
                <p class="text-xs text-orange-900">{{ hasDuplicate(selectedMatch)
                  ? 'Perlawanan yang sama (tarikh dan kedua-dua pasukan) telah direkodkan dalam rekod berikut. Semak sebelum mengambil tindakan.'
                  : 'Pegawai yang sama mempunyai rekod lain pada tarikh dan masa yang sama. Semak sebelum mengesahkan.' }}</p>
                @for (c of selectedMatch.pertindihan; track $index) {
                  <div class="rounded border border-orange-200 bg-white px-2.5 py-2 text-xs text-slate-700">
                    <p class="font-semibold text-slate-900">{{ c.home_team }} vs {{ c.away_team }}
                      <span class="font-normal text-orange-800">· {{ c.jenis === 'berganda' ? 'Berganda' : 'Bertembung' }}</span></p>
                    <p>{{ c.tarikh | date:'d MMM yyyy' }}@if (c.masa) { · {{ c.masa }}} · {{ c.tempat }}</p>
                    <p>{{ c.sumber }} · {{ c.status_pp }}</p>
                    <p>Pegawai: {{ c.pegawai.join(', ') }}</p>
                  </div>
                }
                @if (hasDuplicate(selectedMatch)) {
                  <button (click)="rejectDuplicate()" [disabled]="processing"
                    class="w-full px-3 py-1.5 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50">
                    {{ processing ? 'Memproses...' : 'Tolak sebagai rekod berganda' }}
                  </button>
                }
                <label class="flex items-start gap-2 text-xs text-orange-900 font-medium">
                  <input type="checkbox" [(ngModel)]="conflictReviewed" class="mt-0.5" />
                  Saya telah menyemak rekod di atas dan perlawanan ini sah.
                </label>
              </div>
            }

            <!-- Action area -->
            @if (selectedMatch.admin_review_required) {
              <p class="border-t border-slate-100 pt-3 text-sm text-slate-700">
                Rekod rentas daerah untuk makluman PP Daerah. Admin mengurus pengesahan rekod ini.
              </p>
            } @else if (isPending(selectedMatch)) {
              <div class="border-t border-slate-100 pt-3">
                <textarea [(ngModel)]="actionNotes" rows="2"
                  [placeholder]="selectedMatch.pertindihan?.length ? 'Catatan semakan (wajib untuk mengesahkan)...' : 'Catatan Pegawai Pembangunan (pilihan)...'"
                  class="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs resize-none focus:ring-1 focus:ring-pahang-yellow outline-none mb-2"></textarea>
                <div class="flex justify-between items-center">
                  <button (click)="showDeleteConfirm = !showDeleteConfirm"
                    class="text-xs text-red-500 hover:text-red-700 transition">Padam</button>
                  <div class="flex gap-2">
                    <button (click)="submitAction('reject')" [disabled]="processing"
                      class="px-3 py-1.5 text-xs font-medium text-white bg-red-500 hover:bg-red-600 rounded-lg disabled:opacity-50">
                      {{ processing ? '...' : 'Tolak' }}
                    </button>
                    <button (click)="submitAction('verify')" [disabled]="processing || !canVerify(selectedMatch)"
                      class="px-4 py-1.5 text-xs font-semibold text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50">
                      {{ processing ? 'Memproses...' : (selectedMatch.is_grouped ? 'Sahkan Semua' : 'Sahkan') }}
                    </button>
                  </div>
                </div>
              </div>
            } @else {
              <div class="border-t border-slate-100 pt-3 flex justify-between items-center">
                <button (click)="showDeleteConfirm = !showDeleteConfirm"
                  class="text-xs text-red-500 hover:text-red-700 transition">Padam</button>
                <button (click)="submitAction('revert')" [disabled]="processing"
                  class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg disabled:opacity-50">
                  <span class="material-icons text-sm">undo</span>
                  {{ processing ? '...' : 'Edit Semula' }}
                </button>
              </div>
            }

            <!-- Delete confirm inline -->
            @if (showDeleteConfirm && !selectedMatch.admin_review_required) {
              <div class="flex items-center justify-between gap-3 bg-red-50 rounded-lg px-3 py-2 text-xs">
                <span class="text-red-700">Padam perlawanan ini? Tidak boleh dibatalkan.</span>
                <div class="flex gap-2 shrink-0">
                  <button (click)="showDeleteConfirm = false" class="text-slate-500 hover:text-slate-700">Tidak</button>
                  <button (click)="deleteSelectedMatch()" [disabled]="deleting"
                    class="font-semibold text-red-600 hover:text-red-800 disabled:opacity-50">
                    {{ deleting ? '...' : 'Ya' }}
                  </button>
                </div>
              </div>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class PpMatchVerificationComponent implements OnInit {
  loading = true;
  processing = false;
  deleting = false;
  matches: any[] = [];
  filtered: any[] = [];
  stats: any = {};
  pagination: any = { page: 1, total_pages: 1 };
  searchQuery = '';
  filterStatus = 'pending';

  selectedMatch: any = null;
  showActionForm = false;
  actionNotes = '';
  showDeleteConfirm = false;

  constructor(
    private api: ApiService,
    private toast: ToastService,
    private route: ActivatedRoute,
  ) {}

  ngOnInit(): void {
    const status = this.route.snapshot.queryParamMap.get('status');
    if (status && ['pending','verified','rejected','doubtful','admin_review'].includes(status)) this.filterStatus = status;
    this.loadMatches();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeModal();
  }

  setFilter(status: string): void {
    this.filterStatus = status;
    this.pagination.page = 1;
    this.loadMatches();
  }

  loadMatches(): void {
    this.loading = true;
    const year = this.route.snapshot.queryParamMap.get('year');
    const params = `?status=${this.filterStatus}&page=${this.pagination.page}&per_page=50${year && /^\d{4}$/.test(year) ? '&year='+year : ''}`;
    this.api.get<any>(`pp-verify-match.php${params}`).subscribe({
      next: (res) => {
        if (!res.error) {
          this.matches = res.matches || [];
          this.filtered = [...this.matches];
          this.stats = res.statistics || {};
          this.pagination = res.pagination || { page: 1, total_pages: 1 };
        }
        this.loading = false;
      },
      error: () => (this.loading = false),
    });
  }

  applySearch(): void {
    if (!this.searchQuery) { this.filtered = [...this.matches]; return; }
    const q = this.searchQuery.toLowerCase();
    this.filtered = this.matches.filter(
      (m) =>
        (m.home_team || '').toLowerCase().includes(q) ||
        (m.away_team || '').toLowerCase().includes(q) ||
        (m.tempat || '').toLowerCase().includes(q) ||
        (m.jenis || '').toLowerCase().includes(q) ||
        (m.daerah_perlawanan_nama || '').toLowerCase().includes(q) ||
        (m.submitter_name || '').toLowerCase().includes(q) ||
        m.officials?.some((o: any) => (o.nama || '').toLowerCase().includes(q)),
    );
  }

  trackMatch(match: any): string {
    return match.match_group_id || ('s_' + match.id);
  }

  conflictReviewed = false;

  isPending(match: any): boolean {
    return !match.status_pp || match.status_pp === 'Belum Disahkan';
  }

  hasDuplicate(match: any): boolean {
    return (match.pertindihan || []).some((item: any) => item.jenis === 'berganda');
  }

  /** A doubtful record needs the review box ticked and a note before it can be verified. */
  canVerify(match: any): boolean {
    return !match.pertindihan?.length || (this.conflictReviewed && !!this.actionNotes.trim());
  }

  openModal(match: any): void {
    this.selectedMatch = match;
    this.conflictReviewed = false;
    this.showActionForm = false;
    this.actionNotes = '';
    this.showDeleteConfirm = false;
  }

  closeModal(event?: MouseEvent): void {
    if (event && event.target !== event.currentTarget) return;
    this.selectedMatch = null;
    this.showActionForm = false;
    this.actionNotes = '';
    this.showDeleteConfirm = false;
  }

  hasScore(match: any): boolean {
    return match.skor_ft_home !== null || match.skor_ht_home !== null ||
           match.skor_et_home !== null || match.skor_ps_home !== null;
  }

  getStatusClass(status: string): string {
    if (!status || status === 'Belum Disahkan') return 'bg-amber-100 text-amber-800';
    if (status === 'Disahkan') return 'bg-green-100 text-green-800';
    return 'bg-red-100 text-red-800';
  }

  getStatusLabel(status: string, adminReview = false): string {
    if (!status || status === 'Belum Disahkan') return adminReview ? 'Menunggu Admin' : 'Menunggu';
    return status;
  }

  /** Rejects with a standard note naming the record this one duplicates. */
  rejectDuplicate(): void {
    const other = (this.selectedMatch?.pertindihan || []).find((c: any) => c.jenis === 'berganda');
    if (!other) return;
    const day = String(other.tarikh).split('-').reverse().join('/');
    const note = `Rekod berganda: perlawanan ${other.home_team} vs ${other.away_team} pada ${day} telah direkodkan (${other.sumber}; pegawai: ${other.pegawai.join(', ') || '-'}).`;
    this.actionNotes = this.actionNotes.trim() ? `${note} ${this.actionNotes.trim()}` : note;
    this.submitAction('reject');
  }

  submitAction(action: 'verify' | 'reject' | 'revert'): void {
    if (!this.selectedMatch || this.selectedMatch.admin_review_required) return;
    this.processing = true;
    const payload: any = { action, notes: this.actionNotes };
    if (action === 'verify' && this.selectedMatch.pertindihan?.length) payload.sahkan_pertindihan = this.conflictReviewed;
    if (this.selectedMatch.is_grouped && this.selectedMatch.match_group_id) {
      payload.match_group_id = this.selectedMatch.match_group_id;
    } else {
      payload.match_id = this.selectedMatch.id;
    }

    this.api.post<any>('pp-verify-match.php', payload).subscribe({
      next: (res) => {
        this.processing = false;
        if (!res.error) {
          this.toast.success(res.message);
          this.closeModal();
          this.loadMatches();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: any) => {
        this.processing = false;
        // The server found other records since the list loaded: show them for review.
        if (err?.error?.pertindihan?.length && this.selectedMatch) {
          this.selectedMatch.pertindihan = err.error.pertindihan;
          this.conflictReviewed = false;
        }
        this.toast.apiError(err, 'Gagal memproses pengesahan.');
      },
    });
  }

  deleteSelectedMatch(): void {
    if (!this.selectedMatch || this.selectedMatch.admin_review_required) return;
    this.deleting = true;
    const payload: any = {};
    if (this.selectedMatch.is_grouped && this.selectedMatch.match_group_id) {
      payload.match_group_id = this.selectedMatch.match_group_id;
    } else {
      payload.match_id = this.selectedMatch.id;
    }

    this.api.delete<any>('pp-verify-match.php', payload).subscribe({
      next: (res) => {
        this.deleting = false;
        if (!res.error) {
          this.toast.success(res.message);
          this.closeModal();
          this.loadMatches();
        } else {
          this.toast.apiError(res);
        }
      },
      error: (err: any) => {
        this.deleting = false;
        this.toast.apiError(err, 'Gagal memadam perlawanan.');
      },
    });
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.pagination.total_pages) return;
    this.pagination.page = page;
    this.loadMatches();
  }
}
