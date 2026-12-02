import { describe, expect, it } from 'vitest';
import { ageOn, birthDateProblem, latestBirthDate, normalizeUsername, passwordProblem, usernameProblem } from '../../src/lib/validation';
import { friendlyError } from '../../src/lib/errors';

describe('edad mínima (14 años)', () => {
  it('calcula los años cumplidos', () => {
    expect(ageOn('2012-12-03', '2026-12-03')).toBe(14);
    expect(ageOn('2012-12-04', '2026-12-03')).toBe(13);
  });

  it('el 29 de febrero se cumple el 1 de marzo en años no bisiestos', () => {
    expect(ageOn('2012-02-29', '2026-02-28')).toBe(13);
    expect(ageOn('2012-02-29', '2026-03-01')).toBe(14);
  });

  it('acepta a quien cumple 14 hoy y rechaza a quien los cumple mañana', () => {
    expect(birthDateProblem('2012-12-03', '2026-12-03')).toBeNull();
    expect(birthDateProblem('2012-12-04', '2026-12-03')).toMatch(/14 años/);
  });

  it('rechaza fechas imposibles, futuras o vacías', () => {
    expect(birthDateProblem('', '2026-12-03')).not.toBeNull();
    expect(birthDateProblem('2010-02-30', '2026-12-03')).not.toBeNull();
    expect(birthDateProblem('2027-01-01', '2026-12-03')).not.toBeNull();
    expect(birthDateProblem('1899-12-31', '2026-12-03')).not.toBeNull();
  });
});

describe('calendario de nacimiento', () => {
  it('no deja elegir fechas de menos de 14 años', () => {
    expect(latestBirthDate('2026-12-02')).toBe('2012-12-02');
    expect(birthDateProblem(latestBirthDate('2026-12-02'), '2026-12-02')).toBeNull();
  });
  it('el 29 de febrero pasa a 28 si ese año no es bisiesto', () => {
    expect(latestBirthDate('2028-02-29')).toBe('2014-02-28');
    expect(birthDateProblem('2014-02-28', '2028-02-29')).toBeNull();
  });
});

describe('@usuario', () => {
  it('normaliza arroba, mayúsculas y espacios', () => {
    expect(normalizeUsername('  @Giomaru ')).toBe('giomaru');
  });
  it('valida longitud y caracteres', () => {
    expect(usernameProblem('ab')).not.toBeNull();
    expect(usernameProblem('nombre-con-guion')).not.toBeNull();
    expect(usernameProblem('a'.repeat(16))).not.toBeNull();
    expect(usernameProblem('a'.repeat(15))).toBeNull();
    expect(usernameProblem('giomar_25')).toBeNull();
  });
});

describe('contraseña', () => {
  it('pide 8 caracteres con letras y números', () => {
    expect(passwordProblem('abc123')).not.toBeNull();
    expect(passwordProblem('solamenteletras')).not.toBeNull();
    expect(passwordProblem('vaiven2026')).toBeNull();
  });
});

describe('mensajes de error', () => {
  it('traduce errores de la base y de Supabase Auth', () => {
    expect(friendlyError({ message: 'MINIMUM_AGE' })).toMatch(/14 años/);
    expect(friendlyError({ message: 'Invalid login credentials' })).toMatch(/incorrectos/);
    expect(friendlyError({ message: 'RATE_LIMIT' })).toMatch(/rápido/);
    expect(friendlyError(new Error('algo raro'))).toMatch(/salió mal/);
  });
});
