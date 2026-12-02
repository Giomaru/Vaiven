// Traduce los errores de Supabase y de nuestras funciones SQL a mensajes claros.

const KNOWN: Array<[RegExp, string]> = [
  [/MINIMUM_AGE/, 'Vaivén es para personas de 14 años o más.'],
  [/BIRTH_DATE/, 'Revisa tu fecha de nacimiento.'],
  [/USERNAME_INVALID/, 'Ese @usuario no es válido.'],
  [/DISPLAY_NAME_INVALID/, 'Revisa tu nombre.'],
  [/USERNAME_NOT_ALLOWED/, 'Ese @usuario no está permitido.'],
  [/NAME_NOT_ALLOWED/, 'Ese nombre tiene palabras no permitidas.'],
  [/BIO_NOT_ALLOWED/, 'Tu descripción tiene palabras no permitidas.'],
  [/IMAGE_INVALID/, 'No se pudo enviar la imagen. Inténtalo de nuevo.'],
  [/TERMS_REQUIRED/, 'Debes aceptar las condiciones para crear tu cuenta.'],
  [/RATE_LIMIT/, 'Vas muy rápido. Espera un momento antes de enviar más mensajes.'],
  [/MESSAGE_INVALID/, 'El mensaje está vacío o es demasiado largo.'],
  [/REPLY_INVALID/, 'El mensaje que respondes ya no está disponible.'],
  [/CONVERSATION_NOT_FOUND|PEER_INVALID/, 'No encontramos esa conversación.'],
  [/NOT_AUTHENTICATED|JWT expired/i, 'Tu sesión terminó. Vuelve a iniciar sesión.'],
  [/Invalid login credentials|Usuario o contraseña incorrectos/i, 'Usuario, correo o contraseña incorrectos.'],
  [/Confirma tu correo/i, 'Confirma tu correo antes de entrar. Revisa tu bandeja de entrada.'],
  [/Email not confirmed/i, 'Confirma tu correo antes de entrar. Revisa tu bandeja de entrada.'],
  [/already registered|already been registered/i, 'Ya existe una cuenta con ese correo.'],
  [/Password should|weak password|weak_password/i, 'La contraseña es débil: usa 8 caracteres o más, con letras y números.'],
  [/rate limit|too many requests|over_email_send_rate_limit/i, 'Demasiados intentos. Espera unos minutos y vuelve a probar.'],
  [/duplicate key value.*username|profiles_username_key/i, 'Ese @usuario ya está en uso.'],
  // GoTrue devuelve este texto genérico cuando el trigger de registro rechaza los datos.
  [/Database error saving new user/i, 'No pudimos crear la cuenta. Revisa tus datos o prueba con otro @usuario.'],
  [/Failed to fetch|NetworkError|network/i, 'Sin conexión. Revisa tu internet.'],
];

export function friendlyError(error: unknown): string {
  const text =
    typeof error === 'string'
      ? error
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message: unknown }).message)
        : '';
  for (const [pattern, message] of KNOWN) if (pattern.test(text)) return message;
  return 'Algo salió mal. Inténtalo de nuevo.';
}
