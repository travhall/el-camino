import { describe, it, expect } from 'vitest';
import {
  wantsJson,
  actionResult,
  unauthenticatedResult,
} from '../actionResponse';

const redirect = (location: string) =>
  new Response(null, { status: 302, headers: { Location: location } });

const form = (accept?: string) =>
  new Request('https://example.com/api/admin/x', {
    method: 'POST',
    headers: accept ? { Accept: accept } : {},
  });

describe('wantsJson', () => {
  it('is true only when the caller asks for JSON', () => {
    expect(wantsJson(form('application/json'))).toBe(true);
    expect(wantsJson(form('application/json, text/plain, */*'))).toBe(true);
    expect(wantsJson(form('text/html,application/xhtml+xml'))).toBe(false);
    expect(wantsJson(form('*/*'))).toBe(false);
    expect(wantsJson(form())).toBe(false);
  });
});

describe('actionResult', () => {
  it('redirects a plain form post', async () => {
    const res = actionResult(
      form('text/html'),
      redirect,
      '/admin/x?saved=1',
      200,
      { ok: true }
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/admin/x?saved=1');
  });

  it('answers JSON with the given status and body for fetch', async () => {
    const res = actionResult(
      form('application/json'),
      redirect,
      '/admin/x',
      502,
      { ok: false, message: 'Square said no' }
    );
    expect(res.status).toBe(502);
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(await res.json()).toEqual({ ok: false, message: 'Square said no' });
    expect(res.headers.get('Location')).toBeNull();
  });
});

describe('unauthenticatedResult', () => {
  it('sends a form to the login page', () => {
    const res = unauthenticatedResult(form(), redirect, '/admin/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('Location')).toBe('/admin/login');
  });

  it('gives fetch a 401 it can show, not a login page to follow', async () => {
    const res = unauthenticatedResult(
      form('application/json'),
      redirect,
      '/admin/login'
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(body.message).toMatch(/signed out/i);
  });
});
