import { Component, OnInit, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { ToastService } from '../../../core/services/toast.service';
import { ProfileModalService } from '../../../core/services/profile-modal.service';
import { LoadingComponent } from '../../../shared/components/loading/loading.component';
import { MobileUsageComponent } from '../../../shared/components/mobile-usage/mobile-usage.component';

declare const Chart: any;

@Component({
  selector: 'app-admin-statistics',
  standalone: true,
  imports: [FormsModule, LoadingComponent, MobileUsageComponent],
  template: `
    @if (loading) {
      <app-loading message="Memuatkan statistik..." />
    } @else {
      <div class="space-y-6">

        <!-- Header + Year Filter -->
        <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 class="text-2xl font-bold text-slate-900">Statistik &amp; Analitik</h1>
            <p class="text-sm text-slate-500 mt-0.5">Ringkasan data sistem pengurusan pengadil</p>
          </div>
          <div class="flex items-center gap-2">
            <span class="material-icons text-sm text-slate-400">calendar_today</span>
            <select [(ngModel)]="yearFilter" (ngModelChange)="onYearChange()"
              class="px-3 py-2 border border-slate-300 rounded-lg text-sm font-medium bg-white shadow-sm">
              @for (y of availableYears; track y) {
                <option [value]="y">{{ y }}</option>
              }
            </select>
            <button (click)="loadStats()" class="p-2 rounded-lg hover:bg-slate-100 transition" title="Muat semula">
              <span class="material-icons text-sm text-slate-500">refresh</span>
            </button>
          </div>
        </div>

        <!-- ═══ TOP SUMMARY CARDS ═══ -->
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          @for (card of summaryCards; track card.label) {
            <div (click)="onCardClick(card)" class="bg-white rounded-xl p-4 shadow-sm border border-slate-200 hover:shadow-md hover:border-slate-300 transition-all cursor-pointer group">
              <div class="flex items-center gap-2 mb-2">
                <div class="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm" [style.background]="card.color">
                  <span class="material-icons text-base">{{ card.icon }}</span>
                </div>
                <span class="text-xs font-medium text-slate-500 leading-tight group-hover:text-slate-700 transition-colors">{{ card.label }}</span>
              </div>
              <p class="text-xl font-bold text-slate-900 group-hover:text-slate-700 transition">{{ card.value }}</p>
              @if (card.sub) {
                <p class="text-[10px] text-slate-400 mt-0.5">{{ card.sub }}</p>
              }
            </div>
          }
        </div>

        <!-- ═══ TAB NAVIGATION ═══ -->
        <div class="bg-white rounded-xl shadow-sm border border-slate-200">
          <div class="flex border-b border-slate-200 overflow-x-auto">
            @for (tab of tabs; track tab.key) {
              <button (click)="activeTab = tab.key; renderActiveCharts()"
                class="flex items-center gap-1.5 px-5 py-3 text-sm font-medium whitespace-nowrap border-b-2 transition"
                [class]="activeTab === tab.key
                  ? 'border-pahang-yellow text-slate-900 bg-amber-50/50'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'">
                <span class="material-icons text-base">{{ tab.icon }}</span>
                {{ tab.label }}
              </button>
            }
          </div>

          <div class="p-5">

            <!-- ── TAB: PERMOHONAN ── -->
            @if (activeTab === 'app') {
              <app-mobile-usage />
            }

            @if (activeTab === 'permohonan') {
              <div class="space-y-6">
                <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  @for (kind of applicationTypes; track kind.key) {
                    <button (click)="selectApplicationType(kind.key)" type="button" [attr.aria-pressed]="selectedApplicationType === kind.key"
                      class="rounded-lg border p-4 text-left hover:shadow-md transition"
                      [class]="selectedApplicationType === kind.key ? 'bg-amber-50 border-pahang-yellow' : 'bg-white border-slate-200'">
                      <p class="text-xs font-semibold text-slate-600">{{ kind.label }}</p>
                      <p class="text-xl font-bold text-slate-900 mt-2">{{ s.applications?.byType?.[kind.key]?.total || 0 }}</p>
                      <p class="text-xs mt-1 flex flex-wrap gap-x-3">
                        <span class="text-green-700">Lulus {{ s.applications?.byType?.[kind.key]?.approved || 0 }}</span>
                        <span class="text-red-700">Ditolak {{ s.applications?.byType?.[kind.key]?.rejected || 0 }}</span>
                        <span class="text-amber-700">Menunggu {{ s.applications?.byType?.[kind.key]?.pending || 0 }}</span>
                      </p>
                    </button>
                  }
                </div>
                <div class="flex items-center justify-between gap-3">
                  <h4 class="text-sm font-semibold text-slate-800">{{ selectedApplicationLabel }} · {{ yearFilter }}</h4>
                  <button (click)="openSelectedApplications()" type="button" class="text-xs font-medium text-slate-700 hover:underline">Buka senarai</button>
                </div>
                <div class="grid grid-cols-3 gap-3">
                  <div class="rounded-lg bg-amber-50 border border-amber-200 p-3"><p class="text-xs text-amber-700">Menunggu</p><p class="text-lg font-bold text-amber-800">{{ selectedApplicationStats.pending || 0 }}</p></div>
                  <div class="rounded-lg bg-green-50 border border-green-200 p-3"><p class="text-xs text-green-700">Diluluskan</p><p class="text-lg font-bold text-green-800">{{ selectedApplicationStats.approved || 0 }}</p></div>
                  <div class="rounded-lg bg-red-50 border border-red-200 p-3"><p class="text-xs text-red-700">Ditolak</p><p class="text-lg font-bold text-red-800">{{ selectedApplicationStats.rejected || 0 }}</p></div>
                </div>
                @if (selectedApplicationType === 'pengadil_berdaftar') {
                  <div class="rounded-lg border border-slate-200 p-4 space-y-4">
                    <div class="flex items-center justify-between gap-3">
                      <h4 class="text-sm font-semibold text-slate-800">Pengadil Berdaftar Diluluskan · {{ selectedApplicationStats.approved || 0 }}</h4>
                      <span class="text-xs font-semibold text-green-800 bg-green-50 border border-green-200 rounded-full px-3 py-1">Layak patch {{ annual.patch_eligible || 0 }}</span>
                    </div>
                    <div>
                      <p class="text-xs font-semibold text-slate-600 mb-2">Ujian Kecergasan</p>
                      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div class="rounded-lg bg-green-50 border border-green-200 p-2.5"><p class="text-xs text-green-700">Lulus</p><p class="text-lg font-bold text-green-800">{{ annual.fitness?.lulus || 0 }}</p></div>
                        <div class="rounded-lg bg-red-50 border border-red-200 p-2.5"><p class="text-xs text-red-700">Tidak Lulus</p><p class="text-lg font-bold text-red-800">{{ annual.fitness?.tidak_lulus || 0 }}</p></div>
                        <div class="rounded-lg bg-slate-50 border border-slate-200 p-2.5"><p class="text-xs text-slate-600">Tidak Hadir</p><p class="text-lg font-bold text-slate-800">{{ annual.fitness?.tidak_hadir || 0 }}</p></div>
                        <div class="rounded-lg bg-amber-50 border border-amber-200 p-2.5"><p class="text-xs text-amber-700">Belum Direkod</p><p class="text-lg font-bold text-amber-800">{{ annual.fitness?.belum || 0 }}</p></div>
                      </div>
                    </div>
                    <div>
                      <p class="text-xs font-semibold text-slate-600 mb-2">Seminar</p>
                      <div class="grid grid-cols-3 gap-2">
                        <div class="rounded-lg bg-green-50 border border-green-200 p-2.5"><p class="text-xs text-green-700">Hadir</p><p class="text-lg font-bold text-green-800">{{ annual.seminar?.hadir || 0 }}</p></div>
                        <div class="rounded-lg bg-slate-50 border border-slate-200 p-2.5"><p class="text-xs text-slate-600">Tidak Hadir</p><p class="text-lg font-bold text-slate-800">{{ annual.seminar?.tidak_hadir || 0 }}</p></div>
                        <div class="rounded-lg bg-amber-50 border border-amber-200 p-2.5"><p class="text-xs text-amber-700">Belum Direkod</p><p class="text-lg font-bold text-amber-800">{{ annual.seminar?.belum || 0 }}</p></div>
                      </div>
                    </div>
                  </div>
                }
                @if (selectedApplicationStats.byDistrict?.length) {
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-2">Pecahan Ikut Daerah</h4>
                    <div class="overflow-x-auto rounded-lg border border-slate-200">
                      <table class="w-full text-sm">
                        <thead class="bg-slate-50 text-xs text-slate-600">
                          <tr>
                            <th scope="col" class="text-left px-3 py-2 font-medium">Daerah</th>
                            <th scope="col" class="text-right px-3 py-2 font-medium">Mohon</th>
                            <th scope="col" class="text-right px-3 py-2 font-medium">Lulus</th>
                            <th scope="col" class="text-right px-3 py-2 font-medium">Ditolak</th>
                            <th scope="col" class="text-right px-3 py-2 font-medium">Menunggu</th>
                            @if (selectedApplicationType === 'pengadil_berdaftar') {
                              <th scope="col" class="text-right px-3 py-2 font-medium">Lulus Ujian</th>
                            }
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                          @for (row of selectedApplicationStats.byDistrict; track row.daerah) {
                            <tr>
                              <td class="px-3 py-2 text-slate-800">{{ row.daerah }}</td>
                              <td class="px-3 py-2 text-right font-semibold text-slate-900">{{ row.total }}</td>
                              <td class="px-3 py-2 text-right text-green-700">{{ row.approved }}</td>
                              <td class="px-3 py-2 text-right text-red-700">{{ row.rejected }}</td>
                              <td class="px-3 py-2 text-right text-amber-700">{{ row.pending }}</td>
                              @if (selectedApplicationType === 'pengadil_berdaftar') {
                                <td class="px-3 py-2 text-right text-green-700">{{ row.lulus_ujian }}</td>
                              }
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>
                }
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Status {{ selectedApplicationLabel }}</h4>
                    <div class="h-64 flex items-center justify-center"><canvas id="chartAppStatus"></canvas></div>
                  </div>
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Trend {{ selectedApplicationLabel }} Bulanan</h4>
                    <div class="h-64"><canvas id="chartAppMonthly"></canvas></div>
                  </div>
                </div>
                @if (otherApplicationTypes.length) {
                  <p class="text-xs text-slate-500">Rekod lain diasingkan: {{ otherApplicationTypes.join(' · ') }}.</p>
                }
              </div>
            }

            <!-- ── TAB: PENGADIL ── -->
            @if (activeTab === 'pengadil') {
              <div class="space-y-6">
                <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Jantina</h4>
                    <div class="flex items-center gap-6">
                      <div class="w-40 h-40"><canvas id="chartGender"></canvas></div>
                      <div class="space-y-2">
                        <div class="flex items-center gap-2">
                          <span class="w-3 h-3 rounded-full bg-blue-500"></span>
                          <span class="text-sm text-slate-600">Lelaki: <strong>{{ s.genderBreakdown?.['Lelaki'] || 0 }}</strong></span>
                        </div>
                        <div class="flex items-center gap-2">
                          <span class="w-3 h-3 rounded-full bg-pink-500"></span>
                          <span class="text-sm text-slate-600">Perempuan: <strong>{{ s.genderBreakdown?.['Perempuan'] || 0 }}</strong></span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Status Pekerjaan</h4>
                    <div class="space-y-2 max-h-52 overflow-y-auto">
                      @for (item of employmentItems; track item.label) {
                        <div class="flex items-center justify-between gap-2">
                          <span class="text-xs text-slate-600 truncate">{{ item.label }}</span>
                          <div class="flex items-center gap-2 shrink-0">
                            <div class="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                              <div class="h-full bg-pahang-yellow rounded-full" [style.width.%]="item.pct"></div>
                            </div>
                            <span class="text-xs font-bold text-slate-700 w-6 text-right">{{ item.value }}</span>
                          </div>
                        </div>
                      }
                    </div>
                  </div>
                </div>
                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">Pengagihan Daerah</h4>
                  <div class="h-72"><canvas id="chartDistrict"></canvas></div>
                </div>
                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">Trend Pendaftaran Bulanan</h4>
                  <div class="h-56"><canvas id="chartRegMonthly"></canvas></div>
                </div>
              </div>
            }

            <!-- ── TAB: LANTIKAN ── -->
            @if (activeTab === 'lantikan') {
              <div class="space-y-6">
                <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div (click)="router.navigate(['/admin/lantikan'])" class="rounded-lg bg-slate-50 border border-slate-200 p-3 cursor-pointer hover:shadow-md hover:border-slate-300 transition-all">
                    <p class="text-xs text-slate-500 font-medium">Jumlah Lantikan</p>
                    <p class="text-lg font-bold text-slate-800">{{ s.lantikan?.total || 0 }}</p>
                  </div>
                  <div (click)="router.navigate(['/admin/lantikan'])" class="rounded-lg bg-green-50 border border-green-200 p-3 cursor-pointer hover:shadow-md hover:border-green-300 transition-all">
                    <p class="text-xs text-green-600 font-medium">Diterima</p>
                    <p class="text-lg font-bold text-green-700">{{ s.lantikan?.diterima || 0 }}</p>
                  </div>
                  <div (click)="router.navigate(['/admin/lantikan'])" class="rounded-lg bg-blue-50 border border-blue-200 p-3 cursor-pointer hover:shadow-md hover:border-blue-300 transition-all">
                    <p class="text-xs text-blue-600 font-medium">Ditolak</p>
                    <p class="text-lg font-bold text-blue-700">{{ s.lantikan?.ditolak || 0 }}</p>
                  </div>
                  <div (click)="router.navigate(['/admin/lantikan'])" class="rounded-lg bg-amber-50 border border-amber-200 p-3 cursor-pointer hover:shadow-md hover:border-amber-300 transition-all">
                    <p class="text-xs text-amber-600 font-medium">Belum Jawab</p>
                    <p class="text-lg font-bold text-amber-700">{{ s.lantikan?.belum || 0 }}</p>
                  </div>
                  <div (click)="router.navigate(['/admin/lantikan'])" class="rounded-lg bg-slate-50 border border-slate-200 p-3 cursor-pointer hover:shadow-md hover:border-slate-300 transition-all">
                    <p class="text-xs text-slate-600 font-medium">Dibatalkan</p>
                    <p class="text-lg font-bold text-slate-700">{{ s.lantikan?.dibatalkan || 0 }}</p>
                  </div>
                </div>

                @if (s.kejohanan?.length) {
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Senarai Kejohanan</h4>
                    <div class="overflow-x-auto rounded-lg border border-slate-200">
                      <table class="w-full text-sm">
                        <thead class="bg-slate-50">
                          <tr>
                            <th class="text-left px-4 py-2.5 font-semibold text-slate-600">Kejohanan</th>
                            <th class="text-left px-4 py-2.5 font-semibold text-slate-600">Anjuran</th>
                            <th class="text-center px-4 py-2.5 font-semibold text-slate-600">Perlawanan</th>
                            <th class="text-center px-4 py-2.5 font-semibold text-slate-600">Status</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                          @for (k of s.kejohanan; track k.nama) {
                            <tr class="hover:bg-slate-50/50">
                              <td class="px-4 py-2.5 font-medium text-slate-800">{{ k.nama }}</td>
                              <td class="px-4 py-2.5 text-slate-500">{{ k.anjuran || '-' }}</td>
                              <td class="px-4 py-2.5 text-center font-bold">{{ k.jum_perlawanan }}</td>
                              <td class="px-4 py-2.5 text-center">
                                <span class="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider"
                                  [class]="k.status === 'Aktif' ? 'bg-green-100 text-green-700' : k.status === 'Selesai' ? 'bg-slate-100 text-slate-600' : 'bg-amber-100 text-amber-700'">
                                  {{ k.status }}
                                </span>
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  </div>
                }

                @if (s.lantikanDaerah?.length) {
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Pecahan Tugasan Mengikut Daerah</h4>
                    <div class="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                      @for (d of s.lantikanDaerah; track d.daerah) {
                        <div>
                          <!-- Baris daerah (klik untuk kembang) -->
                          <button (click)="toggleDaerah(d.daerah)"
                            class="w-full flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 bg-slate-50 hover:bg-slate-100 transition text-left">
                            <span class="text-slate-400 text-xs w-3 shrink-0">{{ expandedDaerah === d.daerah ? '▾' : '▸' }}</span>
                            <span class="font-semibold text-slate-800 text-xs sm:text-sm flex-1 min-w-0 truncate">{{ d.daerah }}</span>
                            <span class="text-[10px] text-slate-400 hidden sm:inline shrink-0">{{ d.pengadil.length }} pengadil</span>
                            <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-xs font-bold shrink-0">{{ d.total }}</span>
                            <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-xs font-semibold hidden md:inline">✓ {{ d.diterima }}</span>
                            <span class="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-xs font-semibold hidden md:inline">✗ {{ d.ditolak }}</span>
                            <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-700 text-xs font-semibold hidden md:inline">? {{ d.belum }}</span>
                            <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-xs font-semibold hidden md:inline">− {{ d.dibatalkan }}</span>
                          </button>
                          <!-- Senarai pengadil dalam daerah -->
                          @if (expandedDaerah === d.daerah) {
                            <!-- Kad (mobile) -->
                            <div class="sm:hidden divide-y divide-slate-50">
                              @for (pg of d.pengadil; track $index) {
                                <div class="px-3 py-2.5 pl-8">
                                  <div class="flex items-center justify-between gap-2">
                                    <span class="text-xs min-w-0 truncate"
                                          [class]="pg.id ? 'cursor-pointer text-slate-800 hover:text-blue-600 underline decoration-dotted font-medium' : 'text-slate-600'"
                                          (click)="pg.id && profileModal.open(pg.id)">{{ pg.nama }}</span>
                                    <span class="text-xs font-bold text-slate-700 shrink-0">{{ pg.total }}</span>
                                  </div>
                                  <div class="flex gap-2 mt-1 text-[10px]">
                                    <span class="text-emerald-600">✓ {{ pg.diterima }}</span>
                                    <span class="text-rose-500">✗ {{ pg.ditolak }}</span>
                                    <span class="text-amber-600">? {{ pg.belum }}</span>
                                    <span class="text-slate-600">− {{ pg.dibatalkan }}</span>
                                  </div>
                                </div>
                              }
                            </div>
                            <!-- Jadual (desktop) -->
                            <div class="hidden sm:block overflow-x-auto">
                              <table class="w-full text-xs">
                                <thead>
                                  <tr class="text-slate-400 border-b border-slate-100">
                                    <th class="text-left px-4 py-1.5 font-medium pl-11">Pengadil</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Jumlah</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Diterima</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Ditolak</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Belum</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Dibatalkan</th>
                                  </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-50">
                                  @for (pg of d.pengadil; track $index) {
                                    <tr class="hover:bg-slate-50/50">
                                      <td class="px-4 py-2 pl-11">
                                        <span [class]="pg.id ? 'cursor-pointer text-slate-800 hover:text-blue-600 hover:underline font-medium' : 'text-slate-600'"
                                              (click)="pg.id && profileModal.open(pg.id)">{{ pg.nama }}</span>
                                      </td>
                                      <td class="px-2 py-2 text-center font-bold text-slate-700">{{ pg.total }}</td>
                                      <td class="px-2 py-2 text-center text-emerald-600">{{ pg.diterima }}</td>
                                      <td class="px-2 py-2 text-center text-rose-500">{{ pg.ditolak }}</td>
                                      <td class="px-2 py-2 text-center text-amber-600">{{ pg.belum }}</td>
                                      <td class="px-2 py-2 text-center text-slate-600">{{ pg.dibatalkan }}</td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          }
                        </div>
                      }
                    </div>
                  </div>
                }

                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">Pecahan Lantikan</h4>
                  <div class="h-64 max-w-sm mx-auto"><canvas id="chartLantikan"></canvas></div>
                </div>
              </div>
            }

            <!-- ── TAB: PERLAWANAN (rekod sendiri pengadil) ── -->
            @if (activeTab === 'perlawanan') {
              <div class="space-y-6">
                <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div class="rounded-lg bg-slate-50 border border-slate-200 p-3">
                    <p class="text-xs text-slate-500 font-medium">Perlawanan Dikenal Pasti</p>
                    <p class="text-lg font-bold text-slate-800">{{ s.matches?.uniqueMatches || 0 }}</p>
                  </div>
                  <div class="rounded-lg bg-blue-50 border border-blue-200 p-3">
                    <p class="text-xs text-blue-600 font-medium">Rekod Pegawai</p>
                    <p class="text-lg font-bold text-blue-700">{{ s.matches?.total || 0 }}</p>
                  </div>
                  <div class="rounded-lg bg-green-50 border border-green-200 p-3">
                    <p class="text-xs text-green-600 font-medium">Rekod Tanpa Pautan</p>
                    <p class="text-lg font-bold text-green-700">{{ s.matches?.legacyRecords || 0 }}</p>
                  </div>
                  <div class="rounded-lg bg-amber-50 border border-amber-200 p-3">
                    <p class="text-xs text-amber-600 font-medium">KUP Direkodkan</p>
                    <p class="text-lg font-bold text-amber-700">{{ s.matches?.kupUniqueCount ?? s.matches?.pengadilUniqueCount ?? 0 }}</p>
                  </div>
                </div>
                @if (s.matches?.legacyRecords) {
                  <p class="text-sm text-slate-600">Rekod tanpa pautan masih diambil kira dalam statistik setiap pegawai.</p>
                }

                <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">
                      <span class="material-icons text-sm text-amber-500 align-middle mr-1">emoji_events</span>
                      Top 10 KUP Paling Aktif
                    </h4>
                    <div class="space-y-1.5">
                      @for (ref of s.matches?.topKup ?? s.matches?.topPengadil ?? []; track ref.id ?? ref.name; let i = $index) {
                        <div class="flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-slate-50 transition"
                          [class]="i < 3 ? 'bg-amber-50/60' : ''">
                          <span class="w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0"
                            [class]="i === 0 ? 'bg-amber-400 text-white' : i === 1 ? 'bg-slate-400 text-white' : i === 2 ? 'bg-amber-700 text-white' : 'bg-slate-100 text-slate-600'">
                            {{ i + 1 }}
                          </span>
                          <span class="text-sm text-slate-800 font-medium truncate flex-1">{{ ref.name }}</span>
                          <span class="text-sm font-bold text-slate-900 tabular-nums">{{ ref.count }}</span>
                          <span class="text-[10px] text-slate-500">perlawanan direkod</span>
                        </div>
                      }
                      @if (!(s.matches?.topKup ?? s.matches?.topPengadil)?.length) {
                        <p class="text-sm text-slate-400 italic py-4 text-center">Tiada data perlawanan</p>
                      }
                    </div>
                  </div>
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Perlawanan Mengikut KUP</h4>
                    <div class="h-64"><canvas id="chartMatchBreakdown"></canvas></div>
                  </div>
                </div>

                @if (s.perlawananDaerah?.length) {
                  <div>
                    <h4 class="text-sm font-semibold text-slate-700 mb-3">Rekod Pegawai Mengikut Daerah</h4>
                    <div class="rounded-lg border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                      @for (d of s.perlawananDaerah; track d.daerah) {
                        <div>
                          <button (click)="togglePerlawananDaerah(d.daerah)"
                            class="w-full flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 bg-slate-50 hover:bg-slate-100 transition text-left">
                            <span class="text-slate-400 text-xs w-3 shrink-0">{{ expandedPerlawananDaerah === d.daerah ? '▾' : '▸' }}</span>
                            <span class="font-semibold text-slate-800 text-xs sm:text-sm flex-1 min-w-0 truncate">{{ d.daerah }}</span>
                            <span class="text-[10px] text-slate-400 hidden sm:inline shrink-0">{{ d.pengadil.length }} pengadil</span>
                            <span class="px-2 py-0.5 rounded bg-slate-200 text-slate-700 text-xs font-bold shrink-0 whitespace-nowrap">
                              {{ d.total }} rekod
                            </span>
                            <span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 text-xs font-semibold hidden md:inline">✓ {{ d.disahkan }} disahkan</span>
                          </button>
                          @if (expandedPerlawananDaerah === d.daerah) {
                            <!-- Kad (mobile) -->
                            <div class="sm:hidden divide-y divide-slate-50">
                              @for (pg of d.pengadil; track pg.id) {
                                <div class="px-3 py-2.5 pl-8 flex items-center justify-between gap-2">
                                  <span class="text-xs min-w-0 truncate cursor-pointer text-slate-800 hover:text-blue-600 underline decoration-dotted font-medium"
                                        (click)="profileModal.open(pg.id)">{{ pg.nama }}</span>
                                  <span class="text-[10px] shrink-0 flex gap-2">
                                    <span class="font-bold text-slate-700">{{ pg.total }}</span>
                                    <span class="text-emerald-600">✓ {{ pg.disahkan }}</span>
                                  </span>
                                </div>
                              }
                            </div>
                            <!-- Jadual (desktop) -->
                            <div class="hidden sm:block overflow-x-auto">
                              <table class="w-full text-xs">
                                <thead>
                                  <tr class="text-slate-400 border-b border-slate-100">
                                    <th class="text-left px-4 py-1.5 font-medium pl-11">Pengadil</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Perlawanan</th>
                                    <th class="text-center px-2 py-1.5 font-medium">Disahkan</th>
                                  </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-50">
                                  @for (pg of d.pengadil; track pg.id) {
                                    <tr class="hover:bg-slate-50/50">
                                      <td class="px-4 py-2 pl-11">
                                        <span class="cursor-pointer text-slate-800 hover:text-blue-600 hover:underline font-medium"
                                              (click)="profileModal.open(pg.id)">{{ pg.nama }}</span>
                                      </td>
                                      <td class="px-2 py-2 text-center font-bold text-slate-700">{{ pg.total }}</td>
                                      <td class="px-2 py-2 text-center text-emerald-600">{{ pg.disahkan }}</td>
                                    </tr>
                                  }
                                </tbody>
                              </table>
                            </div>
                          }
                        </div>
                      }
                    </div>
                  </div>
                }
              </div>
            }

            <!-- ── TAB: PENILAIAN / RANKINGS ── -->
            @if (activeTab === 'penilaian') {
              <div class="space-y-6">
                <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div class="rounded-lg bg-blue-50 border border-blue-200 p-4 text-center">
                    <p class="text-3xl font-bold text-blue-700">{{ s.ratings?.average || '0.0' }}</p>
                    <p class="text-xs text-blue-500 font-medium mt-1">Purata Markah Keseluruhan</p>
                  </div>
                  <div class="rounded-lg bg-slate-50 border border-slate-200 p-4 text-center">
                    <p class="text-3xl font-bold text-slate-700">{{ s.ratings?.total || 0 }}</p>
                    <p class="text-xs text-slate-500 font-medium mt-1">Jumlah Penilaian</p>
                  </div>
                  <div class="rounded-lg bg-amber-50 border border-amber-200 p-4 text-center col-span-2 md:col-span-1">
                    <p class="text-3xl font-bold text-amber-700">{{ s.ratings?.rankings?.length || 0 }}</p>
                    <p class="text-xs text-amber-500 font-medium mt-1">Pengadil Dinilai</p>
                  </div>
                </div>
                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">Taburan Markah</h4>
                  <div class="h-48"><canvas id="chartRatingDist"></canvas></div>
                </div>
                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">
                    <span class="material-icons text-sm text-amber-500 align-middle mr-1">military_tech</span>
                    Kedudukan Merit Pengadil
                  </h4>
                  @if (s.ratings?.rankings?.length) {
                    <div class="overflow-x-auto rounded-lg border border-slate-200">
                      <table class="w-full text-sm">
                        <thead class="bg-slate-50">
                          <tr>
                            <th class="text-center px-3 py-2.5 font-semibold text-slate-600 w-12">#</th>
                            <th class="text-left px-4 py-2.5 font-semibold text-slate-600">Nama Pengadil</th>
                            <th class="text-center px-4 py-2.5 font-semibold text-slate-600">Purata</th>
                            <th class="text-center px-4 py-2.5 font-semibold text-slate-600">Tertinggi</th>
                            <th class="text-center px-4 py-2.5 font-semibold text-slate-600">Bilangan</th>
                            <th class="text-left px-4 py-2.5 font-semibold text-slate-600 w-40">Tahap</th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                          @for (r of s.ratings.rankings; track r.nama; let i = $index) {
                            <tr class="hover:bg-slate-50/50 transition" [class]="i < 3 ? 'bg-amber-50/40' : ''">
                              <td class="text-center px-3 py-2.5">
                                @if (i < 3) {
                                  <span class="inline-flex w-6 h-6 rounded-full items-center justify-center text-xs font-bold text-white"
                                    [class]="i === 0 ? 'bg-amber-400' : i === 1 ? 'bg-slate-400' : 'bg-amber-700'">
                                    {{ i + 1 }}
                                  </span>
                                } @else {
                                  <span class="text-slate-500 font-medium">{{ i + 1 }}</span>
                                }
                              </td>
                              <td class="px-4 py-2.5 font-medium text-slate-800">{{ r.nama }}</td>
                              <td class="text-center px-4 py-2.5">
                                <span class="font-bold text-lg tabular-nums"
                                  [class]="r.avg >= 8 ? 'text-green-600' : r.avg >= 6 ? 'text-blue-600' : r.avg >= 4 ? 'text-amber-600' : 'text-red-600'">
                                  {{ r.avg }}
                                </span>
                              </td>
                              <td class="text-center px-4 py-2.5 text-slate-600 tabular-nums">{{ r.best }}</td>
                              <td class="text-center px-4 py-2.5">
                                <span class="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 rounded-full text-xs font-medium text-slate-600">
                                  <span class="material-icons text-[10px]">assessment</span>
                                  {{ r.count }}x
                                </span>
                              </td>
                              <td class="px-4 py-2.5">
                                <div class="flex items-center gap-2">
                                  <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                    <div class="h-full rounded-full transition-all"
                                      [class]="r.avg >= 8 ? 'bg-green-500' : r.avg >= 6 ? 'bg-blue-500' : r.avg >= 4 ? 'bg-amber-500' : 'bg-red-500'"
                                      [style.width.%]="r.avg * 10"></div>
                                  </div>
                                  <span class="text-[10px] font-medium whitespace-nowrap"
                                    [class]="r.avg >= 8 ? 'text-green-600' : r.avg >= 6 ? 'text-blue-600' : r.avg >= 4 ? 'text-amber-600' : 'text-red-600'">
                                    {{ r.avg >= 8 ? 'Cemerlang' : r.avg >= 6 ? 'Baik' : r.avg >= 4 ? 'Sederhana' : 'Lemah' }}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </div>
                  } @else {
                    <div class="text-center py-10 text-slate-400">
                      <span class="material-icons text-4xl mb-2 block">assessment</span>
                      <p class="text-sm">Tiada data penilaian untuk tahun {{ yearFilter }}</p>
                    </div>
                  }
                </div>
              </div>
            }

            <!-- ── TAB: KELAYAKAN ── -->
            @if (activeTab === 'kelayakan') {
              <div class="space-y-5">
                <p class="text-sm text-slate-600">Pengadil yang layak memohon untuk sesi <strong>{{ selectedEligibilityYear }}</strong>, mengikut syarat yang sama dikuatkuasakan semasa permohonan dihantar.</p>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
                  @for (list of eligibilityLists; track list.key) {
                    <button type="button" (click)="selectedEligibility = list.key; eligibilitySearch = ''" [attr.aria-pressed]="selectedEligibility === list.key"
                      class="rounded-lg border p-4 text-left hover:shadow-md transition"
                      [class]="selectedEligibility === list.key ? 'bg-amber-50 border-pahang-yellow' : 'bg-white border-slate-200'">
                      <p class="text-xs font-semibold text-slate-600">{{ list.label }}</p>
                      <p class="text-2xl font-bold text-slate-900 mt-1">{{ eligibility[list.key]?.length || 0 }}</p>
                      <p class="text-xs text-slate-500 mt-1">{{ list.rule }}</p>
                    </button>
                  }
                </div>
                @if (selectedEligibility === 'kelas1' && eligibility.kelas1_missing_kelas3_year) {
                  <p class="text-xs rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2" role="note">
                    {{ eligibility.kelas1_missing_kelas3_year }} Pengadil Negeri/Kebangsaan dalam had umur tiada rekod tahun lulus Kelas III FAM, jadi tidak dapat dinilai. Isi tahun lulus Kelas III dalam profil pengadil supaya kelayakan mereka dikira.
                  </p>
                }
                <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <h4 class="text-sm font-semibold text-slate-800">{{ selectedEligibilityLabel }} · {{ filteredEligibility.length }} orang</h4>
                  <input type="search" [(ngModel)]="eligibilitySearch" placeholder="Cari nama atau daerah..." aria-label="Cari nama atau daerah"
                    class="px-3 py-2 border border-slate-300 rounded-lg text-sm w-full sm:w-64" />
                </div>
                <div class="overflow-x-auto rounded-lg border border-slate-200">
                  <table class="w-full text-sm">
                    <thead class="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        <th scope="col" class="text-left px-3 py-2 font-medium">Nama</th>
                        <th scope="col" class="text-left px-3 py-2 font-medium">Daerah</th>
                        <th scope="col" class="text-left px-3 py-2 font-medium">Jenis</th>
                        <th scope="col" class="text-right px-3 py-2 font-medium">Umur</th>
                        @if (selectedEligibility === 'berdaftar') {
                          <th scope="col" class="text-right px-3 py-2 font-medium">Perlawanan {{ eligibility.rules?.match_year }}</th>
                        }
                        @if (selectedEligibility === 'kelas1') {
                          <th scope="col" class="text-right px-3 py-2 font-medium">Lulus Kelas III</th>
                        }
                        <th scope="col" class="text-left px-3 py-2 font-medium">Permohonan {{ selectedEligibilityYear }}</th>
                        <th scope="col" class="text-left px-3 py-2 font-medium">Profil</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      @for (row of filteredEligibility; track row.id) {
                        <tr class="hover:bg-slate-50 cursor-pointer" (click)="profileModal.open(row.id)">
                          <td class="px-3 py-2 font-medium text-slate-800">{{ row.nama }}</td>
                          <td class="px-3 py-2 text-slate-600">{{ row.daerah }}</td>
                          <td class="px-3 py-2 text-slate-600">{{ row.jenis || '-' }}</td>
                          <td class="px-3 py-2 text-right text-slate-700">{{ row.umur ?? '-' }}</td>
                          @if (selectedEligibility === 'berdaftar') {
                            <td class="px-3 py-2 text-right font-semibold text-slate-900">{{ row.perlawanan }}</td>
                          }
                          @if (selectedEligibility === 'kelas1') {
                            <td class="px-3 py-2 text-right text-slate-700">{{ row.tahun_lulus_kelas3 }}</td>
                          }
                          <td class="px-3 py-2">
                            @if (row.permohonan) {
                              <span class="text-xs font-semibold text-green-700">{{ row.permohonan }}</span>
                            } @else {
                              <span class="text-xs text-slate-500">Belum memohon</span>
                            }
                          </td>
                          <td class="px-3 py-2">
                            <span class="text-xs font-semibold" [class]="row.profil_lengkap ? 'text-green-700' : 'text-amber-700'">{{ row.profil_lengkap ? 'Lengkap' : 'Belum lengkap' }}</span>
                          </td>
                        </tr>
                      } @empty {
                        <tr><td colspan="8" class="px-3 py-8 text-center text-slate-400">Tiada pengadil layak.</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }

            <!-- ── TAB: PEPERIKSAAN ── -->
            @if (activeTab === 'peperiksaan') {
              <div class="space-y-6">
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                  @for (exam of examCards; track exam.key) {
                    <div class="rounded-xl border-2 p-5 space-y-3" [style.border-color]="exam.color + '60'" [style.background]="exam.color + '08'">
                      <div class="flex items-center gap-2">
                        <span class="material-icons text-lg" [style.color]="exam.color">{{ exam.icon }}</span>
                        <h4 class="font-bold text-slate-800 text-sm">{{ exam.label }}</h4>
                      </div>
                      <p class="text-3xl font-bold text-slate-900">{{ exam.total }}</p>
                      <div class="space-y-2">
                        <div class="flex items-center justify-between text-xs">
                          <span class="text-green-600 font-medium">Lulus</span>
                          <span class="font-bold text-green-700">{{ exam.lulus }}</span>
                        </div>
                        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div class="h-full bg-green-500 rounded-full" [style.width.%]="exam.total ? (exam.lulus / exam.total * 100) : 0"></div>
                        </div>
                        <div class="flex items-center justify-between text-xs">
                          <span class="text-red-600 font-medium">Tidak Lulus</span>
                          <span class="font-bold text-red-700">{{ exam.tidakLulus }}</span>
                        </div>
                        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div class="h-full bg-red-500 rounded-full" [style.width.%]="exam.total ? (exam.tidakLulus / exam.total * 100) : 0"></div>
                        </div>
                        <div class="flex items-center justify-between text-xs">
                          <span class="text-slate-600 font-medium">Tidak Hadir</span>
                          <span class="font-bold text-slate-700">{{ exam.tidakHadir }}</span>
                        </div>
                        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div class="h-full bg-slate-500 rounded-full" [style.width.%]="exam.total ? (exam.tidakHadir / exam.total * 100) : 0"></div>
                        </div>
                        <div class="flex items-center justify-between text-xs">
                          <span class="text-slate-500 font-medium">Belum Diproses</span>
                          <span class="font-bold text-slate-600">{{ exam.belum }}</span>
                        </div>
                        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div class="h-full bg-slate-400 rounded-full" [style.width.%]="exam.total ? (exam.belum / exam.total * 100) : 0"></div>
                        </div>
                      </div>
                      @if (exam.passRate !== null) {
                        <div class="pt-2 border-t border-slate-200 text-center">
                          <span class="text-lg font-bold" [class]="exam.passRate >= 70 ? 'text-green-600' : exam.passRate >= 50 ? 'text-amber-600' : 'text-red-600'">
                            {{ exam.passRate }}%
                          </span>
                          <span class="text-[10px] text-slate-400 block">Kadar Lulus</span>
                        </div>
                      }
                    </div>
                  }
                </div>
                <div>
                  <h4 class="text-sm font-semibold text-slate-700 mb-3">Trend Bulanan Peperiksaan</h4>
                  <div class="h-56"><canvas id="chartExamMonthly"></canvas></div>
                </div>
              </div>
            }
          </div>
        </div>

      </div>
    }
  `,
})
export class AdminStatisticsComponent implements OnInit, OnDestroy {
  loading = true;
  yearFilter = new Date().getFullYear().toString();
  s: any = {};
  charts: any[] = [];
  activeTab = 'permohonan';
  selectedApplicationType = 'pengadil_berdaftar';
  availableYears: number[] = [];
  applicationTypes = [
    { key: 'pengadil_berdaftar', label: 'Permohonan Pengadil Berdaftar', route: '/admin/permohonan', type: 'berdaftar' },
    { key: 'penilai_berdaftar', label: 'Permohonan Penilai Pengadil Berdaftar', route: '/admin/permohonan-ra', type: 'penilai' },
    { key: 'pegawai_pembangunan', label: 'Permohonan PP', route: '/admin/permohonan-pp', type: 'pp' },
    { key: 'kelas3_fam', label: 'Permohonan Kelas III FAM', route: '/admin/permohonan', type: 'kelas3' },
    { key: 'ujian_kelas1_fam', label: 'Permohonan Kelas I FAM', route: '/admin/permohonan', type: 'kelas1' },
  ];

  get selectedApplicationStats(): any {
    return this.s.applications?.byType?.[this.selectedApplicationType] || {};
  }

  get annual(): any {
    return this.s.annualRegistration || {};
  }

  get selectedApplicationLabel(): string {
    return this.applicationTypes.find(item => item.key === this.selectedApplicationType)?.label || '';
  }

  get otherApplicationTypes(): string[] {
    const excluded = new Set(this.applicationTypes.map(item => item.key));
    const labels: Record<string, string> = { ujian_kecergasan: 'Ujian Kecergasan (rekod lama)',
      pegawai_pembangunan: 'Pegawai Pembangunan', pp_berdaftar: 'Pegawai Pembangunan Berdaftar', lain_lain: 'Lain-lain' };
    return Object.entries(this.s.applications?.types || {})
      .filter(([key, value]) => !excluded.has(key) && Number(value) > 0)
      .map(([key, value]) => `${labels[key] || key}: ${value}`);
  }

  tabs = [
    { key: 'permohonan', label: 'Permohonan', icon: 'assignment' },
    { key: 'pengadil', label: 'Pengadil', icon: 'groups' },
    { key: 'lantikan', label: 'Lantikan', icon: 'assignment_ind' },
    { key: 'perlawanan', label: 'Perlawanan', icon: 'sports_soccer' },
    { key: 'penilaian', label: 'Penilaian & Merit', icon: 'military_tech' },
    { key: 'peperiksaan', label: 'Peperiksaan', icon: 'school' },
    { key: 'kelayakan', label: 'Kelayakan', icon: 'how_to_reg' },
    { key: 'app', label: 'App Mobile', icon: 'smartphone' },
  ];

  selectedEligibility: 'berdaftar' | 'kelas3' | 'kelas1' = 'berdaftar';
  eligibilitySearch = '';

  get eligibility(): any {
    return this.s.kelayakan || {};
  }

  get eligibilityLists(): { key: 'berdaftar' | 'kelas3' | 'kelas1'; label: string; rule: string }[] {
    const r = this.eligibility.rules || {};
    return [
      { key: 'berdaftar', label: 'Layak Memohon Pengadil Berdaftar Tahunan',
        rule: `Minimum ${r.min_matches ?? '-'} perlawanan disahkan pada ${r.match_year ?? '-'} (PP Daerah dikecualikan)` },
      { key: 'kelas3', label: 'Layak Memohon Kelas III FAM',
        rule: `Umur ${r.kelas3_min_age ?? '-'}–${r.kelas3_max_age ?? '-'} tahun pada ${this.eligibility.exam_year ?? this.eligibility.year ?? '-'}; belum lulus Kelas III` },
      { key: 'kelas1', label: 'Layak Memohon Ujian Kelas I FAM',
        rule: `Umur ${r.kelas1_max_age ?? '-'} tahun ke bawah; lulus Kelas III pada ${r.kelas3_deadline ?? '-'} atau sebelumnya` },
    ];
  }

  /** Pendaftaran Tahunan is for the coming session; Kelas III / Kelas I for the current year. */
  get selectedEligibilityYear(): number | string {
    return this.selectedEligibility === 'berdaftar' ? this.eligibility.year ?? '-'
      : this.eligibility.exam_year ?? this.eligibility.year ?? '-';
  }

  get selectedEligibilityLabel(): string {
    return this.eligibilityLists.find(item => item.key === this.selectedEligibility)?.label || '';
  }

  get filteredEligibility(): any[] {
    const term = this.eligibilitySearch.trim().toLowerCase();
    const rows: any[] = this.eligibility[this.selectedEligibility] || [];
    return term ? rows.filter(row => `${row.nama} ${row.daerah}`.toLowerCase().includes(term)) : rows;
  }

  summaryCards: { label: string; value: string | number; icon: string; color: string; sub?: string; tab?: string; route?: string; applicationType?: string }[] = [];
  employmentItems: { label: string; value: number; pct: number }[] = [];
  examCards: { key: string; label: string; icon: string; color: string; total: number; lulus: number; tidakLulus: number; tidakHadir: number; belum: number; passRate: number | null }[] = [];

  constructor(private api: ApiService, private toast: ToastService, public router: Router, public profileModal: ProfileModalService) {}

  expandedDaerah: string | null = null;
  expandedPerlawananDaerah: string | null = null;

  toggleDaerah(daerah: string): void {
    this.expandedDaerah = this.expandedDaerah === daerah ? null : daerah;
  }

  togglePerlawananDaerah(daerah: string): void {
    this.expandedPerlawananDaerah = this.expandedPerlawananDaerah === daerah ? null : daerah;
  }

  ngOnInit(): void {
    const yr = new Date().getFullYear();
    this.availableYears = Array.from({ length: 5 }, (_, i) => yr - 2 + i);
    this.loadStats();
  }

  loadStats(): void {
    this.loading = true;
    this.api.get<any>('statistics.php', { year: this.yearFilter }).subscribe({
      next: (res) => {
        this.s = res.data || res;
        this.buildDerivedData();
        this.loading = false;
        setTimeout(() => this.renderActiveCharts(), 100);
      },
      error: (apiFailure) => {
        this.loading = false;
        this.toast.apiError(apiFailure, 'Gagal memuatkan statistik.');
      },
    });
  }

  onYearChange(): void {
    this.destroyCharts();
    this.loadStats();
  }

  private buildDerivedData(): void {
    const s = this.s;
    const tgPct = s.telegram?.total ? Math.round((s.telegram.linked / s.telegram.total) * 100) : 0;
    this.summaryCards = [
      { label: 'Pengadil Berdaftar', value: s.total || 0, icon: 'badge', color: '#1e293b', tab: 'pengadil', route: '/admin/pengadil-berdaftar' },
      ...this.applicationTypes.map((item, index) => ({
        label: item.label, value: s.applications?.byType?.[item.key]?.total || 0,
        icon: ['assignment', 'rate_review', 'quiz', 'workspace_premium'][index],
        color: ['#eab308', '#64748b', '#3b82f6', '#8b5cf6'][index],
        route: item.route, applicationType: item.type,
      })),
      { label: 'Lantikan', value: s.lantikan?.total || 0, icon: 'assignment_ind', color: '#10b981', tab: 'lantikan', route: '/admin/lantikan' },
      { label: 'Perlawanan Dikenal Pasti', value: s.matches?.uniqueMatches || 0, icon: 'sports_soccer', color: '#f97316', sub: (s.matches?.total || 0) + ' rekod pegawai', tab: 'perlawanan' },
      { label: 'Penilaian', value: s.ratings?.total || 0, icon: 'assessment', color: '#3b82f6', sub: s.ratings?.average ? 'Purata: ' + s.ratings.average : undefined, tab: 'penilaian' },
      { label: 'Telegram · semua tahun', value: `${s.telegram?.linked || 0}/${s.telegram?.total || 0}`, icon: 'send', color: '#0088cc', sub: `${tgPct}% semua akaun dipaut` },
    ];

    const emp = s.employmentBreakdown || {};
    const empTotal = Object.values(emp).reduce((a: number, b: any) => a + (b as number), 0) as number;
    this.employmentItems = Object.entries(emp).map(([label, value]) => ({
      label, value: value as number,
      pct: empTotal > 0 ? ((value as number) / empTotal * 100) : 0,
    }));

    const exams = s.exams || {};
    this.examCards = [
      { key: 'ujian_kecergasan', label: 'Ujian Kecergasan', icon: 'fitness_center', color: '#10b981',
        total: exams.ujian_kecergasan?.total || 0, lulus: exams.ujian_kecergasan?.lulus || 0,
        tidakLulus: exams.ujian_kecergasan?.tidak_lulus || 0, tidakHadir: exams.ujian_kecergasan?.tidak_hadir || 0, belum: exams.ujian_kecergasan?.belum_diproses || 0,
        passRate: this.calcPassRate(exams.ujian_kecergasan) },
      { key: 'ujian_bertulis', label: 'Ujian Kelas III FAM', icon: 'history_edu', color: '#3b82f6',
        total: exams.ujian_bertulis?.total || 0, lulus: exams.ujian_bertulis?.lulus || 0,
        tidakLulus: exams.ujian_bertulis?.tidak_lulus || 0, tidakHadir: exams.ujian_bertulis?.tidak_hadir || 0, belum: exams.ujian_bertulis?.belum_diproses || 0,
        passRate: this.calcPassRate(exams.ujian_bertulis) },
      { key: 'ujian_kelas1_fam', label: 'Ujian Kelas I FAM', icon: 'workspace_premium', color: '#8b5cf6',
        total: exams.ujian_kelas1_fam?.total || 0, lulus: exams.ujian_kelas1_fam?.lulus || 0,
        tidakLulus: exams.ujian_kelas1_fam?.tidak_lulus || 0, tidakHadir: exams.ujian_kelas1_fam?.tidak_hadir || 0, belum: exams.ujian_kelas1_fam?.belum_diproses || 0,
        passRate: this.calcPassRate(exams.ujian_kelas1_fam) },
    ];
  }

  private calcPassRate(exam: any): number | null {
    if (!exam) return null;
    const tested = (exam.lulus || 0) + (exam.tidak_lulus || 0);
    return tested > 0 ? Math.round((exam.lulus / tested) * 100) : null;
  }

  renderActiveCharts(): void {
    this.destroyCharts();
    setTimeout(() => {
      switch (this.activeTab) {
        case 'permohonan': this.renderAppCharts(); break;
        case 'pengadil': this.renderPengadilCharts(); break;
        case 'lantikan': this.renderLantikanCharts(); break;
        case 'perlawanan': this.renderMatchCharts(); break;
        case 'penilaian': this.renderRatingCharts(); break;
        case 'peperiksaan': this.renderExamCharts(); break;
      }
    }, 50);
  }

  private renderAppCharts(): void {
    const selected = this.selectedApplicationStats;
    this.makeChart('chartAppStatus', 'doughnut', {
      labels: ['Menunggu', 'Diluluskan', 'Ditolak'],
      datasets: [{ data: [selected.pending || 0, selected.approved || 0, selected.rejected || 0],
        backgroundColor: ['#f59e0b', '#10b981', '#ef4444'], borderWidth: 0 }],
    }, { cutout: '65%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } } });

    const monthly = selected.monthlyTrend || {};
    const months = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
    this.makeChart('chartAppMonthly', 'line', {
      labels: months,
      datasets: [{ label: this.selectedApplicationLabel, data: Object.values(monthly), borderColor: '#FADA00', backgroundColor: '#FADA0020', fill: true, tension: 0.4, pointRadius: 4, pointBackgroundColor: '#FADA00' }],
    }, { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });
  }

  selectApplicationType(key: string): void {
    this.selectedApplicationType = key;
    this.renderActiveCharts();
  }

  openSelectedApplications(): void {
    const type = this.applicationTypes.find(item => item.key === this.selectedApplicationType);
    if (type) this.router.navigate([type.route], { queryParams: { type: type.type, year: this.yearFilter } });
  }

  private renderPengadilCharts(): void {
    const gender = this.s.genderBreakdown || {};
    this.makeChart('chartGender', 'doughnut', {
      labels: Object.keys(gender),
      datasets: [{ data: Object.values(gender), backgroundColor: ['#3b82f6', '#ec4899'], borderWidth: 0 }],
    }, { cutout: '60%', plugins: { legend: { display: false } } });

    const district = this.s.districtAddressBreakdown || this.s.districtBreakdown || {};
    this.makeChart('chartDistrict', 'bar', {
      labels: Object.keys(district),
      datasets: [{ label: 'Pengadil', data: Object.values(district), backgroundColor: '#FADA00', borderRadius: 4 }],
    }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { stepSize: 1 } } } });

    const monthly = this.s.monthlyTrend || {};
    const months = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
    this.makeChart('chartRegMonthly', 'bar', {
      labels: months,
      datasets: [{ label: 'Pendaftaran', data: Object.values(monthly), backgroundColor: '#1e293b', borderRadius: 4 }],
    }, { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });
  }

  private renderLantikanCharts(): void {
    const l = this.s.lantikan || {};
    this.makeChart('chartLantikan', 'doughnut', {
      labels: ['Diterima', 'Ditolak', 'Belum Jawab', 'Dibatalkan'],
      datasets: [{ data: [l.diterima || 0, l.ditolak || 0, l.belum || 0, l.dibatalkan || 0], backgroundColor: ['#10b981', '#ef4444', '#f59e0b', '#64748b'], borderWidth: 0 }],
    }, { cutout: '60%', plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } } });
  }

  private renderMatchCharts(): void {
    const top = this.s.matches?.topKup ?? this.s.matches?.topPengadil ?? [];
    if (top.length) {
      this.makeChart('chartMatchBreakdown', 'bar', {
        labels: top.map((r: any) => r.name),
        datasets: [{ label: 'Perlawanan', data: top.map((r: any) => r.count), backgroundColor: '#FADA00', borderRadius: 4 }],
      }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { stepSize: 1 } } } });
    }
  }

  private renderRatingCharts(): void {
    const dist = this.s.ratings?.distribution || {};
    this.makeChart('chartRatingDist', 'bar', {
      labels: Object.keys(dist),
      datasets: [{ label: 'Bilangan', data: Object.values(dist), backgroundColor: ['#ef4444', '#f59e0b', '#3b82f6', '#10b981', '#059669'], borderRadius: 6 }],
    }, { plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });
  }

  private renderExamCharts(): void {
    const exams = this.s.exams || {};
    const months = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];
    const datasets: any[] = [];
    if (exams.ujian_kecergasan?.monthly) datasets.push({ label: 'Kecergasan', data: Object.values(exams.ujian_kecergasan.monthly), borderColor: '#10b981', fill: false, tension: 0.3, pointRadius: 3 });
    if (exams.ujian_bertulis?.monthly) datasets.push({ label: 'Kelas III', data: Object.values(exams.ujian_bertulis.monthly), borderColor: '#3b82f6', fill: false, tension: 0.3, pointRadius: 3 });
    if (exams.ujian_kelas1_fam?.monthly) datasets.push({ label: 'Kelas I', data: Object.values(exams.ujian_kelas1_fam.monthly), borderColor: '#8b5cf6', fill: false, tension: 0.3, pointRadius: 3 });
    if (datasets.length) {
      this.makeChart('chartExamMonthly', 'line', { labels: months, datasets }, { plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });
    }
  }

  private makeChart(id: string, type: string, data: any, opts: any = {}): void {
    const el = document.getElementById(id) as HTMLCanvasElement;
    if (!el) return;
    this.charts.push(new Chart(el, { type, data, options: { responsive: true, maintainAspectRatio: false, ...opts } }));
  }

  private destroyCharts(): void {
    this.charts.forEach((c) => c.destroy());
    this.charts = [];
  }

  onCardClick(card: any): void {
    if (card.route) {
      this.router.navigate([card.route], { queryParams: card.applicationType
        ? { type: card.applicationType, year: this.yearFilter } : undefined });
    } else if (card.tab) {
      this.activeTab = card.tab;
      this.renderActiveCharts();
      // Scroll to tabs
      setTimeout(() => {
        const tabEl = document.querySelector('.border-b.border-slate-200.overflow-x-auto');
        tabEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }

  ngOnDestroy(): void { this.destroyCharts(); }
}
