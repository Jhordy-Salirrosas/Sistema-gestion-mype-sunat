import type { Request, Response } from 'express';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshTokenCookie,
  extractRefreshToken,
  setRefreshTokenCookie,
} from '../../../src/modules/auth/infrastructure/utils/cookieHelper';

type RespuestaEspia = Response & {
  cookie: jest.Mock;
  clearCookie: jest.Mock;
};

const respuesta = (): RespuestaEspia =>
  ({ cookie: jest.fn(), clearCookie: jest.fn() }) as unknown as RespuestaEspia;

const entornoOriginal = { ...process.env };

afterEach(() => {
  process.env = { ...entornoOriginal };
});

/**
 * La cookie de refresco cambio de contrato en este PR: sigue siendo `none` en
 * produccion para no romper los despliegues actuales, pero puede pasar a `lax`
 * cuando el frontend sirve /api por su propio dominio (COOKIE_SAME_SITE=lax).
 */
describe('cookie de refresco', () => {
  it('en desarrollo usa sameSite lax y no marca secure', () => {
    process.env.NODE_ENV = 'test';
    delete process.env.RENDER;
    delete process.env.COOKIE_SAME_SITE;
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(REFRESH_COOKIE_NAME).toBe('refreshToken');
    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/v1/auth',
      }),
    );
  });

  it('en produccion mantiene sameSite none por defecto', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.RENDER;
    delete process.env.COOKIE_SAME_SITE;
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'none' }),
    );
  });

  it('en produccion acepta sameSite lax por variable de entorno', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAME_SITE = 'lax';
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({ sameSite: 'lax', secure: true }),
    );
  });

  it('normaliza mayusculas y espacios de COOKIE_SAME_SITE', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAME_SITE = '  LAX  ';
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({ sameSite: 'lax' }),
    );
  });

  it('ignora valores no reconocidos y se queda en none', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAME_SITE = 'strict';
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({ sameSite: 'none' }),
    );
  });

  it('RENDER cuenta como produccion', () => {
    delete process.env.NODE_ENV;
    process.env.RENDER = 'true';
    delete process.env.COOKIE_SAME_SITE;
    const res = respuesta();

    setRefreshTokenCookie(res, 'token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      'refreshToken',
      'token-123',
      expect.objectContaining({ secure: true, sameSite: 'none' }),
    );
  });

  it('al borrar la cookie repite los mismos atributos', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAME_SITE = 'lax';
    const res = respuesta();

    clearRefreshTokenCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith(
      'refreshToken',
      expect.objectContaining({
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/v1/auth',
      }),
    );
  });

  it('al borrar en desarrollo usa lax', () => {
    process.env.NODE_ENV = 'test';
    delete process.env.RENDER;
    delete process.env.COOKIE_SAME_SITE;
    const res = respuesta();

    clearRefreshTokenCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith(
      'refreshToken',
      expect.objectContaining({ secure: false, sameSite: 'lax' }),
    );
  });
});

describe('extractRefreshToken', () => {
  const peticion = (partes: Partial<Request>): Request => partes as Request;

  it('prefiere la cookie ya parseada', () => {
    const req = peticion({ cookies: { refreshToken: 'desde-cookie' } });
    expect(extractRefreshToken(req)).toBe('desde-cookie');
  });

  it('lee el header Cookie cuando no hay parser y decodifica el valor', () => {
    const req = peticion({ headers: { cookie: 'tema=oscuro; refreshToken=abc%20123; otro=1' } });
    expect(extractRefreshToken(req)).toBe('abc 123');
  });

  it('ignora cookies con otro nombre', () => {
    const req = peticion({ headers: { cookie: 'tema=oscuro' } });
    expect(extractRefreshToken(req)).toBeUndefined();
  });

  it('cae al body como ultimo recurso', () => {
    const req = peticion({ headers: {}, body: { refreshToken: 'desde-body' } });
    expect(extractRefreshToken(req)).toBe('desde-body');
  });

  it('devuelve undefined cuando no hay nada', () => {
    expect(extractRefreshToken(peticion({}))).toBeUndefined();
  });
});