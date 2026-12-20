import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const authGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated) {
    return true;
  }

  return auth.checkSession().pipe(
    take(1),
    map((authenticated) => {
      if (authenticated) return true;
      if (state.url.split('?')[0] === '/admin/lantikan') {
        const { kejohanan, ubah } = route.queryParams;
        if (/^[1-9]\d*$/.test(kejohanan) && /^[1-9]\d*$/.test(ubah)) {
          return router.createUrlTree(['/login'], { queryParams: { kejohanan, ubah } });
        }
      }
      return router.createUrlTree(['/login']);
    }),
  );
};
