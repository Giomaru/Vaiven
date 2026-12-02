// Reglas del registro. Son las mismas que valida la base de datos; aquí solo sirven
// para avisar antes de enviar el formulario.

export const MINIMUM_AGE = 14;
export const REGISTRATION_VERSION = '2026-12.1';
export const USERNAME_MAX = 15;
export const NAME_MAX = 20;
export const USERNAME_PATTERN = /^[a-z0-9_]{3,15}$/;

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@/, '').toLowerCase();
}

export function usernameProblem(value: string): string | null {
  const u = normalizeUsername(value);
  if (u.length < 3) return 'Usa al menos 3 caracteres.';
  if (u.length > USERNAME_MAX) return `Máximo ${USERNAME_MAX} caracteres.`;
  if (!USERNAME_PATTERN.test(u)) return 'Solo letras minúsculas, números y guion bajo (_).';
  return null;
}

export function displayNameProblem(value: string): string | null {
  const n = value.trim();
  if (n.length === 0) return 'Escribe tu nombre.';
  if (n.length > NAME_MAX) return `Máximo ${NAME_MAX} caracteres.`;
  return null;
}

export function passwordProblem(value: string): string | null {
  if (value.length < 8) return 'Usa al menos 8 caracteres.';
  if (!/[a-zA-Z]/.test(value) || !/\d/.test(value)) return 'Combina letras y números.';
  return null;
}

/** Fecha de hoy en Lima como YYYY-MM-DD (la base usa la misma zona horaria). */
export function todayInLima(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(now);
}

/** Años cumplidos a una fecha. El 29 de febrero se cumple el 1 de marzo en años no bisiestos. */
export function ageOn(birthDate: string, today: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [ty, tm, td] = today.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age;
}

/** Última fecha de nacimiento permitida: hoy hace 14 años (29/02 pasa a 28/02 si ese año no es bisiesto). */
export function latestBirthDate(today: string = todayInLima()): string {
  const [ty, tm, td] = today.split('-').map(Number);
  const year = ty - MINIMUM_AGE;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const day = tm === 2 && td === 29 && !leap ? 28 : td;
  return `${String(year).padStart(4, '0')}-${String(tm).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function birthDateProblem(value: string, today: string = todayInLima()): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'Indica tu fecha de nacimiento.';
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return 'La fecha no es válida.';
  if (value < '1900-01-01' || value > today) return 'La fecha no es válida.';
  if (ageOn(value, today) < MINIMUM_AGE) return `Vaivén es para personas de ${MINIMUM_AGE} años o más.`;
  return null;
}

/** ¿Es un correo? (si no, se trata como @usuario al iniciar sesión) */
export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
