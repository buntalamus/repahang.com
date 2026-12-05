import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  // Public routes
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full',
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'daftar',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/register/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'maintenance',
    loadComponent: () =>
      import('./features/maintenance/maintenance.component').then((m) => m.MaintenanceComponent),
  },
  {
    path: 'lupa-kata-laluan',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/forgot-password/forgot-password.component').then((m) => m.ForgotPasswordComponent),
  },
  {
    path: 'reset-kata-laluan',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/reset-password/reset-password.component').then((m) => m.ResetPasswordComponent),
  },
  {
    path: 'tukar-kata-laluan',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/auth/force-change-password/force-change-password.component').then((m) => m.ForceChangePasswordComponent),
  },

  // Admin routes
  {
    path: 'admin',
    canActivate: [authGuard, roleGuard('Admin')],
    loadComponent: () =>
      import('./layouts/admin-layout/admin-layout.component').then((m) => m.AdminLayoutComponent),
    children: [
      {
        path: 'chat',
        loadComponent: () => import('./features/admin/support-chat/admin-support-chat.component').then(m => m.AdminSupportChatComponent),
      },
      {
        path: 'daftar/ra',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'penilai_berdaftar' },
      },
      {
        path: '',
        loadComponent: () =>
          import('./features/admin/dashboard/dashboard.component').then((m) => m.AdminDashboardComponent),
      },
      {
        path: 'permohonan',
        canActivate: [(route) => route.queryParamMap.get('type') !== 'pp' ||
          inject(Router).createUrlTree(['/admin/permohonan-pp'], { queryParams: route.queryParams })],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: () =>
          import('./features/admin/applications/applications.component').then((m) => m.AdminApplicationsComponent),
        data: { group: 'pengadil' },
      },
      {
        path: 'permohonan-ra',
        loadComponent: () =>
          import('./features/admin/applications/applications.component').then((m) => m.AdminApplicationsComponent),
        data: { group: 'penilai' },
      },
      {
        path: 'permohonan-pp',
        loadComponent: () =>
          import('./features/admin/applications/applications.component').then((m) => m.AdminApplicationsComponent),
        data: { group: 'pp' },
      },
      {
        path: 'pengadil-berdaftar',
        loadComponent: () =>
          import('./features/admin/pengadil-berdaftar/pengadil-berdaftar.component').then((m) => m.PengadilBerdaftarComponent),
        data: { type: 'pengadil_berdaftar' },
      },
      {
        path: 'ra-berdaftar',
        loadComponent: () =>
          import('./features/admin/pengadil-berdaftar/pengadil-berdaftar.component').then((m) => m.PengadilBerdaftarComponent),
        data: { type: 'penilai_berdaftar' },
      },
      {
        path: 'pp-daerah',
        loadComponent: () =>
          import('./features/admin/pp-daerah-list/pp-daerah-list.component').then((m) => m.PpDaerahListComponent),
      },
      {
        path: 'pengguna',
        loadComponent: () =>
          import('./features/admin/users/users.component').then((m) => m.AdminUsersComponent),
      },
      {
        path: 'lantikan',
        loadComponent: () =>
          import('./features/admin/lantikan-pengadil/lantikan-pengadil.component').then((m) => m.LantikanPengadilComponent),
      },
      {
        path: 'pengadil-luar',
        loadComponent: () =>
          import('./features/admin/pengadil-luar/pengadil-luar.component').then((m) => m.PengadilLuarComponent),
      },
      {
        path: 'statistik',
        loadComponent: () =>
          import('./features/admin/statistics/statistics.component').then((m) => m.AdminStatisticsComponent),
      },
      {
        path: 'pengumuman',
        loadComponent: () =>
          import('./features/admin/announcements/announcements.component').then((m) => m.AdminAnnouncementsComponent),
      },
      {
        path: 'emel',
        loadComponent: () =>
          import('./features/admin/mailbox/mailbox.component').then((m) => m.AdminMailboxComponent),
      },
      {
        path: 'tetapan',
        loadComponent: () =>
          import('./features/admin/settings/settings.component').then((m) => m.AdminSettingsComponent),
      },
      {
        path: 'profil',
        loadComponent: () =>
          import('./features/admin/profile/profile.component').then((m) => m.AdminProfileComponent),
      },
      {
        path: 'rekod-negeri-asal',
        loadComponent: () => import('./shared/components/origin-records/origin-records.component').then(m => m.OriginRecordsComponent),
        data: { originAdmin: true },
      },
      {
        path: 'perlawanan',
        loadComponent: () =>
          import('./features/admin/match-oversight/match-oversight.component').then((m) => m.AdminMatchOversightComponent),
      },
      {
        path: 'laporan',
        loadComponent: () =>
          import('./features/admin/reports/reports.component').then((m) => m.AdminReportsComponent),
      },
      {
        path: 'ujian',
        loadComponent: () =>
          import('./features/admin/test-applications/test-applications.component').then((m) => m.TestApplicationsComponent),
      },
      {
        path: 'peti-keluar-demo',
        loadComponent: () =>
          import('./features/admin/demo-outbox/demo-outbox.component').then((m) => m.DemoOutboxComponent),
      },
    ],
  },

  // PP Daerah routes
  {
    path: 'pp-daerah',
    canActivate: [authGuard, roleGuard('PP Daerah')],
    loadComponent: () =>
      import('./layouts/admin-layout/admin-layout.component').then((m) => m.AdminLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/pp-daerah/dashboard/dashboard.component').then((m) => m.PpDashboardComponent),
      },
      {
        path: 'permohonan/pengadil',
        loadComponent: () =>
          import('./features/pp-daerah/applications/applications.component').then((m) => m.PpApplicationsComponent),
        data: { type: 'pengadil' },
      },
      {
        path: 'permohonan/berdaftar',
        loadComponent: () =>
          import('./features/pp-daerah/applications/applications.component').then((m) => m.PpApplicationsComponent),
        data: { type: 'berdaftar' },
      },
      {
        path: 'permohonan/kelas3',
        loadComponent: () =>
          import('./features/pp-daerah/applications/applications.component').then((m) => m.PpApplicationsComponent),
        data: { type: 'kelas3' },
      },
      {
        path: 'permohonan/kelas1',
        loadComponent: () =>
          import('./features/pp-daerah/applications/applications.component').then((m) => m.PpApplicationsComponent),
        data: { type: 'kelas1' },
      },
      {
        path: 'pengadil',
        loadComponent: () =>
          import('./features/pp-daerah/referees/referees.component').then((m) => m.PpRefereesComponent),
      },
      {
        path: 'ra-berdaftar',
        loadComponent: () =>
          import('./features/pp-daerah/ra-berdaftar/ra-berdaftar.component').then((m) => m.PpRaBerdaftarComponent),
      },
      {
        path: 'lantikan',
        loadComponent: () =>
          import('./features/admin/lantikan-pengadil/lantikan-pengadil.component').then((m) => m.LantikanPengadilComponent),
      },
      {
        path: 'notifikasi-lantikan',
        loadComponent: () =>
          import('./features/pengadil/tugasan/tugasan.component').then((m) => m.PengadilTugasanComponent),
      },
      {
        path: 'tugasan',
        loadComponent: () =>
          import('./features/pengadil/tugasan/tugasan.component').then((m) => m.PengadilTugasanComponent),
      },
      {
        path: 'statistik',
        loadComponent: () =>
          import('./features/pp-daerah/dashboard/dashboard.component').then((m) => m.PpDashboardComponent),
        data: { section: 'statistik' },
      },
      {
        path: 'rekod-negeri-asal',
        loadComponent: () => import('./shared/components/origin-records/origin-records.component').then(m => m.OriginRecordsComponent),
      },
      {
        path: 'pengesahan-perlawanan',
        loadComponent: () =>
          import('./features/pp-daerah/match-verification/match-verification.component').then((m) => m.PpMatchVerificationComponent),
      },
      {
        path: 'laporan-penilaian',
        loadComponent: () =>
          import('./features/pp-daerah/penilaian/penilaian.component').then((m) => m.PpPenilaianComponent),
      },
      {
        path: 'pengesahan',
        loadComponent: () =>
          import('./features/pp-daerah/applications/applications.component').then((m) => m.PpApplicationsComponent),
        data: { type: 'pengesahan' },
      },
      {
        path: 'daftar/tahunan',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'penilai_berdaftar' },
      },
      {
        path: 'daftar/kelas3',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'kelas3' },
      },
      {
        path: 'daftar/kelas1',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'kelas1' },
      },
      {
        path: 'profil',
        loadComponent: () =>
          import('./features/admin/profile/profile.component').then((m) => m.AdminProfileComponent),
      },
      {
        path: 'penilai', canActivate: [roleGuard('Penilai')],
        loadComponent: () => import('./shared/components/portal-dashboard/portal-dashboard.component').then(m => m.PortalDashboardComponent),
        data: { dashboardView: 'ra' },
      },
      {
        path: 'penilai/statistik', canActivate: [roleGuard('Penilai')],
        loadComponent: () => import('./shared/components/portal-dashboard/portal-dashboard.component').then(m => m.PortalDashboardComponent),
        data: { dashboardView: 'ra', section: 'statistik' },
      },
      {
        path: 'penilai/penilaian', canActivate: [roleGuard('Penilai')],
        loadComponent: () => import('./features/penilai/assessments/assessments.component').then(m => m.PenilaiAssessmentsComponent),
      },
      {
        path: 'penilai/tugasan', canActivate: [roleGuard('Penilai')],
        loadComponent: () => import('./features/pengadil/tugasan/tugasan.component').then(m => m.PengadilTugasanComponent),
      },
    ],
  },

  // Pengadil routes
  {
    path: 'pengadil',
    canActivate: [authGuard, roleGuard('Pengadil')],
    loadComponent: () =>
      import('./layouts/admin-layout/admin-layout.component').then((m) => m.AdminLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/pengadil/dashboard/dashboard.component').then((m) => m.PengadilDashboardComponent),
      },
      {
        path: 'profil',
        loadComponent: () =>
          import('./features/pengadil/profile/profile.component').then((m) => m.PengadilProfileComponent),
      },
      {
        path: 'perlawanan',
        loadComponent: () =>
          import('./features/pengadil/matches/matches.component').then((m) => m.PengadilMatchesComponent),
      },
      {
        path: 'rekod-negeri-asal',
        loadComponent: () => import('./shared/components/origin-records/origin-records.component').then(m => m.OriginRecordsComponent),
      },
      {
        path: 'penilaian',
        loadComponent: () =>
          import('./features/pengadil/penilaian/penilaian.component').then((m) => m.PengadilPenilaianComponent),
      },
      {
        path: 'permohonan/berdaftar',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'berdaftar' },
      },
      {
        path: 'permohonan/kelas3',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'kelas3' },
      },
      {
        path: 'permohonan/kelas1',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'kelas1' },
      },
      {
        path: 'tugasan',
        loadComponent: () =>
          import('./features/pengadil/tugasan/tugasan.component').then((m) => m.PengadilTugasanComponent),
      },
      {
        path: 'statistik',
        loadComponent: () => import('./shared/components/portal-dashboard/portal-dashboard.component').then(m => m.PortalDashboardComponent),
        data: { section: 'statistik' },
      },
    ],
  },

  // Penilai routes
  {
    path: 'penilai',
    canActivate: [authGuard, roleGuard('Penilai')],
    loadComponent: () =>
      import('./layouts/admin-layout/admin-layout.component').then((m) => m.AdminLayoutComponent),
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/penilai/dashboard/dashboard.component').then((m) => m.PenilaiDashboardComponent),
      },
      {
        path: 'penilaian',
        loadComponent: () =>
          import('./features/penilai/assessments/assessments.component').then((m) => m.PenilaiAssessmentsComponent),
      },
      {
        path: 'permohonan',
        loadComponent: () =>
          import('./features/penilai/dashboard/dashboard.component').then((m) => m.PenilaiDashboardComponent),
        data: { section: 'permohonan' },
      },
      {
        path: 'permohonan/tahunan',
        loadComponent: () =>
          import('./features/pengadil/application/application.component').then((m) => m.PengadilApplicationComponent),
        data: { type: 'penilai_berdaftar' },
      },
      {
        path: 'tugasan',
        loadComponent: () =>
          import('./features/pengadil/tugasan/tugasan.component').then((m) => m.PengadilTugasanComponent),
      },
      {
        path: 'statistik',
        loadComponent: () =>
          import('./features/penilai/dashboard/dashboard.component').then((m) => m.PenilaiDashboardComponent),
        data: { section: 'statistik' },
      },
      {
        path: 'profil',
        loadComponent: () =>
          import('./features/admin/profile/profile.component').then((m) => m.AdminProfileComponent),
      },
    ],
  },

  // Wildcard
  { path: '**', redirectTo: 'login' },
];
