import type { Request, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'refreshToken';

/**
 * `sameSite: 'none'` era obligatorio cuando el frontend (Vercel/Pages) llamaba
 * al backend en otro sitio: sin `none` el navegador no manda la cookie.
 *
 * Cuando el frontend sirve `/api` por su propio dominio (Pages Function o
 * rewrite), la cookie pasa a ser de primera parte y `lax` es preferible:
 * sobrevive al bloqueo de cookies de terceros y no expone la sesión a
 * peticiones cross-site.
 *
 * El valor por defecto sigue siendo `none` para no romper despliegues
 * existentes; se cambia con `COOKIE_SAME_SITE=lax` una vez verificado que el
 * navegador ya no llama al backend directamente.
 */
function refreshCookieSameSite(isProduction: boolean): 'lax' | 'none' {
  if (!isProduction) return 'lax';
  return process.env.COOKIE_SAME_SITE?.trim().toLowerCase() === 'lax' ? 'lax' : 'none';
}

export function setRefreshTokenCookie(res: Response, token: string): void {
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);

  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: refreshCookieSameSite(isProduction),
    path: '/api/v1/auth',
    maxAge: 7 * 24 * 3600 * 1000, // 7 días
  });
}

export function clearRefreshTokenCookie(res: Response): void {
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);

  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProduction,
    sameSite: refreshCookieSameSite(isProduction),
    path: '/api/v1/auth',
  });
}

export function extractRefreshToken(req: Request): string | undefined {
  if (req.cookies && req.cookies[REFRESH_COOKIE_NAME]) {
    return req.cookies[REFRESH_COOKIE_NAME];
  }

  const rawCookieHeader = req.headers?.cookie;
  if (rawCookieHeader) {
    const match = rawCookieHeader.match(
      new RegExp(`(?:^|;\\s*)${REFRESH_COOKIE_NAME}=([^;]+)`),
    );
    if (match) {
      return decodeURIComponent(match[1]);
    }
  }

  if (req.body && typeof req.body === 'object' && req.body.refreshToken) {
    return req.body.refreshToken;
  }

  return undefined;
}